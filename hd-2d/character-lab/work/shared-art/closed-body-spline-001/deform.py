#!/usr/bin/env python3
"""Small, reproducible image-guided B-spline FFD experiment.

This deliberately is *not* a mesh reconstruction or a NURBS conversion.  It
keeps the input triangles and per-vertex colours byte-for-byte and changes
only positions in two bounded regions (head and feet).  The position field is
a cubic polynomial B-spline (equivalently a NURBS field with every weight 1).

The four supplied reference renders are treated as orthographic-like evidence:
front is projected on (x, y) and right (+x camera) on (-z, y).  Each is
registered only by its foreground bounding box.  This is intentionally a
limited proof: it tests whether a very low-dimensional smooth deformation can
improve the bad head/fore-aft-foot contours, not whether it recovers a true
calibrated 3-D body from photographs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.interpolate import BSpline
from scipy import ndimage
import open3d as o3d


ROOT = Path(__file__).resolve().parents[5]
DEFAULT_MESH = ROOT / ".local/artifacts/closed-body-001/outline-surface/outline.npz"
DEFAULT_VIEWS = ROOT / ".local/artifacts/closed-body-001/views"
DEFAULT_OUTPUT = ROOT / ".local/artifacts/closed-body-spline-001/models-v2"
DEGREE = 3
N_CONTROL = 9
HEAD_START = 0.88
FEET_END = 0.115


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def smoothstep(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def foreground(path: Path) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """Extract the largest non-background connected component from reference."""
    rgb = np.asarray(Image.open(path).convert("RGB"))
    # The references have a pale neutral background.  This also deliberately
    # retains the navy briefs, unlike a skin-colour threshold would.
    mask = rgb.min(axis=2) < 220
    labels, count = ndimage.label(mask)
    sizes = np.bincount(labels.ravel())
    if count:
        sizes[0] = 0
        best_label, best_size = int(np.argmax(sizes)), int(sizes.max())
    else:
        best_label, best_size = 0, 0
    if best_size < 100:
        raise RuntimeError(f"could not extract foreground silhouette from {path}")
    out = labels == best_label
    ys, xs = np.where(out)
    return out, (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))


def clamped_basis(y: np.ndarray, n_control: int = N_CONTROL) -> np.ndarray:
    """Cubic, clamped B-spline design matrix on 0..1."""
    internal = np.linspace(0.0, 1.0, n_control - DEGREE + 1)[1:-1]
    knots = np.r_[np.zeros(DEGREE + 1), internal, np.ones(DEGREE + 1)]
    return BSpline.design_matrix(np.clip(y, 0.0, 1.0), knots, DEGREE).toarray()


def solve_profile(y: np.ndarray, target: np.ndarray, weight: np.ndarray, default: float,
                  lo: float, hi: float) -> tuple[np.ndarray, np.ndarray]:
    """Regularised low-parameter cubic spline, returned controls and values."""
    # Anchor unaffected height samples strongly to the identity.  The second
    # difference penalty prevents slice-wise contour noise becoming geometry.
    anchor_y = np.linspace(0.0, 1.0, 41)
    a = np.vstack((clamped_basis(y), clamped_basis(anchor_y)))
    b = np.r_[target, np.full(len(anchor_y), default)]
    ww = np.r_[weight, np.full(len(anchor_y), 18.0)]
    d2 = np.zeros((N_CONTROL - 2, N_CONTROL))
    for i in range(N_CONTROL - 2):
        d2[i, i:i+3] = (1.0, -2.0, 1.0)
    a = np.vstack((a * np.sqrt(ww)[:, None], d2 * 4.0))
    b = np.r_[b * np.sqrt(ww), np.zeros(len(d2))]
    ctrl = np.linalg.lstsq(a, b, rcond=None)[0]
    values = clamped_basis(np.linspace(0, 1, 401)) @ ctrl
    # Positivity/range clamp is applied to controls, then re-evaluated.  This
    # is conservative for this proof and guards against collapsed triangles.
    ctrl = np.clip(ctrl, lo, hi)
    return ctrl, values


def widths_and_centres(mask: np.ndarray, bbox: tuple[int, int, int, int], y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    x0, y0, x1, y1 = bbox
    widths, centres = [], []
    for yn in y:
        py = int(round(y1 - yn * (y1 - y0)))
        py = min(max(py, 0), mask.shape[0]-1)
        xs = np.where(mask[py])[0]
        if len(xs) < 2:
            widths.append(np.nan); centres.append(np.nan)
        else:
            widths.append((xs.max()-xs.min()+1) / max(y1-y0+1, 1))
            centres.append((xs.max()+xs.min()) / 2)
    return np.asarray(widths), np.asarray(centres)


def mesh_widths(vertices: np.ndarray, axis: int, y: np.ndarray, ymin: float, ymax: float) -> tuple[np.ndarray, np.ndarray]:
    out_w, out_c = [], []
    height = ymax-ymin
    for yn in y:
        yc = ymin + yn * height
        half = height * .012
        points = vertices[np.abs(vertices[:, 1]-yc) <= half, axis]
        if len(points) < 4:
            out_w.append(np.nan); out_c.append(np.nan)
        else:
            out_w.append((points.max()-points.min()) / height)
            out_c.append((points.max()+points.min())/2)
    return np.asarray(out_w), np.asarray(out_c)


def fit_axis(vertices: np.ndarray, axis: int, target_mask: np.ndarray, target_bbox: tuple[int,int,int,int],
             ymin: float, ymax: float) -> tuple[np.ndarray, np.ndarray, dict]:
    ys = np.linspace(.015, .985, 97)
    tw, tc = widths_and_centres(target_mask, target_bbox, ys)
    mw, mc = mesh_widths(vertices, axis, ys, ymin, ymax)
    roi = (ys <= FEET_END) | (ys >= HEAD_START)
    valid = roi & np.isfinite(tw) & np.isfinite(mw) & (mw > .025) & (tw > .025)
    factors = np.clip(tw[valid] / mw[valid], .65, 1.28)
    # Align origins from unaffected torso/waist rows.  Height fixes the one
    # shared world-to-pixel scale; +X right appears screen-left.
    torso = (ys >= .42) & (ys <= .64) & np.isfinite(tc) & np.isfinite(mc)
    direction = -1.0 if axis == 2 else 1.0
    px_per_world = (target_bbox[3]-target_bbox[1]) / (ymax-ymin)
    torso_px, torso_world = float(np.nanmedian(tc[torso])), float(np.nanmedian(mc[torso]))
    desired_world = torso_world + direction * (tc[valid] - torso_px) / px_per_world
    offsets = np.clip(desired_world - mc[valid], -.045, .045)
    scale_ctrl, _ = solve_profile(ys[valid], factors, np.full(valid.sum(), 6.0), 1.0, .65, 1.28)
    off_ctrl, _ = solve_profile(ys[valid], offsets, np.full(valid.sum(), 4.0), 0.0, -.045, .045)
    return scale_ctrl, off_ctrl, {
        "slices_used": int(valid.sum()),
        "median_raw_scale": float(np.nanmedian(factors)),
        "scale_range_after_clip": [float(factors.min()), float(factors.max())],
        "median_raw_offset": float(np.nanmedian(offsets)),
    }


def registration(vertices: np.ndarray, target_mask: np.ndarray, bbox: tuple[int,int,int,int], axis: int, flip: bool) -> dict:
    """Fixed, height-derived registration shared by baseline and candidate."""
    ymin, ymax = vertices[:,1].min(), vertices[:,1].max()
    yn = (vertices[:,1]-ymin)/(ymax-ymin)
    torso_world = float(np.median(vertices[(yn >= .42) & (yn <= .64), axis]))
    centres = []
    for py in range(target_mask.shape[0]):
        xs = np.where(target_mask[py])[0]
        if len(xs) >= 2:
            centres.append((py, (xs.min()+xs.max())/2))
    torso_px = [x for py, x in centres if bbox[1]+.36*(bbox[3]-bbox[1]) <= py <= bbox[1]+.58*(bbox[3]-bbox[1])]
    return {"axis": axis, "flip": flip, "world_ymin": float(ymin), "world_axis_torso": torso_world,
            "pixel_axis_torso": float(np.median(torso_px)), "pixel_y_bottom": float(bbox[3]),
            "pixels_per_world": float((bbox[3]-bbox[1])/(ymax-ymin))}


def render_mask(vertices: np.ndarray, faces: np.ndarray, image_shape: tuple[int,int], reg: dict) -> np.ndarray:
    """Rasterise an orthographic triangle silhouette in the registered bbox."""
    h, w = image_shape
    v = vertices[:, 1]
    u = vertices[:, reg["axis"]]
    direction = -1.0 if reg["flip"] else 1.0
    px = reg["pixel_axis_torso"] + direction*(u-reg["world_axis_torso"])*reg["pixels_per_world"]
    py = reg["pixel_y_bottom"] - (v-reg["world_ymin"])*reg["pixels_per_world"]
    image = Image.new("1", (w, h), 0)
    draw = ImageDraw.Draw(image)
    for tri in faces:
        draw.polygon([(float(px[i]), float(py[i])) for i in tri], fill=1)
    return np.asarray(image, dtype=bool)


def iou(a: np.ndarray, b: np.ndarray, region: np.ndarray | None = None) -> float:
    if region is not None:
        a, b = a & region, b & region
    union = np.count_nonzero(a | b)
    return float(np.count_nonzero(a & b) / union) if union else 1.0


def metrics(vertices: np.ndarray, faces: np.ndarray, refs: dict[str, tuple[np.ndarray, tuple[int,int,int,int]]], regs: dict) -> dict:
    result = {}
    for name, (ref, bb) in refs.items():
        pred = render_mask(vertices, faces, ref.shape, regs[name])
        # Report full image IoU and the regions that were permitted to change.
        rows = np.arange(ref.shape[0])[:, None]
        head = rows <= bb[1] + .26*(bb[3]-bb[1])
        feet = rows >= bb[3] - .27*(bb[3]-bb[1])
        result[name] = {"iou": iou(pred, ref), "head_iou": iou(pred, ref, head), "feet_iou": iou(pred, ref, feet)}
    return result


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--mesh", type=Path, default=DEFAULT_MESH)
    p.add_argument("--views", type=Path, default=DEFAULT_VIEWS)
    p.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = p.parse_args()
    if args.output.exists() and any(args.output.iterdir()):
        raise SystemExit(f"refusing to overwrite existing output: {args.output}")
    args.output.mkdir(parents=True, exist_ok=True)
    data = np.load(args.mesh)
    vertices = np.asarray(data["vertices"], dtype=np.float64)
    faces = np.asarray(data["faces"], dtype=np.int32)
    colors = np.asarray(data["colors"], dtype=np.float32)
    refs = {name: foreground(args.views / f"{name}.png") for name in ("front", "right", "back", "left")}
    ymin, ymax = float(vertices[:,1].min()), float(vertices[:,1].max())
    sx, dx, front_fit = fit_axis(vertices, 0, *refs["front"], ymin, ymax)
    sz, dz, right_fit = fit_axis(vertices, 2, *refs["right"], ymin, ymax)
    yn = (vertices[:,1]-ymin)/(ymax-ymin)
    basis = clamped_basis(yn)
    scale_x, scale_z = basis @ sx, basis @ sz
    shift_x, shift_z = basis @ dx, basis @ dz
    head_region = (yn >= HEAD_START) & (np.abs(vertices[:,0] - np.median(vertices[:,0])) <= .24)
    feet_region = yn <= FEET_END
    head = smoothstep((yn-HEAD_START)/(.96-HEAD_START)) * head_region
    feet = (1.0-smoothstep((yn-FEET_END*.15)/(FEET_END-FEET_END*.15))) * feet_region
    taper = np.maximum(head, feet)
    changed = head_region | feet_region
    out = vertices.copy()
    for axis, scale, shift in ((0, scale_x, shift_x), (2, scale_z, shift_z)):
        centre = np.median(vertices[:,axis])
        proposed = centre + (vertices[:,axis]-centre)*scale + shift
        out[changed, axis] = (vertices[:,axis] + taper*(proposed-vertices[:,axis]))[changed]
    if not np.array_equal(out[~changed], vertices[~changed]):
        raise RuntimeError("non-ROI vertices changed")
    regs = {
        "front": registration(vertices, *refs["front"], axis=0, flip=False),
        "right": registration(vertices, *refs["right"], axis=2, flip=True),
        "back": registration(vertices, *refs["back"], axis=0, flip=True),
        "left": registration(vertices, *refs["left"], axis=2, flip=False),
    }
    baseline = metrics(vertices, faces, refs, regs)
    candidate = metrics(out, faces, refs, regs)
    mesh = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(out), o3d.utility.Vector3iVector(faces))
    mesh.vertex_colors = o3d.utility.Vector3dVector(colors.astype(np.float64))
    mesh.compute_vertex_normals()
    topology = {
        "vertices": len(out), "triangles": len(faces),
        "watertight": bool(mesh.is_watertight()),
        "edge_manifold": bool(mesh.is_edge_manifold(False)),
        "vertex_manifold": bool(mesh.is_vertex_manifold()),
        "self_intersecting": bool(mesh.is_self_intersecting()),
        "components": int(len(np.unique(np.asarray(mesh.cluster_connected_triangles()[0])))),
    }
    if not (topology["watertight"] and topology["components"] == 1 and not topology["self_intersecting"]):
        raise RuntimeError(f"topology check failed: {topology}")
    np.savez(args.output / "deformed.npz", vertices=out.astype(np.float32), faces=faces, colors=colors)
    if not o3d.io.write_triangle_mesh(str(args.output / "deformed.ply"), mesh, write_vertex_normals=True, write_vertex_colors=True):
        raise RuntimeError("failed to write PLY")
    receipt = {
        "method": "cubic B-spline free-form deformation; polynomial / unit-weight NURBS special case",
        "not_claimed": "This does not convert the mesh to a NURBS surface and does not recover calibrated 3-D geometry.",
        "source": {"path": str(args.mesh), "sha256": digest(args.mesh)},
        "reference_views": {n: {"sha256": digest(args.views / f"{n}.png"), "foreground_bbox_xyxy": bb} for n, (_, bb) in refs.items()},
        "registration": {"projection": "front=(x,y), right(+X)=(-z,y); orthographic proxy", "vertical": "mesh y bounds mapped linearly to each silhouette bbox", "horizontal": "one isotropic scale derived from silhouette height; torso/waist centre fixes horizontal origin", "fixed_baseline_and_candidate": True, "details": regs, "caveat": "camera intrinsics/extrinsics and perspective are intentionally not estimated"},
        "roi": {"head_y_normalized": [HEAD_START, 1.0], "feet_y_normalized": [0.0, FEET_END], "outside_exactly_unchanged": True},
        "fit": {"front_x": front_fit, "right_z": right_fit, "controls": {"x_scale": sx.tolist(), "z_scale": sz.tolist(), "x_offset": dx.tolist(), "z_offset": dz.tolist()}},
        "metrics": {"fit_views": {"baseline": {k: baseline[k] for k in ("front", "right")}, "candidate": {k: candidate[k] for k in ("front", "right")}}, "withheld_views": {"baseline": {k: baseline[k] for k in ("back", "left")}, "candidate": {k: candidate[k] for k in ("back", "left")}}},
        "topology": topology,
        "outputs": {"npz": "deformed.npz", "ply": "deformed.ply", "ply_has_recomputed_vertex_normals": True},
        "limitations": ["Silhouette-only fitting cannot see concavities or distinguish an intended hole from occlusion.", "Back and left images were withheld from fitting; they are only measured.", "The FFD cannot fix incorrect topology or add missing anatomical parts."],
    }
    (args.output / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"topology": topology, "metrics": receipt["metrics"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
