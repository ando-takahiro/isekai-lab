"""Rerun the frozen comparison with the face protected from geometry and paint changes."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

from fit import FIT_VIEWS, fit_color, shape_metrics
from references import load_references
from run import VIEWS, color_metrics, digest, make_comparison
from surfels import Camera, Surfels, render, unit


def smooth(low, high, values):
    t = np.clip((values - low) / (high - low), 0, 1)
    return t**2 * (3 - 2 * t)


def hair_weight(points, cameras):
    front_y = cameras["front"].project(points)[:, 1]
    right_x = cameras["right"].project(points)[:, 0]
    crown = 1 - smooth(132, 168, front_y)
    back = smooth(308, 342, right_x) * (1 - smooth(184, 207, front_y))
    return np.maximum(crown, back)


def render_local(sampled, surfels, points, normals, colors, modified, camera):
    # The rest of the pixels still have the exact same disks and depth order.
    footprint = int(np.ceil(2.8 * np.hypot(surfels.sigma * camera.pixel_scale, 0.4) + 2))
    old_xy = camera.project(surfels.points[modified])
    new_xy = camera.project(points)
    changed_xy = np.concatenate((old_xy, new_xy[modified]))
    bound_min = np.maximum(np.floor(changed_xy.min(axis=0)).astype(int) - footprint, 0)
    bound_max = np.minimum(np.ceil(changed_xy.max(axis=0)).astype(int) + footprint + 1,
                           [camera.width, camera.height])
    selected = ((new_xy >= bound_min - footprint) & (new_xy < bound_max + footprint)).all(axis=1)
    width, height = bound_max - bound_min
    cropped = Camera(camera.pixel_matrix, camera.offset - bound_min, camera.direction, width, height)
    rgba, depth = render(points[selected], normals[selected], colors[selected], surfels.sigma, cropped)
    x, y = bound_min
    full = sampled.copy()
    full[y:y + height, x:x + width] = rgba
    full_depth = np.full(sampled.shape[:2], -np.inf, dtype=np.float32)
    full_depth[y:y + height, x:x + width] = depth
    return full, full_depth


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", required=True, type=Path)
    parser.add_argument("--previous", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    inputs, previous, output = args.inputs, args.previous, args.output
    settings = json.loads((inputs / "cameras.json").read_text())
    width, height = settings["size"]
    cameras = {name: Camera.from_record(settings["views"][name], width, height) for name in VIEWS}
    refs = load_references(inputs / "original.png", inputs / "capeless.png", width)
    with np.load(previous / "surfels.npz") as data:
        surfels = Surfels(data["initial_position"], data["initial_normal"], data["initial_rgb"],
                          data["original_triangle"], data["barycentric"], data["tangent_sigma"].item())
        fitted_points, fitted_normals = data["position"], data["normal"]
    output.mkdir(parents=True, exist_ok=False)
    weight = hair_weight(surfels.points, cameras).astype(np.float32)
    modified = weight > 0
    scaled = 0.80 * weight[:, None]
    points = surfels.points + scaled * (fitted_points - surfels.points)
    normals = surfels.normals.copy()
    normals[modified] = unit(normals[modified] + scaled[modified] * (fitted_normals[modified] - normals[modified]))
    sampled = {name: np.asarray(Image.open(previous / f"sampled-{name}.png").convert("RGBA"))
               for name in VIEWS}
    baseline = {name: np.asarray(Image.open(inputs / f"baseline-{name}.png").convert("RGBA"))
                for name in VIEWS}
    shape, depth = {}, {}
    for name, camera in cameras.items():
        print(f"Hair geometry {name}", flush=True)
        shape[name], depths = render_local(sampled[name], surfels, points, normals, surfels.colors, modified, camera)
        if name in FIT_VIEWS:
            depth[name] = depths

    _, base, detail, _ = fit_color(surfels, points, normals, modified, cameras, refs, depth)
    # Low-frequency paint is a mild color correction; original high-frequency
    # texture remains dominant so projected fragments don't create second lines.
    colors = np.clip(surfels.colors + weight[:, None] *
                     (0.55 * (base - surfels.colors) + 0.20 * detail), 0, 1)
    fitted = {}
    for name, camera in cameras.items():
        print(f"Hair color {name}", flush=True)
        fitted[name], _ = render_local(sampled[name], surfels, points, normals, colors, modified, camera)
        assert np.array_equal(fitted[name][..., 3], shape[name][..., 3])
        Image.fromarray(shape[name]).save(output / f"shape-{name}.png")
        Image.fromarray(fitted[name]).save(output / f"fitted-{name}.png")
    assert np.array_equal(points[~modified], surfels.points[~modified])
    assert np.array_equal(normals[~modified], surfels.normals[~modified])
    assert np.array_equal(colors[~modified], surfels.colors[~modified])
    preview = {"baseline": baseline, "sampled": sampled, "shape": shape, "fitted": fitted,
               "reference": {name: np.rint(ref["raw_rgb"] * 255).astype(np.uint8) for name, ref in refs.items()}}
    make_comparison(output, preview, refs)
    receipt = {
        "previous_model_sha256": digest(previous / "surfels.npz"),
        "hair_applied_displacement_scale": 0.80, "hair_base_color_weight": 0.55,
        "hair_detail_weight": 0.20, "hair_disks": int(modified.sum()),
        "max_displacement_world": float(np.linalg.norm(points - surfels.points, axis=1).max()),
        "shape_metrics_capeless": {}, "color_metrics_original": {},
    }
    for name, ref in refs.items():
        compared = {key: views[name] for key, views in preview.items() if key != "reference"}
        receipt["shape_metrics_capeless"][name] = {
            key: shape_metrics(pixels[..., 3] / 255, ref["shape"], ref["shape_end"])
            for key, pixels in compared.items()
        }
        receipt["color_metrics_original"][name] = color_metrics(compared, ref)
    np.savez_compressed(output / "surfels.npz", position=points, normal=normals, rgb=colors,
                        tangent_sigma=surfels.sigma, peak_opacity=0.86, hair_weight=weight,
                        original_triangle=surfels.faces, barycentric=surfels.barycentric)
    (output / "metrics.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("Saved the face-protected comparison.", flush=True)


if __name__ == "__main__":
    main()
