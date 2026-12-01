#!/usr/bin/env python3
"""Established point-cloud -> Screened Poisson -> mesh repair experiment."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import open3d as o3d
import trimesh
from scipy.spatial import cKDTree

SOURCE_SHA256 = "400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a"
C0 = 0.28209479177387814
FIELDS = ("x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
          "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_ply(path: Path) -> np.ndarray:
    blob = path.read_bytes(); marker = b"end_header\n"; end = blob.index(marker)+len(marker)
    header = blob[:end]; count = int(re.search(rb"element vertex (\d+)", header).group(1))
    fields = tuple(x.decode() for x in re.findall(rb"property float (\w+)", header))
    if fields != FIELDS: raise ValueError(f"unexpected fields {fields}")
    rows = np.frombuffer(blob, "<f4", offset=end).reshape(count, len(FIELDS)).copy()
    return rows


def base_rgb(rows: np.ndarray) -> np.ndarray:
    return np.clip(rows[:, 3:6]*C0+.5, 0, 1)


def sigmoid(x: np.ndarray) -> np.ndarray:
    return 1/(1+np.exp(-x.astype(np.float64)))


def quat_matrices(q: np.ndarray) -> np.ndarray:
    q=q.astype(np.float64);q/=np.linalg.norm(q,axis=1,keepdims=True);w,x,y,z=q.T
    out=np.empty((len(q),3,3));out[:,0,0]=1-2*(y*y+z*z);out[:,0,1]=2*(x*y-z*w);out[:,0,2]=2*(x*z+y*w)
    out[:,1,0]=2*(x*y+z*w);out[:,1,1]=1-2*(x*x+z*z);out[:,1,2]=2*(y*z-x*w)
    out[:,2,0]=2*(x*z-y*w);out[:,2,1]=2*(y*z+x*w);out[:,2,2]=1-2*(x*x+y*y)
    return out


def covariance_skeleton_normals(rows: np.ndarray) -> np.ndarray:
    scales=np.exp(rows[:,7:10]);rot=quat_matrices(rows[:,10:14]);axis=np.argmin(scales,axis=1)
    normals=rot[np.arange(len(rows)),:,axis]
    p=rows[:,:3].astype(np.float64);center=np.stack((np.zeros(len(p)),p[:,1],np.zeros(len(p))),axis=1)
    head=p[:,1]>.25;center[head]=[0,.39,0]
    torso=(p[:,1]>=-.2)&(p[:,1]<=.25)&(np.abs(p[:,0])<=.15);center[torso]=[0,.02,0]
    arms=(p[:,1]>.09)&(p[:,1]<.26)&(np.abs(p[:,0])>.12);center[arms,0]=p[arms,0];center[arms,1]=.175
    legs=(p[:,1]<-.18)&(np.abs(p[:,0])<.22);center[legs,0]=np.sign(p[legs,0])*.085;center[legs,1]=p[legs,1]
    outward=p-center;flip=np.einsum('ij,ij->i',normals,outward)<0;normals[flip]*=-1
    normals/=np.linalg.norm(normals,axis=1,keepdims=True)
    return normals


def arrays(mesh: o3d.geometry.TriangleMesh) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    mesh.compute_vertex_normals()
    return (np.asarray(mesh.vertices, np.float32), np.asarray(mesh.triangles, np.int32),
            np.asarray(mesh.vertex_normals, np.float32))


def transfer_colors(vertices: np.ndarray, points: np.ndarray, colors: np.ndarray, k: int = 6) -> np.ndarray:
    tree = cKDTree(points); d, ids = tree.query(vertices, k=min(k, len(points)))
    d, ids = np.atleast_2d(d), np.atleast_2d(ids)
    if d.shape[0] != len(vertices): d, ids = d.T, ids.T
    w = 1/np.maximum(d, 1e-4)**2; w /= w.sum(1, keepdims=True)
    return np.clip((colors[ids]*w[..., None]).sum(1), 0, 1).astype(np.float32)


def set_colors(mesh: o3d.geometry.TriangleMesh, points: np.ndarray, colors: np.ndarray) -> None:
    mesh.vertex_colors = o3d.utility.Vector3dVector(transfer_colors(np.asarray(mesh.vertices), points, colors))


def save_mesh(prefix: Path, mesh: o3d.geometry.TriangleMesh) -> dict:
    prefix.parent.mkdir(parents=True, exist_ok=True)
    v, f, n = arrays(mesh); c = np.asarray(mesh.vertex_colors, np.float32)
    if c.shape != v.shape: c = np.full_like(v, .75)
    np.savez_compressed(prefix.with_suffix(".npz"), vertices=v, faces=f, normals=n, colors=c)
    if not o3d.io.write_triangle_mesh(str(prefix.with_suffix(".ply")), mesh, write_ascii=False,
                                      compressed=False, write_vertex_normals=True,
                                      write_vertex_colors=True):
        raise RuntimeError("Open3D PLY export failed")
    return {"vertices": len(v), "faces": len(f), "npzSha256": sha256(prefix.with_suffix('.npz')),
            "plySha256": sha256(prefix.with_suffix('.ply'))}


def topology(mesh: o3d.geometry.TriangleMesh, source_points: np.ndarray) -> dict:
    v, f, _ = arrays(mesh)
    tm = trimesh.Trimesh(v, f, process=False)
    edges = np.sort(np.vstack((f[:, [0,1]], f[:, [1,2]], f[:, [2,0]])), axis=1)
    _, counts = np.unique(edges, axis=0, return_counts=True)
    scene = o3d.t.geometry.RaycastingScene()
    tid = scene.add_triangles(o3d.t.geometry.TriangleMesh.from_legacy(mesh))
    distances = scene.compute_distance(o3d.core.Tensor(source_points.astype(np.float32))).numpy()
    return {"vertices": len(v), "faces": len(f), "boundaryEdges": int((counts==1).sum()),
            "nonManifoldEdges": int((counts>2).sum()), "components": len(tm.split(only_watertight=False)),
            "watertight": bool(tm.is_watertight), "area": float(tm.area),
            "signedVolume": float(tm.volume), "sourceFitDistance": {
                "mean": float(distances.mean()), "median": float(np.median(distances)),
                "p95": float(np.quantile(distances, .95)), "max": float(distances.max())}}


def clean(mesh: o3d.geometry.TriangleMesh) -> o3d.geometry.TriangleMesh:
    mesh.remove_duplicated_vertices(); mesh.remove_duplicated_triangles()
    mesh.remove_degenerate_triangles(); mesh.remove_unreferenced_vertices()
    mesh.remove_non_manifold_edges(); mesh.compute_vertex_normals()
    return mesh


def poisson(source: Path, cape_mask_path: Path | None, output: Path, mode: str,
            depth: int, target_triangles: int, density_quantile: float, normal_mode: str) -> dict:
    if sha256(source) != SOURCE_SHA256: raise ValueError("frozen source SHA mismatch")
    rows = read_ply(source); keep = (sigmoid(rows[:,6]) >= .12) & (np.exp(rows[:,7:10]).max(1) <= .03)
    cape_count = 0
    if mode == "cape-off":
        if cape_mask_path is None: raise ValueError("cape-off requires cape mask")
        cape = np.load(cape_mask_path, allow_pickle=False)
        if cape.shape != (len(rows),) or cape.dtype != np.bool_: raise ValueError("cape mask contract")
        keep &= ~cape; cape_count = int(cape.sum())
    ids = np.flatnonzero(keep); points = rows[ids,:3].astype(np.float64); colors = base_rgb(rows[ids])
    pcd = o3d.geometry.PointCloud(o3d.utility.Vector3dVector(points))
    pcd.colors = o3d.utility.Vector3dVector(colors)
    if normal_mode == 'pca-mst':
        pcd.estimate_normals(o3d.geometry.KDTreeSearchParamHybrid(radius=.035, max_nn=40))
        pcd.orient_normals_consistent_tangent_plane(30)
    else:
        pcd.normals=o3d.utility.Vector3dVector(covariance_skeleton_normals(rows[ids]))
    raw, densities = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(
        pcd, depth=depth, width=0, scale=1.12, linear_fit=False, n_threads=-1)
    output.mkdir(parents=True, exist_ok=False)
    set_colors(raw, points, colors); raw_info = save_mesh(output/"poisson-untrimmed", raw)
    raw_metrics = topology(raw, points)
    density = np.asarray(densities); threshold = float(np.quantile(density, density_quantile))
    trimmed = o3d.geometry.TriangleMesh(raw)
    trimmed.remove_vertices_by_mask(density < threshold)
    pad=.035; bounds=o3d.geometry.AxisAlignedBoundingBox(points.min(0)-pad, points.max(0)+pad)
    trimmed = trimmed.crop(bounds); clean(trimmed)
    if len(trimmed.triangles) > target_triangles:
        trimmed = trimmed.simplify_quadric_decimation(target_triangles)
    clean(trimmed); set_colors(trimmed, points, colors)
    before_info = save_mesh(output/"before-trimmed-poisson", trimmed)
    before_metrics = topology(trimmed, points)
    tensor = o3d.t.geometry.TriangleMesh.from_legacy(trimmed)
    repaired = tensor.fill_holes(hole_size=.045).to_legacy()
    clean(repaired)
    if len(repaired.triangles) > target_triangles:
        repaired = repaired.simplify_quadric_decimation(target_triangles)
    clean(repaired); set_colors(repaired, points, colors)
    after_info = save_mesh(output/"after-fill-holes", repaired)
    after_metrics = topology(repaired, points)
    receipt = {"schema":"isekai.gs-mesh-poisson-v1", "method":"Open3D Screened Poisson + density trim + tensor fill_holes",
        "source":{"path":str(source),"sha256":SOURCE_SHA256,"rows":len(rows)},
        "selection":{"mode":mode,"opacityMin":.12,"maxScale":.03,"selectedPoints":len(points),"capeMaskRows":cape_count},
        "parameters":{"depth":depth,"scale":1.12,"linearFit":False,"normalMode":normal_mode,
                      "normalRadius":.035 if normal_mode=='pca-mst' else None,"normalMaxNN":40 if normal_mode=='pca-mst' else None,
                      "normalOrientationK":30 if normal_mode=='pca-mst' else None,"densityQuantile":density_quantile,"paddedCrop":pad,
                      "targetTriangles":target_triangles,"fillHolesRadius":.045},
        "outputs":{"untrimmed":raw_info,"before":before_info,"after":after_info},
        "metrics":{"untrimmed":raw_metrics,"before":before_metrics,"after":after_metrics},
        "qualifications":["GS centres are treated as oriented-surface samples only after Open3D normal estimation/orientation",
                          "density trimming can create boundaries; untrimmed Poisson is preserved",
                          "watertightness alone is not anatomical or art-quality acceptance"]}
    (output/"receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
    return receipt


def main() -> None:
    p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);p.add_argument('--cape-mask',type=Path)
    p.add_argument('--output',type=Path,required=True);p.add_argument('--mode',choices=('full','cape-off'),default='cape-off')
    p.add_argument('--depth',type=int,default=7);p.add_argument('--target-triangles',type=int,default=48000)
    p.add_argument('--density-quantile',type=float,default=.01);p.add_argument('--normal-mode',choices=('pca-mst','gs-covariance-skeleton'),default='gs-covariance-skeleton');a=p.parse_args()
    print(json.dumps(poisson(a.source.resolve(),a.cape_mask.resolve() if a.cape_mask else None,a.output.resolve(),a.mode,a.depth,a.target_triangles,a.density_quantile,a.normal_mode),indent=2))
if __name__=='__main__':main()
