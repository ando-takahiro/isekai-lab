#!/usr/bin/env python3
"""Contract checks for build-raw-comparison's byte-level repair payload."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BUILD = HERE / "build_paint_viewer.py"


def ply(path, rows):
    fields = "\n".join("property float " + name for name in (
        "x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
        "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"))
    header = f"ply\nformat binary_little_endian 1.0\nelement vertex {len(rows)}\n{fields}\nend_header\n".encode()
    path.write_bytes(header + np.asarray(rows, dtype="<f4").tobytes())


def run(*args, ok=True):
    result = subprocess.run([sys.executable, str(BUILD), *map(str, args)], text=True, capture_output=True)
    if bool(result.returncode) == ok:
        raise AssertionError(result.stderr or result.stdout or "unexpected command result")
    return result


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    source, candidate, output = root / "source.ply", root / "candidate.ply", root / "out"
    # -0.0 is intentional: float equality would miss this prefix alteration.
    base = np.zeros((2, 14), np.float32); base[:, 10] = 1; base[0, 0] = np.float32(-0.0); base[1, 0] = 1
    append = np.zeros((1, 14), np.float32); append[0, 0] = 2; append[0, 10] = 1
    ply(source, base); ply(candidate, np.vstack((base, append)))
    mask = root / "cape.npy"; np.save(mask, np.array([True, False], dtype=bool))
    focus = root / "focus.json"; focus.write_text(json.dumps([{"label":"欠損部","yaw":12,"pitch":-4,"radius":1.4,"target":[.1,.2,.3]}]))
    run("build-raw-comparison", "--source-ply", source, "--candidate-ply", candidate, "--cape-mask", mask,
        "--focus-views", focus, "--output", output, "--replace", "--name", "補修後")
    data = json.loads((output / "default.paint.json").read_text())
    receipt = json.loads((output / "build-receipt.json").read_text())
    assert data["pointCountComparison"]["baselineCount"] == 2
    assert list(__import__("base64").b64decode(data["capeMaskBase64"])) == [1, 0, 0], "source mask must pad added rows false"
    assert data["focusViews"][0]["target"] == [.1, .2, .3]
    assert receipt["comparison"]["prefixExact"] is True
    html = (output / "index.html").read_text()
    assert 'DEFAULT_PRESET_ID="anatomy-repair"' in html

    altered = base.copy(); altered[0, 0] = np.float32(0.0)  # same numeric value, different IEEE bytes
    ply(candidate, np.vstack((altered, append)))
    failed = run("build-raw-comparison", "--source-ply", source, "--candidate-ply", candidate,
                 "--output", root / "bad", "--replace", "--name", "bad", ok=False)
    assert "prefix differs" in failed.stderr

print("raw comparison PASS: signed-zero prefix proof, bool source-mask padding, focus/default receipt")
