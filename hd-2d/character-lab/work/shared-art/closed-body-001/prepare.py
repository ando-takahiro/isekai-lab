#!/usr/bin/env python3
"""Extract, align, and freeze the four generated LGM inputs."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import label

NAMES = ("front", "right", "back", "left")
SIZE = 512
HEIGHT = 436


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def foreground(image: Image.Image) -> np.ndarray:
    regions, count = label(np.asarray(image).min(axis=2) < 224)
    if not count:
        raise ValueError("No subject in image")
    sizes = np.bincount(regions.ravel())
    sizes[0] = 0
    return regions == sizes.argmax()


def bounds(mask: np.ndarray) -> tuple[int, int, int, int]:
    y, x = np.where(mask)
    return int(x.min()), int(y.min()), int(x.max()+1), int(y.max()+1)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sheet", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with Image.open(args.sheet) as source:
        sheet = source.convert("RGB")
    if sheet.width != sheet.height or sheet.width % 2:
        raise ValueError("Expected a square sheet with four equally sized quadrants")
    half = sheet.width // 2
    args.output.mkdir(parents=True, exist_ok=False)
    preview = Image.new("RGB", (SIZE * 2, SIZE * 2), "white")
    receipt = {"sourceSha256": digest(args.sheet),
               "cameraOrder": [0, 90, 180, 270], "canonicalSubjectHeightPx": HEIGHT, "views": {}}
    for index, name in enumerate(NAMES):
        offset_x, offset_y = (index % 2) * half, (index // 2) * half
        cell = sheet.crop((offset_x, offset_y, offset_x + half, offset_y + half))
        x0, y0, x1, y1 = bounds(foreground(cell))
        if min(x0, y0, half - x1, half - y1) < 4:
            raise ValueError(f"Subject reaches the edge in {name}")
        scale = HEIGHT / (y1 - y0)
        size = round(half * scale)
        scaled = cell.resize((size, size), Image.Resampling.LANCZOS)
        dx = round(SIZE / 2 - (x0 + x1) * scale / 2)
        dy = round(SIZE / 2 - (y0 + y1) * scale / 2)
        frame = Image.new("RGB", (SIZE, SIZE), "white")
        frame.paste(scaled, (dx, dy))
        norm_bbox = bounds(foreground(frame))
        if min(norm_bbox[0], norm_bbox[1], SIZE - norm_bbox[2], SIZE - norm_bbox[3]) < 12:
            raise ValueError(f"Canonical frame would clip {name}")
        path = args.output / f"{name}.png"
        frame.save(path)
        preview.paste(frame, ((index % 2) * SIZE, (index // 2) * SIZE))
        receipt["views"][name] = {"sourceCellBounds": (x0, y0, x1, y1), "scale": scale,
                                   "offset": (dx, dy), "preparedSubjectBounds": norm_bbox,
                                   "sha256": digest(path)}
    preview.save(args.output / "four-views.png")
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
