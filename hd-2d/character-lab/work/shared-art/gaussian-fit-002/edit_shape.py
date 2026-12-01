"""Fit coherent silhouettes, then replace the local eye socket depth profile."""

import numpy as np
from scipy import linalg, ndimage, sparse, spatial

from surface import raster, fill_neighbors, sample, smooth, unit
from fit import contour_constraints, control_points, shape_metrics


def eye_region(xy):
    x, y = xy.T
    eye_a = ((x - 291) / 29)**2 + ((y - 166) / 25)**2
    eye_b = ((x - 355) / 29)**2 + ((y - 166) / 25)**2
    return 1 - smooth(0.20, 1, np.minimum(eye_a, eye_b))


def contour_gate(xy):
    x, y = xy.T
    middle_x = smooth(235, 269, x) * (1 - smooth(366, 402, x))
    face = middle_x * smooth(118, 145, y) * (1 - smooth(201, 229, y))
    # Outer hair, shoulders, clothing and the boots may move. The face is
    # handled explicitly in its own view coordinates.
    return 1 - face


def field_design(points, centers, radius, gate):
    neighbors = spatial.cKDTree(points).sparse_distance_matrix(spatial.cKDTree(centers), radius,
                                                               output_type="coo_matrix")
    r = neighbors.data / radius
    values = (1 - r)**4 * (1 + 4 * r) * gate[neighbors.row]
    basis = sparse.csr_matrix((values, (neighbors.row, neighbors.col)), shape=neighbors.shape)
    return basis, neighbors


def normals_after_field(points, normals, positions, centers, radius, basis, neighbors, gate, coefficients):
    r = neighbors.data / radius
    gradients = (-20 / radius**2 * (1 - r)**3 * gate[neighbors.row])[:, None] * (
        points[neighbors.row] - centers[neighbors.col])
    # Directional derivative in each axis of the same compact displacement.
    jac = np.tile(np.eye(3), (len(points), 1, 1))
    for axis in range(3):
        derivative = sparse.csr_matrix((gradients[:, axis], (neighbors.row, neighbors.col)),
                                       shape=basis.shape)
        jac[:, :, axis] += derivative @ coefficients
    tangent = unit(np.cross(normals, [0, 0, 1]) + (np.abs(normals[:, 2:3]) > 0.999) * [0, 1, 0])
    bitangent = np.cross(normals, tangent)
    moved_cross = np.cross(np.einsum("nij,nj->ni", jac, tangent),
                           np.einsum("nij,nj->ni", jac, bitangent))
    stretch = np.linalg.norm(moved_cross, axis=1)
    acceptable = (stretch > 0.20) & (np.einsum("ij,ij->i", moved_cross, normals) > 0)
    result = normals.copy()
    result[acceptable] = unit(moved_cross[acceptable])
    return result.astype(np.float32), {"moved_disks": int(np.any(points != positions, axis=1).sum()),
                                      "min_tangent_area_ratio": float(stretch.min()),
                                      "regularized_normal_count": int((~acceptable).sum())}


def fit_body(points, normals, cameras, references, initial_surfaces, strength=1.0, hair_only=False):
    front_xy = cameras["front"].project(points)
    gate = contour_gate(front_xy)
    # Give both the head and the full figure control points. The fit works in
    # world space, with one position update shared by all observed views.
    if hair_only:
        gate *= 1 - smooth(132, 172, front_xy[:, 1])
        centers = control_points(points[front_xy[:, 1] < 166], 76)
        radius = 0.053
    else:
        head = points[front_xy[:, 1] < 230]
        body = points[front_xy[:, 1] >= 230]
        centers = np.concatenate((control_points(head, 40), control_points(body, 68)), axis=0)
        radius = 0.105
    basis, neighbors = field_design(points, centers, radius, gate)
    width = centers.shape[0] * 3
    view_weight = {"front": 1.0, "right": 0.60, "back": 0.68, "left": 0.53}
    designs, goals = [], []
    diagnostics = {}
    for name, weight in view_weight.items():
        camera, target = cameras[name], references[name]["shape"]
        alpha = initial_surfaces[name].alpha
        edge_limit = 162 if hair_only else camera.height
        ids, blend, goal, confidence = contour_constraints(alpha, target, camera.project(points), edge_limit)
        local = np.sum(blend[..., None] * basis[ids.ravel()].toarray().reshape(len(ids), 4, -1), axis=1)
        y = front_xy[ids[:, 0], 1]
        head = y < 222
        view_part = np.where(head, 1.0, 0.64 if name in {"right", "left"} else 0.86)
        weight = np.sqrt(weight * view_part)
        local *= (confidence * weight)[:, None]
        direction = camera.pixel_matrix / camera.pixel_scale
        designs.append((local[:, None, :, None] * direction[None, :, None, :]).reshape(-1, width))
        goals.append((goal * weight[:, None] / camera.pixel_scale).ravel())
        diagnostics[name] = {"matched_contour_pixels": int(len(ids)),
                             "before": shape_metrics(alpha, target, edge_limit)}
    design, target = np.concatenate(designs), np.concatenate(goals)
    ridge = 1.10 * np.eye(width)
    coefficients = linalg.solve(design.T @ design + ridge, design.T @ target,
                                 assume_a="pos").reshape(-1, 3)
    coefficients *= 0.79 * strength
    displacement = basis @ coefficients
    # A whole-body contour edit is kept within 20 camera pixels. This keeps a
    # disagreement between generated sheets from tearing a limb or hairline.
    max_step = (11 if hair_only else 20) / cameras["front"].pixel_scale
    peak = np.max(np.linalg.norm(displacement, axis=1))
    if peak > max_step:
        factor = max_step / peak
        coefficients *= factor
        displacement *= factor
    positions = (points + displacement).astype(np.float32)
    new_normals, report = normals_after_field(points, normals, positions, centers, radius, basis,
                                             neighbors, gate, coefficients)
    report.update({"view_contours": diagnostics,
                   "max_displacement_px": float(np.max(np.linalg.norm(displacement, axis=1))
                                                * cameras["front"].pixel_scale)})
    return positions, new_normals, report


def correct_eye_depth(library, positions, normals, colors, sigma, camera, strength, bridge=False):
    surface = raster(library, positions, normals, colors, sigma, camera)
    y, x = np.indices(surface.alpha.shape)
    outer = (x >= 255) & (x < 385) & (y >= 135) & (y < 200)
    facing = normals[np.maximum(surface.disk, 0)] @ camera.direction
    supported = outer & (surface.alpha > 0.78) & (facing > 0.25)
    visible = fill_neighbors(surface.depth, supported)
    # Broad local closing fills the recess suggested by the cheek rather
    # than pushing the entire brow and nose towards the camera.
    depth_patch = ndimage.gaussian_filter(ndimage.grey_closing(visible, size=(23, 29)), 3.2)
    if bridge:
        brow = ndimage.gaussian_filter1d(np.median(visible[148:153], axis=0), 4.0)
        cheek = ndimage.gaussian_filter1d(np.median(visible[187:194], axis=0), 4.0)
        t = np.clip((y - 150) / 42, 0, 1)
        across_socket = brow[None, :] * (1 - t) + cheek[None, :] * t
        depth_patch = np.maximum(depth_patch, across_socket)
    xy = camera.project(positions)
    depths = positions @ camera.direction * camera.pixel_scale
    visibility = sample(visible, xy)
    lift_goal = sample(depth_patch, xy)
    exposed = smooth(-7, -2, depths - visibility)
    region = eye_region(xy) * exposed
    if bridge:
        region *= smooth(150, 158, xy[:, 1])
    correction = np.clip(lift_goal - depths, 0, 19) * region * strength
    result = positions + correction[:, None] / camera.pixel_scale * camera.direction
    dy, dx = np.gradient(depth_patch)
    right, down = camera.pixel_matrix / camera.pixel_scale
    desired = unit(camera.direction - sample(dx, xy)[:, None] * right - sample(dy, xy)[:, None] * down)
    blend = region * smooth(1, 9, correction) * 0.83
    corrected = unit(normals + blend[:, None] * (desired - normals))
    changed = correction > 0.05
    return result.astype(np.float32), corrected.astype(np.float32), {
        "moved_eye_disks": int(changed.sum()), "max_eye_lift_px": float(correction.max()),
        "median_moved_eye_lift_px": float(np.median(correction[changed])) if changed.any() else 0.0,
    }
