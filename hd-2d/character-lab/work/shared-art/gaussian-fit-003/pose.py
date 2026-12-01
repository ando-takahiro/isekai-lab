"""Rebuild the sagittal pose in world space, with separate support and body profiles."""

from dataclasses import dataclass

import numpy as np
from scipy.interpolate import PchipInterpolator

from surface import smooth, unit


@dataclass
class Pose:
    rest: object
    target: object
    depth_scale: object
    pitch: object
    feet: tuple[float, float]
    shoe_centers: tuple[float, float]
    shoe_widths: tuple[float, float]
    ground: float
    strength: float

    @classmethod
    def from_spec(cls, spec, points, strength):
        # The right camera's horizontal pixel axis is the world Y axis.
        # Store side-profile annotations in readable camera pixels.
        rows = spec["sections"]
        height = np.array([row["z"] for row in rows])
        px_scale, px_origin = spec["right_pixel_scale"], spec["right_pixel_origin"]
        before = (np.array([row["rest_u_px"] for row in rows]) - px_origin) / px_scale
        after = (np.array([row["target_u_px"] for row in rows]) - px_origin) / px_scale
        depth = np.array([row["depth_factor"] for row in rows])
        pitch = np.deg2rad([row["pitch_deg"] for row in rows])
        feet, centers, widths = [], [], []
        for side in (-1, 1):
            sole = (points[:, 0] * side > 0.025) & (points[:, 2] < -0.46)
            feet.append(float(np.quantile(points[sole, 2], 0.01)))
            front, rear = np.quantile(points[sole, 1], [0.04, 0.96])
            centers.append(float((front + rear) * 0.5))
            widths.append(float(rear - front))
        ground = float(min(feet))
        return cls(PchipInterpolator(height, before),
                   PchipInterpolator(height, before + strength * (after - before)),
                   PchipInterpolator(height, 1 + strength * (depth - 1)),
                   PchipInterpolator(height, strength * pitch), tuple(feet), tuple(centers),
                   tuple(widths), ground, strength)

    def positions(self, points):
        x, y, z = np.asarray(points).T
        right = smooth(-0.022, 0.022, x)
        shoe = 1 - smooth(-0.457, -0.365, z)
        sole = (self.ground - (self.feet[0] * (1 - right) + self.feet[1] * right)) * shoe
        center = self.shoe_centers[0] * (1 - right) + self.shoe_centers[1] * right
        width = self.shoe_widths[0] * (1 - right) + self.shoe_widths[1] * right
        narrower = (np.mean(self.shoe_widths) / width - 1) * (y - center)
        balanced_y = y + self.strength * shoe * (0.62 * (np.mean(self.shoe_centers) - center) + 0.50 * narrower)
        local_y = (balanced_y - self.rest(z)) * self.depth_scale(z)
        angle = self.pitch(z)
        new_y = self.target(z) + np.cos(angle) * local_y
        new_z = z + sole + np.sin(angle) * local_y
        arm = smooth(0.122, 0.20, np.abs(x)) * smooth(0.018, 0.067, z) * (1 - smooth(0.171, 0.232, z))
        shoulder_move = self.target(0.115) - self.rest(0.115)
        new_y += arm * (y + shoulder_move - new_y)
        new_z += arm * (z - new_z)
        return np.stack((x, new_y, new_z), axis=-1)

    def apply(self, points, normals):
        return transport(points, normals, self.positions)


def transport(points, normals, transform):
    moved = transform(points)
    reference = np.broadcast_to([0., 0., 1.], normals.shape)
    tangent = np.cross(normals, reference)
    tangent[np.abs(normals[:, 2]) > 0.999] = [0, 1, 0]
    tangent = unit(tangent)
    bitangent = np.cross(normals, tangent)
    step = 0.00018
    along = (transform(points + step * tangent) - transform(points - step * tangent)) / (2 * step)
    across = (transform(points + step * bitangent) - transform(points - step * bitangent)) / (2 * step)
    surface_cross = np.cross(along, across)
    area = np.linalg.norm(surface_cross, axis=1)
    if not np.isfinite(moved).all() or not np.isfinite(area).all() or float(area.min()) < 0.25:
        raise ValueError("The pose field collapses a surface region")
    return moved.astype(np.float32), unit(surface_cross).astype(np.float32), area


def position_report(spec, pose):
    rows = spec["sections"]
    z = np.array([row["z"] for row in rows])
    old, new = pose.rest(z), pose.target(z)
    scale, origin = spec["right_pixel_scale"], spec["right_pixel_origin"]
    return {row["part"]: {"z": float(height), "rest_u_px": float(origin + start * scale),
                          "new_u_px": float(origin + end * scale),
                          "forward_shift_px": float((start - end) * scale)}
            for row, height, start, end in zip(rows, z, old, new, strict=True)}
