#!/usr/bin/env python3
"""Bounded local-surface hole repair experiments for LGM-style 14-field PLY.

This is deliberately a chart-level experiment.  It never discovers a defect: a
caller supplies the observed chart and the proposed fill samples.  Synthetic
mode makes that distinction measurable with a hidden accidental hole, an
intentional opening, a narrow feature and a curved multi-colour surface.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy.interpolate import BSpline
from scipy.spatial import cKDTree

try:
    import open3d as o3d
except ImportError:  # chart fitting remains usable in a lightweight environment
    o3d = None

FIELDS = ("x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
          "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3")
C0 = 0.28209479177387814


@dataclass(frozen=True)
class Chart:
    """A local parameter chart. ``target_mask`` labels intended fill samples."""
    observed_uv: np.ndarray
    observed_xyz: np.ndarray
    fill_uv: np.ndarray
    truth_xyz: np.ndarray | None = None
    observed_rows: np.ndarray | None = None
    target_mask: np.ndarray | None = None
    source_rows: np.ndarray | None = None
    donor_indices: np.ndarray | None = None
    origin: np.ndarray | None = None
    u_axis: np.ndarray | None = None
    v_axis: np.ndarray | None = None
    normal_axis: np.ndarray | None = None


def logistic(value: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(value, -60, 60)))


def logit(value: np.ndarray) -> np.ndarray:
    value = np.clip(value, 1e-5, 1 - 1e-5)
    return np.log(value / (1 - value))


def rgb_to_dc(rgb: np.ndarray) -> np.ndarray:
    return (np.clip(rgb, 0, 1) - .5) / C0


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_ply(path: Path) -> np.ndarray:
    blob = path.read_bytes()
    marker = b"end_header\n"
    end = blob.index(marker) + len(marker)
    header = blob[:end]
    count = int(header.split(b"element vertex ")[1].splitlines()[0])
    names = tuple(line.split()[-1].decode() for line in header.splitlines()
                  if line.startswith(b"property float "))
    if names != FIELDS:
        raise ValueError(f"expected LGM fields {FIELDS}, received {names}")
    rows = np.frombuffer(blob, dtype="<f4", offset=end)
    if rows.size != count * len(FIELDS):
        raise ValueError("truncated PLY rows")
    return rows.reshape(count, len(FIELDS)).copy()


def write_ply(path: Path, rows: np.ndarray) -> None:
    if rows.ndim != 2 or rows.shape[1] != len(FIELDS) or not np.isfinite(rows).all():
        raise ValueError("need finite N x 14 LGM rows")
    header = "ply\nformat binary_little_endian 1.0\n"
    header += f"element vertex {len(rows)}\n"
    header += "".join(f"property float {name}\n" for name in FIELDS)
    header += "end_header\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header.encode() + np.asarray(rows, dtype="<f4").tobytes())


def uniform_knots(control_count: int, degree: int = 3) -> np.ndarray:
    interior = np.linspace(0, 1, control_count - degree + 1)
    return np.r_[np.zeros(degree), interior, np.ones(degree)]


def bernstein(value: np.ndarray) -> np.ndarray:
    x = np.asarray(value)[:, None]
    return np.concatenate(((1-x)**3, 3*x*(1-x)**2, 3*x*x*(1-x), x**3), axis=1)


def bspline_basis(value: np.ndarray, controls: int) -> np.ndarray:
    return BSpline.design_matrix(np.clip(value, 0, 1), uniform_knots(controls), 3).toarray()


def tensor_basis(uv: np.ndarray, family: str, controls: int) -> np.ndarray:
    if family == "bezier":
        bu, bv = bernstein(uv[:, 0]), bernstein(uv[:, 1])
    elif family == "bspline":
        bu, bv = bspline_basis(uv[:, 0], controls), bspline_basis(uv[:, 1], controls)
    else:
        raise ValueError(family)
    return np.einsum("ni,nj->nij", bu, bv).reshape(len(uv), -1)


def fit_surface(chart: Chart, family: str, controls: int = 6, ridge: float = 1e-5) -> np.ndarray:
    """Regularized least-squares parameter surface evaluated at fill_uv."""
    controls = 4 if family == "bezier" else controls
    design = tensor_basis(chart.observed_uv, family, controls)
    # The normal equations make the weak smoothing prior explicit and repeatable.
    system = design.T @ design + ridge * np.eye(design.shape[1])
    control = np.linalg.solve(system, design.T @ chart.observed_xyz)
    return tensor_basis(chart.fill_uv, family, controls) @ control


def nearest_attributes(chart: Chart, xyz: np.ndarray) -> np.ndarray:
    rows = chart.observed_rows
    if rows is None:
        rows = default_rows(chart.observed_xyz, chart.observed_uv)
    if chart.donor_indices is not None:
        rows = rows[np.asarray(chart.donor_indices, dtype=int)]
    tree = cKDTree(chart.observed_xyz)
    distance, indices = tree.query(xyz, k=min(6, len(rows)))
    distance = np.atleast_2d(distance)
    indices = np.atleast_2d(indices)
    if distance.shape[0] != len(xyz):
        distance, indices = distance.T, indices.T
    weight = 1 / np.maximum(distance, 2e-4) ** 2
    weight /= weight.sum(axis=1, keepdims=True)
    added = (rows[indices] * weight[..., None]).sum(axis=1).astype(np.float32)
    added[:, :3] = xyz
    # Linear interpolation of a quaternion is only an initializer. Normalize it.
    norm = np.linalg.norm(added[:, 10:14], axis=1, keepdims=True)
    added[:, 10:14] /= np.maximum(norm, 1e-7)
    return added


def tangent_scales(rows: np.ndarray, chart: Chart, xyz: np.ndarray) -> np.ndarray:
    """Set anisotropic tangent/normal seeds from local chart spacing."""
    tree = cKDTree(chart.observed_xyz)
    distances, _ = tree.query(xyz, k=min(4, len(chart.observed_xyz)))
    spacing = np.median(np.atleast_2d(distances)[:, 1:], axis=1)
    tangent = np.clip(spacing * .55, 5e-4, .02)
    rows[:, 7] = np.log(tangent)
    rows[:, 8] = np.log(tangent)
    rows[:, 9] = np.log(np.clip(tangent * .12, 1e-4, .004))
    return rows


def quaternion_from_basis(x_axis: np.ndarray, y_axis: np.ndarray, z_axis: np.ndarray) -> np.ndarray:
    """wxyz quaternion from per-row orthonormal local Gaussian axes."""
    rotation = np.stack((x_axis, y_axis, z_axis), axis=2)
    out = np.empty((len(rotation), 4), float)
    trace = np.trace(rotation, axis1=1, axis2=2)
    positive = trace > 0
    root = np.sqrt(np.maximum(trace[positive] + 1, 1e-9)) * 2
    out[positive, 0] = .25 * root
    out[positive, 1] = (rotation[positive, 2, 1] - rotation[positive, 1, 2]) / root
    out[positive, 2] = (rotation[positive, 0, 2] - rotation[positive, 2, 0]) / root
    out[positive, 3] = (rotation[positive, 1, 0] - rotation[positive, 0, 1]) / root
    for axis in range(3):
        chosen = ~positive & (np.argmax(np.diagonal(rotation, axis1=1, axis2=2), axis=1) == axis)
        if not np.any(chosen):
            continue
        r = rotation[chosen]
        other = (axis + 1) % 3; last = (axis + 2) % 3
        root = np.sqrt(np.maximum(1 + r[:, axis, axis] - r[:, other, other] - r[:, last, last], 1e-9)) * 2
        out[chosen, 0] = (r[:, last, other] - r[:, other, last]) / root
        out[chosen, axis + 1] = .25 * root
        out[chosen, other + 1] = (r[:, other, axis] + r[:, axis, other]) / root
        out[chosen, last + 1] = (r[:, last, axis] + r[:, axis, last]) / root
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)


def parametric_frame(chart: Chart, family: str) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    epsilon = .002
    uv = chart.fill_uv
    def sample(delta_u: float, delta_v: float) -> np.ndarray:
        shifted = np.clip(uv + np.array([delta_u, delta_v]), 0, 1)
        clone = Chart(chart.observed_uv, chart.observed_xyz, shifted)
        return fit_surface(clone, family)
    du = sample(epsilon, 0) - sample(-epsilon, 0)
    dv = sample(0, epsilon) - sample(0, -epsilon)
    x_axis = du / np.maximum(np.linalg.norm(du, axis=1, keepdims=True), 1e-9)
    z_axis = np.cross(du, dv)
    z_axis /= np.maximum(np.linalg.norm(z_axis, axis=1, keepdims=True), 1e-9)
    y_axis = np.cross(z_axis, x_axis)
    y_axis /= np.maximum(np.linalg.norm(y_axis, axis=1, keepdims=True), 1e-9)
    return x_axis, y_axis, z_axis


def default_rows(xyz: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """Finite canonical 14-field PLY rows for the controlled synthetic fixture."""
    rows = np.zeros((len(xyz), len(FIELDS)), np.float32)
    rows[:, :3] = xyz
    rgb = np.c_[.25 + .7 * uv[:, 0], .2 + .6 * uv[:, 1], .85 - .45 * uv[:, 0]]
    rows[:, 3:6] = rgb_to_dc(rgb)
    rows[:, 6] = logit(np.full(len(rows), .85))
    rows[:, 7:10] = np.log(.012)
    rows[:, 10] = 1
    return rows


def axis_chart(source_rows: np.ndarray, donor_indices: np.ndarray, fill_uv: np.ndarray,
               origin: np.ndarray, u_axis: np.ndarray, v_axis: np.ndarray,
               normal_axis: np.ndarray, truth_xyz: np.ndarray | None = None) -> Chart:
    """Build a chart from explicit world axes.

    ``u_axis`` and ``v_axis`` are the selected world directions, while
    ``normal_axis`` is the direction used to raycast Poisson at the same query
    sites. Axes are normalized here. UV is normalized to the supplied donors,
    so all surface fits have stable unit-domain regularization even for a .1
    world-unit underarm window.
    """
    rows = np.asarray(source_rows, np.float32)
    ids = np.asarray(donor_indices, dtype=int)
    if rows.ndim != 2 or rows.shape[1] != 14 or ids.ndim != 1:
        raise ValueError("source_rows and donor_indices contract")
    axes = [np.asarray(axis, float) for axis in (u_axis, v_axis, normal_axis)]
    axes = [axis / np.linalg.norm(axis) for axis in axes]
    if abs(np.dot(axes[0], axes[1])) > 1e-4 or abs(np.dot(axes[0], axes[2])) > 1e-4 or abs(np.dot(axes[1], axes[2])) > 1e-4:
        raise ValueError("chart axes must be orthogonal")
    points = rows[ids, :3]
    local = np.c_[(points - origin) @ axes[0], (points - origin) @ axes[1]]
    low, high = local.min(0), local.max(0)
    span = np.maximum(high - low, 1e-7)
    observed_uv = (local - low) / span
    fill_uv = np.asarray(fill_uv, float)
    if np.any((fill_uv < 0) | (fill_uv > 1)):
        raise ValueError("fill_uv must be normalized into [0,1]")
    return Chart(observed_uv, points, fill_uv, truth_xyz, rows, np.ones(len(fill_uv), bool),
                 rows, ids, np.asarray(origin, float), axes[0], axes[1], axes[2])


def poisson_fill(chart: Chart) -> np.ndarray:
    if o3d is None:
        raise RuntimeError("Open3D is required for the Poisson candidate")
    pcd = o3d.geometry.PointCloud(o3d.utility.Vector3dVector(chart.observed_xyz))
    pcd.estimate_normals(o3d.geometry.KDTreeSearchParamHybrid(radius=.08, max_nn=30))
    pcd.orient_normals_consistent_tangent_plane(20)
    mesh, density = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(
        pcd, depth=6, scale=1.05, linear_fit=False, n_threads=-1)
    vertices = np.asarray(mesh.vertices)
    if chart.origin is not None:
        # Query every method on the same fill sites.  A ray begins well outside
        # the local data and returns the first Poisson isosurface intersection.
        observed_local_u = (chart.observed_xyz - chart.origin) @ chart.u_axis
        observed_local_v = (chart.observed_xyz - chart.origin) @ chart.v_axis
        lo = np.array([observed_local_u.min(), observed_local_v.min()])
        span = np.maximum(np.array([observed_local_u.max(), observed_local_v.max()]) - lo, 1e-7)
        plane = (chart.origin + (lo[0] + chart.fill_uv[:, 0] * span[0])[:, None] * chart.u_axis +
                 (lo[1] + chart.fill_uv[:, 1] * span[1])[:, None] * chart.v_axis)
        normal_extent = np.max(np.abs((chart.observed_xyz - chart.origin) @ chart.normal_axis)) + .1
        ray_origins = np.vstack((plane - normal_extent * chart.normal_axis,
                                 plane + normal_extent * chart.normal_axis))
        ray_directions = np.vstack((np.broadcast_to(chart.normal_axis, plane.shape),
                                    np.broadcast_to(-chart.normal_axis, plane.shape)))
        rays = np.c_[ray_origins, ray_directions]
        scene = o3d.t.geometry.RaycastingScene()
        scene.add_triangles(o3d.t.geometry.TriangleMesh.from_legacy(mesh))
        cast = scene.cast_rays(o3d.core.Tensor(rays.astype(np.float32)))
        hits = cast["t_hit"].numpy()
        candidates = ray_origins + hits[:, None] * ray_directions
        # A method-independent local donor prediction decides which closed
        # Poisson intersection belongs to the nearby observed sheet.
        distance, nearby = cKDTree(chart.observed_uv).query(chart.fill_uv, k=min(6, len(chart.observed_uv)))
        distance, nearby = np.atleast_2d(distance), np.atleast_2d(nearby)
        weight = 1 / np.maximum(distance, 1e-4) ** 2
        weight /= weight.sum(axis=1, keepdims=True)
        expected = (chart.observed_xyz[nearby] * weight[..., None]).sum(axis=1)
        front, back = candidates[:len(plane)], candidates[len(plane):]
        front_ok, back_ok = np.isfinite(hits[:len(plane)]), np.isfinite(hits[len(plane):])
        select_back = back_ok & (~front_ok | (np.linalg.norm(back - expected, axis=1) < np.linalg.norm(front - expected, axis=1)))
        chosen = front.copy()
        chosen[select_back] = back[select_back]
        valid = front_ok | back_ok
        normal_all = cast["primitive_normals"].numpy()[:len(plane)]
        normal_all[select_back] = cast["primitive_normals"].numpy()[len(plane):][select_back]
        normal = normal_all[valid]
        normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
        return chosen[valid], normal
    # Convert only vertices whose chart coordinate falls inside the supplied fill mask.
    uv_tree = cKDTree(chart.observed_xyz)
    _, nearby = uv_tree.query(vertices)
    centre = chart.observed_uv[nearby]
    u0, v0 = chart.fill_uv.min(axis=0); u1, v1 = chart.fill_uv.max(axis=0)
    keep = ((centre[:, 0] >= u0) & (centre[:, 0] <= u1) &
            (centre[:, 1] >= v0) & (centre[:, 1] <= v1))
    # Cap count to shared surface-splat density and use deterministic ordering.
    picked = vertices[keep]
    if len(picked) > len(chart.fill_uv):
        chosen = np.linspace(0, len(picked) - 1, len(chart.fill_uv), dtype=int)
        picked = picked[chosen]
    mesh.compute_vertex_normals()
    normals = np.asarray(mesh.vertex_normals)[keep]
    if len(normals) > len(chart.fill_uv):
        normals = normals[chosen]
    return picked, normals


def scale_expansion(rows: np.ndarray, factor: float = 1.35, indices: np.ndarray | None = None) -> np.ndarray:
    output = rows.copy()
    if indices is None:
        output[:, 7:10] += np.log(factor)
    else:
        output[np.asarray(indices, dtype=int), 7:10] += np.log(factor)
    return output


def repair(chart: Chart, method: str) -> np.ndarray:
    """Return only new valid 14-field rows for one local surface method.

    Callers retain their frozen full PLY and append the returned rows. ``fill_uv``
    is normalized over the selected donor footprint when built by ``axis_chart``.
    Its selection is intentionally caller-owned, allowing per-region radius and
    local-coverage gates to be recorded before calling this function.
    """
    if method == "poisson":
        fill, normal = poisson_fill(chart)
    elif method in ("bezier", "bspline"):
        fill = fit_surface(chart, method)
    else:
        raise ValueError("repair method must be poisson, bezier, or bspline")
    if len(fill) == 0:
        return np.empty((0, 14), np.float32)
    rows = tangent_scales(nearest_attributes(chart, fill), chart, fill)
    if method in ("bezier", "bspline"):
        x_axis, y_axis, normal = parametric_frame(chart, method)
    else:
        x_axis = np.cross(np.broadcast_to(chart.normal_axis if chart.normal_axis is not None else np.array([0., 1., 0.]), normal.shape), normal)
        failed = np.linalg.norm(x_axis, axis=1) < 1e-7
        x_axis[failed] = np.cross(np.array([1., 0., 0.]), normal[failed])
        x_axis /= np.maximum(np.linalg.norm(x_axis, axis=1, keepdims=True), 1e-9)
        y_axis = np.cross(normal, x_axis)
    rows[:, 10:14] = quaternion_from_basis(x_axis, y_axis, normal)
    return rows


def evaluate(fill: np.ndarray, chart: Chart, seconds: float, additions: int) -> dict:
    metrics: dict[str, float | int | None] = {"seconds": seconds, "addedGaussians": additions}
    if chart.truth_xyz is not None:
        if len(fill) == 0:
            metrics.update({"fillToTruthMean": None, "fillToTruthP95": None,
                            "truthToFillMean": None, "truthToFillP95": None})
            return metrics
        tree = cKDTree(chart.truth_xyz)
        d, _ = tree.query(fill)
        reverse, _ = cKDTree(fill).query(chart.truth_xyz)
        metrics.update({"fillToTruthMean": float(d.mean()), "fillToTruthP95": float(np.quantile(d, .95)),
                        "truthToFillMean": float(reverse.mean()), "truthToFillP95": float(np.quantile(reverse, .95))})
    else:
        metrics.update({"fillToTruthMean": None, "fillToTruthP95": None,
                        "truthToFillMean": None, "truthToFillP95": None})
    return metrics


def run_chart(chart: Chart, output: Path, methods: tuple[str, ...] =
              ("baseline", "scale", "poisson", "bezier", "bspline")) -> dict:
    """Write valid PLYs. Additive methods have the input rows as byte-identical prefix."""
    output.mkdir(parents=True, exist_ok=False)
    source = chart.source_rows
    if source is None:
        source = chart.observed_rows if chart.observed_rows is not None else default_rows(chart.observed_xyz, chart.observed_uv)
    source = np.asarray(source, np.float32)
    if source.ndim != 2 or source.shape[1] != 14:
        raise ValueError("source_rows must have 14 fields")
    if chart.donor_indices is None and len(source) != len(chart.observed_xyz):
        raise ValueError("source_rows without donor_indices must match observed_xyz")
    if chart.donor_indices is not None and len(chart.donor_indices) != len(chart.observed_xyz):
        raise ValueError("donor_indices must map every observed chart sample")
    write_ply(output / "input.ply", source)
    result: dict[str, object] = {"inputRows": len(source), "inputSha256": sha256(output / "input.ply"), "methods": {}}
    for method in methods:
        started = time.perf_counter()
        if method == "baseline":
            candidate, additions = source, 0
        elif method == "scale":
            candidate, additions = scale_expansion(source, indices=chart.donor_indices), 0
        else:
            added = repair(chart, method)
            candidate, additions = np.vstack((source, added)), len(added)
            if not np.array_equal(candidate[:len(source)].view(np.uint8), source.view(np.uint8)):
                raise AssertionError("additive candidate changed source prefix")
        elapsed = time.perf_counter() - started
        path = output / f"{method}.ply"
        write_ply(path, candidate)
        measurement = evaluate(candidate[len(source):, :3] if additions else np.empty((0, 3)),
                               chart, elapsed, additions)
        measurement.update({"rows": len(candidate), "sha256": sha256(path),
                            "sourcePrefixExact": bool(np.array_equal(
                                read_ply(path)[:len(source)].view(np.uint8), source.view(np.uint8))),
                            "additionRange": [len(source), len(candidate)]})
        if additions:
            write_ply(output / f"{method}-added-only.ply", candidate[len(source):])
        result["methods"][method] = measurement
    np.savez_compressed(output / "chart.npz", observed_uv=chart.observed_uv, observed_xyz=chart.observed_xyz,
                        fill_uv=chart.fill_uv, truth_xyz=chart.truth_xyz if chart.truth_xyz is not None else np.empty((0, 3)),
                        target_mask=chart.target_mask if chart.target_mask is not None else np.ones(len(chart.fill_uv), bool),
                        donor_indices=chart.donor_indices if chart.donor_indices is not None else np.arange(len(chart.observed_xyz)),
                        source_rows=source,
                        origin=chart.origin if chart.origin is not None else np.empty(0),
                        u_axis=chart.u_axis if chart.u_axis is not None else np.empty(0),
                        v_axis=chart.v_axis if chart.v_axis is not None else np.empty(0),
                        normal_axis=chart.normal_axis if chart.normal_axis is not None else np.empty(0))
    (output / "metrics.json").write_text(json.dumps(result, indent=2) + "\n")
    return result


def fixture(resolution: int = 50) -> Chart:
    """Known curved ground truth with blind accidental hole and excluded real opening/thin ridge."""
    values = np.linspace(0, 1, resolution)
    u, v = np.meshgrid(values, values, indexing="ij")
    uv = np.c_[u.ravel(), v.ravel()]
    xyz = np.c_[2 * (uv[:, 0] - .5), 2 * (uv[:, 1] - .5),
                .22 * np.sin(np.pi * uv[:, 0]) * np.cos(np.pi * uv[:, 1]) +
                .055 * np.exp(-((uv[:, 0] - .78) / .035) ** 2)]
    # Accidental 2.5D patch is withheld. A separate round opening is deliberately
    # excluded from both fill target and surface result, testing overfill control.
    accidental = ((uv[:, 0] - .43) / .13) ** 2 + ((uv[:, 1] - .56) / .11) ** 2 < 1
    opening = (uv[:, 0] - .18) ** 2 + (uv[:, 1] - .27) ** 2 < .07 ** 2
    observed = ~(accidental | opening)
    fill = uv[accidental]
    rows = default_rows(xyz[observed], uv[observed])
    rows[:, 7:10] = np.log(1.15 / (resolution - 1))
    rows[:, 2] += .0025 * np.sin(17 * uv[observed, 0] + 11 * uv[observed, 1])
    return axis_chart(rows, np.arange(len(rows)), fill, np.zeros(3),
                      np.array([1., 0., 0.]), np.array([0., 1., 0.]),
                      np.array([0., 0., 1.]), xyz[accidental])


def write_fixture_truth(output: Path, resolution: int) -> None:
    """Truth and class labels for fixed orthographic/projected-pixel evaluation.

    Class 1 is the intentionally hidden accidental patch, class 2 is background
    through the genuine opening, and class 3 is the observed narrow ridge.
    """
    values = np.linspace(0, 1, resolution)
    u, v = np.meshgrid(values, values, indexing="ij")
    uv = np.c_[u.ravel(), v.ravel()]
    xyz = np.c_[2 * (uv[:, 0] - .5), 2 * (uv[:, 1] - .5),
                .22 * np.sin(np.pi * uv[:, 0]) * np.cos(np.pi * uv[:, 1]) +
                .055 * np.exp(-((uv[:, 0] - .78) / .035) ** 2)]
    accidental = ((uv[:, 0] - .43) / .13) ** 2 + ((uv[:, 1] - .56) / .11) ** 2 < 1
    opening = (uv[:, 0] - .18) ** 2 + (uv[:, 1] - .27) ** 2 < .07 ** 2
    ridge = (np.abs(uv[:, 0] - .78) < .03) & ~opening & ~accidental
    # A genuine opening is absent from the ground-truth surface on purpose.
    surface = ~opening
    rows = default_rows(xyz[surface], uv[surface])
    rows[:, 7:10] = np.log(1.15 / (resolution - 1))
    write_ply(output / "truth.ply", rows)
    labels = np.zeros(len(uv), np.uint8)
    labels[accidental] = 1
    labels[opening] = 2
    labels[ridge] = 3
    np.savez_compressed(output / "samples.npz", xyz=xyz, uv=uv, class_id=labels,
                        class_names=np.array(["existing_surface", "accidental_missing_truth",
                                              "intentional_opening_background", "thin_existing_ridge"]),
                        orthographic_extent=np.array([[-1.08, 1.08], [-1.08, 1.08], [-.30, .34]], np.float32))


def load_chart(path: Path) -> Chart:
    data = np.load(path, allow_pickle=False)
    truth = data["truth_xyz"] if "truth_xyz" in data and data["truth_xyz"].size else None
    rows = data["observed_rows"] if "observed_rows" in data else None
    mask = data["target_mask"] if "target_mask" in data else None
    source = data["source_rows"] if "source_rows" in data else None
    donors = data["donor_indices"] if "donor_indices" in data else None
    frame = [data[name] if name in data and data[name].size else None
             for name in ("origin", "u_axis", "v_axis", "normal_axis")]
    return Chart(data["observed_uv"], data["observed_xyz"], data["fill_uv"], truth, rows, mask, source, donors, *frame)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    synthetic = sub.add_parser("synthetic"); synthetic.add_argument("--output", type=Path, required=True)
    synthetic.add_argument("--resolution", type=int, default=50)
    chart = sub.add_parser("chart"); chart.add_argument("--chart", type=Path, required=True)
    chart.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    source = fixture(args.resolution) if args.command == "synthetic" else load_chart(args.chart)
    result = run_chart(source, args.output)
    if args.command == "synthetic":
        write_fixture_truth(args.output, args.resolution)
        result["syntheticTruth"] = {"ply": "truth.ply", "samples": "samples.npz",
            "orthographicExtent": [[-1.08, 1.08], [-1.08, 1.08], [-.30, .34]],
            "classes": ["existing_surface", "accidental_missing_truth", "intentional_opening_background", "thin_existing_ridge"]}
        (args.output / "metrics.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
