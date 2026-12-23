#!/usr/bin/env python3
"""2.14.0 · bge-small-zh-v1.5 ONNX 嵌入子进程（专用 venv、ONNX、最小 child_env、HF_HUB_OFFLINE=1）。
协议（stdio 行分隔 JSON）：
  请求 {"id":<int>,"text":"<query>"} → {"id":<int>,"ok":true,"dim":512,"values":[512 个 number]}
  失败 {"id":<int>,"ok":false,"reason":"..."}
用法：python kb-embed.py --worker [--model-dir <dir>]
      python kb-embed.py --probe
"""
import json
import os
import sys

DIM = 512


def _fail(rid, reason):
    sys.stdout.write(json.dumps({"id": rid, "ok": False, "reason": reason}) + "\n")
    sys.stdout.flush()


def _load(model_dir):
    try:
        import onnxruntime as ort  # noqa: F401
    except Exception as e:
        return None, "KB_EMBED_ONNXRUNTIME_MISSING: " + str(e)[:120]
    try:
        from tokenizers import Tokenizer
    except Exception as e:
        return None, "KB_EMBED_TOKENIZER_MISSING: " + str(e)[:120]
    onnx_path = os.path.join(model_dir, "model.onnx")
    tok_path = os.path.join(model_dir, "tokenizer.json")
    if not (os.path.isfile(onnx_path) and os.path.isfile(tok_path)):
        return None, "KB_EMBED_MODEL_MISSING"
    try:
        import numpy as np
        sess = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
        tok = Tokenizer.from_file(tok_path)
        tok.enable_truncation(max_length=512)
        tok.enable_padding(pad_id=0, pad_token="[PAD]")
        return (sess, tok, np), None
    except Exception as e:
        return None, "KB_EMBED_LOAD_FAILED: " + str(e)[:120]


def main():
    args = sys.argv[1:]
    model_dir = os.environ.get("KB_EMBED_MODEL_DIR") or os.path.join(
        os.path.expanduser("~"), ".dsbot-hive", "kb-embed", "models", "bge-small-zh-v1.5")
    if "--model-dir" in args:
        model_dir = args[args.index("--model-dir") + 1]
    if "--probe" in args:
        m, err = _load(model_dir)
        print(json.dumps({"ok": m is not None, "dim": DIM, "reason": err}))
        return 0 if m is not None else 1
    if "--worker" not in args:
        print("usage: kb-embed.py --worker [--model-dir <dir>] | --probe", file=sys.stderr)
        return 2
    m, err = _load(model_dir)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            rid = req.get("id")
        except Exception:
            continue
        if m is None:
            _fail(rid, err or "KB_EMBED_UNAVAILABLE")
            continue
        try:
            sess, tok, np = m
            text = str(req.get("text", ""))
            enc = tok.encode(text)
            ids = np.array([enc.ids], dtype=np.int64)
            att = np.array([enc.attention_mask], dtype=np.int64)
            feed = {}
            in_names = [i.name for i in sess.get_inputs()]
            for n in in_names:
                if "input_ids" in n:
                    feed[n] = ids
                elif "attention_mask" in n:
                    feed[n] = att
                elif "token_type_ids" in n:
                    feed[n] = np.zeros_like(ids)
            outs = sess.run(None, feed)
            # 优先取已池化的 sentence_embedding（2D, [batch,dim]）；否则对 last_hidden_state 取 CLS 向量
            vec = None
            for o in outs:
                a = np.asarray(o)
                if a.ndim == 2 and a.shape[-1] == DIM:
                    vec = a[0]
                    break
            if vec is None:
                a = np.asarray(outs[0])
                vec = a[0][0] if a.ndim == 3 else a[0]
            v = [float(x) for x in np.ravel(vec)]
            norm = sum(x * x for x in v) ** 0.5 or 1.0
            v = [x / norm for x in v]
            sys.stdout.write(json.dumps({"id": rid, "ok": True, "dim": len(v), "values": v}) + "\n")
            sys.stdout.flush()
        except Exception as e:
            _fail(rid, "KB_EMBED_INFER_FAILED: " + str(e)[:120])
    return 0


if __name__ == "__main__":
    sys.exit(main())
