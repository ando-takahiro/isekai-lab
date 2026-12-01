#!/usr/bin/env python3
"""Create same-camera contact sheets and measure fixed image regions."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

METHODS = ("input", "scale", "poisson", "bezier", "bspline")
LABELS = {"input": "Original", "scale": "Scale x1.35", "poisson": "Poisson",
          "bezier": "Bezier", "bspline": "B-spline", "truth": "Complete reference"}
AVATAR_REGIONS = {
    "leftUnderarm": ("half-left-underarm", (205, 290, 310, 354)),
    "rightUnderarm": ("half-right-underarm", (198, 284, 306, 346)),
    "neck": ("no-cape-neck", (299, 246, 353, 288)),
    "hair": ("hair", (0, 65, 512, 275)),
    "capeHem": ("gap", (0, 369, 512, 512)),
}


def open_image(root: Path, method: str, label: str, mode: str) -> Image.Image:
    return Image.open(root / method / f"{label}-{mode}.png")


def contact(root: Path, output: Path, methods: tuple[str, ...],
            views: list[tuple[str, str, str, tuple | None]], size: int = 230) -> None:
    margin, header, row_header = 8, 34, 22
    page = Image.new("RGB", (len(methods) * (size + margin) + margin,
                             header + len(views) * (size + margin + row_header)), "#17191c")
    draw = ImageDraw.Draw(page)
    for col, method in enumerate(methods):
        draw.text((margin + col * (size + margin), 11), LABELS[method], fill="#ffffff")
    for row, (label, view, mode, box) in enumerate(views):
        y = header + row * (size + margin + row_header)
        draw.text((margin, y), label, fill="#eeeeee")
        for col, method in enumerate(methods):
            with open_image(root, method, view, mode) as source:
                frame = source.convert("RGB")
                if box is not None:
                    frame = frame.crop(box)
                frame.thumbnail((size, size), Image.Resampling.LANCZOS)
                x = margin + col * (size + margin)
                page.paste(frame, (x + (size - frame.width) // 2, y + row_header))
    page.save(output, optimize=True)


def values(root: Path, method: str, view: str, mode: str, bounds: tuple) -> np.ndarray:
    with open_image(root, method, view, mode) as frame:
        return np.asarray(frame.crop(bounds), dtype=np.float32) / 255


def avatar_metrics(root: Path) -> dict:
    result = {}
    for region, (view, bounds) in AVATAR_REGIONS.items():
        original = values(root, "input", view, "alpha", bounds)
        originally_translucent = (original >= .06) & (original < .8)
        originally_clear = original < .06
        original_rgb = values(root, "input", view, "rgb", bounds)
        result[region] = {"view": view, "box": bounds, "originalMeanAlpha": float(original.mean()),
                          "methods": {}}
        for method in METHODS[1:]:
            alpha = values(root, method, view, "alpha", bounds)
            rgb = values(root, method, view, "rgb", bounds)
            delta = alpha - original
            result[region]["methods"][method] = {
                "meanAlphaDelta": float(delta.mean()),
                "meanDeltaOnTranslucentPixels": float(delta[originally_translucent].mean())
                    if originally_translucent.any() else None,
                "newHalfOpaqueOnClearPixels": int((originally_clear & (alpha >= .5)).sum()),
                "rgbChangedAboveOneLevelPixels": int((np.abs(rgb - original_rgb).max(axis=-1) > 1.01 / 255).sum()),
            }
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("synthetic", "avatar"))
    parser.add_argument("--renders", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    if args.kind == "synthetic":
        views = [(f"{name}: {mode}", value, mode, None)
                 for name, value in (("Front", "front"), ("Oblique", "oblique"), ("Low side", "low-side"))
                 for mode in ("rgb", "shape")]
        contact(args.renders, args.output / "synthetic.png", (*METHODS, "truth"), views)
        return
    focus = [
        ("Left underarm, half body", "half-left-underarm", "shape", (156, 216, 365, 425)),
        ("Right underarm, half body", "half-right-underarm", "shape", (145, 212, 365, 432)),
        ("Neck, cape hidden", "no-cape-neck", "rgb", (206, 163, 405, 362)),
        ("Left sleeve from below, cape hidden", "no-cape-left-sleeve", "rgb", (91, 102, 421, 432)),
        ("Right sleeve from below, cape hidden", "no-cape-right-sleeve", "rgb", (91, 102, 421, 432)),
    ]
    preservation = [("Overview", "overview", "rgb", None), ("Hair", "hair", "rgb", None),
                    ("Cape and gaps", "gap", "rgb", None)]
    contact(args.renders, args.output / "avatar-focus.png", METHODS, focus, size=260)
    contact(args.renders, args.output / "avatar-preservation.png", METHODS, preservation, size=260)
    (args.output / "avatar-image-metrics.json").write_text(
        json.dumps(avatar_metrics(args.renders), indent=2) + "\n")


if __name__ == "__main__":
    main()
