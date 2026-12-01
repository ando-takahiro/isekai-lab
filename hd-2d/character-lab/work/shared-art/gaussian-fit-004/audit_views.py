"""Register newly generated images to fixed projections without changing their camera."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage, optimize, spatial

VIEWS = ("front-right", "back-right", "back-left", "front-left", "above", "below")
CARDINALS = ("front", "right", "back", "left")


def foreground(image, guide=False):
    rgb = image[..., :3].astype(np.int16)
    if guide:
        mask = np.max(np.abs(rgb - rgb[0, 0]), axis=-1) > 10
    else:
        mask = np.min(rgb, axis=-1) < 218
    groups, count = ndimage.label(mask)
    if not count:
        raise ValueError("No foreground in source image")
    group = np.bincount(groups.ravel())[1:].argmax() + 1
    return ndimage.binary_fill_holes(groups == group)


def border(mask):
    return np.argwhere(mask & ~ndimage.binary_erosion(mask))[:, ::-1].astype(float)


def similarity(source, target):
    target_edge = border(target)[::2]
    source_edge = border(source)[::2]
    guide_tree = spatial.cKDTree(target_edge)
    raw_tree = spatial.cKDTree(source_edge)
    source_center = (source_edge.min(0) + source_edge.max(0)) / 2
    target_center = (target_edge.min(0) + target_edge.max(0)) / 2
    scale_prior = (np.ptp(target_edge, axis=0) / np.ptp(source_edge, axis=0)).mean()

    def loss(params):
        scale, dx, dy = params
        offset = target_center + [dx, dy]
        mapped = (source_edge - source_center) * scale + offset
        forward = guide_tree.query(mapped)[0]
        reverse = raw_tree.query((target_edge - offset) / scale + source_center)[0] * scale
        return 0.5 * (np.minimum(forward, 24).mean() + np.minimum(reverse, 24).mean())

    fitted = optimize.minimize(loss, (scale_prior, 0, 0), method="Powell",
                               bounds=((scale_prior * .9, scale_prior * 1.10), (-25, 25), (-25, 25)),
                               options={"ftol": 1e-5, "xtol": 1e-3})
    scale, dx, dy = fitted.x
    return scale, target_center + [dx, dy] - source_center * scale


def register(image, guide):
    source_mask = foreground(image)
    target_mask = foreground(guide, guide=True)
    scale, offset = similarity(source_mask, target_mask)
    yy, xx = np.indices(target_mask.shape)
    xy = (np.array([xx, yy]) - offset[:, None, None]) / scale
    rgb = np.stack([ndimage.map_coordinates(channel, xy[::-1], order=1, mode="nearest")
                    for channel in np.moveaxis(image, -1, 0)], axis=-1)
    mask = ndimage.map_coordinates(source_mask.astype(np.float32), xy[::-1], order=1, mode="constant") > .5
    source, target = border(mask), border(target_mask)
    error = np.r_[spatial.cKDTree(target).query(source)[0], spatial.cKDTree(source).query(target)[0]]
    transform = {"scale": float(scale), "offset_xy": offset.tolist(),
                 "iou": float((mask & target_mask).sum() / (mask | target_mask).sum()),
                 "contour_p90_px": float(np.quantile(error, .90)), "contour_mean_px": float(error.mean())}
    return rgb, mask, target_mask, transform


def board(images, path):
    width, height = 210, 208
    canvas = Image.new("RGB", (width * len(VIEWS), height * 3 + 28), "#202630")
    labels = ImageDraw.Draw(canvas)
    for column, name in enumerate(VIEWS):
        guide, rgb, mask, goal, metrics = images[name]
        x = column * width
        labels.text((x + 7, 5), f"{name}  IoU {metrics['iou']:.2f}", fill="white", font_size=14)
        overlay = np.full((*mask.shape, 3), [238, 232, 219], np.uint8)
        overlay[mask & goal] = [96, 155, 127]
        overlay[mask & ~goal] = [207, 91, 102]
        overlay[goal & ~mask] = [91, 129, 196]
        for row, plate in enumerate((guide, rgb, overlay)):
            img = Image.fromarray(plate).resize((203, 203), Image.Resampling.LANCZOS)
            canvas.paste(img, (x + 3, 26 + row * height))
    canvas.save(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--guides", type=Path, required=True)
    parser.add_argument("--generated", type=Path, required=True)
    parser.add_argument("--original-sheet", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    frames = {}
    provenance = {}
    for name in VIEWS:
        raw_path = args.generated / f"{name}.png"
        raw = np.asarray(Image.open(raw_path).convert("RGB"))
        guide = np.asarray(Image.open(args.guides / f"{name}.png").convert("RGB"))
        rgb, mask, goal, measured = register(raw, guide)
        Image.fromarray(np.dstack((rgb, mask.astype(np.uint8) * 255))).save(args.output / f"{name}.png")
        measured["generation_sha256"] = hashlib.sha256(raw_path.read_bytes()).hexdigest()
        frames[name] = (guide, rgb, mask, goal, measured)
        provenance[name] = measured
    (args.output / "alignment.json").write_text(json.dumps(provenance, indent=2) + "\n")
    board(frames, args.output / "registration-comparison.png")

    sheet = Image.open(args.original_sheet).convert("RGB")
    size = sheet.width // 2
    names = (*CARDINALS, *VIEWS)
    complete = Image.new("RGB", (5 * 242, 2 * 264), "#202630")
    labels = ImageDraw.Draw(complete)
    for index, name in enumerate(names):
        if index < 4:
            row, col = divmod(index, 2)
            crop = sheet.crop((col * size, row * size, (col + 1) * size, (row + 1) * size))
        else:
            crop = Image.fromarray(frames[name][1])
        row, col = divmod(index, 5)
        labels.text((col * 242 + 10, row * 264 + 7), name, fill="#f9f5ed", font_size=15)
        complete.paste(crop.resize((232, 232), Image.Resampling.LANCZOS), (col * 242 + 5, row * 264 + 28))
    complete.save(args.output / "ten-views.png")


if __name__ == "__main__":
    main()
