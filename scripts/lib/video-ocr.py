"""Offline worker. Read local images only, never use the package's URL loader."""
import json
import os
import sys
from importlib import metadata


def recognize():
    if sys.version_info[:2] not in ((3, 11), (3, 12)) or sys.maxsize <= 2**32:
        return {"status": "python"}
    try:
        if metadata.version("rapidocr-onnxruntime") != "1.4.4":
            return {"status": "environment"}
    except metadata.PackageNotFoundError:
        return {"status": "missing"}
    os.environ["ORT_DISABLE_TELEMETRY"] = "1"
    try:
        import onnxruntime

        onnxruntime.disable_telemetry_events()
        import cv2
        import numpy as np
        from PIL import Image, ImageOps
        from rapidocr_onnxruntime import RapidOCR
    except Exception:
        return {"status": "environment"}

    engine = RapidOCR()
    if len(sys.argv) == 1:
        # Test detection and recognition, not just the import. No font files or disk writes.
        image = np.full((112, 440, 3), 255, dtype=np.uint8)
        cv2.putText(image, "12345678", (18, 82), cv2.FONT_HERSHEY_SIMPLEX, 2.5, (0, 0, 0), 4)
        lines, _ = engine(image)
        text = "".join(line[1] for line in lines or []).replace(" ", "")
        return {"status": "ready" if text == "12345678" else "sample"}

    images = []
    for index, name in enumerate(sys.argv[1:], 1):
        try:
            with Image.open(name, formats=["PNG", "JPEG", "WEBP"]) as image:
                if image.width * image.height > 25_000_000:
                    raise ValueError("dimensions")
                pixels = np.asarray(ImageOps.exif_transpose(image).convert("RGB"))
        except (OSError, ValueError, Image.DecompressionBombError):
            return {"status": "image", "index": index}
        lines, _ = engine(cv2.cvtColor(pixels, cv2.COLOR_RGB2BGR))
        images.append({"index": index, "lines": [line[1] for line in lines or []]})
    return {"status": "ready", "images": images}


if __name__ == "__main__":
    try:
        result = recognize()
    except Exception:
        result = {"status": "model"}
    print(json.dumps(result, ensure_ascii=True))
