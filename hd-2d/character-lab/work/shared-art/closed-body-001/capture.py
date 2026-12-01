#!/usr/bin/env python3
"""Render the source GS and both triangle meshes at matched camera poses."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

LAB = Path(__file__).resolve().parents[3]
SIZE = 416
FOV = 49.1
BACKGROUND = .18
# These boxes span the visible negative spaces in the front/back reference.
GAPS = {
    "screen-left-underarm": (.17, .255, .38, .40),
    "screen-right-underarm": (.62, .255, .83, .40),
    "between-legs": (.45, .56, .55, .88),
}
VIEWS = (
    ("front", 0, 0, 1.5, (0, 0, 0)),
    ("right", 90, 0, 1.5, (0, 0, 0)),
    ("back", 180, 0, 1.5, (0, 0, 0)),
    ("left", 270, 0, 1.5, (0, 0, 0)),
    ("low-oblique", 330, -27, 1.65, (0, 0, 0)),
    ("left-underarm", 315, -28, .77, (-.18, .29, 0)),
    ("right-underarm", 45, -28, .77, (.18, .29, 0)),
    ("low-rear", 154, -25, 1.65, (0, 0, 0)),
)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def camera(yaw: float, pitch: float, radius: float, target: tuple) -> tuple[np.ndarray, np.ndarray]:
    y, p = np.deg2rad([yaw, pitch])
    backward = np.array([math.sin(y) * math.cos(p), math.sin(p), math.cos(y) * math.cos(p)])
    eye = np.asarray(target) + radius * backward
    right = np.cross([0, 1, 0], backward)
    right /= np.linalg.norm(right)
    up = np.cross(backward, right)
    view = np.eye(4)
    view[:3, :3] = np.stack((right, -up, -backward))
    view[:3, 3] = -(view[:3, :3] @ eye)
    f = SIZE / (2 * math.tan(math.radians(FOV) / 2))
    k = np.array([[f, 0, SIZE / 2], [0, f, SIZE / 2], [0, 0, 1]])
    return k, view


def save(path: Path, value: np.ndarray) -> None:
    Image.fromarray(np.round(np.clip(value, 0, 1) * 255).astype(np.uint8)).save(path)


def capture_gs(source: Path, output: Path) -> dict:
    import torch
    sys.path.insert(0, str(LAB / "tools/material-nn-shader/half_body_inspect"))
    import capture_native as native

    if not torch.backends.mps.is_available():
        raise RuntimeError("The pinned GS renderer needs MPS")
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=native.SOURCE, text=True).strip()
    dirty = subprocess.check_output(["git", "status", "--porcelain"], cwd=native.SOURCE, text=True).strip()
    if revision != native.SOURCE_REV or dirty:
        raise RuntimeError("Pinned GS renderer checkout has changed")
    splats = native.load(source, torch.device("mps"))
    geometry = [splats[key] for key in ("means", "quats", "scales", "opacities")]
    with torch.inference_mode():
        for name, *pose in VIEWS:
            k, view = (torch.as_tensor(matrix, dtype=torch.float32) for matrix in camera(*pose))
            rgb, alpha, _ = native.render(*geometry, None, k, view, SIZE, SIZE,
                                          colors=splats["colors"], background=(BACKGROUND,) * 3,
                                          backend="metal")
            rgba_support = alpha.detach().cpu().numpy().reshape((SIZE, SIZE))
            save(output / f"{name}-rgb.png", rgb.detach().cpu().numpy())
            save(output / f"{name}-shape.png", BACKGROUND + .61 * rgba_support)
            save(output / f"{name}-alpha.png", rgba_support)
            print(f"GS {name}", flush=True)
    return {"sourceSha256": digest(source), "backend": "Metal", "revision": revision}


def capture_mesh(source: Path, output: Path) -> dict:
    import open3d as o3d

    with np.load(source, allow_pickle=False) as data:
        vertices = np.asarray(data["vertices"], dtype=np.float32)
        faces = np.asarray(data["faces"], dtype=np.int32)
        rgb = np.asarray(data["colors"], dtype=np.float32)
    if rgb.max() > 1:
        rgb = rgb / 255
    legacy = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(vertices),
                                      o3d.utility.Vector3iVector(faces))
    legacy.compute_vertex_normals()
    normals = np.asarray(legacy.vertex_normals)
    scene = o3d.t.geometry.RaycastingScene()
    scene.add_triangles(o3d.core.Tensor(vertices), o3d.core.Tensor(faces.astype(np.uint32)))
    key = np.array([.37, .56, .74])
    key /= np.linalg.norm(key)
    for name, *pose in VIEWS:
        k, view = camera(*pose)
        rays = scene.create_rays_pinhole(o3d.core.Tensor(k), o3d.core.Tensor(view), SIZE, SIZE)
        hits = scene.cast_rays(rays)
        mask = np.isfinite(hits["t_hit"].numpy())
        ids = faces[hits["primitive_ids"].numpy()[mask]]
        uv = hits["primitive_uvs"].numpy()[mask]
        weights = np.column_stack((1 - uv.sum(axis=1), uv))
        interp_normals = np.einsum("ij,ijk->ik", weights, normals[ids])
        interp_normals /= np.maximum(np.linalg.norm(interp_normals, axis=1, keepdims=True), 1e-8)
        intensity = .55 + .45 * np.maximum(interp_normals @ key, 0)
        color = np.einsum("ij,ijk->ik", weights, rgb[ids])
        display = np.full((SIZE, SIZE, 3), BACKGROUND)
        display[mask] = color * intensity[:, None]
        shape = np.full((SIZE, SIZE), BACKGROUND)
        shape[mask] = .92 * intensity
        save(output / f"{name}-rgb.png", display)
        save(output / f"{name}-shape.png", shape)
        save(output / f"{name}-alpha.png", mask)
    return {"sourceSha256": digest(source), "backend": f"Open3D CPU raycast {o3d.__version__}"}


def compare(root: Path, reference: Path, output: Path) -> dict:
    rows = ("front", "right", "low-oblique", "left-underarm", "right-underarm", "low-rear")
    sets = ("gs", "occupancy", "closed")
    fields = ("LGM Gaussian splats", "Direct occupancy mesh", "Closed body (voxel closing)")
    if (root / "outline" / "receipt.json").is_file():
        sets += ("outline",)
        fields += ("Outline-guided closed body",)
    thumb, pad, banner = 232, 8, 32
    for mode in ("rgb", "shape"):
        page = Image.new("RGB", (pad + len(sets) * (thumb + pad), banner + len(rows) * (thumb + banner)), "#171a1d")
        draw = ImageDraw.Draw(page)
        for col, label in enumerate(fields):
            draw.text((pad + col * (thumb + pad), 10), label, fill="white")
        for idx, name in enumerate(rows):
            top = banner + idx * (thumb + banner)
            draw.text((pad, top), name, fill="white")
            for col, data in enumerate(sets):
                with Image.open(root / data / f"{name}-{mode}.png") as frame:
                    page.paste(frame.convert("RGB").resize((thumb, thumb), Image.Resampling.LANCZOS),
                               (pad + col * (thumb + pad), top + 20))
        page.save(output / f"comparison-{mode}.png", optimize=True)
    names = ("front", "right", "back", "left")
    metrics, gaps = {}, {}
    for name in names:
        with Image.open(reference / f"{name}.png") as target:
            silhouette = np.asarray(target.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)).min(axis=-1) < 224
        metrics[name] = {}
        if name in ("front", "back"):
            gaps[name] = {}
        for dataset in sets:
            with Image.open(root / dataset / f"{name}-alpha.png") as alpha:
                foreground = np.asarray(alpha) >= 128
            metrics[name][dataset] = {
                "maskIoU": float(np.count_nonzero(silhouette & foreground) /
                                 np.count_nonzero(silhouette | foreground)),
                "extraPixels": int(np.count_nonzero(foreground & ~silhouette)),
                "missingPixels": int(np.count_nonzero(silhouette & ~foreground)),
            }
            if name in gaps:
                for region, box in GAPS.items():
                    x0, y0, x1, y1 = (round(value * SIZE) for value in box)
                    roi = np.s_[y0:y1, x0:x1]
                    air = ~silhouette[roi]
                    covered = int(np.count_nonzero(air & foreground[roi]))
                    stats = gaps[name].setdefault(region, {"referenceAirPixels": int(air.sum()), "box": box})
                    stats[dataset] = {"coveredPixels": covered, "retainedAirFraction": 1 - covered / int(air.sum())}
    return {"silhouetteAgainstInputViews": metrics,
            "projectedNegativeSpace": gaps,
            "qualification": "Generated input cameras are approximate; figures compare 2D outlines"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("gs", "mesh", "compare"))
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--views", type=Path)
    args = parser.parse_args()
    if args.mode == "compare" and args.views is None:
        parser.error("--views is required for compare")
    args.output.mkdir(parents=True, exist_ok=False)
    if args.mode == "gs":
        receipt = capture_gs(args.input, args.output)
    elif args.mode == "mesh":
        receipt = capture_mesh(args.input, args.output)
    else:
        receipt = compare(args.input, args.views, args.output)
    receipt["imageSize"] = SIZE
    receipt["cameras"] = [{"name": name, "intrinsics": k.tolist(), "view": v.tolist()}
                          for name, *pose in VIEWS for k, v in [camera(*pose)]]
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
