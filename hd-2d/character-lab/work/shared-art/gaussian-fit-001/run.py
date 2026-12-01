"""Build one mesh-initialized Gaussian fitting comparison on CPU."""

import argparse
import hashlib
import json
from pathlib import Path
import time

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from fit import FIT_VIEWS, fit_color, fit_shape, shape_metrics
from references import load_references
from surfels import Camera, render, sample_mesh


VIEWS = ("front", "right", "front-right-40", "left", "back")
LABELS = {
    "reference": "Source",
    "baseline": "004 · painted mesh",
    "sampled": "Initial Gaussians",
    "shape": "Shape fit",
    "fitted": "Shape + color fit",
}
PAPER = (234, 229, 218)
HEAD_CROP = (170, 16, 455, 236)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def on_paper(pixels):
    image = Image.fromarray(pixels)
    if image.mode == "RGB":
        return image
    background = Image.new("RGB", image.size, PAPER)
    background.paste(image, mask=image.getchannel("A"))
    return background


def downsize_character(image, height):
    bbox = image.getchannel("A").getbbox()
    if bbox is None:
        raise ValueError("Could not resize a fully transparent character")
    sprite = image.crop(bbox)
    return on_paper(np.array(sprite.resize((round(sprite.width * height / sprite.height), height),
                                          Image.Resampling.LANCZOS)))


def make_comparison(output, preview, references):
    row_labels = ("reference", "baseline", "sampled", "shape", "fitted")
    modes = [("front", "Fit · front"), ("right", "Fit · right"), ("front-right-40", "Review · 40°"),
             ("left", "Review · left"), ("back", "Review · back")]
    cell_width, cell_height, margin_left = 208, 162, 152
    board = Image.new("RGB", (margin_left + len(modes) * cell_width, 39 + len(row_labels) * cell_height),
                      (27, 33, 42))
    draw = ImageDraw.Draw(board)
    for index, (_, title) in enumerate(modes):
        draw.text((margin_left + cell_width * index + 10, 12), title, fill="white", font_size=15)
    for row, mode in enumerate(row_labels):
        top = 37 + row * cell_height
        draw.text((10, top + 15), LABELS[mode], fill="white", font_size=13)
        for column, (name, _) in enumerate(modes):
            if mode == "reference" and name not in references:
                draw.text((margin_left + cell_width * column + 10, top + 57), "Review angle", fill="#b4bfcc")
                continue
            pixels = preview[mode][name]
            image = on_paper(pixels).crop(HEAD_CROP).resize((205, 158), Image.Resampling.LANCZOS)
            board.paste(image, (margin_left + cell_width * column, top))
    board.save(output / "comparison.png")

    modes = ("baseline", "sampled", "shape", "fitted")
    board = Image.new("RGB", (560, 157), (27, 33, 42))
    draw = ImageDraw.Draw(board)
    for index, mode in enumerate(modes):
        sprite = downsize_character(Image.fromarray(preview[mode]["front-right-40"]), 96)
        center = index * 140 + 70
        draw.text((center, 14), LABELS[mode], anchor="mt", fill="white", font_size=12)
        board.paste(sprite, (center - sprite.width // 2, 43))
    board.save(output / "size-96.png")

    modes = ("baseline", "sampled", "shape")
    board = Image.new("RGB", (660, 4 * 170 + 25), (27, 33, 42))
    draw = ImageDraw.Draw(board)
    for column, mode in enumerate(modes):
        draw.text((column * 220 + 8, 6), LABELS[mode], fill="white", font_size=14)
    for row, name in enumerate(references):
        ref = references[name]
        target = ref["shape"]
        for column, mode in enumerate(modes):
            mask = preview[mode][name][..., 3] >= 128
            overlay = np.full((*mask.shape, 3), (232, 229, 220), dtype=np.uint8)
            overlay[mask & target] = (82, 141, 113)
            overlay[mask & ~target] = (206, 85, 95)
            overlay[~mask & target] = (73, 118, 183)
            overlay[ref["shape_end"]:] = (232, 229, 220)
            tile = Image.fromarray(overlay).crop(HEAD_CROP).resize((207, 160), Image.Resampling.NEAREST)
            x, y = column * 220, 24 + row * 170
            board.paste(tile, (x, y))
            draw.text((x + 5, y + 5), name, fill="#191a23", font_size=13)
    board.save(output / "silhouettes.png")


def color_metrics(compare, reference):
    # Measure every method on the same interior foreground pixels.
    shared = reference["color_region"].copy()
    for method in compare.values():
        shared &= method[..., 3] >= 230
    shared = ndimage.binary_erosion(shared)
    expected = reference["raw_rgb"][shared]
    if not shared.any():
        raise ValueError("No common color evaluation pixels")
    return {mode: {"mean_abs_srgb_255": float(np.abs(image[..., :3][shared] - expected * 255).mean()),
                   "common_pixels": int(shared.sum())}
            for mode, image in compare.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--density", default=0.83, type=float)
    parser.add_argument("--iterations", default=4, type=int)
    args = parser.parse_args()
    if args.density <= 0 or args.iterations < 0:
        parser.error("density must be positive and iterations nonnegative")
    inputs, output = args.inputs, args.output
    start = time.monotonic()
    record = json.loads((inputs / "cameras.json").read_text())
    width, height = record["size"]
    cameras = {name: Camera.from_record(record["views"][name], width, height) for name in VIEWS}
    if width != height:
        raise ValueError("Reference sheets require square camera images")
    references = load_references(inputs / "original.png", inputs / "capeless.png", width)
    mesh = np.load(inputs / "baseline.npz")
    atlas = np.asarray(Image.open(inputs / "painted-atlas.png").convert("RGBA")) / 255
    output.mkdir(parents=True, exist_ok=False)
    surfels = sample_mesh(mesh, atlas, cameras["front"], args.density)
    print(f"Sampled {len(surfels.points):,} disks, sigma {surfels.sigma * cameras['front'].pixel_scale:.3f} px",
          flush=True)
    points, normals, active, history = fit_shape(surfels, cameras, references, args.iterations)
    displacement = np.linalg.norm(points - surfels.points, axis=1)
    print(f"Shape fit: {len(history) - 1} accepted steps; max offset {displacement.max():.5f}", flush=True)

    rendered = {mode: {} for mode in LABELS}
    for name, ref in references.items():
        rendered["reference"][name] = np.rint(ref["raw_rgb"] * 255).astype(np.uint8)
    depth_maps = {}
    for name, camera in cameras.items():
        print(f"Rasterizing {name}", flush=True)
        baseline = Image.open(inputs / f"baseline-{name}.png").convert("RGBA")
        rendered["baseline"][name] = np.array(baseline)
        rendered["sampled"][name], _ = render(surfels.points, surfels.normals,
                                               surfels.colors, surfels.sigma, camera)
        rendered["shape"][name], depth = render(points, normals, surfels.colors, surfels.sigma, camera)
        if name in FIT_VIEWS:
            depth_maps[name] = depth

    colors, base, detail, recolored = fit_color(surfels, points, normals, active, cameras, references, depth_maps)
    assert np.array_equal(points[~active], surfels.points[~active])
    assert np.array_equal(normals[~active], surfels.normals[~active])
    assert np.array_equal(colors[~active], surfels.colors[~active])
    for name, camera in cameras.items():
        rendered["fitted"][name], _ = render(points, normals, colors, surfels.sigma, camera)
        assert np.array_equal(rendered["shape"][name][..., 3], rendered["fitted"][name][..., 3])

    for mode, views in rendered.items():
        for name, rgba in views.items():
            Image.fromarray(rgba).save(output / f"{mode}-{name}.png")
    make_comparison(output, rendered, references)
    np.savez_compressed(output / "surfels.npz",
                        position=points, normal=normals, tangent_sigma=surfels.sigma, peak_opacity=0.86,
                        initial_position=surfels.points, initial_normal=surfels.normals,
                        initial_rgb=surfels.colors, rgb=colors, base_rgb=base, detail_rgb=detail,
                        original_triangle=surfels.faces, barycentric=surfels.barycentric, fitted_region=active)
    shape = {}
    color = {}
    for name, ref in references.items():
        view = {mode: rendered[mode][name] for mode in ("baseline", "sampled", "shape", "fitted")}
        shape[name] = {mode: shape_metrics(pixels[..., 3] / 255, ref["shape"], ref["shape_end"])
                       for mode, pixels in view.items()}
        color[name] = color_metrics(view, ref)
    receipt = {
        "input_sha256": {file.name: digest(file) for file in sorted(inputs.iterdir()) if file.is_file()},
        "camera_order": VIEWS, "fit_views": FIT_VIEWS, "reference_alignment":
        {name: ref["alignment"] for name, ref in references.items()},
        "num_disks": len(points), "active_disks": int(active.sum()), "recolored_disks": recolored,
        "density_per_projected_area": args.density, "sigma_world": surfels.sigma, "iterations": args.iterations,
        "alpha_threshold": 0.5, "max_displacement_world": float(displacement.max()),
        "median_displacement_active_world": float(np.median(displacement[active])),
        "shape_fit_history": history, "shape_metrics_capeless": shape, "color_metrics_original": color,
        "elapsed_seconds": round(time.monotonic() - start, 2),
    }
    (output / "metrics.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"Wrote comparison and {len(points):,} fitted disks in {receipt['elapsed_seconds']:.1f}s", flush=True)


if __name__ == "__main__":
    main()
