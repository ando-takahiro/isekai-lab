"""Test a single depth-tested attached ear decal on the frozen upright fit.

This is deliberately a presentation-layer experiment.  It leaves the fit-003
surface and its pose untouched, removes only the ambiguous pigment in a small
skin-coloured patch, and then projects one profile-derived ear per side.
"""

import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / "hd-2d/character-lab/work/shared-art/gaussian-fit-002"))
from atlas import PackedPaint
from compose import paint_surface, prepare_charts
from paint_reference import prepare_paint
from surface import Camera, build_renderer, orbit_camera, raster, sample, smooth, unit


CENTER = np.array([0.00234, -0.07599, 0.00162])
AZIMUTHS = {"front": 0, "front-right-40": 40, "right-60": 60, "right-75": 75,
            "right": 90, "front-left-40": -40, "left-60": -60, "left-75": -75,
            "left": -90}


def rgba(path):
    with Image.open(path) as image:
        return np.asarray(image.convert("RGBA"))


def paper(frame):
    out = Image.new("RGBA", (frame.shape[1], frame.shape[0]), "#efe8db")
    out.alpha_composite(Image.fromarray(frame, "RGBA"))
    return out.convert("RGB")


def file_hash(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def profile_camera(front, azimuth):
    return orbit_camera(front, CENTER, azimuth, elevation=0)


def find_anchor(surface, xy):
    """Use the actual side-visible face surface, never an unconstrained plane."""
    x, y = map(int, xy)
    # A small window permits alignment drift but cannot hop across the head.
    crop = surface.disk[max(0, y - 8):y + 9, max(0, x - 8):x + 9]
    where = np.argwhere(crop >= 0)
    if len(where) == 0:
        raise RuntimeError(f"ear anchor {xy} misses the rendered surface")
    distances = (where[:, 0] + max(0, y - 8) - y) ** 2 + (where[:, 1] + max(0, x - 8) - x) ** 2
    yy, xx = where[np.argmin(distances)] + [max(0, y - 8), max(0, x - 8)]
    return surface.positions((np.array([yy]), np.array([xx])))[0]


def profile_ear_texture(image, center):
    """Extract the unambiguous profile ear and exclude surrounding hair/face."""
    cx, cy = center
    radius = 36
    y0, x0 = cy - radius, cx - radius
    # prepare_paint already returns linear float RGB in the zero-to-one range.
    tile = image[y0:cy + radius + 1, x0:cx + radius + 1].astype(np.float32)
    yy, xx = np.indices(tile.shape[:2])
    # The source profile has a clean, filled outer ear.  A soft oval isolates
    # it without carrying the nearby hair edge back into an oblique view.
    oval = ((xx - radius) / 25.5) ** 2 + ((yy - radius) / 29.0) ** 2
    alpha = 1 - smooth(0.78, 1.03, oval)
    return tile, alpha


def skin_colour(frame, xy, side):
    x, y = map(int, xy)
    # Profile cheek is the reliable local skin sample, well forward of the ear.
    xs = slice(max(0, x - 66 if side == "right" else x + 37), min(frame.shape[1], x - 38 if side == "right" else x + 65))
    ys = slice(max(0, y - 12), min(frame.shape[0], y + 20))
    area = frame[ys, xs, :3].astype(np.float32) / 255
    good = (area[..., 0] > 0.55) & (area[..., 1] > 0.28) & (area[..., 2] > 0.18)
    if not good.any():
        return np.array([1.0, 0.62, 0.42])
    return np.median(area[good], axis=0)


def composite_ear(frame, surface, patch, anchor, source_camera, side):
    """Erase ambiguous ear pigment then apply exactly one depth-tested decal."""
    texture, alpha = patch
    yy, xx = np.where(surface.disk >= 0)
    locations = np.c_[xx, yy]
    # Keep the decal parallel to the clean profile image at its source point.
    basis = source_camera.pixel_matrix / source_camera.pixel_scale
    projected = surface.camera.project(anchor)
    local = (locations - projected) @ np.linalg.inv(surface.camera.pixel_matrix @ basis.T / surface.camera.pixel_scale).T
    # local is expressed in source-pixel units because the source camera is
    # level with the character and both camera matrices use pixel_scale.
    u = local[:, 0] + 36
    v = local[:, 1] + 36
    nearby = (np.abs(u - 36) < 36) & (np.abs(v - 36) < 36)
    ids = np.flatnonzero(nearby)
    if len(ids) == 0:
        return frame
    plane = anchor + local[ids] @ basis / source_camera.pixel_scale
    plane_depth = plane @ surface.camera.direction * surface.camera.pixel_scale
    visible = smooth(-11, -4, surface.depth[yy[ids], xx[ids]] - plane_depth)
    # First replace the complete ambiguous region with nearby cheek colour.
    broad = (1 - smooth(0.78, 1.15, ((u[ids] - 36) / 31) ** 2 + ((v[ids] - 36) / 34) ** 2)) * visible
    result = frame.copy().astype(np.float32) / 255
    fill = skin_colour(frame, projected, side)
    result[yy[ids], xx[ids], :3] = (result[yy[ids], xx[ids], :3] * (1 - broad[:, None])
                                    + fill * broad[:, None])
    pigment = sample(texture, np.c_[u[ids], v[ids]])
    coverage = sample(alpha, np.c_[u[ids], v[ids]]) * visible
    result[yy[ids], xx[ids], :3] = (result[yy[ids], xx[ids], :3] * (1 - coverage[:, None])
                                    + pigment * coverage[:, None])
    return np.rint(np.clip(result, 0, 1) * 255).astype(np.uint8)


def sheet(path, before, after):
    views = ("front", "front-right-40", "right-60", "right-75", "right",
             "front-left-40", "left-60", "left-75", "left")
    w, h = 170, 245
    out = Image.new("RGB", (w * len(views), h * 2 + 30), "#1e2530")
    draw = ImageDraw.Draw(out)
    for col, view in enumerate(views):
        draw.text((col * w + w // 2, 7), view.replace("front-", "").replace("-", " "), anchor="mt", fill="#f6eee2", font_size=12)
        for row, frames in enumerate((before, after)):
            alpha = np.maximum(frames[view][..., 3], before[view][..., 3])
            box = Image.fromarray(alpha).getbbox()
            tile = paper(frames[view]).crop(box)
            scale = min((w - 8) / tile.width, (h - 30) / tile.height)
            tile = tile.resize((round(tile.width * scale), round(tile.height * scale)), Image.Resampling.LANCZOS)
            y = 30 + row * h
            draw.text((col * w + w // 2, y), "before" if row == 0 else "one attached ear", anchor="mt", fill="#f6eee2", font_size=12)
            out.paste(tile, (col * w + (w - tile.width) // 2, y + 18))
    out.save(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--frozen", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    inputs = args.base / "inputs"
    cameras_json = json.loads((inputs / "cameras.json").read_text())
    size, _ = cameras_json["size"]
    input_cameras = {key: Camera.from_record(value, size, size) for key, value in cameras_json["views"].items()}
    cameras = {name: profile_camera(input_cameras["front"], angle) for name, angle in AZIMUTHS.items()}
    args.output.mkdir(parents=True, exist_ok=False)
    library = build_renderer(args.output / "disk-renderer.dylib")
    with np.load(args.frozen / "surface.npz") as data:
        points, normals, color = data["position"], data["normal"], data["initial_rgb"]
        sigma, tri, bary = data["tangent_sigma"].item(), data["original_triangle"], data["barycentric"]
    reference = prepare_paint(inputs)
    # Use the original, clean profile tiles for the decal.  prepare_paint's
    # aligned charts intentionally warp the side sheets for body fitting and
    # move this small ear crop into adjacent hair pigment.
    with Image.open(inputs / "capeless.png") as image:
        capeless = np.asarray(image.convert("RGB"), dtype=np.float32) / 255
    sources = {"right": capeless[:size, size:], "left": capeless[size:, size:]}
    # Pixel centres are measured in the aligned profile plates, not guessed in world space.
    source_centres = {"right": np.array([330, 155]), "left": np.array([297, 155])}
    profile_surfaces = {side: raster(library, points, normals, color, sigma, cameras[side]) for side in ("right", "left")}
    # On the reconstructed head the plate's graphic ear centre lies over a
    # rear hair surfel.  Move only the attachment point inward to the visible
    # face surface.  The texture still comes from the original ear centre.
    attachment_pixels = {"right": np.array([280, 155]), "left": np.array([347, 155])}
    anchors = {side: find_anchor(profile_surfaces[side], attachment_pixels[side]) for side in ("right", "left")}
    patches = {side: profile_ear_texture(sources[side], source_centres[side]) for side in ("right", "left")}
    atlas = PackedPaint.load(inputs, tri, bary, input_cameras)
    # Need source charts for the original calibrated four views only.  Extra
    # diagnostics are interpolations, not claims of new image evidence.
    chart_surfaces = {name: raster(library, points, normals, color, sigma, camera) for name, camera in input_cameras.items()}
    charts = prepare_charts(reference, chart_surfaces, coherent=True)
    before, after = {}, {}
    frozen_names = {"front": "after-front.png", "front-right-40": "after-front-right-40.png",
                    "right": "after-right.png", "front-left-40": "after-front-left-40.png", "left": "after-left.png"}
    for name, camera in cameras.items():
        surface = raster(library, points, normals, color, sigma, camera)
        # Keep the observed fit-003 result byte-for-byte as the baseline at
        # its existing review angles.  Other angles use the same fixed input.
        baseline = rgba(args.frozen / frozen_names[name]) if name in frozen_names else paint_surface(surface, points, normals, charts, atlas=atlas, clean_cheek=True)
        side = "right" if camera.direction[0] >= 0 else "left"
        before[name] = baseline
        after[name] = composite_ear(baseline, surface, patches[side], anchors[side], cameras[side], side)
        Image.fromarray(baseline).save(args.output / f"before-{name}.png")
        Image.fromarray(after[name]).save(args.output / f"after-{name}.png")
    sheet(args.output / "ear-comparison.png", before, after)
    receipt = {"frozen_surface_sha256": file_hash(args.frozen / "surface.npz"),
               "frozen_paint_views": frozen_names, "diagnostic_azimuths": AZIMUTHS,
               "source_ear_centres_in_profile_pixels": {k: v.tolist() for k, v in source_centres.items()},
               "attachment_pixels_in_reconstructed_profiles": {k: v.tolist() for k, v in attachment_pixels.items()},
               "anchors_world": {k: v.tolist() for k, v in anchors.items()},
               "method": "depth-tested profile ear decal after local skin erase",
               "limitation": "The decal corrects conflicting ear pigment only. It does not add absent head geometry or turn generated views into calibrated ground truth."}
    (args.output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
