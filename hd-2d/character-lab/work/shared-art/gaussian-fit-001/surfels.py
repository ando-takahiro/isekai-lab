"""Sample the frozen painted mesh and rasterize oriented Gaussian disks."""

from dataclasses import dataclass

import numpy as np
from scipy import ndimage


def unit(values):
    return values / np.maximum(np.linalg.norm(values, axis=-1, keepdims=True), 1e-10)


def linear(rgb):
    return np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def srgb(rgb):
    rgb = np.clip(rgb, 0, 1)
    return np.where(rgb <= 0.0031308, 12.92 * rgb, 1.055 * rgb ** (1 / 2.4) - 0.055)


def sample_image(image, xy):
    return np.stack([
        ndimage.map_coordinates(channel, xy[:, ::-1].T, order=1, mode="nearest")
        for channel in np.moveaxis(image, -1, 0)
    ], axis=1)


@dataclass
class Camera:
    pixel_matrix: np.ndarray
    offset: np.ndarray
    direction: np.ndarray
    width: int
    height: int

    @classmethod
    def from_record(cls, view, width, height):
        affine = np.array([view["u"], view["v"]], dtype=np.float64)
        return cls(affine[:, :3], affine[:, 3], unit(np.array(view["toward_camera"])), width, height)

    def project(self, points):
        return points @ self.pixel_matrix.T + self.offset

    @property
    def pixel_scale(self):
        return np.linalg.norm(self.pixel_matrix[0])


@dataclass
class Surfels:
    points: np.ndarray
    normals: np.ndarray
    colors: np.ndarray
    faces: np.ndarray
    barycentric: np.ndarray
    sigma: float


def sample_mesh(mesh, atlas, camera, density):
    triangles = mesh["triangles"]
    corners = mesh["vertices"][triangles]
    cross = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    area = np.linalg.norm(cross.astype(np.float64), axis=1) * 0.5
    surface = area.sum()
    count = round(surface * camera.pixel_scale**2 * density)
    rng = np.random.default_rng(41001)
    faces = np.searchsorted(np.cumsum(area), (np.arange(count) + rng.random(count)) * surface / count)
    a = np.sqrt(rng.random(count))
    b = rng.random(count)
    weights = np.stack((1 - a, a * (1 - b), a * b), axis=1).astype(np.float32)

    def interpolate(values):
        return np.einsum("ij,ijk->ik", weights, values)

    points = interpolate(corners[faces])
    normals = unit(interpolate(mesh["normals"][triangles[faces]]))
    uv_scale = np.array([atlas.shape[1], atlas.shape[0]])
    texture = np.dstack((linear(atlas[..., :3]), atlas[..., 3]))
    primary = sample_image(texture, interpolate(mesh["uv_primary"][faces]) * uv_scale * [1, -1]
                           + [-0.5, atlas.shape[0] - 0.5])
    secondary = sample_image(texture, interpolate(mesh["uv_secondary"][faces]) * uv_scale * [1, -1]
                             + [-0.5, atlas.shape[0] - 0.5])
    blend = (weights * mesh["blend"][faces]).sum(axis=1, keepdims=True)
    paint = primary[:, :3] * blend + secondary[:, :3] * (1 - blend)
    alpha = np.maximum(primary[:, 3:4], secondary[:, 3:4])
    colors = paint * alpha + interpolate(mesh["vertex_color"][faces]) * (1 - alpha)
    sigma = 0.72 * np.sqrt(surface / count)
    return Surfels(points, normals, colors.astype(np.float32), faces, weights, sigma)


def fragments(points, normals, sigma, camera, with_depth):
    """Integrated pixel footprint of tangent disks under an orthographic camera."""
    xy = camera.project(points).astype(np.float32)
    image_normals = (normals @ (camera.pixel_matrix.T / camera.pixel_scale)).astype(np.float32)
    xx = sigma**2 * camera.pixel_scale**2 * (1 - image_normals[:, 0] ** 2) + 0.40**2
    yy = sigma**2 * camera.pixel_scale**2 * (1 - image_normals[:, 1] ** 2) + 0.40**2
    xy_cov = -sigma**2 * camera.pixel_scale**2 * image_normals[:, 0] * image_normals[:, 1]
    inverse_det = 1 / (xx * yy - xy_cov**2)
    a, b, c = yy * inverse_det, -2 * xy_cov * inverse_det, xx * inverse_det
    depth_center = (points @ camera.direction).astype(np.float32)
    facing = (normals @ camera.direction).astype(np.float32)
    # The visibility order is evaluated at the disk plane around each pixel.
    # Clamp grazing slopes to the small support neighborhood.
    denom = np.copysign(np.maximum(np.abs(facing), 0.16), facing)
    integer = np.rint(xy).astype(np.int32)
    maximum_offset = int(np.ceil(2.8 * np.sqrt(max(xx.max(), yy.max())) + 0.5))
    pixels, opacities, ids, depths = [], [], [], []
    for off_y in range(-maximum_offset, maximum_offset + 1):
        y = integer[:, 1] + off_y
        dy = y - xy[:, 1]
        for off_x in range(-maximum_offset, maximum_offset + 1):
            x = integer[:, 0] + off_x
            dx = x - xy[:, 0]
            q = a * dx**2 + b * dx * dy + c * dy**2
            valid = (q <= 2.8**2) & (x >= 0) & (x < camera.width) & (y >= 0) & (y < camera.height)
            pixels.append(y[valid] * camera.width + x[valid])
            opacities.append(0.86 * np.exp(-0.5 * q[valid]))
            if with_depth:
                ids.append(np.flatnonzero(valid).astype(np.int32))
                shift = (image_normals[valid, 0] * dx[valid] + image_normals[valid, 1] * dy[valid])
                shift /= camera.pixel_scale * denom[valid]
                depths.append(depth_center[valid] - np.clip(shift, -2.8 * sigma, 2.8 * sigma))
    return (np.concatenate(pixels), np.concatenate(opacities),
            np.concatenate(ids) if with_depth else None, np.concatenate(depths) if with_depth else None)


def silhouette(points, normals, sigma, camera):
    pixels, opacity, _, _ = fragments(points, normals, sigma, camera, with_depth=False)
    transmittance = np.bincount(pixels, np.log1p(-opacity), minlength=camera.width * camera.height)
    return -np.expm1(transmittance).reshape(camera.height, camera.width)


def render(points, normals, colors, sigma, camera):
    pixels, opacity, ids, depths = fragments(points, normals, sigma, camera, with_depth=True)
    order = np.lexsort((-depths, pixels))
    pixels, opacity, ids = pixels[order], opacity[order], ids[order]
    log_weights = np.log1p(-opacity)
    cumulative = np.cumsum(log_weights, dtype=np.float64)
    starts = np.r_[0, 1 + np.flatnonzero(np.diff(pixels))]
    offsets = cumulative[starts] - log_weights[starts]
    counts = np.diff(np.r_[starts, len(pixels)])
    contributions = opacity * np.exp(cumulative - log_weights - np.repeat(offsets, counts))
    length = camera.width * camera.height
    alpha = np.bincount(pixels, contributions, minlength=length)
    premultiplied = np.stack([
        np.bincount(pixels, contributions * channel[ids], minlength=length)
        for channel in colors.T
    ], axis=-1)
    rgb = srgb(premultiplied / np.maximum(alpha[:, None], 1e-8))
    depth = np.full(length, -np.inf, dtype=np.float32)
    front = opacity >= 0.20
    np.maximum.at(depth, pixels[front], depths[order][front])
    rgba = np.c_[rgb, alpha].reshape(camera.height, camera.width, 4)
    return np.rint(np.clip(rgba, 0, 1) * 255).astype(np.uint8), depth.reshape(camera.height, camera.width)
