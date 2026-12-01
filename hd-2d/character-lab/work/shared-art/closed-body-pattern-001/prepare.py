#!/usr/bin/env python3
"""Apply the original LGM input crops and transforms to the edited sheet."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image

NAMES = ("front", "right", "back", "left")
SIZE = 512


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sheet", type=Path)
    parser.add_argument("original", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    original = json.loads((args.original / "views/receipt.json").read_text())
    original_image = args.original / "generated-sheet.png"
    if original["sourceSha256"] != digest(original_image):
        raise ValueError("Original crop receipt does not match the reference sheet")
    with Image.open(original_image) as input_image, Image.open(args.sheet) as edited:
        if edited.size != input_image.size or edited.width != edited.height or edited.width % 2:
            raise ValueError("Edited sheet must match the original 2×2 sheet dimensions")
        sheet = edited.convert("RGB")
    args.output.mkdir(parents=True, exist_ok=False)
    half = sheet.width // 2
    contact = Image.new("RGB", (SIZE * 2, SIZE * 2), "white")
    receipt = {"sourceSha256": digest(args.sheet), "originalSourceSha256": digest(original_image),
               "policy": "Reuse the original crop, scale and offset exactly.", "views": {}}
    for index, name in enumerate(NAMES):
        x, y = index % 2, index // 2
        cell = sheet.crop((x * half, y * half, (x + 1) * half, (y + 1) * half))
        geometry = original["views"][name]
        scaled_size = round(half * geometry["scale"])
        scaled = cell.resize((scaled_size, scaled_size), Image.Resampling.LANCZOS)
        frame = Image.new("RGB", (SIZE, SIZE), "white")
        frame.paste(scaled, tuple(geometry["offset"]))
        path = args.output / f"{name}.png"
        frame.save(path)
        contact.paste(frame, (x * SIZE, y * SIZE))
        receipt["views"][name] = {"scale": geometry["scale"], "offset": geometry["offset"],
                                   "sha256": digest(path)}
    contact.save(args.output / "four-views.png")
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
