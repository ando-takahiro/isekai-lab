"""Export the six camera guides used for the additional ImageGen views."""

import argparse
import json
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "gaussian-fit-003"))
from run_posture import Camera, orbit_camera, build_renderer, raster, neutral_colors, image_on_paper

VIEWS = (("front-right", 45, 0), ("back-right", 135, 0), ("back-left", -135, 0),
         ("front-left", -45, 0), ("above", 0, 90), ("below", 0, -90))
CENTER = np.array([.00234, -.07599, .00162])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--camera-file", type=Path, required=True)
    parser.add_argument("--seed", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    config = json.loads(args.camera_file.read_text())
    size = config["size"]
    front = Camera.from_record(config["views"]["front"], *size)
    with np.load(args.seed) as loaded:
        points, normals, sigma = loaded["position"], loaded["normal"], loaded["tangent_sigma"].item()
    args.output.mkdir(parents=True, exist_ok=False)
    renderer = build_renderer(args.output / "disk-renderer.dylib")
    views = {}
    for label, angle, elevation in VIEWS:
        camera = orbit_camera(front, CENTER, angle, elevation=elevation)
        frame = raster(renderer, points, normals, neutral_colors(normals, angle), sigma, camera)
        image_on_paper(frame.png()).save(args.output / f"{label}.png")
        views[label] = {
            "u": [*camera.pixel_matrix[0], camera.offset[0]], "v": [*camera.pixel_matrix[1], camera.offset[1]],
            "toward_camera": camera.direction.tolist(), "azimuth_deg": angle, "elevation_deg": elevation,
        }
    (args.output / "cameras.json").write_text(json.dumps({"size": size, "views": views}, indent=2) + "\n")


if __name__ == "__main__":
    main()
