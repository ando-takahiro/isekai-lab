"""Remove only the displaced inner-ear pigment from the true temple surface."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

from sculpt_ears import board, VIEWS
from fit_extra_views import ROOT_CENTER, Camera, build_renderer, open_rgba, orbit_camera, raster, sample, smooth

# Annotations of the false feature and disjoint skin samples in the fixed
# 003 oblique captures, made against enlarged crops.
MARKS = {
    1: {"view": "front-right-40", "center": (314, 179), "radius": (13., 14.),
        "skin_box": (294, 184, 303, 197)},
    -1: {"view": "front-left-40", "center": (321, 178), "radius": (14., 15.),
         "skin_box": (317, 196, 331, 208)},
}


def pigment_at(source, box):
    x0, y0, x1, y1 = box
    rgb = source[y0:y1, x0:x1, :3].reshape(-1, 3).astype(float) / 255
    good = (rgb[:, 0] > .73) & (rgb[:, 1] > .44) & (rgb[:, 2] > .21)
    if not good.any():
        raise ValueError("Missing healthy skin observation")
    return np.median(rgb[good], axis=0)


def remove(frame, model, guide, mark, sign):
    yx = np.where(model.disk >= 0)
    xyz = model.positions(yx)
    uv = guide.camera.project(xyz)
    depth = xyz @ guide.camera.direction * guide.camera.pixel_scale
    delta = np.abs(depth - sample(guide.depth, uv))
    visible = (1 - smooth(2.1, 8.5, delta)) * smooth(.55, .89, sample(guide.alpha, uv))
    delta_uv = (uv - mark["center"]) / mark["radius"]
    radius = np.sum(delta_uv**2, axis=1)
    face = smooth(.055, .10, xyz[:, 0] * sign)
    direct = smooth(.25, .53, model.camera.direction[0] * sign)
    weight = (1 - smooth(.38, 1.0, radius)) * visible * face * direct
    old = frame[yx][..., :3].astype(float) / 255
    # Low frequency warmth is retained, while the false inner-ear ink
    # and geometry-projector speckle are removed from the patch.
    tone = np.clip(mark["skin"] + .023 * delta_uv[:, 1:2], 0, 1)
    paint = old * (1 - weight[:, None]) + tone * weight[:, None]
    result = frame.copy()
    result[yx[0], yx[1], :3] = np.rint(np.clip(paint, 0, 1) * 255).astype(np.uint8)
    return result, int((weight > .5).sum())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--seed", type=Path, required=True)
    parser.add_argument("--novel", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    settings = json.loads((args.base / "inputs/cameras.json").read_text())
    cams = {name: Camera.from_record(data, *settings["size"]) for name, data in settings["views"].items()}
    for name, az in VIEWS.items():
        if name not in cams:
            cams[name] = orbit_camera(cams["front"], ROOT_CENTER, az)
    with np.load(args.seed / "surface.npz") as data:
        points, normals, color = data["position"], data["normal"], data["initial_rgb"]
        sigma = data["tangent_sigma"].item()
    lib = build_renderer(args.output / "temple-renderer.dylib")
    before, after, guide, marks = {}, {}, {}, {}
    for sign, data in MARKS.items():
        mark = data.copy()
        name = mark["view"]
        frame = open_rgba(args.seed / f"after-{name}.png")
        marks[sign] = {**mark, "skin": pigment_at(frame, mark["skin_box"])}
        guide[sign] = raster(lib, points, normals, color, sigma, cams[name])
    updated = {}
    for name in ("front-right-40", "front-left-40", "right-65", "left-65", "right", "left"):
        path = args.seed / f"after-{name}.png"
        if not path.exists():
            path = args.novel / f"baseline-{name}.png"
        prior = open_rgba(path)
        sign = 1 if cams[name].direction[0] > 0 else -1
        surface = guide[sign] if name == MARKS[sign]["view"] else raster(lib, points, normals, color, sigma, cams[name])
        after[name], updated[name] = remove(prior, surface, guide[sign], marks[sign], sign)
        before[name] = prior
        Image.fromarray(after[name]).save(args.output / f"cleaned-{name}.png")
    board(args.output / "temple-comparison.png", (("Before", before), ("False ear off", after)))
    (args.output / "receipt.json").write_text(json.dumps({"marks": MARKS, "affected_pixels": updated,
                                                        "geometry_source": "frozen 003"}, indent=2) + "\n")


if __name__ == "__main__":
    main()
