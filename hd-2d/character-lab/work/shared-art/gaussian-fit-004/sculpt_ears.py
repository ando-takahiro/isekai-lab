"""Fit one shallow ear relief per side and replace the conflicting temple paint."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from fit_extra_views import EAR_MARKS, ROOT_CENTER, Camera, build_renderer, open_rgba, orbit_camera, raster, sample, smooth
from fit_extra_views import prepare_paint, prepare_charts, paint_surface, PackedPaint, transfer_paint
from eye_decal import prepare_eyes
from pose import transport

VIEWS = {"front": 0, "front-right-40": 40, "right-65": 65, "right": 90,
         "front-left-40": -40, "left-65": -65, "left": -90, "back": 180}
# Shared sagittal placement prevents the new ears drifting independently
# with each generated view's inconsistent perspective.
EAR_Y, EAR_Z = -.133, .249
EAR_WIDTH, EAR_HEIGHT = .020, .027


def relief(points, centers, compact):
    out = points.astype(float).copy()
    x, y, z = points.T
    for sign in (-1, 1):
        width, height = (.0168, .0245) if compact else (EAR_WIDTH, EAR_HEIGHT)
        radius = ((y - EAR_Y) / width)**2 + ((z - EAR_Z) / height)**2
        front_shell = smooth(centers[sign] - .035, centers[sign] - .010, sign * x)
        rim = np.exp(-((np.sqrt(radius) - .63) / .35)**2) * (1 - smooth(.79, 1.25, radius))
        concha = .33 * (1 - smooth(0., .82, radius))
        out[:, 0] += sign * .0090 * (rim + concha) * front_shell
    return out


def side_paint(frame, surface, material, centers, compact, blend_cheek):
    yx = np.where(surface.disk >= 0)
    world = surface.positions(yx)
    x, y, z = world.T
    clay = frame[yx][..., :3].astype(np.float32) / 255
    for sign in (-1, 1):
        side_material, mark = material[sign]
        faces = sign * world[:, 0]
        angle = smooth(.09, .48, sign * surface.camera.direction[0])
        if angle < .005:
            continue
        realm = ((y - (EAR_Y - .015)) / .063)**2 + ((z - (EAR_Z - .003)) / .055)**2
        safe_bounds = (1 - smooth(.56, 1.08, realm)) * smooth(-.211, -.185, y)
        safe_bounds *= smooth(.210, .229, z) * (1 - smooth(.283, .303, z))
        external = smooth(centers[sign] - .046, centers[sign] - .013, faces)
        # Exactly one side chart, tied to the fixed 3D landmark. The
        # cheeks and hair under the old duplicate are repainted together.
        u = mark["source"][0] + sign * (y - EAR_Y) * 447
        v = mark["source"][1] - (z - EAR_Z) * 540
        texels = sample(side_material, np.c_[u, v])
        paint = texels[:, :3]
        red, green, blue = paint.T
        skin = smooth(.53, .81, red) * smooth(.43, .60, green / np.maximum(red, .01))
        width, height = (.0168, .0245) if compact else (EAR_WIDTH, EAR_HEIGHT)
        ear_radius = ((y - EAR_Y) / width)**2 + ((z - EAR_Z) / height)**2
        ear = (1 - smooth(.60, 1.12, ear_radius)) * (1 - smooth(.267, .287, z))
        # Retain the existing hair highlights where the new plate describes
        # hair consistently. Mask warm patches where it depicts opaque hair.
        existing_hair = 1 - smooth(.55, .79, clay[:, 0])
        dark_art = np.clip(paint * .63 + clay * .37, 0, 1)
        dark_art = dark_art * (1 - existing_hair[:, None] * .45) + clay * existing_hair[:, None] * .45
        skin_art = np.clip(paint + [-.015, -.045, -.067], 0, 1)
        pigment = dark_art * (1 - skin[:, None]) + skin_art * skin[:, None]
        if compact:
            old_skin = smooth(.50, .78, clay[:, 0]) * smooth(.45, .61, clay[:, 1] / np.maximum(clay[:, 0], .01))
            # Suppress old skin-colored lobes only where the aligned source
            # assigns hair. New skin is restricted to the sculpted pinna.
            cleanup = safe_bounds * old_skin * (1 - skin)
            amount = np.maximum(cleanup * .82, ear * .94)
        else:
            amount = np.maximum(safe_bounds * .96, ear * .99)
        if blend_cheek:
            # The near temple also contains old inner-ear pigment that reads
            # as a second ear. Erase it only on chart-supported cheek skin.
            ahead = smooth(-.198, -.181, y) * (1 - smooth(-.145, -.129, y))
            below_eye = 1 - smooth(.264, .280, z)
            old_shadow = 1 - smooth(.49, .77, clay[:, 0])
            restore = .92 * safe_bounds * ahead * below_eye * skin * old_shadow
            amount = np.maximum(amount, restore)
        amount *= external * angle * texels[:, 3]
        clay = clay * (1 - amount[:, None]) + pigment * amount[:, None]
    result = frame.copy()
    result[yx[0], yx[1], :3] = np.rint(np.clip(clay, 0, 1) * 255)
    return result


def board(path, frames):
    wanted = ("front-right-40", "front-left-40", "right-65", "left-65", "right", "left")
    pic = Image.new("RGB", (6*205+94, 2*164+27), "#1d2430")
    draw = ImageDraw.Draw(pic)
    for column, name in enumerate(wanted):
        x = 92 + column*205
        draw.text((x+5, 5), name, fill="white", font_size=13)
        for row, (label, each) in enumerate(frames):
            y = 25+row*164
            if column == 0:
                draw.text((5, y+6), label, fill="white", font_size=12)
            fg = Image.fromarray(each[name], "RGBA")
            bg = Image.new("RGBA", fg.size, "#f1ebdf")
            bg.alpha_composite(fg)
            pic.paste(bg.crop((211, 94, 414, 252)), (x, y))
    pic.save(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--seed", type=Path, required=True)
    parser.add_argument("--novel", type=Path, required=True)
    parser.add_argument("--aligned", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--compact", action="store_true", help="Constrain new skin to the sculpted ear")
    parser.add_argument("--blend-cheek", action="store_true", help="Remove the remaining false inner-ear pigment")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    settings = json.loads((args.base / "inputs/cameras.json").read_text())
    cams = {name: Camera.from_record(data, *settings["size"]) for name, data in settings["views"].items()}
    for name, az in VIEWS.items():
        if name not in cams:
            cams[name] = orbit_camera(cams["front"], ROOT_CENTER, az)
    with np.load(args.novel / "surface.npz") as data:
        points, normals, color = data["position"], data["normal"], data["initial_rgb"]
        sigma = data["tangent_sigma"].item()
        triangle, barycentric = data["original_triangle"], data["barycentric"]
    lib = build_renderer(args.output / "sculpt-renderer.dylib")
    sources = prepare_paint(args.base / "inputs")
    old = {}
    centers = {}
    for name, sign in (("right", 1), ("left", -1)):
        camera = cams[name]
        surface = raster(lib, points, normals, color, sigma, camera)
        pixel = np.rint(camera.project(np.array([sign*.104, EAR_Y, EAR_Z]))).astype(int)
        center = surface.positions((pixel[1:2], pixel[:1]))[0]
        centers[sign] = float(sign * center[0])
        old[name] = surface
    replaced, replaced_normals, area = transport(points, normals, lambda p: relief(p, centers, args.compact))
    new = {name: raster(lib, replaced, replaced_normals, color, sigma, cams[name]) for name in VIEWS}
    atlas = PackedPaint.load(args.base / "inputs", triangle, barycentric, cams)
    charts = prepare_charts(sources, new, coherent=True)
    decals = prepare_eyes(sources["front"]["raw_rgb"], new["front"])
    material = {EAR_MARKS[name]["side"]: (open_rgba(args.aligned / f"{name}.png").astype(np.float32)/255, EAR_MARKS[name])
                for name in EAR_MARKS}
    before, after = {}, {}
    for name in VIEWS:
        prev = args.novel / f"shape-{name}.png"
        if not prev.exists():
            prev = args.seed / f"after-{name}.png"
        prior = open_rgba(prev)
        if name not in old:
            old[name] = raster(lib, points, normals, color, sigma, cams[name])
        frame = paint_surface(new[name], replaced, replaced_normals, charts, atlas=atlas, clean_cheek=True,
                              decals=decals, clean_eye_fringe=True, fringe_strength=1)
        frame = transfer_paint(frame, prior, new[name], old[name], points, replaced)
        before[name], after[name] = prior, side_paint(frame, new[name], material, centers, args.compact, args.blend_cheek)
        Image.fromarray(after[name]).save(args.output / f"ear-{name}.png")
        print(f"Sculpted and painted {name}", flush=True)
    board(args.output / "sculpt-comparison.png", (("Before", before), ("Ear and temple", after)))
    report = {"ear_y": EAR_Y, "ear_z": EAR_Z, "lateral_surface": centers, "compact": args.compact,
              "blend_cheek": args.blend_cheek,
              "minimum_area_ratio": float(area.min()),
              "moved_surfel_count": int(np.any(replaced != points, axis=1).sum()),
              "pixel_peak_displacement": float(np.max(np.linalg.norm(replaced - points, axis=1)) * cams["front"].pixel_scale)}
    (args.output / "sculpt-receipt.json").write_text(json.dumps(report, indent=2) + "\n")
    np.savez_compressed(args.output / "surface.npz", position=replaced, normal=replaced_normals,
                        tangent_sigma=sigma, initial_rgb=color, original_triangle=triangle, barycentric=barycentric)


if __name__ == "__main__":
    main()
