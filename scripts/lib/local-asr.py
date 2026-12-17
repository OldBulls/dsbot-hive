"""Private worker. Only setup may download weights. Never pass media to a downloader."""
import contextlib
import json
import os
import subprocess
import sys


def offline(event, _args):
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise PermissionError("offline inference")


def load(engine, name, language, online):
    options = dict(initial_prompt=None, condition_on_previous_text=False)
    if engine == "whisperx":
        import whisperx
        return whisperx.load_model(name, "cpu", compute_type="int8", language=language,
                                   local_files_only=not online, vad_method="pyannote",
                                   asr_options=options)
    if engine == "faster-whisper":
        from faster_whisper import WhisperModel
        return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=4,
                            local_files_only=not online)
    import whisper
    return whisper.load_model(name, device="cpu", download_root=os.environ["ASR_PT_CACHE"])


def transcribe(model, engine, language, source):
    import numpy as np
    # Limit decoded audio, refuse network protocols and reject (never truncate) long inputs.
    audio = subprocess.run([os.environ["ASR_FFMPEG"], "-nostdin", "-v", "error",
                            "-protocol_whitelist", "file", "-i", source, "-map", "0:a:0",
                            "-t", "1801", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                           stdout=subprocess.PIPE, check=True, timeout=180).stdout
    if not audio or len(audio) > 1800 * 32000:
        raise ValueError("duration")
    samples = np.frombuffer(audio, np.int16).astype(np.float32) / 32768
    opts = dict(language=language, initial_prompt=None, condition_on_previous_text=False)
    if engine == "faster-whisper":
        items, _ = model.transcribe(samples, **opts)
        rows = ((s.start, s.end, s.text) for s in items)
    else:
        args = dict(batch_size=2, language=language) if engine == "whisperx" else dict(fp16=False, **opts)
        items = model.transcribe(samples, **args)["segments"]
        rows = ((s["start"], s["end"], s["text"]) for s in items)
    # Speech detection can pad a final window beyond the actual decoded audio.
    duration = len(samples) / 16000
    return [dict(start=round(float(a), 3), end=round(min(duration, float(b)), 3), text=t.strip())
            for a, b, t in rows if t.strip()]


if __name__ == "__main__":
    engine, name, language, action, *files = sys.argv[1:]
    if action != "download":
        sys.addaudithook(offline)
    with contextlib.redirect_stdout(sys.stderr):
        model = load(engine, name, language, action == "download")
        result = transcribe(model, engine, language, files[0]) if action == "run" else []
    print("ASR_RESULT=" + json.dumps(result, ensure_ascii=False, allow_nan=False))
