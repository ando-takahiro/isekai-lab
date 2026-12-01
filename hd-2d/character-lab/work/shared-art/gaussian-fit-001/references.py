"""Bring the source sheets into the baseline cameras without warping the head."""

import numpy as np
from PIL import Image
from scipy import ndimage, optimize

from surfels import linear


CARDINAL = ("front", "right", "back", "left")
# Body-only anchors from semantic-mesh-004/prepare_paint.py, in its 450px
# annotation space. Each pair maps baseline camera pixels to the capeless sheet.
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
# Ignore the chin-to-cape or neck join when checking shape. In camera pixels
# these caps include the hair, ears and most of the face.
SHAPE_END = {"front": 206, "right": 200, "back": 195, "left": 200}


def foreground(image):
    labels, count = ndimage.label(image.min(axis=2) < 231)
    if not count:
        raise ValueError("Source has no foreground")
    return ndimage.binary_fill_holes(labels == np.argmax(np.bincount(labels.ravel())[1:]) + 1)


def similarity(anchors, size):
    values = np.array(anchors) * (size / 450)
    dest, source = values[:, :2], values[:, 2:]
    center = dest.mean(axis=0)
    centered = dest - center

    def residual(params):
        return (centered * params[0] + params[1:] - source).ravel()

    fitted = optimize.least_squares(residual, [1, *source.mean(axis=0)],
                                    bounds=([0.91, 0, 0], [1.09, size, size]),
                                    loss="soft_l1", f_scale=5)
    scale, *origin = fitted.x
    offset = np.array(origin) - scale * center
    return scale, offset, float(np.sqrt(np.mean(fitted.fun**2)))


def load_references(original_path, capeless_path, size):
    original = np.asarray(Image.open(original_path).convert("RGB"))
    capeless = np.asarray(Image.open(capeless_path).convert("RGB"))
    expected = (size * 2, size * 2, 3)
    if original.shape != expected or capeless.shape != expected:
        raise ValueError("Expected two rows and two columns of reference panels")
    yy, xx = np.indices((size, size), dtype=np.float64)
    references = {}
    for index, name in enumerate(CARDINAL):
        y, x = (index // 2) * size, (index % 2) * size
        raw = original[y:y + size, x:x + size]
        plain = capeless[y:y + size, x:x + size]
        scale, offset, rms = similarity(BODY_ANCHORS[name], size)
        coordinates = (yy * scale + offset[1], xx * scale + offset[0])
        original_mask = foreground(raw)
        capeless_mask = foreground(plain)
        align = lambda values: ndimage.map_coordinates(values.astype(np.float32), coordinates,
                                                        order=1, mode="nearest")
        inked = align(original_mask) >= 0.5
        shape = align(capeless_mask) >= 0.5
        rgb = np.stack([align(channel) for channel in raw.transpose(2, 0, 1)], axis=2) / 255
        # Remove the hand-painted exterior outline from the colour samples.
        # Eroding foreground retains the interior face and material lines.
        color_region = ndimage.binary_erosion(inked, iterations=4) & shape
        color_region[SHAPE_END[name]:] = False
        head = yy < SHAPE_END[name]
        overlap = (inked & shape & head).sum() / ((inked | shape) & head).sum()
        references[name] = {
            "shape": shape, "raw_rgb": rgb, "rgb_linear": linear(rgb),
            "color_region": color_region, "shape_end": SHAPE_END[name],
            "alignment": {"scale": scale, "offset": offset.tolist(), "body_anchor_rms_px": rms,
                          "head_raw_capeless_iou": float(overlap)},
        }
    return references
