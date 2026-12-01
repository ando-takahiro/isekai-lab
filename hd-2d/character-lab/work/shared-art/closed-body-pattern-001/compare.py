#!/usr/bin/env python3
"""Package a reproducible bare-vs-patterned LGM GS comparison.

This deliberately compares two separately inferred GSs.  Pixel deltas therefore
describe visible projected differences, not a claim that either model has the
same underlying 3D topology.  It never invokes LGM or a browser.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import shutil
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[5]
DEFAULT_BARE = ROOT / ".local/artifacts/closed-body-001"
DEFAULT_PATTERN = ROOT / ".local/artifacts/closed-body-pattern-001"
VIEWS = ("front", "right", "back", "left", "low-oblique", "left-underarm", "right-underarm", "low-rear")
INPUT_VIEWS = ("front", "right", "back", "left")
SIDE_VIEWS = ("right", "left")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_rgb(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.asarray(image.convert("RGB"))


def load_alpha(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.asarray(image.convert("L")) >= 128


def input_mask(rgb: np.ndarray) -> np.ndarray:
    """Extract a foreground silhouette without assuming a white backdrop."""
    h, w = rgb.shape[:2]
    corners = np.concatenate((rgb[:8, :8], rgb[:8, -8:], rgb[-8:, :8], rgb[-8:, -8:])).astype(float)
    background = np.median(corners.reshape(-1, 3), axis=0)
    distance = np.linalg.norm(rgb.astype(float) - background, axis=-1)
    # A conservative cutoff intentionally includes dark cap/sock edges.
    return distance > 18.0


def bbox(mask: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(mask)
    if not len(xs):
        raise ValueError("foreground mask is empty")
    return int(xs.min()), int(ys.min()), int(xs.max() + 1), int(ys.max() + 1)


def region_masks(mask: np.ndarray) -> dict[str, np.ndarray]:
    x0, y0, x1, y1 = bbox(mask)
    height = max(1, y1 - y0)
    rows = np.indices(mask.shape)[0]
    return {
        "all": np.ones_like(mask, dtype=bool),
        "head": rows < y0 + round(height * .31),
        "torso": (rows >= y0 + round(height * .31)) & (rows < y0 + round(height * .66)),
        "feet": rows >= y0 + round(height * .73),
    }


def stats(reference: np.ndarray, candidate: np.ndarray, regions: dict[str, np.ndarray]) -> dict:
    out = {}
    for name, roi in regions.items():
        a, b = reference & roi, candidate & roi
        union = int(np.count_nonzero(a | b))
        shared = int(np.count_nonzero(a & b))
        out[name] = {
            "iou": None if not union else shared / union,
            "referencePixels": int(a.sum()),
            "candidatePixels": int(b.sum()),
            "candidateExtraPixels": int(np.count_nonzero(b & ~a)),
            "candidateMissingPixels": int(np.count_nonzero(a & ~b)),
        }
    return out


def alpha_regions(bare: np.ndarray, patterned: np.ndarray) -> dict[str, np.ndarray]:
    return region_masks(bare | patterned)


def appearance(reference_rgb: np.ndarray, candidate_rgb: np.ndarray, common: np.ndarray,
               regions: dict[str, np.ndarray]) -> dict:
    out = {}
    delta = np.abs(reference_rgb.astype(np.int16) - candidate_rgb.astype(np.int16)).mean(axis=-1)
    for name, roi in regions.items():
        pixels = delta[common & roi]
        out[name] = {"sharedForegroundPixels": int(len(pixels)),
                     "meanAbsoluteRgbDelta": None if not len(pixels) else float(pixels.mean())}
    return out


def foot_side_footprint(bare: np.ndarray, patterned: np.ndarray) -> dict:
    union = bare | patterned
    x0, y0, x1, y1 = bbox(union)
    start = y0 + round((y1 - y0) * .73)
    widths = lambda mask: [int(mask[y].sum()) for y in range(start, y1)]
    a, b = widths(bare), widths(patterned)
    return {"rows": y1 - start, "bareMeanWidth": float(np.mean(a)), "patternedMeanWidth": float(np.mean(b)),
            "patternedMinusBareMeanWidth": float(np.mean(b) - np.mean(a)),
            "bareMaxWidth": int(max(a, default=0)), "patternedMaxWidth": int(max(b, default=0))}


def crop_box(mask_a: np.ndarray, mask_b: np.ndarray, part: str) -> tuple[int, int, int, int]:
    union = mask_a | mask_b
    x0, y0, x1, y1 = bbox(union)
    h = y1 - y0
    if part == "head":
        yy0, yy1 = y0, y0 + round(h * .25)
    else:
        yy0, yy1 = y0 + round(h * .70), y1
    relevant = union.copy()
    relevant[:yy0] = False
    relevant[yy1:] = False
    if not relevant.any():
        relevant = union
    xx0, ry0, xx1, ry1 = bbox(relevant)
    margin = max(8, round(max(xx1 - xx0, ry1 - ry0) * .12))
    return max(0, xx0 - margin), max(0, ry0 - margin), min(union.shape[1], xx1 + margin), min(union.shape[0], ry1 + margin)


def labeled_contact(output: Path, bare_root: Path, pattern_root: Path) -> None:
    entries: list[tuple[str, Path, Path, tuple[int, int, int, int] | None]] = []
    for view in SIDE_VIEWS:
        entries.append((f"Input {view} (silhouette + pattern)", bare_root / "views" / f"{view}.png",
                        pattern_root / "views" / f"{view}.png", None))
    for part in ("head", "feet"):
        for view in ("right", "low-oblique"):
            bare_alpha = load_alpha(bare_root / "renders/gs" / f"{view}-alpha.png")
            pattern_alpha = load_alpha(pattern_root / "renders/gs" / f"{view}-alpha.png")
            entries.append((f"{part} / {view} (matched GS camera)",
                            bare_root / "renders/gs" / f"{view}-rgb.png",
                            pattern_root / "renders/gs" / f"{view}-rgb.png", crop_box(bare_alpha, pattern_alpha, part)))
    thumb, label_h, pad = 250, 28, 10
    page = Image.new("RGB", (pad * 3 + thumb * 2, 48 + len(entries) * (thumb + label_h + pad)), "#171a1d")
    draw = ImageDraw.Draw(page)
    draw.text((pad, 10), "Bare input / GS", fill="white")
    draw.text((pad * 2 + thumb, 10), "Patterned cap + ankle socks input / GS", fill="white")
    y = 42
    for label, left, right, box in entries:
        draw.text((pad, y), label, fill="#e7d8d2")
        y += label_h
        for index, source in enumerate((left, right)):
            image = Image.open(source).convert("RGB")
            if box is not None:
                image = image.crop(box)
            image.thumbnail((thumb, thumb), Image.Resampling.LANCZOS)
            tile = Image.new("RGB", (thumb, thumb), "#33383b")
            tile.paste(image, ((thumb - image.width) // 2, (thumb - image.height) // 2))
            page.paste(tile, (pad + index * (thumb + pad), y))
        y += thumb + pad
    page.save(output / "focus-contact.png", optimize=True)


def read_receipt(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"invalid receipt: {path}") from error


def validate(root: Path) -> dict:
    ply = root / "body-lgm.ply"
    receipt_path = root / "renders/gs/receipt.json"
    needed = [ply, receipt_path, *(root / "views" / f"{v}.png" for v in INPUT_VIEWS),
              *(root / "renders/gs" / f"{v}-{k}.png" for v in VIEWS for k in ("rgb", "alpha"))]
    missing = [str(path) for path in needed if not path.is_file()]
    if missing:
        raise ValueError("missing comparison input:\n" + "\n".join(missing))
    receipt = read_receipt(receipt_path)
    digest = sha256(ply)
    if receipt.get("sourceSha256") != digest:
        raise ValueError(f"PLY hash does not match capture receipt: {ply}")
    if receipt.get("imageSize") != 416:
        raise ValueError(f"expected 416px capture receipt: {receipt_path}")
    return {"root": str(root), "ply": str(ply), "plySha256": digest, "captureReceipt": str(receipt_path),
            "captureReceiptSha256": sha256(receipt_path), "receipt": receipt,
            "viewSha256": {view: sha256(root / "views" / f"{view}.png") for view in INPUT_VIEWS}}


def load_builder():
    source = ROOT / "hd-2d/character-lab/tools/material-nn-shader/paint_viewer/build_paint_viewer.py"
    spec = importlib.util.spec_from_file_location("closed_body_pattern_viewer", source)
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load shared paint viewer builder")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def repo_path(path: Path) -> str:
    try:
        return str(path.relative_to(ROOT))
    except ValueError as error:
        raise ValueError(f"viewer source must be inside repository: {path}") from error


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bare-root", type=Path, default=DEFAULT_BARE)
    parser.add_argument("--pattern-root", type=Path, default=DEFAULT_PATTERN)
    parser.add_argument("--output", type=Path, required=True, help="new empty versioned directory")
    args = parser.parse_args()
    bare, patterned, output = args.bare_root.resolve(), args.pattern_root.resolve(), args.output.resolve()
    if output.exists() and any(output.iterdir()):
        parser.error("--output must not already contain artifacts; use a new versioned directory")
    bare_info, patterned_info = validate(bare), validate(patterned)
    cameras_match = bare_info["receipt"].get("cameras") == patterned_info["receipt"].get("cameras")
    if not cameras_match:
        raise ValueError("GS capture cameras differ; comparable alpha metrics require matched cameras")
    output.mkdir(parents=True, exist_ok=True)
    input_metrics, render_alpha, render_appearance = {}, {}, {}
    for view in INPUT_VIEWS:
        a, b = input_mask(load_rgb(bare / "views" / f"{view}.png")), input_mask(load_rgb(patterned / "views" / f"{view}.png"))
        input_metrics[view] = stats(a, b, region_masks(a | b))
    for view in VIEWS:
        a, b = load_alpha(bare / "renders/gs" / f"{view}-alpha.png"), load_alpha(patterned / "renders/gs" / f"{view}-alpha.png")
        regions = alpha_regions(a, b)
        render_alpha[view] = stats(a, b, regions)
        render_alpha[view]["sideFootprint"] = foot_side_footprint(a, b) if view in SIDE_VIEWS else None
        render_appearance[view] = appearance(load_rgb(bare / "renders/gs" / f"{view}-rgb.png"),
                                              load_rgb(patterned / "renders/gs" / f"{view}-rgb.png"), a & b, regions)
    labeled_contact(output, bare, patterned)
    catalog = {
        "default": "patterned-gs",
        "datasets": [
            {"id": "bare-gs", "kind": "gs", "name": "坊主・裸足の3DGS",
             "source": repo_path(Path(bare_info["ply"])), "expectedSha256": bare_info["plySha256"],
             "note": "Original bare T-pose LGM output. Raw GS inspection."},
            {"id": "patterned-gs", "kind": "gs", "name": "帽子・靴下の3DGS",
             "source": repo_path(Path(patterned_info["ply"])), "expectedSha256": patterned_info["plySha256"],
             "note": "Separately inferred patterned-input LGM output. Raw GS inspection."},
        ],
        "viewConfig": {"initialHalf": "all", "initialMode": "raw",
                       "initialCamera": {"yaw": 330, "pitch": -27, "radius": 1.65, "target": [0, 0, 0]}},
        "focusViews": [
            {"label": "頭：正面", "yaw": 0, "pitch": 0, "radius": .55, "target": [0, .47, 0]},
            {"label": "頭：右横 +89.9°", "yaw": 89.9, "pitch": 0, "radius": .55, "target": [0, .47, 0]},
            {"label": "頭：左横 -89.9°", "yaw": -89.9, "pitch": 0, "radius": .55, "target": [0, .47, 0]},
            {"label": "頭を斜めから", "yaw": 330, "pitch": -16, "radius": .62, "target": [0, .47, 0]},
            {"label": "足：正面", "yaw": 0, "pitch": 0, "radius": .62, "target": [0, -.46, 0]},
            {"label": "足：右横 +89.9°", "yaw": 89.9, "pitch": 0, "radius": .65, "target": [0, -.46, 0]},
            {"label": "足：左横 -89.9°", "yaw": -89.9, "pitch": 0, "radius": .65, "target": [0, -.46, 0]},
            {"label": "足を斜めから", "yaw": 330, "pitch": -22, "radius": .72, "target": [0, -.46, 0]},
        ],
    }
    catalog_path = output / "viewer-catalog.json"
    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n")
    os.chdir(ROOT)  # catalog source paths and shared builder are project-local.
    viewer_receipt = load_builder().build_catalog(catalog_path, output / "viewer")
    receipt = {
        "schema": "isekai.closed-body-pattern-comparison", "version": 1,
        "purpose": "Bounded bare-vs-patterned input/LGM GS comparison; no geometry repair is performed.",
        "sources": {"bare": {k: v for k, v in bare_info.items() if k != "receipt"},
                    "patterned": {k: v for k, v in patterned_info.items() if k != "receipt"}},
        "captureCamerasExactMatch": cameras_match,
        "inputSilhouette": {"method": "corner-background RGB-distance mask; values compare patterned input to bare input", "byView": input_metrics},
        "renderAlphaShape": {"method": "matched 416px GS alpha threshold >=128; values compare patterned GS to bare GS", "byView": render_alpha},
        "renderAppearance": {"method": "mean RGB absolute delta only where both alpha masks have foreground; this intentionally separates colour/appearance from alpha shape", "byView": render_appearance},
        "focusContact": {"file": "focus-contact.png", "sha256": sha256(output / "focus-contact.png")},
        "viewer": {"directory": "viewer", "catalog": "viewer-catalog.json", "buildReceipt": viewer_receipt},
    }
    (output / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"output": str(output), "contact": str(output / "focus-contact.png"),
                      "viewer": str(output / "viewer/index.html"), "receipt": str(output / "receipt.json")}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
