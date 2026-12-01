"""Share world-space camera conventions with the frozen Gaussian experiment."""

from dataclasses import dataclass
from pathlib import Path
import ctypes
import subprocess
import sys

import numpy as np
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "gaussian-fit-001"))
from surfels import Camera, srgb, unit  # noqa: E402


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t**2 * (3 - 2 * t)


def orbit_camera(front, center, azimuth, elevation=None):
    direction = front.direction
    elevation = np.arcsin(direction[2]) if elevation is None else np.deg2rad(elevation)
    theta = np.deg2rad(azimuth)
    right = np.array([np.cos(theta), np.sin(theta), 0])
    toward = np.array([np.sin(theta) * np.cos(elevation), -np.cos(theta) * np.cos(elevation),
                       np.sin(elevation)])
    down = np.cross(right, toward)
    matrix = np.array([right, down]) * front.pixel_scale
    return Camera(matrix, [(front.width - 1) / 2, (front.height - 1) / 2] - matrix @ center,
                  toward, front.width, front.height)


def build_renderer(compiled_path):
    suffix = "-dynamiclib" if sys.platform == "darwin" else "-shared"
    subprocess.run(["clang++", "-std=c++17", "-O3", suffix, "-fPIC",
                    str(Path(__file__).with_name("disk_renderer.cpp")), "-o", str(compiled_path)], check=True)
    library = ctypes.CDLL(str(compiled_path.resolve()))
    floats = np.ctypeslib.ndpointer(dtype=np.float32, flags="C_CONTIGUOUS")
    ints = np.ctypeslib.ndpointer(dtype=np.int32, flags="C_CONTIGUOUS")
    library.raster_disks.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_float,
                                    floats, floats, floats, floats, floats, floats, ints]
    library.raster_disks.restype = ctypes.c_int
    return library


@dataclass
class Surface:
    rgba: np.ndarray
    depth: np.ndarray
    disk: np.ndarray
    camera: Camera

    @property
    def alpha(self):
        return self.rgba[..., 3]

    def positions(self, pixel_yx):
        y, x = pixel_yx
        position = np.c_[x, y] - self.camera.offset
        right_down = self.camera.pixel_matrix / self.camera.pixel_scale**2
        return position @ right_down + (self.depth[y, x] / self.camera.pixel_scale)[:, None] * self.camera.direction

    def png(self, rgb=None):
        if rgb is None:
            rgb = srgb(self.rgba[..., :3] / np.maximum(self.alpha[..., None], 1e-6))
        return np.rint(np.clip(np.dstack((rgb, self.alpha)), 0, 1) * 255).astype(np.uint8)


def raster(library, points, normals, colors, sigma, camera):
    shape = (camera.height, camera.width)
    rgba = np.zeros((*shape, 4), dtype=np.float32)
    disk = np.full(shape, -1, dtype=np.int32)
    depth = np.zeros(shape, dtype=np.float32)
    axes = np.vstack((camera.pixel_matrix / camera.pixel_scale, camera.direction))
    to_f32 = lambda value: np.ascontiguousarray(value, dtype=np.float32)
    status = library.raster_disks(len(points), camera.width, camera.height, sigma * camera.pixel_scale,
                                  to_f32(camera.project(points)), to_f32(points @ camera.direction * camera.pixel_scale),
                                  to_f32(normals @ axes.T), to_f32(colors), rgba, depth, disk)
    if status:
        raise RuntimeError("Unable to rasterize Gaussian surface")
    return Surface(rgba, depth, disk, camera)


def sample(array, xy, order=1):
    coordinates = np.asarray(xy)[:, ::-1].T
    if array.ndim == 2:
        return ndimage.map_coordinates(array, coordinates, order=order, mode="nearest")
    return np.stack([ndimage.map_coordinates(channel, coordinates, order=order, mode="nearest")
                     for channel in np.moveaxis(array, -1, 0)], axis=-1)


def fill_neighbors(array, coverage):
    near = ndimage.distance_transform_edt(~coverage, return_distances=False, return_indices=True)
    return array[tuple(near)]
