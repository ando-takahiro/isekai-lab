"""Shade Gaussian surface intersections with artwork sampled at pixel resolution."""

from dataclasses import dataclass

import numpy as np
from scipy import ndimage

from surface import fill_neighbors, sample, smooth, srgb
from eye_decal import enabled as decal_enabled, receive_eyes, repair_skin_fringe


@dataclass
class PaintChart:
    camera: object
    raw: np.ndarray
    base: np.ndarray
    distance_outside: np.ndarray
    nearest_depth: np.ndarray
    range_to_depth: np.ndarray
    eye_position: np.ndarray | None
    eye_shift: np.ndarray


def prepare_charts(paint, surfaces, coherent=False, shared_eyes=False):
    charts = {}
    for name, image in paint.items():
        surface = surfaces[name]
        canonical = image["raw_mask"].copy()
        eye_position, eye_shift = None, np.zeros(2)
        if coherent:
            yy, xx = np.indices(canonical.shape)
            if name in {"front", "back"}:
                # The medallion is attached to the absent cape, including in
                # the pixels whose gold hue passes red-fabric segmentation.
                canonical &= ~((yy > 208) & (yy < 254) & (xx > 259) & (xx < 366))
            else:
                canonical &= ~((yy > 211) & (yy < 249))
                source_x, source_y = (257.70, 181.20) if name == "right" else (376.03, 174.34)
                desired_x, desired_y = source_x, source_y
                if shared_eyes:
                    # Both side illustrations are registered to the same eye
                    # marked on the frontal 3D surface.
                    frontal_x = 342 if name == "right" else 300
                    world_eye = surfaces["front"].positions((np.array([174]), np.array([frontal_x])))
                    projected_x, projected_y = surface.camera.project(world_eye)[0]
                    desired_x = float(projected_x)
                    desired_y += float(np.clip(projected_y - source_y, -8, 8))
                rows = range(round(desired_y) - 2, round(desired_y) + 3)
                fg = [np.flatnonzero(surface.alpha[row] > 0.74) for row in rows]
                if all(len(row) for row in fg):
                    target_x = (max(desired_x, float(np.median([row[0] for row in fg])) + 10)
                                if name == "right" else
                                min(desired_x, float(np.median([row[-1] for row in fg])) - 10))
                    eye_shift = np.array([np.clip(target_x - source_x, -16, 16), desired_y - source_y])
                    eye_position = np.array([source_x, source_y]) + eye_shift
        valid = ndimage.binary_erosion(canonical, iterations=3)
        # Retain the artwork's internal ink. Sample only padded interior
        # color at the outer contour, where the renderer supplies ink.
        rgb = fill_neighbors(image["raw_rgb"], valid)
        base = ndimage.gaussian_filter(rgb, (1.9, 1.9, 0))
        visible = surface.alpha > 0.62
        charts[name] = PaintChart(
            surface.camera, rgb.astype(np.float32), base.astype(np.float32),
            ndimage.distance_transform_edt(~valid),
            fill_neighbors(surface.depth, visible), ndimage.distance_transform_edt(~visible),
            eye_position, eye_shift,
        )
    return charts


def fill_small_holes(mask):
    holes = ndimage.binary_fill_holes(mask) & ~mask
    labels, _ = ndimage.label(holes)
    size = np.bincount(labels.ravel())
    return mask | (holes & (size[labels] < 34))


def draw_ink(rgba, opacity=0.78, width=2.15):
    alpha = rgba[..., 3]
    body = fill_small_holes(alpha > 0.47)
    # Interior holes from tangent sampling are kept out of the ink layer.
    coverage = smooth(0.12, 0.84, alpha)
    coverage[body] = np.maximum(coverage[body], 0.91)
    near = fill_neighbors(rgba[..., :3], alpha > 0.52)
    rgba[..., :3] = np.where((alpha > 0.52)[..., None], rgba[..., :3], near)
    inside = ndimage.distance_transform_edt(body)
    ink = opacity * (1 - smooth(width * 0.43, width + 1.1, inside))
    ink_tint = np.array([0.122, 0.072, 0.082])
    rgba[..., :3] = rgba[..., :3] * (1 - ink[..., None]) + ink_tint * ink[..., None]
    rgba[..., 3] = coverage
    return rgba


def chart_samples(chart, direction, world, normals):
    xy = chart.camera.project(world)
    dot = normals @ chart.camera.direction
    azimuth = max(float(direction @ chart.camera.direction), 0)
    expected_depth = sample(chart.nearest_depth, xy)
    depth = world @ chart.camera.direction * chart.camera.pixel_scale
    delta = expected_depth - depth
    paint_xy = xy.copy()
    if chart.eye_position is not None:
        delta_xy = (xy - chart.eye_position) / [33, 27]
        falloff = np.exp(-1.15 * (delta_xy**2).sum(axis=1))
        paint_xy -= falloff[:, None] * chart.eye_shift
    reference = 1 - smooth(2, 13, sample(chart.distance_outside, paint_xy))
    visible = (1 - smooth(2.5, 16, delta)) * (1 - smooth(0, 8, sample(chart.range_to_depth, xy)))
    # Stronger authority at the aligned view. Side samples on the visible
    # shoulder and temple still contribute as the camera turns.
    weight = np.maximum(dot, 0)**1.35 * (0.18 + 1.28 * azimuth**3) * visible * reference
    return sample(chart.raw, paint_xy), sample(chart.base, paint_xy), weight


def face_confidence(front_xy, rgb):
    x, y = front_xy.T
    mid = ((x - 323) / 67)**2 + ((y - 178) / 47)**2
    red, green, blue = rgb.T
    # Skin, light eye whites, blue irises and ink of the target chart.
    skin = (red > 0.46) & (green > 0.45 * red) & (blue > 0.30 * red)
    iris = (blue > 0.26) & (blue > 1.18 * red)
    eyes = ((x - 295) / 28)**2 + ((y - 171) / 23)**2 < 1
    eyes |= ((x - 351) / 28)**2 + ((y - 169) / 23)**2 < 1
    return (1 - smooth(0.72, 1.1, mid)) * (skin | iris | eyes)


def blend_shared_face(front_xy, side_xy, forward, front_index, side_index, raw, low, weight, side):
    frontal = raw[:, front_index]
    profile = raw[:, side_index]
    face_front = face_confidence(front_xy, frontal)
    side_x, side_y = side_xy.T
    ear_x = 298 if side == "right" else 340
    skin = (profile[:, 0] > 0.53) & (profile[:, 1] > profile[:, 0] * 0.49)
    skin &= profile[:, 2] > profile[:, 0] * 0.31
    cheek = 1 - smooth(0.52, 1.15, ((side_x - ear_x) / 56)**2 + ((side_y - 185) / 38)**2)
    face_side = np.maximum(cheek * skin, 1 - smooth(0.60, 1.20, (
        (side_x - (270 if side == "right" else 358)) / 54)**2 + ((side_y - 174) / 37)**2))
    side_share = 1 - smooth(0.27, 0.82, forward)
    f = face_front * smooth(0.008, 0.18, weight[:, front_index]) * (1 - side_share)
    s = face_side * smooth(0.005, 0.15, weight[:, side_index]) * side_share
    side_clean = cheek * skin * (1 - smooth(0.77, 0.96, forward)) * 0.84
    s = np.maximum(s, side_clean * smooth(0.008, 0.11, weight[:, side_index]))
    total = f + s
    proportion = f / np.maximum(total, 1e-7)
    base = low[:, front_index] * proportion[:, None] + low[:, side_index] * (1 - proportion[:, None])
    # Strongly prefer one drawing's fine ink. Broad skin paint crosses the
    # angle range continuously, and the eye positions share a surface mark.
    detail_weight = smooth(0.32, 0.68, proportion)
    detail = ((frontal - low[:, front_index]) * detail_weight[:, None]
              + (profile - low[:, side_index]) * (1 - detail_weight[:, None]))
    strength = np.clip(total, 0, 1)
    return np.clip(base + detail, 0, 1), strength


def paint_surface(surface, points, normals, charts, atlas=None, shared_eyes=False, clean_cheek=False,
                  decals=None, clean_eye_fringe=False, fringe_strength=0.0):
    yx = np.where(surface.disk >= 0)
    ids = surface.disk[yx]
    world = surface.positions(yx)
    world_normals = normals[ids]
    underlay = srgb(surface.rgba[..., :3] / np.maximum(surface.alpha[..., None], 1e-6))
    layers = [chart_samples(chart, surface.camera.direction, world, world_normals) for chart in charts.values()]
    raw, low, weight = (np.stack(parts, axis=1) for parts in zip(*layers))
    # Preserve paint detail with a single source at each point. Mixing low
    # frequencies softens joins while keeping the ink from double exposure.
    best = np.argmax(weight, axis=1)
    indices = np.arange(len(best))
    total = weight.sum(axis=1)
    blend = (low * weight[..., None]).sum(axis=1) / np.maximum(total[:, None], 1e-8)
    primary = raw[indices, best]
    primary_low = low[indices, best]
    # The frontal facial patch has one source for both eyes and the mouth.
    # At the outer profile use the visible side's face painting in full.
    front_idx = list(charts).index("front")
    side = "right" if surface.camera.direction[0] >= 0 else "left"
    side_idx = list(charts).index(side)
    front = charts["front"].camera
    forward = surface.camera.direction @ front.direction
    frontal = forward >= 0.49
    face_idx = front_idx if frontal else side_idx
    front_xy = front.project(world)
    if atlas is None:
        chosen = 0.80 * primary_low + 0.20 * blend + 1.07 * (primary - primary_low)
        authority = smooth(0.018, 0.35, weight[indices, best]) * 0.97
    else:
        atlas_color = atlas.colors(ids, world - points[ids])
        underlay[yx] = atlas_color
        # Lock hair and fabric detail to the nearest chart by camera angle,
        # so small normal changes cannot flip whole patches between paintings.
        nearest = int(np.argmax([chart.camera.direction @ surface.camera.direction
                                 for chart in charts.values()]))
        detail = raw[:, nearest] - low[:, nearest]
        source_strength = smooth(0.035, 0.38, weight[:, nearest])
        y_projected = front_xy[:, 1]
        hair = 1 - smooth(133, 180, y_projected)
        different = np.max(np.abs(atlas_color - low[:, nearest]), axis=1)
        agreement = 1 - smooth(0.14, 0.56, different)
        authority = source_strength * (0.23 + 0.35 * hair) * (0.22 + 0.78 * agreement)
        chosen = (0.79 * low[:, nearest] + 0.21 * blend + 0.92 * detail)

    side_xy = charts[side].camera.project(world)
    face = raw[:, face_idx]
    face_mask = face_confidence(front_xy, raw[:, front_idx])
    if not frontal:
        side_x, side_y = side_xy.T
        focus = 274 if side == "right" else 354
        profile = (1 - smooth(0.58, 1.15, ((side_x - focus) / 64)**2 +
                              ((side_y - 174) / 48)**2))
        face_mask = np.maximum(face_mask, profile)
    face_strength = face_mask * smooth(0.008, 0.20, weight[:, face_idx])
    if shared_eyes:
        face, face_strength = blend_shared_face(front_xy, side_xy, forward, front_idx, side_idx,
                                                 raw, low, weight, side)
    put_decals = decals is not None and decal_enabled(surface.camera, front.direction)
    if put_decals:
        _, _, skin_only, erase = decals
        replace = sample(erase.astype(np.float32), front_xy) * smooth(0.008, 0.17, weight[:, front_idx])
        no_lids = sample(skin_only, front_xy)
        face = face * (1 - replace[:, None]) + no_lids * replace[:, None]
        face_strength = np.maximum(face_strength, replace)
    # Composite local artwork after the body paint so a near-opaque face can
    # replace the old distorted eye and its nearby shadow patch completely.
    rgb = underlay.copy()
    painted = underlay[yx] * (1 - authority[:, None]) + np.clip(chosen, 0, 1) * authority[:, None]
    rgb[yx] = painted * (1 - face_strength[:, None]) + face * face_strength[:, None]
    if clean_cheek:
        side_color = raw[:, side_idx]
        side_x, side_y = side_xy.T
        r, g, b = side_color.T
        # Let the side drawing replace distorted dark pigment below the
        # oblique eye, while leaving the upper lid and hair shadow intact.
        skin = smooth(0.45, 0.72, r) * smooth(0.42, 0.63, g / np.maximum(r, 0.05))
        skin *= smooth(0.33, 0.46, b / np.maximum(r, 0.05))
        x_center = 283 if side == "right" else 352
        cheek = 1 - smooth(0.35, 1.1, ((side_x - x_center) / 55)**2 + ((side_y - 193) / 24)**2)
        below_eye = smooth(177, 188, side_y)
        angle = smooth(0.24, 0.56, abs(surface.camera.direction[0])) * smooth(0.20, 0.51, forward)
        mix = skin * cheek * below_eye * angle * smooth(0.004, 0.12, weight[:, side_idx]) * 0.96
        rgb[yx] = rgb[yx] * (1 - mix[:, None]) + side_color * mix[:, None]
    if put_decals:
        rgb[yx], eye_coverage = receive_eyes(rgb[yx], surface, *yx, decals)
        if clean_eye_fringe:
            rgb = repair_skin_fringe(rgb, yx, front_xy, eye_coverage, surface, fringe_strength)
    result = draw_ink(np.dstack((rgb, surface.alpha)))
    frame = (result.clip(0, 1) * 255).round().astype(np.uint8)
    frame[frame[..., 3] == 0, :3] = 0
    return frame
