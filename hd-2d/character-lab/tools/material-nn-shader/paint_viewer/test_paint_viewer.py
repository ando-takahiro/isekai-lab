#!/usr/bin/env python3
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "tools/material-nn-shader/paint_viewer/build_paint_viewer.py"
PACKAGE = ROOT / "work/material-nn-shader/all-view-paint-001/material-runtime"


def run(*args, ok=True):
    result = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], text=True, capture_output=True)
    if ok and result.returncode:
        raise AssertionError(result.stderr or result.stdout)
    if not ok and not result.returncode:
        raise AssertionError("command unexpectedly succeeded")
    return result


def rewrite_package_geometry(package: Path):
    geometry = package / "source-geometry.ply"
    blob = geometry.read_bytes()
    marker = b"end_header\n"
    end = blob.index(marker) + len(marker)
    rows = np.frombuffer(blob, dtype="<f4", offset=end).copy()
    fields = 14
    rows = rows.reshape(-1, fields)
    rows[0, 0] += np.float32(0.00025)
    geometry.write_bytes(blob[:end] + rows.astype("<f4").tobytes())

    attributes = package / "point-attributes.npz"
    with np.load(attributes) as source:
        arrays = {key: source[key].copy() for key in source.files}
    arrays["xyz"][0, 0] = rows[0, 0]
    np.savez(attributes, **arrays)


with tempfile.TemporaryDirectory() as temp:
    temp = Path(temp)
    first = temp / "first.paint.json"
    changed = temp / "changed.paint.json"
    out = temp / "out"

    run("export", "--package", PACKAGE, "--output", first, "--name", "fixture")
    original = json.loads(first.read_text())
    assert original["schema"] == "isekai.paint-viewer"
    assert original["pointStride"] == 18 and original["name"] == "fixture"
    assert original["hashes"]["geometry"] == hashlib.sha256((PACKAGE / "source-geometry.ply").read_bytes()).hexdigest()

    # The exporter accepts a different geometry hash when its PLY/sidecar
    # binding is internally consistent; it does not pin today's model hash.
    alternate = temp / "alternate-package"
    shutil.copytree(PACKAGE, alternate)
    rewrite_package_geometry(alternate)
    run("export", "--package", alternate, "--output", changed, "--name", "alternate")
    changed_payload = json.loads(changed.read_text())
    assert changed_payload["hashes"]["geometry"] != original["hashes"]["geometry"]

    # The same changed PLY is rejected if point-attributes.npz still binds to
    # the old coordinates.
    shutil.copy2(PACKAGE / "point-attributes.npz", alternate / "point-attributes.npz")
    failed = run("export", "--package", alternate, "--output", temp / "bad.paint.json", ok=False)
    assert "xyz binding does not match PLY" in failed.stderr

    run("build", "--package", PACKAGE, "--output", out,
        "--initial-half", "screen-left", "--initial-mode", "shape", "--initial-camera", "315,-45,1.5")
    sentinel = out / "caller-owned.txt"
    sentinel.write_text("preserve")
    run("build", "--package", PACKAGE, "--output", out, "--replace",
        "--initial-half", "screen-left", "--initial-mode", "shape", "--initial-camera", "315,-45,1.5")
    html = (out / "index.html").read_text()
    receipt = json.loads((out / "build-receipt.json").read_text())
    assert sentinel.read_text() == "preserve"
    assert (out / "default.paint.json").is_file()
    assert "データを開く" in html and "PaintViewerLoader.create" in html
    assert "正面で画面左だけ（X≤0）" in html and "単色で形状確認" in html
    built = json.loads((out / "default.paint.json").read_text())
    assert built["viewConfig"] == {"initialHalf": "screen-left", "initialMode": "shape",
                                    "initialCamera": {"yaw": 315.0, "pitch": -45.0, "radius": 1.5, "target": [0, 0, 0]}}
    assert "aspectStretch" in html and len(html.encode()) < 10 * 1024 * 1024
    assert receipt["indexSha256"] == hashlib.sha256(html.encode()).hexdigest()
    assert set(receipt["sourceFiles"]) == {"build_paint_viewer.py", "renderer.js", "mesh_renderer.js", "loader.js", "outer.template.html"}

print("paint_viewer exporter/build: PASS (variable geometry/binding/replace/provenance)")
