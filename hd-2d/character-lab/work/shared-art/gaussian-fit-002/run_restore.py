"""Restore eye depth and high-frequency source paint on the frozen Gaussian body."""

import argparse
import json
from pathlib import Path
import time

import numpy as np
from PIL import Image, ImageDraw

from surface import Camera, build_renderer, orbit_camera, raster
from atlas import PackedPaint
from compose import paint_surface, prepare_charts
from edit_shape import correct_eye_depth, fit_body, shape_metrics
from eye_decal import prepare_eyes
from paint_reference import prepare_paint
from run import digest, downsize_character, on_paper


MAIN_VIEWS = ("front", "front-right-40", "right", "back", "left")
AXES = ("front", "right", "back", "left")


def save_image(output, name, rgba):
    Image.fromarray(rgba).save(output / f"{name}.png")


def load_rgba(path):
    return np.asarray(Image.open(path).convert("RGBA"))


def make_boards(output, images, reference):
    board_bg = (29, 34, 43)
    pale = (244, 238, 225)
    columns = ("front", "front-right-40", "right", "left", "back")
    labels = [("source", "Source artwork"), ("before", "004"),
              ("shape", "Shape only"), ("paint", "Shape + artwork")]
    dimensions = (230, 170)
    board = Image.new("RGB", (119 + len(columns) * dimensions[0], 35 + len(labels) * dimensions[1]), board_bg)
    draw = ImageDraw.Draw(board)
    for index, name in enumerate(columns):
        draw.text((119 + index * dimensions[0] + 4, 9), name, fill=pale, font_size=15)
    for row, (key, label) in enumerate(labels):
        y = 34 + row * dimensions[1]
        draw.text((7, y + 8), label, fill=pale, font_size=13)
        for column, name in enumerate(columns):
            x = 119 + column * dimensions[0]
            if key == "source":
                if name not in reference:
                    draw.text((x + 8, y + 70), "Source angle unavailable", fill=pale, font_size=12)
                    continue
                frame = reference[name]
            else:
                frame = images[key][name]
            pic = on_paper(frame).crop((190, 92, 434, 260)).resize((226, 165), Image.Resampling.LANCZOS)
            board.paste(pic, (x, y))
    board.save(output / "face-comparison.png")

    rows = [("before", "004"), ("previous", "Previous Gaussian fit"), ("paint", "Surface artwork")]
    width, height = 214, 244
    board = Image.new("RGB", (len(columns) * width, len(rows) * height + 28), board_bg)
    draw = ImageDraw.Draw(board)
    for idx, name in enumerate(columns):
        draw.text((idx * width + 8, 7), name, fill=pale, font_size=14)
    for row, (key, label) in enumerate(rows):
        for i, name in enumerate(columns):
            bottom = height * row + 28
            sprite = downsize_character(Image.fromarray(images[key][name]), 213)
            x = width * i
            draw.text((x + width // 2, bottom + 4), label, anchor="mt", fill=pale, font_size=13)
            board.paste(sprite, (x + (width - sprite.width) // 2, bottom + 23))
    board.save(output / "full-comparison.png")

    display_columns = ("front", "front-right-40", "right", "back")
    width, height = 134, 128
    board = Image.new("RGB", (len(display_columns) * width, 29 + 2 * height), board_bg)
    draw = ImageDraw.Draw(board)
    for column, name in enumerate(display_columns):
        x = width * column
        draw.text((x + width // 2, 7), name, anchor="mt", fill=pale, font_size=11)
        for row, (key, label) in enumerate((("before", "004"), ("paint", "New"))):
            y = 29 + row * height
            sprite = downsize_character(Image.fromarray(images[key][name]), 96)
            draw.text((x + width // 2, y + 6), label, anchor="mt", fill=pale, font_size=12)
            board.paste(sprite, (x + (width - sprite.width) // 2, y + 22))
    board.save(output / "size-96.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, type=Path, help="Gaussian-fit-001 artifact root")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--shape-strength", default=1.0, type=float)
    parser.add_argument("--eye-strength", default=1.12, type=float)
    parser.add_argument("--refine", type=Path, help="Reuse a prior candidate's field and refine eye depth and paint")
    parser.add_argument("--finish", action="store_true", help="Fit smaller hair contours and share eye anchors across views")
    parser.add_argument("--paint-only", action="store_true", help="Keep prior geometry and clean up the oblique cheek paint")
    parser.add_argument("--eye-decals", action="store_true", help="Try anchored original eyelid and iris artwork at oblique angles")
    parser.add_argument("--clean-eye-fringe", action="store_true", help="Restore the original skin tint below decal edges")
    parser.add_argument("--fringe-strength", default=0.0, type=float)
    parser.add_argument("--orbit", action="store_true", help="Render both oblique sides and transition angles")
    args = parser.parse_args()
    if (args.finish or args.paint_only) and args.refine is None:
        parser.error("--finish and --paint-only require a prior candidate via --refine")
    if args.finish and args.paint_only:
        parser.error("--finish and --paint-only are separate stages")
    if args.eye_decals and not args.paint_only:
        parser.error("--eye-decals must be applied with --paint-only")
    if args.clean_eye_fringe and not args.eye_decals:
        parser.error("--clean-eye-fringe requires --eye-decals")
    if not 0 <= args.fringe_strength <= 1:
        parser.error("--fringe-strength must be between 0 and 1")
    start = time.monotonic()
    base, output = args.base, args.output
    inputs = base / "inputs"
    settings = json.loads((inputs / "cameras.json").read_text())
    width, height = settings["size"]
    cameras = {name: Camera.from_record(settings["views"][name], width, height) for name in MAIN_VIEWS}
    original_model = base / "fit-v1/surfels.npz"
    previous_model = base / "fit-v2/surfels.npz"
    with np.load(original_model) as initial, np.load(previous_model) as previous:
        points = previous["position"]
        normals = previous["normal"]
        colors = initial["initial_rgb"]
        original_points = initial["initial_position"]
        sigma = initial["tangent_sigma"].item()
        triangles = initial["original_triangle"]
        barycentric = initial["barycentric"]
    paint = prepare_paint(inputs)
    output.mkdir(parents=True, exist_ok=False)
    library = build_renderer(output / "disk-renderer.dylib")
    if args.refine is None:
        initial_surfaces = {}
        for name in AXES:
            print(f"Initial surface {name}", flush=True)
            initial_surfaces[name] = raster(library, points, normals, colors, sigma, cameras[name])
        points, normals, profile = fit_body(points, normals, cameras, paint,
                                             initial_surfaces, args.shape_strength)
        prior = {}
    else:
        with np.load(args.refine / "surface.npz") as shaped:
            points, normals = shaped["position"], shaped["normal"]
        prior = json.loads((args.refine / "metrics.json").read_text())
        profile = prior["geometry"]
    hair_profile = prior.get("hair_geometry")
    if args.finish:
        eye = prior["eye_depth"]
        initial_surfaces = {name: raster(library, points, normals, colors, sigma, cameras[name]) for name in AXES}
        points, normals, hair_profile = fit_body(points, normals, cameras, paint, initial_surfaces,
                                                 args.shape_strength, hair_only=True)
        print(f"Refined hair by {hair_profile['max_displacement_px']:.1f}px maximum", flush=True)
    elif args.paint_only:
        eye = prior["eye_depth"]
    else:
        points, normals, eye = correct_eye_depth(library, points, normals, colors, sigma, cameras["front"],
                                                  args.eye_strength, bridge=args.refine is not None)
        print(f"Restored eye socket depth by {eye['max_eye_lift_px']:.1f}px maximum", flush=True)
    surfaces = {}
    for name in AXES:
        print(f"Fitted surface {name}", flush=True)
        surface = raster(library, points, normals, colors, sigma, cameras[name])
        surfaces[name] = surface
        profile["view_contours"][name]["after"] = shape_metrics(surface.alpha, paint[name]["shape"], height)
        if hair_profile:
            hair_profile["view_contours"][name]["after"] = shape_metrics(surface.alpha, paint[name]["shape"], 162)

    charts = prepare_charts(paint, surfaces, coherent=args.refine is not None, shared_eyes=args.finish)
    atlas = PackedPaint.load(inputs, triangles, barycentric, cameras) if args.refine is not None else None
    eye_decals = prepare_eyes(paint["front"]["raw_rgb"], surfaces["front"]) if args.eye_decals else None
    reference = {name: np.round(image["raw_rgb"] * 255).astype(np.uint8) for name, image in paint.items()}
    before = {name: load_rgba(inputs / f"baseline-{name}.png") for name in MAIN_VIEWS}
    previous = {name: load_rgba(base / "fit-v2" / f"fitted-{name}.png") for name in MAIN_VIEWS}
    images = {"before": before, "previous": previous, "shape": {}, "paint": {}}
    if args.orbit:
        center_uv = np.array([(width - 1) / 2, (height - 1) / 2])
        front = cameras["front"]
        center_right = (center_uv - front.offset) @ front.pixel_matrix / front.pixel_scale**2
        center_depth = (original_points.min(axis=0) + original_points.max(axis=0)) * 0.5 @ front.direction
        center = center_right + center_depth * front.direction
        for angle in (-75, -60, -40, -20, 20, 60, 75):
            cameras[f"azimuth-{angle:+d}"] = orbit_camera(front, center, angle)

    for name, camera in cameras.items():
        print(f"Painting {name}", flush=True)
        surface = surfaces.get(name)
        if surface is None:
            surface = raster(library, points, normals, colors, sigma, camera)
        painted = paint_surface(surface, points, normals, charts, atlas, shared_eyes=args.finish,
                                clean_cheek=args.paint_only, decals=eye_decals,
                                clean_eye_fringe=args.clean_eye_fringe, fringe_strength=args.fringe_strength)
        save_image(output, f"paint-{name}", painted)
        if name in MAIN_VIEWS:
            images["paint"][name] = painted
            images["shape"][name] = surface.png()
            save_image(output, f"shape-{name}", images["shape"][name])
        if name in {"front", "front-right-40", "right", "left"}:
            np.savez_compressed(output / f"depth-{name}.npz", depth=surface.depth, alpha=surface.alpha)
    make_boards(output, images, reference)
    np.savez_compressed(output / "surface.npz", position=points, normal=normals, initial_rgb=colors,
                        tangent_sigma=sigma, peak_opacity=0.86, original_triangle=triangles,
                        barycentric=barycentric)
    receipt = {"source_camera_sha256": digest(inputs / "cameras.json"),
               "original_model_sha256": digest(original_model), "previous_model_sha256": digest(previous_model),
               "disks": len(points), "geometry": profile, "eye_depth": eye,
               "shape_strength": args.shape_strength, "eye_strength": args.eye_strength,
               "refined_model_sha256": digest(args.refine / "surface.npz") if args.refine is not None else None,
               "side_eye_paint_shift_px": {name: chart.eye_shift.tolist() for name, chart in charts.items()},
               "eye_centers_shared": args.finish, "clean_oblique_cheek": args.paint_only,
               "eye_decals": args.eye_decals,
               "clean_eye_fringe": args.clean_eye_fringe,
               "fringe_strength": args.fringe_strength,
               "hair_geometry": hair_profile,
               "chart_provenance": {name: view["metadata"] for name, view in paint.items()},
               "views": list(cameras), "elapsed_s": round(time.monotonic() - start, 2)}
    (output / "metrics.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(f"Finished in {receipt['elapsed_s']}s", flush=True)


if __name__ == "__main__":
    main()
