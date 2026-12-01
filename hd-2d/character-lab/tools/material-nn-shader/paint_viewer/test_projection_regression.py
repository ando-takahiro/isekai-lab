#!/usr/bin/env python3
"""Regression for the close-camera full-canvas splat projection failure.

The frozen source itself contains a left-half point almost on the camera plane
at the audited neck focus.  Evaluating the perspective Jacobian at its raw
off-axis x/y makes one Gaussian cover the canvas.  Native metal-gauss clamps
only the Jacobian evaluation point and rejects z<=.01 / radius>=viewport; the
viewer must do the same while leaving valid projected means unchanged.
"""
from __future__ import annotations

import math
import re
import unittest
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
SOURCE = ROOT / "hd-2d/character-lab/work/shared-art/master-013/implementation/official-run-001/branch-a-infer/branch-a-flat-inferred.ply"
RENDERER = HERE / "renderer.js"
SIZE = 512
FOV = 49.1
NEAR = 0.01


def read_rows(path: Path) -> np.ndarray:
    blob = path.read_bytes(); end = blob.index(b"end_header\n") + len(b"end_header\n")
    count = int(re.search(rb"element vertex (\d+)", blob[:end]).group(1))
    return np.frombuffer(blob, dtype="<f4", offset=end).reshape(count, 14).copy()


def unit(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v)


def camera(yaw: float, pitch: float, radius: float, target) -> tuple[np.ndarray, np.ndarray]:
    y, p = math.radians(yaw), math.radians(pitch); target = np.asarray(target, np.float64)
    position = target + radius * np.array([math.sin(y)*math.cos(p), math.sin(p), math.cos(y)*math.cos(p)])
    forward = unit(target-position); right = unit(np.cross(forward, [0, 1, 0])); up = unit(np.cross(right, forward))
    return position, np.stack((right, up, forward), axis=1)


def rotations(q: np.ndarray) -> np.ndarray:
    q = q.astype(np.float64); q /= np.linalg.norm(q, axis=1, keepdims=True)
    w, x, y, z = q.T
    out = np.empty((len(q), 3, 3))
    out[:, 0, 0] = 1-2*(y*y+z*z); out[:, 0, 1] = 2*(x*y-z*w); out[:, 0, 2] = 2*(x*z+y*w)
    out[:, 1, 0] = 2*(x*y+z*w); out[:, 1, 1] = 1-2*(x*x+z*z); out[:, 1, 2] = 2*(y*z-x*w)
    out[:, 2, 0] = 2*(x*z-y*w); out[:, 2, 1] = 2*(y*z+x*w); out[:, 2, 2] = 1-2*(x*x+y*y)
    return out


def project(rows: np.ndarray, pose, clamp_jacobian: bool) -> dict[str, np.ndarray]:
    position, basis = pose; pc = (rows[:, :3]-position) @ basis
    x, y, z = pc.T; zc = np.maximum(z, NEAR)
    focal = SIZE / (2*math.tan(math.radians(FOV)/2)); limit = 1.3 * (0.5*SIZE/focal)
    tx = np.clip(x/zc, -limit, limit)*zc if clamp_jacobian else x
    ty = np.clip(y/zc, -limit, limit)*zc if clamp_jacobian else y
    rg = rotations(rows[:, 10:14]); scales = np.exp(rows[:, 7:10].astype(np.float64))
    cov = rg @ (np.eye(3)[None] * np.square(scales)[:, None, :]) @ np.transpose(rg, (0, 2, 1))
    a = np.einsum("ji,njk,kl->nil", basis, cov, basis)
    iz = 1/zc; z2 = iz*iz; f2 = focal*focal
    aa = f2*(a[:,0,0]*z2-2*tx*a[:,0,2]*z2*iz+tx*tx*a[:,2,2]*z2*z2)+.3
    bb = f2*(a[:,0,1]*z2-ty*a[:,0,2]*z2*iz-tx*a[:,1,2]*z2*iz+tx*ty*a[:,2,2]*z2*z2)
    ee = f2*(a[:,1,1]*z2-2*ty*a[:,1,2]*z2*iz+ty*ty*a[:,2,2]*z2*z2)+.3
    disc = np.sqrt(np.maximum(0, (aa-ee)**2+4*bb*bb)); radius = 3*np.sqrt(np.maximum(.01, .5*(aa+ee+disc)))
    center = np.stack((focal*x/zc, focal*y/zc), axis=1)
    valid = (z > NEAR) & (radius < SIZE)
    return {"x":x,"y":y,"z":z,"tx":tx,"ty":ty,"center":center,"radius":radius,"valid":valid}


class ProjectionRegression(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = read_rows(SOURCE)

    def test_actual_neck_focus_reproduces_and_bounds_failure(self):
        pose = camera(315, -30, .55, [0, .265, 0])
        half = self.rows[:, 0] <= 0
        old = project(self.rows[half], pose, False); fixed = project(self.rows[half], pose, True)
        positive = np.flatnonzero(old["z"] > 0); offender = positive[np.argmin(old["z"][positive])]
        self.assertLess(old["z"][offender], 1e-4, "frozen source must retain the real near-plane repro")
        self.assertGreater(old["radius"][offender], SIZE * 50, "unclamped Jacobian must reproduce canvas saturation")
        self.assertFalse(fixed["valid"][offender], "z<=.01 source point must be culled")
        self.assertTrue(np.isfinite(fixed["radius"]).all())
        self.assertTrue((fixed["radius"][fixed["valid"]] < SIZE).all())
        np.testing.assert_array_equal(old["center"], fixed["center"], "Jacobian clamp must not move projected means")

    def test_original_45_degree_view_is_unchanged(self):
        pose = camera(45, 0, 1.5, [0, 0, 0])
        old = project(self.rows, pose, False); fixed = project(self.rows, pose, True)
        np.testing.assert_allclose(fixed["tx"], old["x"], rtol=0, atol=1e-12)
        np.testing.assert_allclose(fixed["ty"], old["y"], rtol=0, atol=1e-12)
        np.testing.assert_allclose(fixed["radius"], old["radius"], rtol=1e-12, atol=1e-10)
        np.testing.assert_array_equal(fixed["center"], old["center"])

    def test_vertex_shader_carries_native_guard_contract(self):
        source = RENDERER.read_text(); shader = re.search(r"const VS=`([\s\S]*?)`;", source).group(1)
        for token in ("zc=max(z,.01)", "limX=1.3*(.5*viewport.x/focal)",
                      "tx=clamp(x/zc,-limX,limX)*zc", "center=vec2(focal*x/zc,focal*y/zc)",
                      "valid=z>.01&&radius<max(viewport.x,viewport.y)"):
            self.assertIn(token, shader)
        self.assertNotIn("center=vec2(focal*tx", shader)


if __name__ == "__main__":
    unittest.main()
