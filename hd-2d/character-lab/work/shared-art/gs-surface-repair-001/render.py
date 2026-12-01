#!/usr/bin/env python3
"""Render each candidate with the pinned renderer and identical camera poses."""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path
from time import perf_counter

import numpy as np
import torch
from PIL import Image, ImageDraw

LAB = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(LAB / "tools/material-nn-shader/anatomy_gs_repair"))
from capture_focus import FOCUS, camera, native, save

MODELS = ("input", "scale", "poisson", "bezier", "bspline")
BACKGROUND = 0.18
SIZE = 512
CAPE_ROWS = 33511
CAPE_SHA = "4e4fd21c55aa5db69b72f1091f34eb3258ee9bcd0318c63087c4cca39fab3495"
AVATAR_EXTRA = (
    ("overview", 32., 7., 1.76, (0., 0., 0.)),
    ("hair", 325., 24., .66, (0., .40, 0.)),
    ("gap", 150., -20., .95, (0., .03, 0.)),
)
SLEEVE_EXTRA = (
    ("left-sleeve", 306., -36., .53, (-.158, .144, -.012)),
    ("right-sleeve", 54., -36., .53, (.158, .144, -.012)),
)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def renderer_revision() -> str:
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=native.SOURCE, text=True).strip()
    status = subprocess.check_output(["git", "status", "--porcelain"], cwd=native.SOURCE, text=True).strip()
    if head != native.SOURCE_REV or status:
        raise RuntimeError(f"Pinned renderer check failed at {head}")
    return head


def capture(ply: Path, destination: Path, views: list, device: torch.device,
            backend: str, cape_rows: np.ndarray | None) -> list[dict]:
    splats = native.load(ply, device)
    x = splats["means"][:, 0]
    masks = {"full": torch.ones_like(x, dtype=torch.bool), "left": x <= 0, "right": x >= 0}
    no_cape = torch.ones_like(x, dtype=torch.bool)
    if cape_rows is not None:
        no_cape[:len(cape_rows)] = torch.from_numpy(~cape_rows).to(device)
    destination.mkdir()
    captures = []
    with torch.inference_mode():
        for label, yaw, pitch, radius, target, subset, cape in views:
            K, view = camera(yaw, pitch, radius, target, SIZE)
            mask = masks[subset] if cape else masks[subset] & no_cape
            args = [splats[key][mask] for key in ("means", "quats", "scales", "opacities")]
            start = perf_counter()
            rgb, alpha, _ = native.render(
                *args, None, K, view, SIZE, SIZE, colors=splats["colors"][mask],
                background=(BACKGROUND,) * 3, backend=backend,
            )
            if device.type == "mps":
                torch.mps.synchronize()
            elapsed = perf_counter() - start
            if not torch.isfinite(rgb).all() or not torch.isfinite(alpha).all():
                raise RuntimeError(f"Invalid framebuffer for {ply.name}/{label}")
            save(destination / f"{label}-rgb.png", rgb)
            save(destination / f"{label}-alpha.png", alpha)
            save(destination / f"{label}-shape.png", BACKGROUND + (.79 - BACKGROUND) * alpha)
            captures.append({
                "label": label, "subset": subset, "cape": cape, "camera": {"yaw": yaw, "pitch": pitch,
                    "radius": radius, "target": target, "K": K.tolist(), "view": view.tolist()},
                "seconds": elapsed, "particles": int(mask.sum().item()),
                "maximumAlpha": float(alpha.max().item()),
            })
    return captures


def image(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path), dtype=np.float32) / 255


def fraction(mask: np.ndarray, condition: np.ndarray) -> float | None:
    return float(condition[mask].mean()) if mask.any() else None


def projected_class_mask(xyz: np.ndarray, camera_spec: dict, size: int) -> np.ndarray:
    view = np.asarray(camera_spec["view"])
    points = xyz @ view[:3, :3].T + view[:3, 3]
    pixels = (points @ np.asarray(camera_spec["K"]).T)[:, :2] / points[:, 2, None]
    mask = Image.new("1", (size, size))
    draw = ImageDraw.Draw(mask)
    for x, y in pixels[points[:, 2] > 0]:
        draw.ellipse((x - 3, y - 3, x + 3, y + 3), fill=1)
    return np.asarray(mask)


def synthetic_metrics(directory: Path, models: Path, captures: list[dict], methods: list[str]) -> dict:
    """Screen-space comparison with complete GS rendered at precisely the same poses."""
    result = {}
    with np.load(models / "samples.npz", allow_pickle=False) as samples:
        xyz, classes = samples["xyz"], samples["class_id"]
    for capture in captures:
        label = capture["label"]
        truth_dir = directory / "truth"
        target_alpha = image(truth_dir / f"{label}-alpha.png")
        target_rgb = image(truth_dir / f"{label}-rgb.png")
        input_alpha = image(directory / "input" / f"{label}-alpha.png")
        foreground = target_alpha >= .75
        missing = foreground & (input_alpha < .35)
        supported = foreground & (input_alpha >= .75)
        background = target_alpha <= .05
        opening = projected_class_mask(xyz[classes == 2], capture["camera"], SIZE) & (target_alpha <= .15)
        ridge = projected_class_mask(xyz[classes == 3], capture["camera"], SIZE) & foreground
        result[label] = {"pixelCounts": {"missing": int(missing.sum()),
                                          "supported": int(supported.sum()),
                                          "background": int(background.sum()),
                                          "opening": int(opening.sum()), "ridge": int(ridge.sum())}, "methods": {}}
        for method in methods:
            alpha = image(directory / method / f"{label}-alpha.png")
            rgb = image(directory / method / f"{label}-rgb.png")
            result[label]["methods"][method] = {
                "missingCoveredAtAlphaHalf": fraction(missing, alpha >= .5),
                "missingRgbMae": float(np.abs(rgb - target_rgb)[missing].mean()) if missing.any() else None,
                "supportedRgbMae": float(np.abs(rgb - target_rgb)[supported].mean()) if supported.any() else None,
                "backgroundFalseCoverAtAlphaHalf": fraction(background, alpha >= .5),
                "backgroundAlphaMass": float(alpha[background].sum()),
                "openingFalseCoverAtAlphaHalf": fraction(opening, alpha >= .5),
                "ridgeCoveredAtAlphaHalf": fraction(ridge, alpha >= .5),
                "ridgeRgbMae": float(np.abs(rgb - target_rgb)[ridge].mean()) if ridge.any() else None,
                "alphaMae": float(np.abs(alpha - target_alpha).mean()),
            }
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("synthetic", "avatar"))
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--methods", nargs="+", choices=MODELS)
    parser.add_argument("--radius", type=float, default=3.1)
    parser.add_argument("--backend", choices=("metal", "torch_ref"), default="metal")
    parser.add_argument("--cape-mask", type=Path)
    args = parser.parse_args()
    methods = list(dict.fromkeys(args.methods or MODELS))
    if args.kind == "synthetic" and "input" not in methods:
        parser.error("Synthetic evaluation needs input")
    cape_rows = None
    if args.cape_mask is not None:
        if args.kind != "avatar" or digest(args.cape_mask) != CAPE_SHA:
            parser.error("Cape mask must match the frozen avatar source order")
        cape_rows = np.load(args.cape_mask, allow_pickle=False)
        if cape_rows.dtype != bool or cape_rows.shape != (CAPE_ROWS,):
            parser.error("Unexpected cape mask shape or dtype")
    for method in methods + (["truth"] if args.kind == "synthetic" else []):
        if not (args.models / f"{method}.ply").is_file():
            parser.error(f"Missing PLY for {method}")
    device = torch.device("mps" if args.backend == "metal" else "cpu")
    if device.type == "mps" and not torch.backends.mps.is_available():
        raise RuntimeError("Pinned Metal renderer requires an available MPS device")
    revision = renderer_revision()
    if args.kind == "synthetic":
        views = [(label, yaw, pitch, args.radius, (0., 0., 0.), "full", True)
                 for label, yaw, pitch in (("front", 0., 0.), ("oblique", 32., 24.),
                                            ("low-side", 44., -26.))]
    else:
        views = [(*spec, "full", True) for spec in (*FOCUS, *AVATAR_EXTRA)]
        views += [(f"half-{label}", yaw, pitch, radius, target, subset, True)
                  for (label, yaw, pitch, radius, target), subset in zip(FOCUS[:2], ("left", "right"))]
        if cape_rows is not None:
            views += [(f"no-cape-{label}", yaw, pitch, radius, target, "full", False)
                      for label, yaw, pitch, radius, target in (*FOCUS[:3], *SLEEVE_EXTRA)]
    args.output.mkdir(parents=True, exist_ok=False)
    receipt = {"renderer": {"revision": revision, "backend": args.backend},
               "imageSize": SIZE, "background": BACKGROUND, "candidates": {}}
    for method in methods + (["truth"] if args.kind == "synthetic" else []):
        ply = args.models / f"{method}.ply"
        captures = capture(ply, args.output / method, views, device, args.backend, cape_rows)
        receipt["candidates"][method] = {"plySha256": digest(ply), "captures": captures}
        print(f"Rendered {method} ({len(captures)} views)", flush=True)
    if args.kind == "synthetic":
        receipt["imageMetrics"] = synthetic_metrics(
            args.output, args.models, receipt["candidates"]["input"]["captures"], methods)
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
