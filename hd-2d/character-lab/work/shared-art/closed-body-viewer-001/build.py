#!/usr/bin/env python3
"""Bundle the frozen T-pose GS and its verified closed mesh in the shared viewer."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
import open3d as o3d

LAB = Path(__file__).resolve().parents[3]
ROOT = LAB.parents[1]
sys.path.insert(0, str(LAB / "tools/material-nn-shader/paint_viewer"))
from build_paint_viewer import build_catalog, digest

INPUT = ROOT / ".local/artifacts/closed-body-001"
GS_SHA = "d934b53326b7f419424c8a3557d69ff158c179328a86675022e3747bf238a7dc"
MESH_PLY_SHA = "1ef2cad6f5eea7398ad552fc7a394075d64c2602c95a59956f1fcc0181719d44"
MESH_NPZ_SHA = "7cea3830d079fa45560e45bc7f445676e6573f80808d0ded714faab93df87b7a"
MERGE_DISTANCE = 9e-6
FOCUS = (
    ("全身・斜め下", 330, -27, 1.7, (0, 0, 0)),
    ("左の脇を拡大", 315, -28, .77, (-.18, .29, 0)),
    ("右の脇を拡大", 45, -28, .77, (.18, .29, 0)),
    ("脚と足先", 22, -10, .98, (0, -.34, 0)),
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    gs = INPUT / "body-lgm.ply"
    mesh_ply = INPUT / "outline-surface/outline.ply"
    mesh_npz = INPUT / "outline-surface/outline.npz"
    for path, expected in ((gs, GS_SHA), (mesh_ply, MESH_PLY_SHA), (mesh_npz, MESH_NPZ_SHA)):
        if digest(path) != expected:
            raise ValueError(f"Frozen experiment source changed: {path.name}")

    mesh = o3d.io.read_triangle_mesh(str(mesh_ply))
    with np.load(mesh_npz, allow_pickle=False) as source:
        vertices, faces, colors = (source[key] for key in ("vertices", "faces", "colors"))
    if (not np.array_equal(vertices, np.asarray(mesh.vertices).astype(np.float32)) or
            not np.array_equal(faces, np.asarray(mesh.triangles))):
        raise ValueError("Frozen mesh PLY and NPZ do not match")

    # Keep the shared format's minimum face-area requirement without producing
    # cracks in the closed mesh. This works on a viewer-only copy.
    mesh.vertex_colors = o3d.utility.Vector3dVector(colors)
    mesh.merge_close_vertices(MERGE_DISTANCE)
    mesh.remove_degenerate_triangles()
    mesh.remove_unreferenced_vertices()
    mesh.compute_vertex_normals()
    if not mesh.is_watertight() or len(mesh.cluster_connected_triangles()[1]) != 1:
        raise ValueError("Viewer mesh is no longer one closed surface")
    render_vertices = np.asarray(mesh.vertices, dtype=np.float32)
    render_faces = np.asarray(mesh.triangles, dtype=np.int32)

    output.mkdir(parents=True, exist_ok=False)
    viewer_mesh = output / "outline-with-normals.npz"
    np.savez_compressed(viewer_mesh, vertices=render_vertices, faces=render_faces,
                        colors=np.asarray(mesh.vertex_colors, dtype=np.float32),
                        normals=np.asarray(mesh.vertex_normals, dtype=np.float32))
    (output / "mesh-prep.json").write_text(json.dumps({
        "sourcePlySha256": MESH_PLY_SHA, "sourceNpzSha256": MESH_NPZ_SHA,
        "mergeDistance": MERGE_DISTANCE, "sourceVertexCount": len(vertices),
        "viewerVertexCount": len(render_vertices), "sourceTriangleCount": len(faces),
        "viewerTriangleCount": len(render_faces), "watertight": True, "components": 1,
    }, indent=2) + "\n")
    config = {
        "default": "body-gs",
        "datasets": [
            {"id": "body-gs", "kind": "gs", "name": "LGM直後の3DGS",
             "source": str(gs.relative_to(ROOT)), "expectedSha256": GS_SHA,
             "note": "4方向図からLGMで生成した素体。28,986個のGaussian。"},
            {"id": "body-surface", "kind": "mesh", "name": "輪郭で制約した閉曲面",
             "source": os.path.relpath(viewer_mesh, ROOT), "expectedSha256": digest(viewer_mesh),
             "note": "頭・胴・腕・脚がつながったメッシュ。色はGSから転写。"},
        ],
        "viewConfig": {"initialHalf": "all", "initialMode": "raw",
                       "initialCamera": {"yaw": 24, "pitch": -4, "radius": 1.75, "target": [0, 0, 0]}},
        "focusViews": [{"label": name, "yaw": yaw, "pitch": pitch, "radius": radius, "target": target}
                       for name, yaw, pitch, radius, target in FOCUS],
    }
    spec = output / "catalog.json"
    spec.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n")
    os.chdir(ROOT)
    receipt = build_catalog(spec, output / "viewer")
    print(f"{output / 'viewer/index.html'} ({receipt['bytes']:,} bytes)")


if __name__ == "__main__":
    main()
