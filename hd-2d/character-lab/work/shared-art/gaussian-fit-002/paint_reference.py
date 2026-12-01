"""Prepare camera-aligned paint targets while keeping original line art intact.

``prepare_paint`` is deliberately an in-memory preparation step.  It receives
the frozen ``gaussian-fit-001/inputs`` directory, reads only its copied input
images, and returns one target per cardinal camera.  The original illustrated
sheet supplies eyes, hair, face, and every non-cape detail.  The capeless
sheet determines the intended visible silhouette.  The existing 004 camera
render fills areas which the red cape hid in the original drawing.
"""

from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage, optimize


VIEWS = ("front", "right", "back", "left")
SIZE = 627

# Coordinates are in the current 627px camera image.  "camera_left" means
# left as seen in the rendered image, therefore it is the character's right.
EYE_LANDMARKS = {
    "front": {
        "camera_left": {"box": (273, 143, 308, 185), "center": (290, 165)},
        "camera_right": {"box": (339, 144, 371, 185), "center": (355, 165)},
    },
    "right": {
        "visible_eye": {"box": (248, 146, 309, 194), "center": (278, 170)},
    },
    "left": {
        "visible_eye": {"box": (316, 146, 378, 194), "center": (347, 170)},
    },
}

# body camera coordinate -> raw-sheet coordinate, stored in the original
# 450px annotation system and converted by ``similarity`` below.
BODY_ANCHORS = {
    "front": [(63, 177, 62, 165), (107, 175, 107, 164), (150, 177, 149, 166),
              (309, 175, 310, 166), (348, 175, 350, 165), (387, 178, 390, 166),
              (230, 239, 231, 224), (266, 260, 270, 246), (182, 283, 186, 270),
              (270, 283, 275, 269), (191, 349, 196, 335), (264, 349, 264, 335),
              (165, 419, 168, 413), (285, 419, 293, 413)],
    "right": [(221, 188, 224, 171), (179, 236, 183, 222), (205, 260, 211, 247),
              (240, 282, 246, 271), (185, 283, 179, 275), (203, 350, 215, 339),
              (164, 410, 172, 405), (215, 419, 241, 414)],
    "back": [(63, 177, 61, 166), (108, 177, 105, 166), (154, 179, 153, 165),
             (311, 178, 309, 165), (352, 178, 350, 164), (388, 177, 392, 165),
             (227, 231, 229, 220), (181, 281, 182, 272), (274, 282, 271, 271),
             (194, 347, 193, 335), (254, 348, 261, 335), (167, 416, 168, 415),
             (279, 417, 290, 415)],
    "left": [(229, 188, 223, 174), (265, 236, 260, 225), (256, 283, 268, 275),
             (250, 348, 227, 340), (234, 418, 209, 415), (287, 417, 279, 410)],
}


def _foreground(image: np.ndarray) -> np.ndarray:
    labels, count = ndimage.label(image.min(axis=2) < 231)
    if not count:
        raise ValueError("source panel has no foreground")
    label = np.bincount(labels.ravel())[1:].argmax() + 1
    return ndimage.binary_fill_holes(labels == label)


def _similarity(anchors: list[tuple[int, int, int, int]]) -> tuple[float, np.ndarray]:
    values = np.asarray(anchors, dtype=np.float64) * (SIZE / 450)
    target, source = values[:, :2], values[:, 2:]
    target_center = target.mean(axis=0)

    def residual(params: np.ndarray) -> np.ndarray:
        return (params[0] * (target - target_center) + params[1:] - source).ravel()

    solved = optimize.least_squares(
        residual, [1.0, *source.mean(axis=0)], bounds=([0.91, 0, 0], [1.09, SIZE, SIZE]),
        loss="soft_l1", f_scale=5,
    ).x
    return float(solved[0]), np.asarray(solved[1:]) - solved[0] * target_center


def _sample(image: np.ndarray, scale: float, offset: np.ndarray) -> np.ndarray:
    y, x = np.indices((SIZE, SIZE), dtype=np.float64)
    coordinates = (y * scale + offset[1], x * scale + offset[0])
    if image.ndim == 2:
        return ndimage.map_coordinates(image.astype(np.float32), coordinates, order=1, mode="nearest")
    return np.stack([
        ndimage.map_coordinates(channel.astype(np.float32), coordinates, order=1, mode="nearest")
        for channel in image.transpose(2, 0, 1)
    ], axis=2)


def _cape_mask(rgb: np.ndarray) -> np.ndarray:
    red, green, blue = rgb.transpose(2, 0, 1).astype(np.int16)
    likely = (red > 85) & (red - green > 30) & (blue - green > -4)
    return ndimage.binary_dilation(likely, iterations=3)


def _view_panels(sheet: np.ndarray, view_index: int) -> np.ndarray:
    row, column = divmod(view_index, 2)
    return sheet[row * SIZE:(row + 1) * SIZE, column * SIZE:(column + 1) * SIZE]


def prepare_paint(inputs: Path) -> dict[str, dict[str, np.ndarray | dict[str, object]]]:
    """Return sRGB targets, visible masks, and reproducible camera-space audits.

    ``inputs`` must contain ``original.png``, ``capeless.png``, and four
    ``baseline-<view>.png`` renders exported from the frozen 004 scene.
    Returned RGB values are ``float32`` in the [0, 1] sRGB range. ``rgb`` and
    ``mask`` retain the mixed paint target and its existing camera coverage.
    ``raw_rgb``, ``raw_mask``, and ``shape`` expose the un-clipped original
    art, its usable non-cape area, and the aligned capeless silhouette for a
    renderer that needs to draw newly supported surface areas. ``raw_preserved``
    identifies the raw pixels that were selected for the mixed target.
    """
    inputs = Path(inputs)
    original_sheet = np.asarray(Image.open(inputs / "original.png").convert("RGB"))
    capeless_sheet = np.asarray(Image.open(inputs / "capeless.png").convert("RGB"))
    expected = (SIZE * 2, SIZE * 2, 3)
    if original_sheet.shape != expected or capeless_sheet.shape != expected:
        raise ValueError("expected two-by-two 627px original and capeless sheets")

    prepared: dict[str, dict[str, np.ndarray | dict[str, object]]] = {}
    for index, view in enumerate(VIEWS):
        raw = _view_panels(original_sheet, index)
        capeless = _view_panels(capeless_sheet, index)
        scale, offset = _similarity(BODY_ANCHORS[view])
        aligned_raw = _sample(raw, scale, offset)
        baseline = np.asarray(Image.open(inputs / f"baseline-{view}.png").convert("RGBA"))
        mask = baseline[..., 3] > 127
        raw_inside = _sample(_foreground(raw), scale, offset) >= 0.5
        capeless_inside = _sample(_foreground(capeless), scale, offset) >= 0.5
        cape = _cape_mask(aligned_raw)
        # Outside the red cape the original carries the authoritative eyes,
        # hair strands, face, ink, cloth, and accessories.  A two-pixel erosion
        # avoids cape-edge colour leaking over the fallback continuation.
        raw_mask = raw_inside & capeless_inside & ~ndimage.binary_dilation(cape, iterations=2)
        preserve_raw = mask & raw_mask
        rgb = baseline[..., :3].astype(np.float32) / 255
        rgb[preserve_raw] = aligned_raw[preserve_raw] / 255
        prepared[view] = {
            "rgb": rgb,
            "mask": mask,
            "raw_rgb": aligned_raw.astype(np.float32) / 255,
            "raw_mask": raw_mask,
            "shape": capeless_inside,
            "raw_preserved": preserve_raw,
            "metadata": {
                "alignment_scale": scale,
                "alignment_offset": offset.astype(float).tolist(),
                "preserved_raw_pixels": int(preserve_raw.sum()),
                "fallback_pixels": int((mask & ~preserve_raw).sum()),
                "eye_landmarks": EYE_LANDMARKS.get(view, {}),
            },
        }
    return prepared
