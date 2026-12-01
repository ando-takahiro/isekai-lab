"""Compare upright construction before carrying the illustration paint over it."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "gaussian-fit-002"))
from surface import Camera, build_renderer, orbit_camera, raster, sample, smooth, unit
from atlas import PackedPaint
from compose import prepare_charts, paint_surface
from eye_decal import prepare_eyes
from paint_reference import prepare_paint

from pose import Pose, position_report
from refine_sections import level_outsoles, refit_sections


ANGLE = {"front": 0, "right": 90, "back": 180, "left": -90, "front-right-40": 40, "front-left-40": -40}


def open_rgba(path):
    with Image.open(path) as image:
        return np.asarray(image.convert("RGBA"))


def image_on_paper(frame):
    fg = Image.fromarray(frame, "RGBA")
    background = Image.new("RGBA", fg.size, "#efe8db")
    background.alpha_composite(fg)
    return background.convert("RGB")


def save_frame(output, name, pixels):
    Image.fromarray(pixels).save(output / f"{name}.png")


def capeless_plates(inputs, refs, size):
    with Image.open(inputs / "capeless.png") as image:
        sheet = np.asarray(image.convert("RGB"), dtype=np.float32)
    yy, xx = np.indices((size, size))
    grid = np.c_[xx.ravel(), yy.ravel()]
    result = {}
    for index, name in enumerate(("front", "right", "back", "left")):
        y, x = divmod(index, 2)
        tile = sheet[y * size:(y + 1) * size, x * size:(x + 1) * size]
        view = refs[name]["metadata"]
        xy = grid * view["alignment_scale"] + view["alignment_offset"]
        rgb = sample(tile, xy).reshape(size, size, 3)
        result[name] = np.dstack((rgb, refs[name]["shape"] * 255)).astype(np.uint8)
    return result


def neutral_colors(normals, azimuth):
    a = np.deg2rad(azimuth)
    # The key is just off camera and above. Depth and pose share the same
    # lighting in every before/after pair.
    key = unit(np.array([np.sin(a - 0.39), -np.cos(a - 0.39), 0.81]))
    light = 0.63 + 0.35 * np.clip(normals @ key, -0.9, 1)
    return np.c_[light * 0.74, light * 0.66, light * 0.54].astype(np.float32)


def level_camera(reference, name):
    return orbit_camera(reference, np.array([0.00234, -0.07599, 0.00162]), ANGLE[name], elevation=0)


def measured_balance(points, ground):
    soles = []
    for sign in (-1, 1):
        boot = points[(points[:, 0] * sign > 0.025) & (points[:, 2] < ground + 0.030)]
        soles.append(float(np.quantile(boot[:, 1], [0.035, 0.965]).mean()))
    support = float(np.mean(soles))
    result = {"sole_y": support, "sections": {}}
    for name, z, half in (("ankle", -.397, .16), ("knee", -.238, .16),
                          ("pelvis", -.066, .15), ("chest", .065, .105), ("neck", .171, .080),
                          ("head", .310, .15)):
        part = points[(np.abs(points[:, 2] - z) < 0.011) & (np.abs(points[:, 0]) < half)]
        y = float(np.quantile(part[:, 1], [0.035, 0.965]).mean())
        result["sections"][name] = {"y": y, "z": z, "behind_sole_y": y - support}
    return result


def balance_sheet(path, neutral, cameras, profiles, ground):
    crop = (193, 23, 435, 609)
    cell = (222, 528)
    board = Image.new("RGB", (cell[0] * 4, cell[1]), "#1e2530")
    draw = ImageDraw.Draw(board)
    for index, (view, label) in enumerate((("right", "Before"), ("right", "Rebuilt posture"),
                                           ("left", "Before"), ("left", "Rebuilt posture"))):
        camera = cameras[view]
        profile = profiles[label]
        tile = image_on_paper(neutral[label][view])
        overlay = ImageDraw.Draw(tile)
        ankle = camera.project(np.array([0., profile["sole_y"], ground]))
        overlay.line((ankle[0], 65, ankle[0], ankle[1]), fill="#267d8a", width=2)
        marker = [ankle, *(camera.project(np.array([0., p["y"], p["z"]]))
                           for p in profile["sections"].values())]
        overlay.line([tuple(point) for point in marker], fill="#c25b3b", width=2)
        for x, y in marker:
            overlay.ellipse((x - 3, y - 3, x + 3, y + 3), fill="#c25b3b", outline="#fbecda")
        draw.text((index * cell[0] + 8, 7), f"{view.capitalize()} · {label}",
                  fill="#f6eee2", font_size=14)
        board.paste(tile.crop(crop).resize((218, 497), Image.Resampling.LANCZOS), (index * cell[0], 27))
    board.save(path)


def pose_sheet(path, reference, versions, cameras, ground):
    views = ("right", "left")
    colors = ("#1e2530", "#f6eee2")
    tile_size = (225, 474)
    canvas = Image.new("RGB", (tile_size[0] * (len(versions) + 1), 31 + 2 * (tile_size[1] + 4)), colors[0])
    labels = ImageDraw.Draw(canvas)
    for col, title in enumerate(["Capeless model sheet", *versions]):
        labels.text((col * tile_size[0] + 8, 6), title, fill=colors[1], font_size=15)
    for row, name in enumerate(views):
        y = 30 + row * (tile_size[1] + 4)
        camera = cameras[name]
        frames = [reference[name], *(frames[name] for frames in versions.values())]
        for col, frame in enumerate(frames):
            x = col * tile_size[0]
            tile = image_on_paper(frame)
            if col and ground is not None:
                floor = float(camera.project(np.array([0.0, 0.0, ground]))[1])
                draw = ImageDraw.Draw(tile)
                draw.line((199, floor + 1, 437, floor + 1), fill="#a49b8c", width=1)
            tile = tile.crop((184, 23, 445, 607)).resize((221, 470), Image.Resampling.LANCZOS)
            canvas.paste(tile, (x, y))
            labels.text((x + 8, y + 7), name.capitalize(), fill=colors[0], font_size=14)
    canvas.save(path)


def color_sheet(path, before, after, height=230):
    views = ("right", "front-right-40", "front-left-40", "front", "left", "back")
    width, tile_height, label_height = 176, height + 33, 31
    background = Image.new("RGB", (width * len(views), label_height + tile_height * 2), "#1e2530")
    text = ImageDraw.Draw(background)
    labels = {"right":"Right side", "left":"Left side", "front-right-40":"Right 40°",
              "front-left-40":"Left 40°", "front":"Front", "back":"Back"}
    for column, view in enumerate(views):
        x = column * width
        text.text((x + width // 2, 8), labels[view], anchor="mt", fill="#f6eee2", font_size=14)
        # The same camera, crop and scale are used for both frames, including
        # their foot placement. Fit the union only when the T-pose needs it.
        frame = np.maximum(before[view][..., 3], after[view][..., 3])
        box = Image.fromarray(frame).getbbox()
        left, top, right, bottom = box
        scale = min(height / (bottom - top), (width - 10) / (right - left))
        tile_size = (round((right - left) * scale), round((bottom - top) * scale))
        for row, (label, renders) in enumerate((("Previous", before), ("Rebuilt", after))):
            y = label_height + row * tile_height
            text.text((x + width // 2, y + 2), label, anchor="mt", fill="#f6eee2", font_size=13)
            tile = image_on_paper(renders[view]).crop(box).resize(tile_size, Image.Resampling.LANCZOS)
            background.paste(tile, (x + (width - tile.width) // 2, y + 21))
    background.save(path)


def file_hash(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def transfer_paint(frame, earlier, current, old, old_points, points):
    # Carry the detailed paint in rest coordinates. Where the old surface
    # cannot see the same point, retain the new source-material treatment.
    yx = np.where(current.disk >= 0)
    ids = current.disk[yx]
    world = current.positions(yx)
    rest = old_points[ids] + (world - points[ids])
    xy = old.camera.project(rest)
    depth = rest @ old.camera.direction * old.camera.pixel_scale
    prior_depth = sample(old.depth, xy)
    consistency = 1 - smooth(2.1, 9.5, np.abs(depth - prior_depth))
    inner = distance_transform_edt(earlier[..., 3] > 225)
    available = smooth(2.2, 7, sample(inner, xy)) * consistency
    # Avoid transferring the dark outline of the previous silhouette
    # onto pixels that are now in the character's interior.
    weight = available[:, None] * 0.93
    remapped = sample(earlier[..., :3].astype(np.float32), xy)
    painted = frame.copy()
    painted[yx[0], yx[1], :3] = np.rint(frame[yx[0], yx[1], :3] * (1 - weight)
                                                 + remapped * weight).astype(np.uint8)
    return painted


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True, help="gaussian-fit-001 artifact root")
    parser.add_argument("--previous", type=Path, required=True, help="gaussian-fit-002 selected candidate")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--spec", type=Path, default=Path(__file__).with_name("posture.json"))
    parser.add_argument("--strength", type=float, default=1)
    parser.add_argument("--neutral-only", action="store_true")
    parser.add_argument("--sections", action="store_true", help="Refit torso and footwear section widths")
    parser.add_argument("--carry-paint", action="store_true", help="Transfer the prior paint along the changed surface")
    parser.add_argument("--level-outsoles", action="store_true", help="Bring the toe and heel contact to the support plane")
    parser.add_argument("--reuse-before", type=Path, help="Read the identical neutral before renders from a prior run")
    args = parser.parse_args()
    if not 0 < args.strength <= 1.6:
        parser.error("--strength must be between zero and 1.6")
    inputs, output = args.base / "inputs", args.output
    camera_data = json.loads((inputs / "cameras.json").read_text())
    size, _ = camera_data["size"]
    cameras = {name: Camera.from_record(record, size, size) for name, record in camera_data["views"].items()}
    cameras["front-left-40"] = orbit_camera(cameras["front"], np.array([0.00234, -0.07599, 0.00162]), -40)
    level = {name: level_camera(cameras["front"], name) for name in ANGLE}
    spec = json.loads(args.spec.read_text())
    prev = args.previous / "surface.npz"
    with np.load(prev) as model:
        old = model["position"]
        old_normal = model["normal"]
        color = model["initial_rgb"]
        sigma = model["tangent_sigma"].item()
        triangles, barycentric = model["original_triangle"], model["barycentric"]
    pose = Pose.from_spec(spec, old, args.strength)
    current, normals, area = pose.apply(old, old_normal)
    reference = prepare_paint(inputs)
    proportions = None
    if args.sections:
        current, normals, proportions = refit_sections(current, normals, reference, cameras, pose.ground)
    outsoles = None
    if args.level_outsoles:
        current, normals, outsoles = level_outsoles(current, normals, pose.ground)
    output.mkdir(parents=True, exist_ok=False)
    library = build_renderer(output / "disk-renderer.dylib")
    capeless = capeless_plates(inputs, reference, size)
    neutral = {}
    for label, (points, orientation) in {"Before": (old, old_normal), "Rebuilt posture": (current, normals)}.items():
        neutral[label] = {}
        for view in ("right", "left", "front-right-40", "front"):
            filename = f"{'neutral-before' if label == 'Before' else 'neutral-after'}-{view}"
            if args.reuse_before is not None and label == "Before":
                neutral[label][view] = open_rgba(args.reuse_before / f"{filename}.png")
            else:
                neutral[label][view] = raster(library, points, orientation, neutral_colors(orientation, ANGLE[view]),
                                              sigma, level[view]).png()
            save_frame(output, filename, neutral[label][view])
    pose_sheet(output / "posture-comparison.png", capeless, neutral, level, pose.ground)
    profiles = {"Before": measured_balance(old, pose.ground), "Rebuilt posture": measured_balance(current, pose.ground)}
    balance_sheet(output / "balance-axis.png", neutral, level, profiles, pose.ground)
    report = {"previous_model_sha256": file_hash(prev), "posture_spec_sha256": file_hash(args.spec),
              "source_camera_sha256": file_hash(inputs / "cameras.json"), "strength": args.strength,
              "sections": position_report(spec, pose), "minimum_local_tangent_area_ratio": float(area.min()),
              "support_plane_z": pose.ground, "neutral_elevation_degrees": 0,
              "section_refit": proportions, "outsole_reshaping": outsoles, "paint_carried_from_previous": args.carry_paint,
              "measured_balance": profiles}
    (output / "posture-receipt.json").write_text(json.dumps(report, indent=2) + "\n")
    np.savez_compressed(output / "surface.npz", position=current, normal=normals, initial_rgb=color,
                        tangent_sigma=sigma, original_triangle=triangles, barycentric=barycentric)
    print(f"Rendered the structural comparison, min tangent area ratio {area.min():.3f}", flush=True)
    if args.neutral_only:
        return

    surfaces = {name: raster(library, current, normals, color, sigma, camera)
                for name, camera in cameras.items()}
    atlas = PackedPaint.load(inputs, triangles, barycentric, cameras)
    charts = prepare_charts(reference, surfaces, coherent=True)
    decals = prepare_eyes(reference["front"]["raw_rgb"], surfaces["front"])
    before, after = {}, {}
    for name, surface in surfaces.items():
        old_view = "azimuth--40" if name == "front-left-40" else name
        before[name] = open_rgba(args.previous / f"paint-{old_view}.png")
        painted = paint_surface(surface, current, normals, charts, atlas=atlas, clean_cheek=True, decals=decals,
                                clean_eye_fringe=True, fringe_strength=1)
        if args.carry_paint:
            old_surface = raster(library, old, old_normal, color, sigma, cameras[name])
            painted = transfer_paint(painted, before[name], surface, old_surface, old, current)
        after[name] = painted
        save_frame(output, f"after-{name}", painted)
        print(f"Rendered painted {name}", flush=True)
    color_sheet(output / "appearance-comparison.png", before, after)
    color_sheet(output / "size-96.png", before, after, height=96)
    pose_sheet(output / "painted-profile.png", capeless, {"Before": before, "Rebuilt posture": after}, cameras, None)


if __name__ == "__main__":
    main()
