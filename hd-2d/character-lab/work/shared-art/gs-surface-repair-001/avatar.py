#!/usr/bin/env python3
"""Apply the comparison to three local regions of the frozen LGM avatar."""
from __future__ import annotations

import argparse
import json
import shutil
from dataclasses import asdict, dataclass
from pathlib import Path
from time import perf_counter

import numpy as np
from scipy.spatial import Delaunay, cKDTree

import experiment as exp

ROOT = Path(__file__).resolve().parents[5]
SOURCE = ROOT / ("hd-2d/character-lab/work/shared-art/master-013/implementation/"
                 "official-run-001/branch-a-infer/branch-a-flat-inferred.ply")
CAPE = ROOT / ".local/artifacts/material-anatomy-gs-001/candidates/profile-v4-strong/cape_mask.npy"
SOURCE_SHA = "400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a"
CAPE_SHA = "4e4fd21c55aa5db69b72f1091f34eb3258ee9bcd0318c63087c4cca39fab3495"
METHODS = ("poisson", "bezier", "bspline")


@dataclass(frozen=True)
class Region:
    label: str
    axes: tuple[int, int, int]
    side: int
    donor_uv: tuple[tuple[float, float], tuple[float, float]]
    donor_height: tuple[float, float]
    target_center: tuple[float, float]
    target_radius: tuple[float, float]
    output_height: tuple[float, float]


REGIONS = (
    Region("neck", (0, 1, 2), 1, ((-.019, .074), (.225, .285)), (.034, .099),
           (.030, .248), (.022, .014), (.033, .099)),
    Region("left-sleeve", (0, 2, 1), -1, ((.111, .235), (-.050, .033)), (.104, .172),
           (.151, -.016), (.039, .021), (.111, .174)),
    Region("right-sleeve", (0, 2, 1), 1, ((.114, .235), (-.049, .044)), (.104, .172),
           (.158, -.016), (.040, .022), (.111, .174)),
)
STEP = .0045
MIN_GAP = .0055
MAX_GAP = .025
SCALE_FACTOR = 1.35


def between(values: np.ndarray, limits: tuple[float, float]) -> np.ndarray:
    return (limits[0] <= values) & (values <= limits[1])


def prepare_region(rows: np.ndarray, reliable: np.ndarray, region: Region) -> tuple:
    u, v, height = region.axes
    uv_world = rows[:, [u, v]].astype(float)
    uv_world[:, 0] *= region.side
    red, green, blue = np.clip(rows[:, 3:6] * .28209479177387814 + .5, 0, 1).T
    if region.label == "neck":
        material = (red > .66) & (green > .41) & (blue > .24) & (red < 1.7 * green)
    else:
        material = (red > .64) & (green > .40) & (blue > .25) & (red < 1.37 * green)
    selected = reliable & material & between(rows[:, height], region.donor_height)
    for axis, limits in enumerate(region.donor_uv):
        selected &= between(uv_world[:, axis], limits)
    ids = np.flatnonzero(selected)
    if len(ids) < 20:
        raise RuntimeError(f"Insufficient supported points for {region.label}: {len(ids)}")
    observed = uv_world[ids]
    center = np.asarray(region.target_center)
    radius = np.asarray(region.target_radius)
    coords = [np.arange(c - r, c + r + STEP / 2, STEP) for c, r in zip(center, radius)]
    grid = np.column_stack([axis.ravel() for axis in np.meshgrid(*coords, indexing="ij")])
    gap = cKDTree(observed).query(grid)[0]
    interior = Delaunay(observed).find_simplex(grid) >= 0
    target = grid[(np.sum(((grid - center) / radius) ** 2, axis=1) <= 1)
                  & interior & (gap >= MIN_GAP) & (gap <= MAX_GAP)]
    if not len(target):
        raise RuntimeError(f"No supported gap samples for {region.label}")
    return ids, observed, target


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if exp.sha256(SOURCE) != SOURCE_SHA or exp.sha256(CAPE) != CAPE_SHA:
        raise RuntimeError("Frozen source or source-order cape mask has changed")
    rows = exp.read_ply(SOURCE)
    cape = np.load(CAPE, allow_pickle=False)
    if cape.dtype != bool or cape.shape != (len(rows),):
        raise RuntimeError("Cape mask does not align with the frozen input")
    start = perf_counter()
    reliable = (~cape) & (exp.logistic(rows[:, 6]) >= .12)
    reliable &= np.exp(rows[:, 7:10]).max(axis=1) <= .027
    prepared = [(region, *prepare_region(rows, reliable, region)) for region in REGIONS]
    args.output.mkdir(parents=True, exist_ok=False)
    shutil.copyfile(SOURCE, args.output / "input.ply")
    result = {
        "source": {"path": str(SOURCE.relative_to(ROOT)), "sha256": SOURCE_SHA, "rows": len(rows)},
        "capeMask": {"path": str(CAPE.relative_to(ROOT)), "sha256": CAPE_SHA},
        "queryStep": STEP, "minimumGap": MIN_GAP, "maximumGap": MAX_GAP,
        "scaleFactor": SCALE_FACTOR, "preparationSeconds": perf_counter() - start,
        "regions": {}, "methods": {},
    }
    chart_sets = []
    for region, ids, observed, target in prepared:
        u, v, height = region.axes
        basis = np.eye(3)
        normalized = (target - observed.min(axis=0)) / np.ptp(observed, axis=0)
        chart = exp.axis_chart(rows, ids, normalized, np.zeros(3),
                               region.side * basis[u], basis[v], basis[height])
        chart_sets.append((region, chart))
        np.savez_compressed(args.output / f"{region.label}-region.npz",
                            donor_indices=ids, observed_world_uv=observed, query_world_uv=target)
        result["regions"][region.label] = {
            **asdict(region), "donorCount": len(ids), "queryCount": len(target),
        }
    scale_indices = np.unique(np.concatenate([ids for _, ids, _, _ in prepared]))
    result["methods"]["input"] = {"rows": len(rows), "addedGaussians": 0, "sha256": SOURCE_SHA}
    for method in ("scale", *METHODS):
        started = perf_counter()
        region_metrics = {}
        if method == "scale":
            candidate = exp.scale_expansion(rows, factor=SCALE_FACTOR, indices=scale_indices)
            added = np.empty((0, rows.shape[1]), dtype=rows.dtype)
        else:
            additions = []
            for region, chart in chart_sets:
                repaired = exp.repair(chart, method)
                keep = between(repaired[:, region.axes[2]], region.output_height)
                output_rows = repaired[keep]
                additions.append(output_rows)
                region_metrics[region.label] = {
                    "rows": len(output_rows), "outsideHeightLimit": int((~keep).sum()),
                }
            added = np.concatenate(additions, axis=0)
            candidate = np.vstack((rows, added))
            if len(added):
                exp.write_ply(args.output / f"{method}-added-only.ply", added)
        duration = perf_counter() - started
        path = args.output / f"{method}.ply"
        exp.write_ply(path, candidate)
        exported = exp.read_ply(path)
        if not np.all(np.isfinite(exported)):
            raise RuntimeError(f"Non-finite PLY with {method}")
        if len(added) and not np.allclose(np.linalg.norm(added[:, 10:14], axis=1), 1, atol=1e-6):
            raise RuntimeError(f"Invalid added Gaussian orientation with {method}")
        prefix_equal = exported[:len(rows)].tobytes() == rows.tobytes()
        if method != "scale" and not prefix_equal:
            raise RuntimeError(f"Source prefix changed with {method}")
        result["methods"][method] = {
            "rows": len(exported), "addedGaussians": len(added), "seconds": duration,
            "sha256": exp.sha256(path), "sourcePrefixExact": prefix_equal,
            "scaledSourceRows": len(scale_indices) if method == "scale" else 0,
            "regionCounts": region_metrics,
        }
        print(f"{method}: {len(exported)} splats, {duration:.3f}s", flush=True)
    (args.output / "metrics.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
