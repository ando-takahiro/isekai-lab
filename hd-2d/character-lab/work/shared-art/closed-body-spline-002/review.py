#!/usr/bin/env python3
"""Compare the frozen input, the original light fit, and selected spline checkpoints."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "closed-body-spline-001"))
import deform
import preview

ROOT = preview.ROOT
VIEWS = (*preview.VIEWS,
         ("head-from-above", 35, 43, .50, (0., .477, .012)),
         ("feet-low", 326, -17, .67, (0., -.473, .015)))
LABELS = (*preview.LABELS, "Head, high oblique", "Feet, low oblique")
VIEW_BUTTONS = ("全身", "頭を斜めから", "頭を横から", "頭を斜め後ろから",
                "足を斜めから", "足を横から", "頭を上から", "足を低い角度から")
LIGHT = ROOT / ".local/artifacts/closed-body-spline-001/models-v2/deformed.npz"


def make_contact(output: Path, mode: str, datasets: list[tuple]) -> None:
    side, step = 244, 276
    page = Image.new("RGB", (8 + len(datasets) * (side + 8), 32 + step * len(VIEWS)), "#171a1d")
    draw = ImageDraw.Draw(page)
    for col, (_, _, _, short) in enumerate(datasets):
        draw.text((8 + col * (side + 8), 10), short, fill="white")
    for row, ((name, *_), label) in enumerate(zip(VIEWS, LABELS)):
        y = 32 + row * step
        draw.text((8, y), label, fill="white")
        for col, (tag, *_) in enumerate(datasets):
            with Image.open(output / tag / f"{name}-{mode}.png") as frame:
                page.paste(frame.convert("RGB").resize((side, side), Image.Resampling.LANCZOS),
                           (8 + col * (side + 8), y + 20))
    page.save(output / f"comparison-{mode}.png", optimize=True)


def contour_review(output: Path, datasets: list[tuple]) -> dict:
    """Measure tight projected head/feet bands and show the target beside each fit."""
    with np.load(preview.BASELINE, allow_pickle=False) as base:
        initial, faces = base["vertices"], base["faces"]
    data = {}
    for tag, source, _, short in datasets:
        with np.load(source, allow_pickle=False) as model:
            if not np.array_equal(model["faces"], faces):
                raise ValueError(f"Connectivity differs for {tag}")
            data[tag] = (np.array(model["vertices"]), short)
    labels = ("Right: crown / face", "Right: soles / ankles",
              "Left (withheld): crown / face", "Left (withheld): soles / ankles")
    side, step = 210, 180
    page = Image.new("RGB", (8 + (len(datasets) + 1) * (side + 8), 46 + step * 4), "#171a1d")
    draw = ImageDraw.Draw(page)
    for col, title in enumerate(("Target", *(d[-1] for d in datasets))):
        draw.text((8 + col * (side + 8), 8), title, fill="white")
    draw.text((8, 26), "Green: overlap. Red: excess. Blue: missing.", fill="#e5e5e5")
    result = {}
    for vi, view in enumerate(("right", "left")):
        path = deform.DEFAULT_VIEWS / f"{view}.png"
        ref, box = deform.foreground(path)
        reg = deform.registration(initial, ref, box, 2, view == "right")
        renders = {tag: deform.render_mask(vertices, faces, ref.shape, reg)
                   for tag, (vertices, _) in data.items()}
        height = box[3] - box[1]
        result[view] = {}
        top = np.indices(ref.shape)[0]
        with Image.open(path) as image:
            image_rgb = image.convert("RGB")
        for ri, (name, mask) in enumerate((
            ("head", top <= box[1] + .125 * height),
            ("feet", top >= box[3] - .13 * height),
        )):
            y = 46 + (vi * 2 + ri) * step
            draw.text((8, y), labels[vi * 2 + ri], fill="white")
            occupied = ref.copy()
            for rendered in renders.values():
                occupied |= rendered
            ys, xs = np.where(occupied & mask)
            crop = (int(xs.min()) - 6, int(ys.min()) - 6, int(xs.max()) + 7, int(ys.max()) + 7)
            panels = [image_rgb]
            scores = result[view][name] = {}
            for tag, rendered in renders.items():
                scores[tag] = {
                    "iou": deform.iou(rendered, ref, mask),
                    "excessPixels": int((rendered & ~ref & mask).sum()),
                    "missingPixels": int((ref & ~rendered & mask).sum()),
                }
                palette = np.full((*ref.shape, 3), 38, dtype=np.uint8)
                palette[ref & rendered] = (134, 205, 154)
                palette[rendered & ~ref] = (239, 117, 105)
                palette[ref & ~rendered] = (112, 176, 247)
                panels.append(Image.fromarray(palette))
            for col, panel in enumerate(panels):
                tile = ImageOps.contain(panel.crop(crop), (side, step - 34), Image.Resampling.LANCZOS)
                x = 8 + col * (side + 8) + (side - tile.width) // 2
                page.paste(tile, (x, y + 22))
    page.save(output / "contour-comparison.png", optimize=True)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variant", action="append", nargs=4, required=True,
                        metavar=("ID", "NPZ", "VIEWER_LABEL", "IMAGE_LABEL"))
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    datasets = [("base", preview.BASELINE, "B-spline変形前", "Before"),
                ("light", LIGHT, "前回の弱い変形", "Previous light")]
    datasets += [(key, Path(path).resolve(), label, short) for key, path, label, short in args.variant]
    if preview.digest(preview.BASELINE) != preview.BASE_SHA:
        raise ValueError("Frozen baseline changed")
    if len({key for key, *_ in datasets}) != len(datasets):
        raise ValueError("Duplicate dataset IDs")
    output.mkdir(parents=True, exist_ok=False)
    result = {"frameSize": preview.capture.SIZE, "data": {}}
    preview.capture.VIEWS = VIEWS
    catalog_cases = []
    for key, model, label, short in datasets:
        folder = output / key
        folder.mkdir()
        images = preview.capture.capture_mesh(model, folder)
        packed = output / f"{key}-viewer.npz"
        pack = preview.prepare_mesh(model, packed)
        result["data"][key] = {"render": images, "meshPack": pack}
        catalog_cases.append({"id": key, "kind": "mesh", "name": label,
                              "source": os.path.relpath(packed, ROOT), "expectedSha256": preview.digest(packed)})
    for mode in ("rgb", "shape"):
        make_contact(output, mode, datasets)
    result["orthographicContour"] = contour_review(output, datasets)
    result["cameras"] = [{"label": label, "yaw": yaw, "pitch": pitch, "radius": radius, "target": target}
                         for (_, yaw, pitch, radius, target), label in zip(VIEWS, VIEW_BUTTONS)]
    catalog = output / "catalog.json"
    catalog.write_text(json.dumps({
        "default": "base", "datasets": catalog_cases, "focusViews": result["cameras"],
        "viewConfig": {"initialHalf": "all", "initialMode": "shape",
                       "initialCamera": {key: value for key, value in result["cameras"][2].items() if key != "label"}},
    }, ensure_ascii=False, indent=2) + "\n")
    os.chdir(ROOT)
    preview.build_catalog(catalog, output / "viewer")
    (output / "receipt.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(output / "viewer/index.html")


if __name__ == "__main__":
    main()
