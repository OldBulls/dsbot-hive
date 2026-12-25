"""dsbot-hive 2.17.0: 离线人像抠像 Python Worker（仅依赖 onnxruntime + numpy + pillow，零 OpenCV/torch）。"""
import argparse
import json
import os
import sys

os.environ["ORT_DISABLE_TELEMETRY"] = "1"
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"


def align_dims_32(w: int, h: int, infer_size: int, cap_long_edge: int | None = None) -> tuple[int, int]:
    """按短边缩放到 infer_size（可选限制长边）并向最近 32 倍数对齐。"""
    short_edge = min(w, h)
    scale = infer_size / float(max(1, short_edge))
    sw = w * scale
    sh = h * scale
    if cap_long_edge is not None and max(sw, sh) > cap_long_edge:
        cap_scale = cap_long_edge / float(max(sw, sh))
        sw *= cap_scale
        sh *= cap_scale
    nw = max(32, int(round(sw / 32.0)) * 32)
    nh = max(32, int(round(sh / 32.0)) * 32)
    return nw, nh


def _box_mean_integral(img, radius: int):
    """纯 numpy O(1) 二维积分图均值滤波（支持 2D float32 数组）。"""
    import numpy as np

    if radius <= 0:
        return img.astype(np.float32, copy=False)
    h, w = img.shape
    r = min(radius, max(0, min(h, w) - 1))
    if r <= 0:
        return img.astype(np.float32, copy=False)
    padded = np.pad(img.astype(np.float64, copy=False), ((r, r), (r, r)), mode="edge")
    cs = np.zeros((padded.shape[0] + 1, padded.shape[1] + 1), dtype=np.float64)
    cs[1:, 1:] = np.cumsum(np.cumsum(padded, axis=0), axis=1)
    win = 2 * r + 1
    out = cs[win:, win:] - cs[:-win, win:] - cs[win:, :-win] + cs[:-win, :-win]
    return (out / float(win * win)).astype(np.float32)


def fast_guided_filter(guide_low, alpha_low, guide_full, radius: int = 4, eps: float = 1e-4):
    """纯 numpy 积分图 Fast Guided Filter：在低清图求 (a, b)，双线性上采样后作用于全分辨率引导图。"""
    import numpy as np
    from PIL import Image

    if radius <= 0:
        if alpha_low.shape != guide_full.shape:
            up = Image.fromarray(np.clip(alpha_low * 255.0, 0.0, 255.0).astype(np.uint8)).resize(
                (guide_full.shape[1], guide_full.shape[0]), Image.Resampling.BILINEAR
            )
            return np.asarray(up, dtype=np.float32) / 255.0
        return np.clip(alpha_low, 0.0, 1.0).astype(np.float32, copy=False)

    mean_i = _box_mean_integral(guide_low, radius)
    mean_p = _box_mean_integral(alpha_low, radius)
    mean_ip = _box_mean_integral(guide_low * alpha_low, radius)
    cov_ip = mean_ip - mean_i * mean_p
    mean_ii = _box_mean_integral(guide_low * guide_low, radius)
    var_i = mean_ii - mean_i * mean_i
    a_low = cov_ip / (var_i + eps)
    b_low = mean_p - a_low * mean_i
    mean_a = _box_mean_integral(a_low, radius)
    mean_b = _box_mean_integral(b_low, radius)

    fh, fw = guide_full.shape
    if mean_a.shape != (fh, fw):
        a_up = np.asarray(Image.fromarray(mean_a).resize((fw, fh), Image.Resampling.BILINEAR), dtype=np.float32)
        b_up = np.asarray(Image.fromarray(mean_b).resize((fw, fh), Image.Resampling.BILINEAR), dtype=np.float32)
    else:
        a_up = mean_a
        b_up = mean_b
    return np.clip(a_up * guide_full + b_up, 0.0, 1.0).astype(np.float32)


def adaptive_ema_step(alpha_cur, luma_cur, prev_alpha, prev_luma, temporal_ema: float = 0.65):
    """镜头硬切重置（>0.22）+ 像素级运动自适应时序 EMA。返回 (smoothed_alpha, is_scene_cut)。"""
    import numpy as np

    if prev_alpha is None or prev_luma is None or temporal_ema <= 0.0:
        return alpha_cur.astype(np.float32, copy=False), False
    mean_diff = float(np.mean(np.abs(luma_cur - prev_luma)))
    if mean_diff > 0.22:
        return alpha_cur.astype(np.float32, copy=False), True
    motion = np.maximum(np.abs(alpha_cur - prev_alpha), np.abs(luma_cur - prev_luma))
    gamma = np.clip((motion - 0.04) / 0.16, 0.0, 1.0)
    beta = temporal_ema * (1.0 - gamma)
    smoothed = (1.0 - beta) * alpha_cur + beta * prev_alpha
    return np.clip(smoothed, 0.0, 1.0).astype(np.float32), False


def _select_providers(requested: str, model_id: str, ort) -> tuple[list, str]:
    avail = list(ort.get_available_providers())
    if requested == "auto" or requested == "cpu":
        if "CPUExecutionProvider" not in avail:
            raise RuntimeError("MATTING_PROVIDER_UNAVAILABLE:CPUExecutionProvider 不可用")
        return ["CPUExecutionProvider"], "CPUExecutionProvider"
    if requested == "coreml":
        if sys.platform != "darwin" or model_id != "modnet" or "CoreMLExecutionProvider" not in avail:
            raise RuntimeError("MATTING_PROVIDER_UNAVAILABLE:CoreML 仅限 macOS 下的 modnet 且需 CoreMLExecutionProvider")
        return [
            ("CoreMLExecutionProvider", {"MLComputeUnits": "CPUAndGPU"}),
            "CPUExecutionProvider",
        ], "CoreMLExecutionProvider"
    if requested == "dml":
        if sys.platform != "win32" or model_id != "modnet" or "DmlExecutionProvider" not in avail:
            raise RuntimeError("MATTING_PROVIDER_UNAVAILABLE:DML 仅限 Windows 下且需 DmlExecutionProvider")
        return ["DmlExecutionProvider", "CPUExecutionProvider"], "DmlExecutionProvider"
    raise RuntimeError(f"MATTING_PROVIDER_UNAVAILABLE:不支持的 provider={requested}")


def _create_session(model_id: str, model_path: str, provider: str):
    import onnxruntime as ort

    try:
        ort.disable_telemetry_events()
    except Exception:
        pass
    providers, active = _select_providers(provider, model_id, ort)
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    cpu_n = os.cpu_count() or 2
    opts.intra_op_num_threads = min(4, max(1, cpu_n // 2))
    opts.inter_op_num_threads = 1
    if model_id == "birefnet-lite":
        opts.enable_cpu_mem_arena = False
        opts.enable_mem_pattern = False
    sess = ort.InferenceSession(model_path, sess_options=opts, providers=providers)
    real_providers = sess.get_providers()
    active_name = real_providers[0] if real_providers else active
    return sess, active_name


def _infer_alpha_low(sess, rgb_low, model_id: str):
    import numpy as np

    arr = rgb_low.astype(np.float32) / 255.0
    if model_id == "birefnet-lite":
        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        arr = (arr - mean) / std
    else:
        arr = (arr - 0.5) / 0.5
    inp = np.transpose(arr, (2, 0, 1))[None, :, :, :]
    in_meta = sess.get_inputs()[0]
    if "float16" in str(in_meta.type).lower():
        inp = inp.astype(np.float16)
    else:
        inp = inp.astype(np.float32)
    outputs = sess.run(None, {in_meta.name: inp})
    raw = np.asarray(outputs[-1], dtype=np.float32)
    raw = np.squeeze(raw)
    if raw.ndim == 3:
        raw = raw[0]
    if raw.ndim != 2 or not np.all(np.isfinite(raw)):
        raise RuntimeError("MATTING_WARM_SELF_CHECK_FAILED:输出张量维度非法或包含 NaN/Inf")
    rmin = float(raw.min())
    rmax = float(raw.max())
    if rmin < -0.01 or rmax > 1.01:
        clipped = np.clip(raw, -40.0, 40.0)
        raw = 1.0 / (1.0 + np.exp(-clipped))
    else:
        raw = np.clip(raw, 0.0, 1.0)
    return raw.astype(np.float32)


def _rgb_to_luma(rgb):
    import numpy as np

    f = rgb.astype(np.float32) / 255.0
    return (0.299 * f[:, :, 0] + 0.587 * f[:, :, 1] + 0.114 * f[:, :, 2]).astype(np.float32)


def _fixed_input_hw(sess):
    shape = sess.get_inputs()[0].shape
    if isinstance(shape, (list, tuple)) and len(shape) >= 4:
        h, w = shape[2], shape[3]
        if isinstance(h, int) and isinstance(w, int) and h > 0 and w > 0:
            return (w, h)
    return None


def cmd_warm(args):
    import numpy as np

    sess, active = _create_session(args.model_id, args.model_path, args.provider)
    fixed = _fixed_input_hw(sess)
    if fixed is not None:
        tw, th = fixed
    else:
        s = 256 if args.model_id == "modnet" else 512
        tw, th = s, s
    dummy = np.zeros((th, tw, 3), dtype=np.uint8)
    dummy[th // 4 : (3 * th) // 4, tw // 4 : (3 * tw) // 4, :] = 220
    alpha = _infer_alpha_low(sess, dummy, args.model_id)
    if alpha.shape != (th, tw):
        raise RuntimeError(f"MATTING_WARM_SELF_CHECK_FAILED:预期输出 {th}x{tw}，实际 {alpha.shape}")
    print(json.dumps({"ok": True, "modelId": args.model_id, "activeProvider": active, "shape": list(alpha.shape)}))


def cmd_image(args):
    import numpy as np
    from PIL import Image, ImageOps

    sess, active = _create_session(args.model_id, args.model_path, args.provider)
    fixed = _fixed_input_hw(sess)
    with Image.open(args.input) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        orig_w, orig_h = im.size
        if orig_w * orig_h > 36_000_000:
            raise RuntimeError("MATTING_INPUT_TOO_LARGE:图片像素超过 3600 万")
        if fixed is not None:
            if args.infer_size != fixed[0] or args.infer_size != fixed[1]:
                raise RuntimeError(
                    f"MATTING_BAD_ARGS:模型 {args.model_id} 为固定静态输入 {fixed[0]}x{fixed[1]}，不支持 --infer-size {args.infer_size}"
                )
            nw, nh = fixed
        elif args.model_id == "birefnet-lite":
            nw, nh = args.infer_size, args.infer_size
        else:
            nw, nh = align_dims_32(orig_w, orig_h, args.infer_size)
        rgb_full = np.asarray(im, dtype=np.uint8)
        rgb_low = np.asarray(im.resize((nw, nh), Image.Resampling.BILINEAR), dtype=np.uint8)

    alpha_low = _infer_alpha_low(sess, rgb_low, args.model_id)
    if alpha_low.shape != (nh, nw):
        alpha_low = (
            np.asarray(
                Image.fromarray(np.clip(alpha_low * 255.0, 0.0, 255.0).astype(np.uint8)).resize(
                    (nw, nh), Image.Resampling.BILINEAR
                ),
                dtype=np.float32,
            )
            / 255.0
        )

    guide_low = _rgb_to_luma(rgb_low)
    guide_full = _rgb_to_luma(rgb_full)
    alpha_full = fast_guided_filter(guide_low, alpha_low, guide_full, radius=args.guided_radius)
    alpha_u8 = np.clip(np.round(alpha_full * 255.0), 0, 255).astype(np.uint8)

    rgba = np.dstack([rgb_full, alpha_u8])
    Image.fromarray(rgba).save(args.out, format="PNG")
    if args.mask_out:
        Image.fromarray(alpha_u8).save(args.mask_out, format="PNG")

    print(
        json.dumps(
            {
                "ok": True,
                "modelId": args.model_id,
                "activeProvider": active,
                "width": orig_w,
                "height": orig_h,
                "inferWidth": nw,
                "inferHeight": nh,
            }
        )
    )


def cmd_video(args):
    import numpy as np
    from PIL import Image

    sess, active = _create_session(args.model_id, args.model_path, args.provider)
    w = args.width
    h = args.height
    frame_bytes = w * h * 3
    nw, nh = align_dims_32(w, h, args.infer_size, cap_long_edge=max(args.infer_size, 896))

    stdin_buf = sys.stdin.buffer
    stdout_buf = sys.stdout.buffer
    prev_alpha = None
    prev_luma = None
    read_frames = 0
    written_frames = 0
    scene_cuts = 0

    while True:
        chunks = []
        remaining = frame_bytes
        while remaining > 0:
            chunk = stdin_buf.read(remaining)
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        if not chunks:
            break
        raw = b"".join(chunks)
        if len(raw) != frame_bytes:
            raise RuntimeError(f"MATTING_INFERENCE_FAILED:输入流半帧截断（期望 {frame_bytes} 字节，实收 {len(raw)} 字节）")
        read_frames += 1

        rgb_full = np.frombuffer(raw, dtype=np.uint8).reshape((h, w, 3))
        rgb_low = np.asarray(Image.fromarray(rgb_full).resize((nw, nh), Image.Resampling.BILINEAR), dtype=np.uint8)
        alpha_low = _infer_alpha_low(sess, rgb_low, args.model_id)
        if alpha_low.shape != (nh, nw):
            alpha_low = (
                np.asarray(
                    Image.fromarray(np.clip(alpha_low * 255.0, 0.0, 255.0).astype(np.uint8)).resize(
                        (nw, nh), Image.Resampling.BILINEAR
                    ),
                    dtype=np.float32,
                )
                / 255.0
            )
        luma_low = _rgb_to_luma(rgb_low)
        smoothed_low, is_cut = adaptive_ema_step(alpha_low, luma_low, prev_alpha, prev_luma, args.temporal_ema)
        if is_cut:
            scene_cuts += 1
        prev_alpha = smoothed_low
        prev_luma = luma_low

        luma_full = _rgb_to_luma(rgb_full)
        alpha_full = fast_guided_filter(luma_low, smoothed_low, luma_full, radius=args.guided_radius)
        alpha_u8 = np.clip(np.round(alpha_full * 255.0), 0, 255).astype(np.uint8)
        stdout_buf.write(alpha_u8.tobytes())
        written_frames += 1

    stdout_buf.flush()
    summary = {
        "readFrames": read_frames,
        "writtenFrames": written_frames,
        "sceneCuts": scene_cuts,
        "activeProvider": active,
    }
    sys.stderr.write("WORKER_SUMMARY " + json.dumps(summary, ensure_ascii=True) + "\n")
    sys.stderr.flush()


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_warm = sub.add_parser("warm")
    p_warm.add_argument("--model-id", required=True)
    p_warm.add_argument("--model-path", required=True)
    p_warm.add_argument("--provider", default="auto")

    p_img = sub.add_parser("image")
    p_img.add_argument("--model-id", required=True)
    p_img.add_argument("--model-path", required=True)
    p_img.add_argument("--input", required=True)
    p_img.add_argument("--out", required=True)
    p_img.add_argument("--mask-out", default="")
    p_img.add_argument("--infer-size", type=int, default=1024)
    p_img.add_argument("--guided-radius", type=int, default=4)
    p_img.add_argument("--provider", default="auto")

    p_vid = sub.add_parser("video")
    p_vid.add_argument("--model-id", default="modnet")
    p_vid.add_argument("--model-path", required=True)
    p_vid.add_argument("--width", type=int, required=True)
    p_vid.add_argument("--height", type=int, required=True)
    p_vid.add_argument("--infer-size", type=int, default=512)
    p_vid.add_argument("--temporal-ema", type=float, default=0.65)
    p_vid.add_argument("--guided-radius", type=int, default=4)
    p_vid.add_argument("--provider", default="auto")

    args = parser.parse_args()
    try:
        if args.cmd == "warm":
            cmd_warm(args)
        elif args.cmd == "image":
            cmd_image(args)
        elif args.cmd == "video":
            cmd_video(args)
    except Exception as exc:
        sys.stderr.write(str(exc) + "\n")
        sys.stderr.flush()
        sys.exit(1)


if __name__ == "__main__":
    main()
