#!/usr/bin/env python3
"""Render and bundle the before/after B-spline deformation at identical poses."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
import open3d as o3d
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
LAB = HERE.parents[2]
ROOT = LAB.parents[1]
sys.path.insert(0, str(HERE.parent / "closed-body-001"))
sys.path.insert(0, str(LAB / "tools/material-nn-shader/paint_viewer"))
import capture
from build_paint_viewer import build_catalog, digest

BASELINE = ROOT / ".local/artifacts/closed-body-001/outline-surface/outline.npz"
BASE_SHA = "7cea3830d079fa45560e45bc7f445676e6573f80808d0ded714faab93df87b7a"
VIEWS = (
    ("body", 24, -4, 1.75, (0, 0, 0)),
    ("head-oblique", 34, 12, .47, (0, .474, .015)),
    ("head-profile", 89, 8, .50, (0, .484, .005)),
    ("head-rear-oblique", 136, 15, .50, (0, .474, .005)),
    ("feet-oblique", 36, 12, .59, (0, -.462, .025)),
    ("feet-profile", 88, 8, .63, (0, -.466, .015)),
)
LABELS = ("Whole body", "Head, oblique", "Head, side", "Head, rear oblique",
          "Feet, oblique", "Feet, side")


def prepare_mesh(source: Path, destination: Path) -> dict:
    with np.load(source, allow_pickle=False) as data:
        vs, faces, colors = (data[name] for name in ("vertices", "faces", "colors"))
    mesh = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(vs),
                                      o3d.utility.Vector3iVector(faces))
    mesh.vertex_colors = o3d.utility.Vector3dVector(colors)
    mesh.merge_close_vertices(9e-6)
    mesh.remove_degenerate_triangles()
    mesh.remove_unreferenced_vertices()
    mesh.compute_vertex_normals()
    if not mesh.is_watertight() or len(mesh.cluster_connected_triangles()[1]) != 1:
        raise ValueError(f"Viewer-format mesh is not a single closed surface: {source.name}")
    np.savez_compressed(destination, vertices=np.asarray(mesh.vertices, dtype=np.float32),
                        faces=np.asarray(mesh.triangles, dtype=np.int32),
                        colors=np.asarray(mesh.vertex_colors, dtype=np.float32),
                        normals=np.asarray(mesh.vertex_normals, dtype=np.float32))
    return {"inputSha256": digest(source), "outputSha256": digest(destination),
            "originalFaces": len(faces), "viewerFaces": len(mesh.triangles)}


def contact(root: Path, mode: str) -> None:
    side = 238
    row_height = side + 26
    page = Image.new("RGB", (side * 2 + 24, row_height * len(VIEWS) + 34), "#171a1d")
    draw = ImageDraw.Draw(page)
    draw.text((8, 10), "Before: frozen closed body", fill="white")
    draw.text((side + 16, 10), "After: B-spline deformation", fill="white")
    for index, ((name, *rest), label) in enumerate(zip(VIEWS, LABELS)):
        y = 34 + index * row_height
        draw.text((8, y), label, fill="white")
        for col, directory in enumerate(("before", "after")):
            with Image.open(root / directory / f"{name}-{mode}.png") as frame:
                page.paste(frame.convert("RGB").resize((side, side), Image.Resampling.LANCZOS),
                           (8 + col * (side + 8), y + 20))
    page.save(root / f"comparison-{mode}.png", optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    candidate = args.candidate.resolve()
    output = args.output.resolve()
    if digest(BASELINE) != BASE_SHA:
        raise ValueError("Frozen baseline changed")
    capture.VIEWS = VIEWS
    output.mkdir(parents=True, exist_ok=False)
    checks, shell_datasets = {}, []
    for tag, src, label in (("before", BASELINE, "変形前の閉曲面"), ("after", candidate, "頭と足のB-spline変形")):
        folder = output / tag
        folder.mkdir()
        rendering = capture.capture_mesh(src, folder)
        viewer_npz = output / f"{tag}-viewer.npz"
        checks[tag] = {"render": rendering, "meshPack": prepare_mesh(src, viewer_npz)}
        shell_datasets.append({"id": tag, "kind": "mesh", "name": label,
                               "source": os.path.relpath(viewer_npz, ROOT),
                               "expectedSha256": digest(viewer_npz)})
    for mode in ("rgb", "shape"):
        contact(output, mode)
    views = [{"label": label, "yaw": yaw, "pitch": pitch, "radius": radius, "target": target}
             for (_, yaw, pitch, radius, target), label in zip(VIEWS, (
                 "全身", "頭を斜めから", "頭を横から", "頭を斜め後ろから", "足を斜めから", "足を横から"))]
    spec = output / "catalog.json"
    spec.write_text(json.dumps({
        "default": "before", "datasets": shell_datasets, "focusViews": views,
        "viewConfig": {"initialHalf": "all", "initialMode": "raw",
                       "initialCamera": {k: v for k, v in views[0].items() if k != "label"}},
    }, ensure_ascii=False, indent=2) + "\n")
    receipt = output / "receipt.json"
    receipt.write_text(json.dumps({"cameras": views, "frameSize": capture.SIZE, "data": checks},
                                  ensure_ascii=False, indent=2) + "\n")
    os.chdir(ROOT)
    build_catalog(spec, output / "viewer")


if __name__ == "__main__":
    main()
