#!/usr/bin/env python3
"""Bounded iterative B-spline FFD sweep for the bald/barefoot closed body.

Only front and +X/right silhouettes are fitted.  Registration is measured once
from the frozen input and reused for every checkpoint.  Back and -X/left are
written as withheld verification only.  This is deliberately a small,
repeatable deformation experiment rather than a mesh reconstruction.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

import numpy as np
import open3d as o3d

ROOT = Path(__file__).resolve().parents[5]
OLD = ROOT / "hd-2d/character-lab/work/shared-art/closed-body-spline-001/deform.py"
spec = importlib.util.spec_from_file_location("prior_deform", OLD)
prior = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(prior)

BASE = ROOT / ".local/artifacts/closed-body-001/outline-surface/outline.npz"
VIEWS = ROOT / ".local/artifacts/closed-body-001/views"
OUT = ROOT / ".local/artifacts/closed-body-spline-002"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def extent(v: np.ndarray) -> dict:
    return {a: [float(v[:, i].min()), float(v[:, i].max())] for i, a in enumerate("xyz")}


def solve_profile(y, target, lo, hi, anchor_weight, smooth_weight, default=1.0):
    """Cubic profile with configurable identity anchor and curvature penalty."""
    anchor_y = np.linspace(0, 1, 41)
    a = np.vstack([prior.clamped_basis(y), prior.clamped_basis(anchor_y)])
    b = np.r_[target, np.full(len(anchor_y), default)]
    weights = np.r_[np.full(len(y), 8.0), np.full(len(anchor_y), anchor_weight)]
    d2 = np.zeros((prior.N_CONTROL - 2, prior.N_CONTROL))
    for i in range(len(d2)):
        d2[i, i:i + 3] = (1, -2, 1)
    a = np.vstack([a * np.sqrt(weights)[:, None], d2 * smooth_weight])
    b = np.r_[b * np.sqrt(weights), np.zeros(len(d2))]
    controls = np.linalg.lstsq(a, b, rcond=None)[0]
    return np.clip(controls, lo, hi)


def residual_controls(v, axis, target, bbox, reg, ymin, ymax, strength):
    """Fit multiplicative residual scales from the current geometry."""
    ys = np.linspace(.012, .988, 111)
    tw, _ = prior.widths_and_centres(target, bbox, ys)
    mw, _ = prior.mesh_widths(v, axis, ys, ymin, ymax)
    roi = (ys <= prior.FEET_END) | (ys >= prior.HEAD_START)
    valid = roi & np.isfinite(tw) & np.isfinite(mw) & (tw > .02) & (mw > .02)
    raw = tw[valid] / mw[valid]
    # Deliberately stronger than the prior pass, but each pass and aggregate
    # retain finite bounds.  The exponent avoids an unstable full residual.
    desired = np.clip(raw ** strength, .76, 1.08)
    controls = solve_profile(ys[valid], desired, .76, 1.08,
                             anchor_weight=.55, smooth_weight=.65)
    _, mc = prior.mesh_widths(v, axis, ys, ymin, ymax)
    _, tc = prior.widths_and_centres(target, bbox, ys)
    direction = -1.0 if reg["flip"] else 1.0
    desired_world = reg["world_axis_torso"] + direction * (tc - reg["pixel_axis_torso"]) / reg["pixels_per_world"]
    centre_valid = valid & np.isfinite(mc) & np.isfinite(desired_world)
    # `deform_once` scales about the global median then applies the shift
    # through the same height taper.  Predict that scaled slice centre before
    # solving translation; otherwise width compression is incorrectly counted
    # twice as a centring error.
    global_centre = float(np.median(v[:, axis]))
    scales_at_slice = prior.clamped_basis(ys) @ controls
    head_taper = prior.smoothstep((ys-prior.HEAD_START) / (.958-prior.HEAD_START))
    feet_taper = 1 - prior.smoothstep((ys-prior.FEET_END*.08) / (prior.FEET_END-prior.FEET_END*.08))
    taper = np.maximum(head_taper * (ys >= prior.HEAD_START), feet_taper * (ys <= prior.FEET_END))
    effective_scale = 1 + taper * (scales_at_slice - 1)
    predicted_centre = global_centre + (mc - global_centre) * effective_scale
    # Convert world residual to a shift control, and damp subsequent passes.
    offsets = (desired_world[centre_valid] - predicted_centre[centre_valid]) / np.maximum(taper[centre_valid], .15)
    offsets = np.clip(offsets * min(1.0, strength / .66), -.026, .026)
    offset_controls = solve_profile(ys[centre_valid], offsets, -.035, .035,
                                    anchor_weight=.70, smooth_weight=.75, default=0.0)
    return controls, offset_controls, {"slices": int(valid.sum()), "median_raw": float(np.median(raw)),
                      "raw_range": [float(raw.min()), float(raw.max())],
                      "per_pass_control_range": [float(controls.min()), float(controls.max())],
                      "per_pass_scale_bounds": [.76, 1.08],
                      "centre_slices": int(centre_valid.sum()), "median_centre_residual": float(np.median(offsets)),
                      "centre_residual_range": [float(offsets.min()), float(offsets.max())],
                      "per_pass_shift_bounds": [-.035, .035],
                      "centre_residual_accounts_for_global_scale_and_taper": True}


def deform_once(v, controls_x, controls_z, shift_x, shift_z, ymin, ymax):
    yn = (v[:, 1] - ymin) / (ymax - ymin)
    basis = prior.clamped_basis(yn)
    sx, sz = basis @ controls_x, basis @ controls_z
    dx, dz = basis @ shift_x, basis @ shift_z
    # Strong central head field, lower foot field.  Torso/arms remain exact.
    center_x, center_z = np.median(v[:, 0]), np.median(v[:, 2])
    head = prior.smoothstep((yn-prior.HEAD_START)/(.958-prior.HEAD_START))
    head *= np.abs(v[:, 0] - center_x) <= .285
    feet = 1 - prior.smoothstep((yn-prior.FEET_END*.08)/(prior.FEET_END-prior.FEET_END*.08))
    feet *= yn <= prior.FEET_END
    taper = np.maximum(head, feet)
    changed = taper > 0
    out = v.copy()
    for axis, center, scale, shift in ((0, center_x, sx, dx), (2, center_z, sz, dz)):
        # A direct residual product is bounded around this pass' current shape.
        scale = np.clip(scale, .76, 1.08)
        proposed = center + (v[:, axis] - center) * scale + np.clip(shift, -.035, .035)
        out[changed, axis] = v[changed, axis] + taper[changed] * (proposed[changed] - v[changed, axis])
    return out, int(changed.sum()), {"x": [float(sx.min()), float(sx.max())], "z": [float(sz.min()), float(sz.max())],
                                     "x_shift": [float(dx.min()), float(dx.max())], "z_shift": [float(dz.min()), float(dz.max())]}


def topology(v, f):
    mesh = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(v), o3d.utility.Vector3iVector(f))
    labels = np.asarray(mesh.cluster_connected_triangles()[0])
    result = {"watertight": bool(mesh.is_watertight()), "edge_manifold": bool(mesh.is_edge_manifold(False)),
              "vertex_manifold": bool(mesh.is_vertex_manifold()), "self_intersecting": bool(mesh.is_self_intersecting()),
              "components": int(len(np.unique(labels)))}
    result["valid"] = result["watertight"] and result["edge_manifold"] and result["vertex_manifold"] and not result["self_intersecting"] and result["components"] == 1
    return result


def save_npz(path, v, faces, colors):
    np.savez(path, vertices=v.astype(np.float32), faces=faces, colors=colors)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", type=Path, default=OUT)
    ap.add_argument("--centered-only", action="store_true", help="run only the centre+width branch in a fresh staged output")
    args = ap.parse_args()
    models = args.output / "models"
    if models.exists() and any(models.iterdir()):
        raise SystemExit(f"refusing to overwrite {models}")
    models.mkdir(parents=True, exist_ok=True)
    d = np.load(BASE)
    base = np.asarray(d["vertices"], dtype=np.float64)
    faces, colors = np.asarray(d["faces"], dtype=np.int32), np.asarray(d["colors"], dtype=np.float32)
    refs = {n: prior.foreground(VIEWS / f"{n}.png") for n in ("front", "right", "back", "left")}
    ymin, ymax = float(base[:, 1].min()), float(base[:, 1].max())
    regs = {"front": prior.registration(base, *refs["front"], axis=0, flip=False),
            "right": prior.registration(base, *refs["right"], axis=2, flip=True),
            "back": prior.registration(base, *refs["back"], axis=0, flip=True),
            "left": prior.registration(base, *refs["left"], axis=2, flip=False)}
    initial_metrics = prior.metrics(base, faces, refs, regs)
    results = {"base": {"metrics": initial_metrics, "extent": extent(base), "topology": topology(base, faces)}}
    save_npz(models / "base.npz", base, faces, colors)

    # One strong solve and a deliberately different, two-pass strength.  The
    # three-pass family is the requested iterative residual experiment.
    # Continue beyond the requested three checkpoints to an intentionally
    # small ceiling.  Later passes weaken as the measured residual flattens;
    # topology is checked after every pass and terminates a branch on failure.
    plans = {"single_strong": [.92], "iterative_strong": [.66, .66, .52, .38, .28, .20]}
    if args.centered_only:
        plans = {"iterative_centered": [.66, .52, .38]}
    for name, strengths in plans.items():
        current = base.copy()
        for n, strength in enumerate(strengths, 1):
            cx, dx, fx = residual_controls(current, 0, *refs["front"], regs["front"], ymin, ymax, strength)
            cz, dz, fz = residual_controls(current, 2, *refs["right"], regs["right"], ymin, ymax, strength)
            # The width-only branch has zero shift controls.  The named
            # centred branch exercises the prior FFD translation degree.
            if name != "iterative_centered":
                dx, dz = np.zeros_like(dx), np.zeros_like(dz)
            candidate, moved, scale_range = deform_once(current, cx, cz, dx, dz, ymin, ymax)
            top = topology(candidate, faces)
            if not top["valid"]:
                results[f"{name}_{n}"] = {"rejected": "topology", "topology": top}
                break
            current = candidate
            key = name if len(strengths) == 1 else f"{name}_pass{n}"
            save_npz(models / f"{key}.npz", current, faces, colors)
            results[key] = {"metrics": prior.metrics(current, faces, refs, regs), "extent": extent(current), "topology": top,
                            "fit": {"front_x": fx, "right_z": fz, "strength": strength, "controls_x": cx.tolist(), "controls_z": cz.tolist(), "shift_x": dx.tolist(), "shift_z": dz.tolist(), "applied_range": scale_range},
                            "moved_vertices_this_pass": moved,
                            "max_displacement_from_base": float(np.linalg.norm(current-base, axis=1).max()),
                            "mean_displacement_from_base": float(np.linalg.norm(current-base, axis=1).mean()),
                            "geometry_sha256": hashlib.sha256(current.astype(np.float32).tobytes()).hexdigest()}
            print(key, json.dumps({"fit": {x: results[key]["metrics"][x] for x in ("front", "right")}, "topology": top}, ensure_ascii=False))
    receipt = {"purpose": "stronger and iterative image-guided B-spline FFD on fixed closed body", "source": {"path": str(BASE), "sha256": sha(BASE)},
               "views": {n: {"sha256": sha(VIEWS / f"{n}.png"), "bbox": b} for n, (_, b) in refs.items()},
               "fit_views": ["front", "right"], "withheld_verification_views": ["back", "left"],
               "registration": {"frozen_from_base": True, "details": regs, "projection": "front=(x,y), right(+X)=(-z,y)"},
               "roi": {"head_y": [prior.HEAD_START, 1.0], "feet_y": [0, prior.FEET_END], "torso_and_arms_preserved": True},
               "plans": plans, "results": results,
               "selection_rule": "Choose using fit-view regional IoU and valid topology before consulting withheld metrics.",
               "limitations": ["Silhouettes alone cannot recover a correct face, sole, or occluded rear anatomy.", "This FFD preserves faces and colors but cannot repair the underlying topology."]}
    (args.output / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(args.output / "receipt.json")

if __name__ == "__main__":
    main()
