"""Use audited generated views as bounded silhouette and ear paint constraints."""

import argparse
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import linalg, ndimage

WORK = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(WORK / "gaussian-fit-003"))
sys.path.insert(0, str(WORK / "gaussian-fit-002"))
from surface import Camera, build_renderer, orbit_camera, raster, sample, smooth
from atlas import PackedPaint
from compose import prepare_charts, paint_surface
from eye_decal import prepare_eyes
from paint_reference import prepare_paint
from edit_shape import control_points, contour_constraints, field_design, normals_after_field, shape_metrics
from run_posture import open_rgba, transfer_paint


CARDINAL = ("front", "right", "back", "left")
EXTRA_CONTOURS = ("front-right", "back-right", "back-left", "front-left", "above")
ROOT_CENTER = np.array([.00234, -.07599, .00162])
# Source and target landmarks are in registered 627px images. The generated
# left ear is further behind the face than the surface of the existing ear.
EAR_MARKS = {
    "front-right": {"source": (321., 173.), "target": (319., 180.), "radii": (17., 23.), "side": 1},
    "front-left": {"source": (313., 166.), "target": (293., 177.), "radii": (16., 23.), "side": -1},
}


def fit_contours(points, normals, cameras, initial, masks):
    front_xy = cameras["front"].project(points)
    skin = smooth(251, 280, front_xy[:, 0]) * (1 - smooth(362, 389, front_xy[:, 0]))
    skin *= smooth(124, 156, front_xy[:, 1])
    gate = smooth(.233, .333, points[:, 2]) * (1 - 0.97 * skin)
    centers = control_points(points[gate > .14], 74)
    basis, neighbors = field_design(points, centers, .057, gate)
    shapes, goals = [], []
    for name, target in masks.items():
        camera = cameras[name]
        cap = camera.height if name == "above" else 193
        disks, blend, delta, confidence = contour_constraints(initial[name].alpha, target, camera.project(points), cap)
        local = (basis[disks.ravel()].toarray().reshape(len(disks), 4, -1)
                 * blend[..., None]).sum(axis=1)
        degree = .32 if name in CARDINAL else (.68 if name == "above" else 1.)
        local *= (confidence * degree)[:, None]
        directions = camera.pixel_matrix / camera.pixel_scale
        shapes.append((local[:, None, :, None] * directions[None, :, None, :]).reshape(-1, len(centers)*3))
        goals.append((delta * degree / camera.pixel_scale).ravel())
    design, target = np.concatenate(shapes), np.concatenate(goals)
    coefs = linalg.solve(design.T @ design + 1.6 * np.eye(design.shape[1]),
                         design.T @ target, assume_a="pos").reshape(-1, 3)
    displacement = basis @ coefs
    max_step = .0124
    peak = np.max(np.linalg.norm(displacement, axis=1))
    factor = min(max_step / max(peak, 1e-8), 1.)
    coefs *= factor
    displacement *= factor
    fitted = (points + displacement).astype(np.float32)
    updated, details = normals_after_field(points, normals, fitted, centers, .057, basis, neighbors, gate, coefs)
    details["max_shift_px"] = float(np.max(np.linalg.norm(displacement, axis=1)) * cameras["front"].pixel_scale)
    return fitted, updated, details


def ear_from_novel_view(frame, current, old_guide, source_rgba, mark):
    # Use only the visible ear from the approved front diagonal, after
    # aligning its local center to the frozen surface. The flat drawing's
    # color is matched to the nearby face, retaining the inner ear detail.
    yx = np.where(current.disk >= 0)
    world = current.positions(yx)
    camera = old_guide.camera
    uv = camera.project(world)
    depth = world @ camera.direction * camera.pixel_scale
    visible = (1 - smooth(2.5, 11., np.abs(depth - sample(old_guide.depth, uv))))
    visible *= smooth(.55, .9, sample(old_guide.alpha, uv))
    near_side = smooth(.058, .122, world[:, 0] * mark["side"])
    offset = np.array(mark["source"]) - mark["target"]
    xy = uv + offset
    ellipse = np.sum(((uv - mark["target"]) / mark["radii"])**2, axis=1)
    rgba = sample(source_rgba.astype(np.float32) / 255, xy)
    red, green, blue, alpha = rgba.T
    skin = smooth(.49, .75, red) * smooth(.45, .59, green / np.maximum(red, .01))
    skin *= smooth(.32, .51, blue / np.maximum(red, .01))
    paint = (1 - smooth(.54, 1.07, ellipse)) * visible * near_side * skin * alpha
    base = frame[yx][..., :3].astype(np.float32) / 255
    # Do not borrow brightness at the edge of white or blue clothing.
    center = (ellipse < .82) & (paint > .55) & (base[:, 0] > .57) & (base[:, 2] > .30)
    new = rgba[:, :3].copy()
    if center.any():
        palette = np.median(base[center] - new[center], axis=0)
        new = np.clip(new + np.clip(palette, -.08, .08), 0, 1)
    opacity = .92 * paint[:, None]
    result = frame.copy()
    result[yx[0], yx[1], :3] = np.rint(np.clip(base * (1 - opacity) + new * opacity, 0, 1) * 255)
    return result, int((paint > .4).sum())


def soles_from_below(frame, surface, below, source_rgba):
    yx = np.where(surface.disk >= 0)
    world = surface.positions(yx)
    cam = below.camera
    xy = cam.project(world)
    skin = sample(source_rgba.astype(np.float32) / 255, xy)
    r, g, b, a = skin.T
    leather = (r > 1.30 * g) & (r > 1.67 * b) & (a > .9)
    depth = world @ cam.direction * cam.pixel_scale
    close = 1 - smooth(2, 8, abs(depth - sample(below.depth, xy)))
    # Chest, belt and hem hallucinations are excluded by the real 3D sole
    # height and visibility. This novel plate contributes color only.
    sole = (1 - smooth(-.483, -.460, world[:, 2])) * close * leather
    base = frame[yx][..., :3].astype(np.float32)
    result = frame.copy()
    result[yx[0], yx[1], :3] = np.rint(base * (1 - .33 * sole[:, None])
                                               + 255 * skin[:, :3] * (.33 * sole[:, None]))
    return result, int((sole > .35).sum())


def compare(path, before, shape_only, after):
    rows = (("Baseline", before), ("Extra silhouette", shape_only), ("Extra ear paint", after))
    names = ("front-right-40", "front-left-40", "right-65", "left-65")
    canvas = Image.new("RGB", (117 + 4 * 229, 28 + 3 * 168), "#202630")
    labels = ImageDraw.Draw(canvas)
    for col, name in enumerate(names):
        labels.text((120 + col * 229, 5), name, fill="white", font_size=13)
        for row, (label, items) in enumerate(rows):
            y = 27 + row * 168
            labels.text((6, y + 8), label, fill="white", font_size=12)
            rgba = Image.fromarray(items[name]).convert("RGBA")
            paper = Image.new("RGBA", rgba.size, "#eee9dc")
            paper.alpha_composite(rgba)
            crop = paper.crop((199, 88, 427, 249))
            canvas.paste(crop, (116 + col * 229, y))
    canvas.save(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--seed", type=Path, required=True)
    parser.add_argument("--guides", type=Path, required=True)
    parser.add_argument("--aligned", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    inputs = args.base / "inputs"
    seed = args.seed
    settings = json.loads((inputs / "cameras.json").read_text())
    guides = json.loads((args.guides / "cameras.json").read_text())
    size = settings["size"][0]
    cameras = {name: Camera.from_record(cam, size, size)
               for name, cam in (settings["views"] | guides["views"]).items()}
    for name, az in (("front-left-40", -40), ("right-65", 65), ("left-65", -65)):
        cameras[name] = orbit_camera(cameras["front"], ROOT_CENTER, az)
    with np.load(seed / "surface.npz") as model:
        old, old_n, colors = model["position"], model["normal"], model["initial_rgb"]
        sigma = model["tangent_sigma"].item()
        triangle, barycentric = model["original_triangle"], model["barycentric"]
    lib = build_renderer(args.output / "disk-renderer.dylib")
    source = prepare_paint(inputs)
    plates = {name: open_rgba(args.aligned / f"{name}.png") for name in guides["views"]}
    masks = {name: source[name]["shape"] for name in CARDINAL}
    masks.update({name: plates[name][..., 3] > 127 for name in EXTRA_CONTOURS})
    old_surfaces = {name: raster(lib, old, old_n, colors, sigma, cam) for name, cam in cameras.items()}
    print("Fitting the validated silhouette regions", flush=True)
    moved, normals, details = fit_contours(old, old_n, cameras, old_surfaces, masks)
    surfaces = {name: raster(lib, moved, normals, colors, sigma, cam) for name, cam in cameras.items()}
    charts = prepare_charts(source, surfaces, coherent=True)
    old_charts = prepare_charts(source, old_surfaces, coherent=True)
    atlas = PackedPaint.load(inputs, triangle, barycentric, cameras)
    ears = prepare_eyes(source["front"]["raw_rgb"], surfaces["front"])
    original_ears = prepare_eyes(source["front"]["raw_rgb"], old_surfaces["front"])
    receipt = {"geometry": details, "contour_views": list(masks), "ear_marks": EAR_MARKS,
               "contours": {name: {tag: shape_metrics(frame.alpha, masks[name], size if name == "above" else 193)
                                    for tag, frame in (("before", old_surfaces[name]), ("after", surfaces[name]))}
                            for name in masks},
               "held_out_angles": [40, -40, 65, -65], "ear_pixels": {}}
    before, shape_only, after = {}, {}, {}
    use = ("front-right-40", "front-left-40", "right-65", "left-65", "below")
    for name in use:
        prior = seed / f"after-{name}.png"
        if prior.exists():
            prev = open_rgba(prior)
        else:
            prev = paint_surface(old_surfaces[name], old, old_n, old_charts, atlas=atlas, clean_cheek=True,
                                 decals=original_ears, clean_eye_fringe=True, fringe_strength=1)
        canvas = paint_surface(surfaces[name], moved, normals, charts, atlas=atlas, clean_cheek=True,
                               decals=ears, clean_eye_fringe=True, fringe_strength=1)
        canvas = transfer_paint(canvas, prev, surfaces[name], old_surfaces[name], old, moved)
        if name == "below":
            result, pixels = soles_from_below(canvas, surfaces[name], surfaces["below"], plates["below"])
        else:
            side = "front-right" if name in ("front-right-40", "right-65") else "front-left"
            result, pixels = ear_from_novel_view(canvas, surfaces[name], surfaces[side], plates[side], EAR_MARKS[side])
        before[name], shape_only[name], after[name] = prev, canvas, result
        receipt["ear_pixels"][name] = pixels
        for tag, frame in (("baseline", prev), ("shape", canvas), ("candidate", result)):
            Image.fromarray(frame).save(args.output / f"{tag}-{name}.png")
        print(f"Rendered {name}, {pixels} new detail pixels", flush=True)
    compare(args.output / "novel-fit-comparison.png", before, shape_only, after)
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    np.savez_compressed(args.output / "surface.npz", position=moved, normal=normals, tangent_sigma=sigma,
                        initial_rgb=colors, original_triangle=triangle, barycentric=barycentric)


if __name__ == "__main__":
    main()
