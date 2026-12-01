import assert from "node:assert/strict";
import test from "node:test";
import type { Bounds, MapSpec, TerrainLayer } from "../src/contracts.ts";
import { validateMap } from "../src/compile.ts";
import { arcViewForCameraPosition, cameraPositionForArcView, shouldHideCameraOccluder } from "../src/view.ts";

const box = (min: [number, number, number], max: [number, number, number]): Bounds => ({ min, max });

test("view-space cutaway hides only projected occluders in front of focus", () => {
  const camera: [number, number, number] = [0, 0, 10], target: [number, number, number] = [0, 0, 0], focus: [number, number, number] = [0, 0, 0];
  assert.equal(shouldHideCameraOccluder(box([-1, -1, 4], [1, 1, 6]), camera, target, focus, 1), true, "front box overlaps the focus disc");
  assert.equal(shouldHideCameraOccluder(box([-1, -1, -3], [1, 1, -1]), camera, target, focus, 1), false, "box behind focus remains visible");
  assert.equal(shouldHideCameraOccluder(box([3, -1, 4], [5, 1, 6]), camera, target, focus, 1), false, "front box outside focus radius remains visible");
  assert.equal(shouldHideCameraOccluder(box([-1, -1, 4], [1, 1, 6]), [0, 0, -10], target, focus, 1), false, "moving behind the focus restores the former occluder");
  assert.equal(shouldHideCameraOccluder(box([-1, -1, -3], [1, 1, -1]), [0, 0, -10], target, focus, 1), true, "camera-relative front/behind updates after movement");
});

test("authored arc framing is finite and scene view validation is bounded", () => {
  const position = cameraPositionForArcView({ target: [23.0807, -.3, 21.5465], alpha: -2, beta: 1.1 }, 44);
  assert.ok(position.every(Number.isFinite));
  const spec: MapSpec = { version: 1, name: "view", width: 1, depth: 1, tileSize: 1, seed: 1, sceneView: { target: [1, 2, 3], alpha: -2, beta: 1.1, height: 22, cutaway: { focus: [0, 0, 0], radius: 2 } }, layers: [{ id: "roof", type: "terrain", cameraOccluder: true, baseHeight: 0, heights: [2, 2, 2, 2], tiles: [1] }] };
  assert.doesNotThrow(() => validateMap(spec));
  assert.throws(() => validateMap({ ...spec, sceneView: { ...spec.sceneView!, height: 0 } }), /sceneView/);
  assert.throws(() => validateMap({ ...spec, sceneView: { ...spec.sceneView!, cutaway: { focus: [0, 0, 0], radius: 0 } } }), /cutaway/);
  assert.throws(() => validateMap({ ...spec, layers: [{ ...(spec.layers[0] as TerrainLayer), cameraOccluder: "yes" as unknown as boolean }] }), /cameraOccluder/);
});

test("authored perspective eye converts to the exact ArcRotate transform", () => {
  const position: [number,number,number] = [13.5094, 8, .6326], target: [number,number,number] = [23.0807, .7, 21.5465], arc = arcViewForCameraPosition(position, target), roundTrip = cameraPositionForArcView({ target, alpha: arc.alpha, beta: arc.beta }, arc.radius);
  roundTrip.forEach((value, axis) => assert.ok(Math.abs(value - position[axis]) < 1e-10));
  assert.ok(arc.radius > 0 && arc.beta > 0 && arc.beta < Math.PI);
  assert.throws(() => arcViewForCameraPosition(target, target), /distinct/);
});

test("perspective validation bounds FOV and near/far ordering", () => {
  const base: MapSpec = { name: "perspective", width: 1, depth: 1, tileSize: 1, seed: 1, sceneView: { target: [0,0,0], alpha: 0, beta: 1, height: 10, locked: true, perspective: { position: [0,2,5], fov: .7 } }, layers: [{ id: "ground", type: "terrain", baseHeight: -1, heights: [0,0,0,0], tiles: [1] }] };
  assert.doesNotThrow(() => validateMap(base));
  assert.throws(() => validateMap({ ...base, sceneView: { ...base.sceneView!, perspective: { ...base.sceneView!.perspective!, fov: Math.PI } } }), /fov/);
  assert.throws(() => validateMap({ ...base, sceneView: { ...base.sceneView!, perspective: { ...base.sceneView!.perspective!, near: 3, far: 2 } } }), /near < far/);
  assert.throws(() => validateMap({ ...base, sceneView: { ...base.sceneView!, perspective: { ...base.sceneView!.perspective!, position: [0,0,0] } } }), /away from target/);
});
