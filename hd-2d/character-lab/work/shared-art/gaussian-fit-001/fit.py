"""Fit a localized deformation field and surface colors to two source views."""

import numpy as np
from scipy import ndimage, spatial, linalg

from surfels import sample_image, silhouette, unit


FIT_VIEWS = ("front", "right")
ALPHA_THRESHOLD = 0.5


def contour(mask, y_end):
    edge = mask & ~ndimage.binary_erosion(mask)
    edge[y_end:] = False
    return np.argwhere(edge)


def shape_metrics(alpha, target, y_end):
    mask = alpha >= ALPHA_THRESHOLD
    actual = contour(mask, y_end)
    expected = contour(target, y_end)
    if not len(actual) or not len(expected):
        raise ValueError("Empty silhouette contour")
    a_to_b = spatial.cKDTree(expected).query(actual)[0]
    b_to_a = spatial.cKDTree(actual).query(expected)[0]
    error = np.r_[a_to_b, b_to_a]
    a, b = mask[:y_end], target[:y_end]
    return {"iou": float((a & b).sum() / (a | b).sum()),
            "contour_mean_px": float(error.mean()),
            "contour_p95_px": float(np.quantile(error, 0.95))}


def taper(front_y):
    amount = np.clip((237 - front_y) / 22, 0, 1)
    return amount**2 * (3 - 2 * amount)


def spatial_weights(points, centers, radius):
    r = spatial.distance.cdist(points, centers) / radius
    return np.maximum(1 - r, 0)**4 * (1 + 4 * r)


def control_points(points, count):
    selected = [np.argmin(points[:, 2])]
    distance = np.full(len(points), np.inf)
    for _ in range(count - 1):
        distance = np.minimum(distance, np.linalg.norm(points - points[selected[-1]], axis=1))
        selected.append(np.argmax(distance))
    return points[selected]


def contour_constraints(alpha, target, projected, target_end):
    actual_yx = contour(alpha >= ALPHA_THRESHOLD, target_end)
    desired_yx = contour(target, target_end)
    actual_tree = spatial.cKDTree(actual_yx)
    error, match = spatial.cKDTree(desired_yx).query(actual_yx)
    reverse_error, reverse_match = actual_tree.query(desired_yx)
    observed = np.concatenate((actual_yx, actual_yx[reverse_match]))[:, ::-1]
    desired = np.concatenate((desired_yx[match], desired_yx))[:, ::-1]
    error = np.r_[error, reverse_error]
    # Retain meaningful residuals and bound the effect of unmatched features.
    selected = (error > 0.75) & (error < 34)
    observed, desired, error = observed[selected], desired[selected], error[selected]
    distance, indices = spatial.cKDTree(projected).query(observed, k=4)
    local = 1 / np.maximum(distance, 0.7)**2
    local /= local.sum(axis=1, keepdims=True)
    weight = np.sqrt(np.minimum(1.0, 7 / error))
    return indices, local, (desired - observed) * weight[:, None], weight


def advect_normals(points, normals, centers, radius, coefficients, gate, front_camera):
    # Move two infinitesimal tangents through the same local deformation field.
    tangent = unit(np.cross(normals, [0, 0, 1]) + (np.abs(normals[:, 2:3]) > 0.999) * [0, 1, 0])
    bitangent = np.cross(normals, tangent)
    step = 0.0001
    origin = (spatial_weights(points, centers, radius) @ coefficients) * gate[:, None]
    transformed = []
    for axis in (tangent, bitangent):
        shifted = points + axis * step
        weights = spatial_weights(shifted, centers, radius)
        displacement = (weights @ coefficients) * taper(front_camera.project(shifted)[:, 1:2])
        transformed.append(axis + (displacement - origin) / step)
    return unit(np.cross(*transformed))


def fit_shape(surfels, cameras, references, iterations):
    initial = surfels.points
    front_y = cameras["front"].project(initial)[:, 1]
    active = front_y < 237
    points = initial[active].astype(np.float64)
    normals = surfels.normals[active].astype(np.float64)
    gate = taper(front_y[active])
    # Compact support in world units at two scales; only a small number of
    # shared offsets are optimized, while the disks keep their sample IDs.
    stages = ((34, 0.104), (68, 0.071))
    moved, rotated = points.copy(), normals.copy()
    history = []

    def diagnostics(candidate, candidate_normals):
        images = {name: silhouette(candidate, candidate_normals, surfels.sigma, cameras[name])
                  for name in FIT_VIEWS}
        metrics = {name: shape_metrics(images[name], references[name]["shape"],
                                       references[name]["shape_end"]) for name in FIT_VIEWS}
        score = np.mean([m["contour_mean_px"] for m in metrics.values()])
        return images, metrics, score

    images, metrics, score = diagnostics(moved, rotated)
    history.append({"stage": "sampled", "metrics": metrics})
    deformations = []
    for count, radius in stages:
        centers = control_points(points, count)
        basis = spatial_weights(points, centers, radius) * gate[:, None]
        base = moved.copy()
        coefficients = np.zeros((count, 3))
        for _ in range(iterations):
            designs, goals = [], []
            for name in FIT_VIEWS:
                camera, ref = cameras[name], references[name]
                ids, weights, goals_xy, strength = contour_constraints(
                    images[name], ref["shape"], camera.project(moved), ref["shape_end"])
                local = np.einsum("ij,ijk->ik", weights, basis[ids])
                normalized = camera.pixel_matrix / camera.pixel_scale
                designs.append(((local * strength[:, None])[:, None, :, None]
                                * normalized[None, :, None, :]).reshape(len(ids) * 2, count * 3))
                goals.append((goals_xy / camera.pixel_scale).ravel())
            design = np.concatenate(designs)
            goal = np.concatenate(goals)
            ridge = 0.40 if count == 34 else 0.55
            delta = linalg.solve(design.T @ design + ridge * np.eye(count * 3),
                                 design.T @ goal - ridge * coefficients.ravel(),
                                 assume_a="pos").reshape(count, 3)
            accepted = False
            for fraction in (0.75, 0.38, 0.19):
                trial = coefficients + delta * fraction
                candidate = base + basis @ trial
                if np.max(np.linalg.norm(candidate - points, axis=1)) > 0.067:
                    continue
                candidate_images, candidate_metrics, candidate_score = diagnostics(candidate, normals)
                if candidate_score + 0.015 < score:
                    moved, coefficients = candidate, trial
                    images, score = candidate_images, candidate_score
                    history.append({"stage": count, "metrics": candidate_metrics, "step": fraction})
                    accepted = True
                    break
            if not accepted:
                break
        deformations.append((centers, radius, coefficients))

    for centers, radius, coefficients in deformations:
        rotated = advect_normals(points, rotated, centers, radius, coefficients, gate, cameras["front"])
    fitted_points, fitted_normals = initial.copy(), surfels.normals.copy()
    fitted_points[active], fitted_normals[active] = moved, rotated
    return fitted_points, fitted_normals, active, history


def fit_color(surfels, points, normals, active, cameras, references, depth_maps):
    indices = np.flatnonzero(active)
    initial = surfels.colors[indices]
    surface = points[indices]
    colors, details, weights = [], [], []
    for name in FIT_VIEWS:
        camera, ref = cameras[name], references[name]
        xy = camera.project(surface)
        distance = ndimage.distance_transform_edt(ref["color_region"])
        interior = sample_image(distance[..., None], xy)[:, 0]
        rgb = sample_image(ref["rgb_linear"], xy)
        # Fill inward from valid paint before blurring. Bright backgrounds
        # should never bleed through the head perimeter.
        nearest = ndimage.distance_transform_edt(~ref["color_region"], return_distances=False,
                                                 return_indices=True)
        filled = ref["rgb_linear"][tuple(nearest)]
        low = sample_image(ndimage.gaussian_filter(filled, (1.35, 1.35, 0)), xy)
        x = np.clip(np.rint(xy[:, 0]).astype(int), 0, camera.width - 1)
        y = np.clip(np.rint(xy[:, 1]).astype(int), 0, camera.height - 1)
        depth = surface @ camera.direction
        depth_slack = np.clip((depth + 0.012 - depth_maps[name][y, x]) / 0.009, 0, 1)
        grazing = np.clip((normals[indices] @ camera.direction - 0.20) / 0.63, 0, 1)
        weight = grazing**2 * depth_slack * np.clip(interior / 5, 0, 1)
        if name == "front":
            weight *= 1.35
        colors.append(low)
        details.append(rgb - low)
        weights.append(weight)

    strengths = np.stack(weights, axis=1)
    total = strengths.sum(axis=1)
    color = np.stack(colors, axis=1)
    detail = np.stack(details, axis=1)
    base = (color * strengths[..., None]).sum(axis=1) / np.maximum(total[:, None], 1e-8)
    index = strengths.argmax(axis=1)
    dominant = detail[np.arange(len(indices)), index]
    strength = np.clip(total / 0.68, 0, 1) * 0.82
    result = surfels.colors.copy()
    base_layer, detail_layer = result.copy(), np.zeros_like(result)
    base_layer[indices] = initial * (1 - strength[:, None]) + base * strength[:, None]
    detail_layer[indices] = dominant * strength[:, None]
    result[indices] = np.clip(base_layer[indices] + detail_layer[indices], 0, 1)
    return result, base_layer, detail_layer, int(np.count_nonzero(strength > 0))
