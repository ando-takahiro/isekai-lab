"""Match torso and footwear cross-sections to the capeless model sheet."""

from dataclasses import dataclass

import numpy as np
from scipy.interpolate import PchipInterpolator

from surface import smooth
from pose import transport


STATIONS = [-0.51, -0.483, -0.459, -0.418, -0.385, -0.35, -0.319, -0.274, -0.23, -0.187,
            -0.149, -0.109, -0.068, -0.028, 0.012, 0.051, 0.087, 0.12, 0.159, 0.190]


def mask_span(mask, row, restrict=None):
    collected = []
    for y in range(round(row) - 4, round(row) + 5):
        if not 0 <= y < mask.shape[0]:
            continue
        xs = np.flatnonzero(mask[y])
        if restrict is not None:
            xs = xs[(xs >= restrict[0]) & (xs <= restrict[1])]
        if len(xs) >= 12:
            collected.append(xs[-1] - xs[0])
    return float(np.median(collected)) if collected else None


def side_width(references, cameras, z):
    pixels = []
    for name, x in (("right", 0.080), ("left", -0.080)):
        camera = cameras[name]
        _, row = camera.project(np.array([x, -0.127, z]))
        width = mask_span(references[name]["shape"], row)
        if width is not None:
            pixels.append(width / camera.pixel_scale)
    return float(np.mean(pixels)) if pixels else None


def actual_bounds(points, z, axis, extra):
    near = np.abs(points[:, 2] - z) < 0.011
    values = points[near & extra, axis]
    return np.quantile(values, [0.018, 0.982]) if len(values) > 60 else None


@dataclass
class Profile:
    center: object
    length_scale: object
    torso_center: object
    torso_scale: object
    width_centers: tuple
    width_scales: tuple
    ground: float

    def positions(self, points):
        x, y, z = points.T
        arm = smooth(0.10, 0.19, np.abs(x)) * smooth(0.023, 0.069, z)
        mid = self.center(z)
        moved_y = y + (y - mid) * (self.length_scale(z) - 1) * (1 - arm)
        torso = self.torso_center(z)
        moved_x = x + (x - torso) * (self.torso_scale(z) - 1)
        for sign, center, ratio in zip((-1, 1), self.width_centers, self.width_scales, strict=True):
            gate = smooth(0.010, 0.028, x * sign)
            moved_x += (x - center(z)) * (ratio(z) - 1) * gate
        # Keep the edge of both soles on one plane and flatten only the few
        # lowest millimetres, without turning the boot surface into a slab.
        clearance = z - self.ground
        sole = 1 - smooth(0.007, 0.024, clearance)
        moved_z = z - 0.43 * clearance * sole
        return np.c_[moved_x, moved_y, moved_z]


def level_outsoles(points, normals, ground):
    surfaces = []
    data = []
    for sign in (-1, 1):
        boot = points[(points[:, 0] * sign > 0.024) & (points[:, 2] < ground + 0.056)]
        forward, rear = np.quantile(boot[:, 1], [.018, .982])
        y = np.linspace(forward, rear, 16)
        bottom = [np.quantile(boot[np.abs(boot[:, 1] - depth) < .014, 2], .055) for depth in y]
        height = np.clip(ground - np.array(bottom), -.021, .002)
        surfaces.append(PchipInterpolator(y, height, extrapolate=False))
        data.append({"sagittal_stations": y.tolist(), "vertical_replant": height.tolist()})

    def align(positions):
        x, y, z = positions.T
        facing = smooth(-.025, .025, x)
        left, right = [curve(np.clip(y, curve.x[0], curve.x[-1])) for curve in surfaces]
        lower = (1 - smooth(.020, .056, z - ground))
        return np.c_[x, y, z + ((1 - facing) * left + facing * right) * lower]

    moved, rotated, area = transport(points, normals, align)
    return moved, rotated, {"boots": data, "min_tangent_area_ratio": float(area.min())}


def refit_sections(points, normals, references, cameras, ground):
    z = np.array(STATIONS)
    mid, depth, x_mid, x_scale = [], [], [], []
    leg_mids, leg_scales = [[], []], [[], []]
    front = cameras["front"]
    width = front.width
    torso_region = np.abs(points[:, 0]) < 0.16
    for height in z:
        actual = actual_bounds(points, height, 1, torso_region)
        measured = side_width(references, cameras, height)
        center_y = -0.125 if actual is None else float(actual.mean())
        _, front_row = front.project(np.array([0., center_y, height]))
        mid.append(center_y)
        ratio = 1.
        if actual is not None and measured is not None:
            ratio = np.clip(measured / np.ptp(actual), .79, 1.12)
        gate = smooth(-0.496, -0.456, height) * (1 - smooth(0.075, 0.177, height))
        depth.append(float(1 + (ratio - 1) * 0.85 * gate))

        x_bounds = actual_bounds(points, height, 0, torso_region)
        target = mask_span(references["front"]["shape"], front_row)
        x_mid.append(0. if x_bounds is None else float(x_bounds.mean()))
        lateral = 1.
        if x_bounds is not None and target is not None:
            ratio = np.clip(target / (np.ptp(x_bounds) * front.pixel_scale), .88, 1.07)
            gate = smooth(-0.17, -0.106, height) * (1 - smooth(0.047, 0.086, height))
            lateral = 1 + (ratio - 1) * 0.80 * gate
        x_scale.append(float(lateral))

        for index, sign in enumerate((-1, 1)):
            bounds = actual_bounds(points, height, 0, points[:, 0] * sign > 0.023)
            leg_mids[index].append(sign * 0.080 if bounds is None else float(bounds.mean()))
            split = int(front.offset[0])
            restrict = (0, split - 5) if sign < 0 else (split + 5, width - 1)
            target = mask_span(references["front"]["shape"], front_row, restrict)
            lateral = 1.
            if bounds is not None and target is not None and height < -0.155:
                ratio = np.clip(target / (np.ptp(bounds) * front.pixel_scale), 0.86, 1.08)
                gate = smooth(-0.500, -0.46, height) * (1 - smooth(-0.237, -0.155, height))
                lateral = 1 + (ratio - 1) * 0.83 * gate
            leg_scales[index].append(float(lateral))

    def interpolator(values):
        # There are no edits above the last station.
        return PchipInterpolator(np.r_[-0.56, z, 0.55], [values[0], *values, values[-1]])

    profile = Profile(interpolator(mid), interpolator(depth), interpolator(x_mid), interpolator(x_scale),
                      tuple(map(interpolator, leg_mids)), tuple(map(interpolator, leg_scales)), ground)
    moved, rotated, area = transport(points, normals, profile.positions)
    return moved, rotated, {
        "stations_z": z.tolist(), "depth_scale": depth, "torso_width_scale": x_scale,
        "boot_and_leg_width_scale": leg_scales, "min_tangent_area_ratio": float(area.min()),
    }
