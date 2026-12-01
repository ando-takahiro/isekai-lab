"""Draw the original eye ink on local, depth-tested face planes."""

from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from surface import fill_neighbors, sample, smooth


FRONT_LIDS = (
    ((300, 174), -1, [(281, 160), (285, 154), (296, 153), (306, 157), (310, 163),
                       (308, 175), (303, 182), (294, 182), (286, 176), (282, 169)]),
    ((342, 174), 1, [(329, 162), (334, 156), (344, 153), (352, 153), (358, 157),
                     (359, 163), (355, 175), (350, 181), (341, 182), (333, 177)]),
)


@dataclass
class EyePatch:
    source_xy: np.ndarray
    position: np.ndarray
    frame: np.ndarray
    normal: np.ndarray
    alpha: np.ndarray


def prepare_eyes(front_source, face):
    rgb = front_source.copy()
    masks = []
    eyes = []
    for (x, y), direction, polygon in FRONT_LIDS:
        mask = Image.new("L", rgb.shape[:2][::-1])
        ImageDraw.Draw(mask).polygon(polygon, fill=255)
        valid = np.asarray(mask) > 127
        masks.append(valid)
        position = face.positions((np.array([y]), np.array([x])))[0]
        angle = np.deg2rad(direction * 24)
        right = np.array([np.cos(angle), np.sin(angle), 0.0])
        down = np.array([0, 0, -1.0])
        normal = np.array([np.sin(angle), -np.cos(angle), 0.0])
        eyes.append(EyePatch(np.array([x, y]), position, np.stack((right, down), axis=1),
                             normal, ndimage.gaussian_filter(valid.astype(np.float32), 0.67)))
    erase = ndimage.binary_dilation(np.logical_or.reduce(masks), iterations=3)
    r, g, b = rgb.transpose(2, 0, 1)
    skin = (r > 0.65) & (g > 0.53 * r) & (b > 0.38 * r) & (b < 0.83 * r)
    fill = fill_neighbors(rgb, skin & ~erase)
    fill = ndimage.gaussian_filter(fill, (2.0, 2.0, 0))
    weight = ndimage.gaussian_filter(erase.astype(np.float32), 1.0)
    skin_only = rgb * (1 - weight[..., None]) + fill * weight[..., None]
    return eyes, rgb, skin_only, erase


def enabled(camera, front_direction):
    forward = camera.direction @ front_direction
    return 0.49 <= forward < 0.95


def receive_eyes(rgb_array, surface, yy, xx, prepared):
    eyes, rgb, _, _ = prepared
    camera = surface.camera
    locations = np.c_[xx, yy]
    depth = surface.depth[yy, xx]
    result = rgb_array.copy()
    coverage = np.zeros(len(result), dtype=np.float32)
    for eye in eyes:
        facing = eye.normal @ camera.direction
        if facing < 0.22:
            continue
        center = camera.project(eye.position)
        image_frame = camera.pixel_matrix @ eye.frame / camera.pixel_scale
        offsets = (locations - center) @ np.linalg.inv(image_frame).T
        local = (np.abs(offsets[:, 0]) < 29) & (np.abs(offsets[:, 1]) < 28)
        candidates = np.flatnonzero(local)
        uv = offsets[local] + eye.source_xy
        plane_positions = eye.position + offsets[local] @ eye.frame.T / camera.pixel_scale
        plane_depth = plane_positions @ camera.direction * camera.pixel_scale
        occlusion = depth[local] - plane_depth
        visibility = smooth(-15, -6, occlusion) * (1 - smooth(7, 16, occlusion))
        alpha = sample(eye.alpha, uv) * visibility * smooth(0.44, 0.84, surface.alpha[yy[local], xx[local]])
        pigment = sample(rgb, uv)
        result[candidates] = result[candidates] * (1 - alpha[:, None]) + pigment * alpha[:, None]
        coverage[candidates] = np.maximum(coverage[candidates], alpha)
    return result, coverage


def repair_skin_fringe(rgb, yx, front_xy, overlay, surface, strength):
    # Reject desaturated fringes from the old projected white of the eye.
    # Their depth covers the cheek, so alpha or contour changes cannot clean them.
    x, y = front_xy.T
    r, g, b = rgb[yx].T
    cheek = smooth(258, 276, x) * (1 - smooth(366, 382, x))
    cheek *= smooth(171 - 6 * strength, 179 - 6 * strength, y) * (1 - smooth(200, 213, y))
    cheek *= smooth(0.70, 0.94, surface.alpha[yx])
    not_eye = 1 - smooth(0.006, 0.20, overlay)
    gray = (1 - smooth(0.07 + 0.22 * strength, 0.28 + 0.08 * strength, r - b)) * smooth(0.36, 0.64, r)
    gray *= smooth(0.62, 0.75, g / np.maximum(r, 0.03))
    weight = gray * cheek * not_eye
    known_skin = np.zeros(surface.alpha.shape, dtype=bool)
    known_skin[yx] = ((r > 0.61) & (r - b > 0.28 + 0.08 * strength)
                      & (g > r * 0.51) & (cheek > 0.23) & (overlay < 0.05))
    if not known_skin.any():
        return rgb
    clean = ndimage.gaussian_filter(fill_neighbors(rgb, known_skin), (1.2, 1.2, 0))[yx]
    result = rgb.copy()
    result[yx] = rgb[yx] * (1 - weight[:, None]) + clean * weight[:, None]
    return result
