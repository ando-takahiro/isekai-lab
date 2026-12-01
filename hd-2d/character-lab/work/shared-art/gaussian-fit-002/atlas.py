"""Sample the existing packed illustration texture at the Gaussian ray hit."""

from dataclasses import dataclass

import numpy as np
from PIL import Image

from surface import sample, srgb
from surfels import linear


@dataclass
class PackedPaint:
    texture: np.ndarray
    primary: np.ndarray
    secondary: np.ndarray
    mix: np.ndarray
    fallback: np.ndarray
    tile_matrices: np.ndarray

    @classmethod
    def load(cls, inputs, triangle, barycentric, cameras):
        with np.load(inputs / "baseline.npz") as mesh:
            def interpolate(key):
                return np.sum(mesh[key][triangle] * barycentric[..., None], axis=1)
            primary = interpolate("uv_primary")
            secondary = interpolate("uv_secondary")
            mix = np.sum(mesh["blend"][triangle] * barycentric, axis=1)[:, None]
            fallback = interpolate("vertex_color")
        texture = np.asarray(Image.open(inputs / "painted-atlas.png").convert("RGBA"), dtype=np.float32) / 255
        texture[..., :3] = linear(texture[..., :3])
        matrices = np.array([cameras[name].pixel_matrix for name in ("front", "right", "back", "left")])
        return cls(texture, primary, secondary, mix, fallback, matrices)

    def colors(self, ids, local_world_delta):
        height, width = self.texture.shape[:2]
        atlas_scale = np.array([width, -height])
        atlas_offset = np.array([-0.5, height - 0.5])

        def rgba(channel):
            uv = channel[ids]
            quadrant = (uv[:, 0] >= .5).astype(np.int8) + 2 * (uv[:, 1] < .5)
            chart = self.tile_matrices[quadrant]
            pixel_delta = np.einsum("nij,nj->ni", chart, local_world_delta)
            pixel = uv * atlas_scale + atlas_offset + pixel_delta
            tile = np.column_stack((quadrant % 2, quadrant // 2))
            minimum = tile * np.array([width // 2, height // 2]) + 0.5
            maximum = minimum + [width // 2 - 2, height // 2 - 2]
            return sample(self.texture, np.clip(pixel, minimum, maximum))

        front = rgba(self.primary)
        back = rgba(self.secondary)
        opacity = np.maximum(front[:, 3:4], back[:, 3:4])
        mix = self.mix[ids]
        paint = mix * front[:, :3] + (1 - mix) * back[:, :3]
        return srgb(opacity * paint + (1 - opacity) * self.fallback[ids])
