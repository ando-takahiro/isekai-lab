#!/usr/bin/env python3
"""Fit a single closed occupancy surface inside relaxed multiview silhouettes."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter, map_coordinates

from capture import SIZE
from reconstruct import connect, make_mesh, raster, read_ply, save, sha256, topology

GS_ANCHORS = ("front", "right", "back", "left", "low-oblique", "low-rear")
SOURCE_ANCHORS = ("front", "back")
LEVEL = .10
RESOLUTION = 128
FIELD_MARGIN_VOXELS = .80
GS_MARGIN_PX = 4.5
SOURCE_MARGIN_PX = 5.5
BLUR_VOXELS = .85


def silhouette_distance(foreground: np.ndarray) -> np.ndarray:
    inside = binary_fill_holes(foreground)
    return distance_transform_edt(inside) - distance_transform_edt(~inside)


def clip_to_view(field: np.ndarray, grid: np.ndarray, distance: np.ndarray, pose: dict,
                 margin: float, spacing: float) -> np.ndarray:
    view, k = np.asarray(pose["view"]), np.asarray(pose["intrinsics"])
    points = grid @ view[:3, :3].T + view[:3, 3]
    image = points @ k.T
    xy = image[:, :2] / np.maximum(image[:, 2:], 1e-6)
    values = map_coordinates(distance, [xy[:, 1] - .5, xy[:, 0] - .5],
                             order=1, mode="constant", cval=-SIZE)
    view_distance_voxels = (values + margin) * points[:, 2] / (k[0, 0] * spacing)
    return np.minimum(field, view_distance_voxels.reshape(field.shape))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ply", type=Path, required=True)
    parser.add_argument("--views", type=Path, required=True)
    parser.add_argument("--gs", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists():
        raise FileExistsError(args.output)
    started = perf_counter()
    rows = read_ply(args.ply)
    gan, origin, spacing, centers, colors = raster(rows, RESOLUTION, .08, .035)
    raw = gan >= LEVEL
    closed, closure = connect(raw, 2, 5)
    # Start from a connected solid. The signed distance is positive inside.
    inside = binary_fill_holes(closed)
    field = distance_transform_edt(inside) - distance_transform_edt(~inside)
    axes = [np.arange(count) * spacing + pos for count, pos in zip(field.shape, origin)]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), axis=-1).reshape(-1, 3)
    gs_receipt = json.loads((args.gs / "receipt.json").read_text())
    if gs_receipt["sourceSha256"] != sha256(args.ply):
        raise ValueError("GS captures do not match source PLY")
    cameras = {pose["name"]: pose for pose in gs_receipt["cameras"]}
    input_hashes = {}
    for name in GS_ANCHORS:
        path = args.gs / f"{name}-alpha.png"
        with Image.open(path) as image:
            mask = np.asarray(image.convert("L")) >= 122
        field = clip_to_view(field, grid, silhouette_distance(mask), cameras[name],
                             GS_MARGIN_PX, spacing)
        input_hashes[f"gs:{name}"] = sha256(path)
    for name in SOURCE_ANCHORS:
        path = args.views / f"{name}.png"
        with Image.open(path) as image:
            mask = np.asarray(image.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)).min(axis=-1) < 224
        field = clip_to_view(field, grid, silhouette_distance(mask), cameras[name],
                             SOURCE_MARGIN_PX, spacing)
        input_hashes[f"view:{name}"] = sha256(path)
    smooth = gaussian_filter(field, BLUR_VOXELS)
    mesh, rgb = make_mesh(smooth, origin, spacing, FIELD_MARGIN_VOXELS, centers, colors, 26000)
    result = topology(mesh, centers)
    if not result["watertight"] or result["components"] != 1 or result["nonManifoldEdges"]:
        raise RuntimeError(f"Outline fit did not produce a single closed mesh: {result}")
    args.output.mkdir(parents=True)
    receipt = {
        "method": "fitted signed-distance surface from closed GS occupancy and relaxed silhouettes",
        "source": {"sha256": sha256(args.ply), "rows": len(rows)},
        "inputs": input_hashes,
        "parameters": {"resolution": RESOLUTION, "voxelSpacing": spacing, "gsMarginPx": GS_MARGIN_PX,
                       "sourceMarginPx": SOURCE_MARGIN_PX, "fieldBlurVoxels": BLUR_VOXELS,
                       "surfaceLevelVoxels": FIELD_MARGIN_VOXELS, "fieldClosure": closure},
        "output": save(args.output / "outline", mesh, rgb),
        "metrics": result, "seconds": perf_counter() - started,
        "qualification": "Original front/back views have approximate camera alignment; the side priors are GS alpha.",
    }
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt, indent=2))


if __name__ == "__main__":
    main()
