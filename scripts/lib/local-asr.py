"""Private worker. Only setup may download weights. Never pass media to a downloader."""
import contextlib
import json
import os
import subprocess
import sys


def offline(event, _args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise PermissionError("offline inference")


def clamp_sec(value, upper):
    v = float(value)
    if v < 0.0:
        v = 0.0
    if v > upper:
        v = upper
    return round(v, 3)


def load(engine, name, language, online):
    options = dict(initial_prompt=None, condition_on_previous_text=False)
    if engine == "faster-whisper":
        from faster_whisper import WhisperModel
        return WhisperModel(
            name,
            device="cpu",
            compute_type="int8",
            cpu_threads=4,
            local_files_only=not online,
        )
    if engine == "whisperx":
        import whisperx
        lang_arg = None if language == "auto" else language
        return whisperx.load_model(
            name,
            "cpu",
            compute_type="int8",
            language=lang_arg,
            local_files_only=not online,
            vad_method="pyannote",
            asr_options=options,
        )
    import whisper
    return whisper.load_model(name, device="cpu", download_root=os.environ["ASR_PT_CACHE"])


def transcribe(model, engine, language, source, word_timestamps=False):
    import numpy as np
    # Limit decoded audio, refuse network protocols and reject (never truncate) long inputs.
    audio = subprocess.run(
        [
            os.environ["ASR_FFMPEG"],
            "-nostdin",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-i",
            source,
            "-map",
            "0:a:0",
            "-t",
            "1801",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "s16le",
            "-",
        ],
        stdout=subprocess.PIPE,
        check=True,
        timeout=180,
    ).stdout
    if not audio or len(audio) > 1800 * 32000:
        raise ValueError("duration")
    samples = np.frombuffer(audio, np.int16).astype(np.float32) / 32768
    duration = min(len(samples) / 16000.0, 1800.0)

    detected_language = None
    language_probability = None
    segments_out = []

    if engine == "faster-whisper":
        lang_arg = None if language == "auto" else language
        multilingual = language == "auto"
        opts = dict(
            language=lang_arg,
            multilingual=multilingual,
            task="transcribe",
            word_timestamps=bool(word_timestamps),
            initial_prompt=None,
            condition_on_previous_text=False,
        )
        items, info = model.transcribe(samples, **opts)
        if info is not None:
            detected_language = getattr(info, "language", None)
            lp = getattr(info, "language_probability", None)
            if isinstance(lp, (int, float)):
                language_probability = round(max(0.0, min(1.0, float(lp))), 4)
        for seg in items:
            text = (getattr(seg, "text", "") or "").strip()
            if not text:
                continue
            start_s = clamp_sec(getattr(seg, "start", 0.0), duration)
            end_s = clamp_sec(getattr(seg, "end", start_s), duration)
            if end_s <= start_s:
                end_s = min(round(duration, 3), round(start_s + 0.001, 3))
            if end_s <= start_s:
                continue
            row = dict(start=start_s, end=end_s, text=text)
            if word_timestamps:
                raw_words = getattr(seg, "words", None) or []
                words = []
                for w in raw_words:
                    wt = (getattr(w, "word", None) or getattr(w, "w", "") or "").strip()
                    if not wt:
                        continue
                    ws = clamp_sec(getattr(w, "start", start_s), duration)
                    we = clamp_sec(getattr(w, "end", ws), duration)
                    if we < ws:
                        we = ws
                    wp = getattr(w, "probability", None)
                    w_item = dict(w=wt, start=ws, end=we)
                    if isinstance(wp, (int, float)):
                        w_item["probability"] = round(max(0.0, min(1.0, float(wp))), 4)
                    words.append(w_item)
                row["words"] = words
            segments_out.append(row)
    else:
        lang_arg = None if language == "auto" else language
        opts = dict(
            language=lang_arg,
            task="transcribe",
            initial_prompt=None,
            condition_on_previous_text=False,
        )
        args = dict(batch_size=2, language=lang_arg) if engine == "whisperx" else dict(fp16=False, **opts)
        res_obj = model.transcribe(samples, **args)
        detected_language = res_obj.get("language") if isinstance(res_obj, dict) else None
        items = res_obj["segments"]
        for s in items:
            text = (s.get("text", "") or "").strip()
            if not text:
                continue
            start_s = clamp_sec(s["start"], duration)
            end_s = clamp_sec(s["end"], duration)
            if end_s <= start_s:
                continue
            segments_out.append(dict(start=start_s, end=end_s, text=text))

    return dict(
        segments=segments_out,
        detectedLanguage=detected_language,
        languageProbability=language_probability,
    )


if __name__ == "__main__":
    argv = sys.argv[1:]
    if len(argv) < 4:
        print("ASR_ERROR=" + json.dumps({"kind": "ValueError", "message": "invalid arguments"}, ensure_ascii=False))
        sys.exit(1)
    engine, name, language, action = argv[0], argv[1], argv[2], argv[3]
    rest = argv[4:]
    word_timestamps = False
    if rest and rest[0] in ("0", "1"):
        word_timestamps = rest[0] == "1"
        rest = rest[1:]
    if action != "download":
        sys.addaudithook(offline)
    try:
        with contextlib.redirect_stdout(sys.stderr):
            model = load(engine, name, language, action == "download")
            if action == "run":
                payload = transcribe(model, engine, language, rest[0], word_timestamps=word_timestamps)
            else:
                payload = dict(segments=[], detectedLanguage=None, languageProbability=None)
    except (ImportError, PermissionError, OSError, RuntimeError) as exc:
        print(
            "ASR_ERROR="
            + json.dumps(
                {"kind": type(exc).__name__, "message": str(exc)[:300]},
                ensure_ascii=False,
            )
        )
        sys.exit(1)
    print("ASR_RESULT=" + json.dumps(payload, ensure_ascii=False, allow_nan=False))
