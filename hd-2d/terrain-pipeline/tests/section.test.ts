import assert from "node:assert/strict";
import test from "node:test";
import type { CaveVolumeLayer, MapSpec } from "../src/contracts.ts";
import { compileCaveVolume, sampleCaveAir } from "../src/cave-volume.ts";
import { validateMap } from "../src/compile.ts";
import { buildCaveSectionCap, normalizeSectionPlane, sectionDistance, sectionKeeps } from "../src/section.ts";

const cave = (): CaveVolumeLayer => ({ id: "section-cave", type: "cave-volume", domain: { min: [-4,-3,-4], max: [4,3,4] }, voxelSize: .8, chunkSize: 3, chambers: [{ id: "room", center: [0,0,0], halfSize: [2,2,2], roundness: .7 }], rifts: [] });

test("normalized plane continuously separates logical halves independent of surface role", () => {
  const plane = normalizeSectionPlane({ normal: [0, 2, 0], offset: -2 });
  assert.deepEqual(plane, { normal: [0,1,0], offset: -1 });
  assert.equal(sectionKeeps(plane, [0,.999,0]), true); assert.equal(sectionKeeps(plane, [0,1.001,0]), false); assert.equal(sectionDistance(plane, [4,1,-8]), 0);
  const bankPoint: [number,number,number] = [2,.5,1];
  assert.equal(sectionKeeps(plane, bankPoint), true, "point below plane stays kept regardless of a hypothetical wall normal");
});

test("render-only cap samples rock, preserves air holes, and stays on the bounded upward plane", () => {
  const layer = cave(), section = { normal: [0,1,0] as [number,number,number], offset: 0, cap: true }, cap = buildCaveSectionCap(layer, 7, section), epsilon = layer.voxelSize * 2e-3;
  assert.ok(cap.indices.length > 0); assert.ok(cap.normals.every((value, index) => index % 3 === 1 ? Math.abs(value - 1) < 1e-12 : Math.abs(value) < 1e-12));
  for (let index = 0; index < cap.positions.length; index += 3) {
    const x = cap.positions[index], y = cap.positions[index+1], z = cap.positions[index+2];
    assert.ok(x >= layer.domain.min[0] && x <= layer.domain.max[0] && z >= layer.domain.min[2] && z <= layer.domain.max[2]); assert.ok(Math.abs(y + epsilon) < 1e-10, "cap uses only a slight retained-side offset");
    assert.ok(sampleCaveAir(layer, x, 0, z, 7) >= -layer.voxelSize * .02, "cap vertex stays within the documented approximate SDF boundary band");
  }
  for (let index = 0; index < cap.indices.length; index += 3) {
    const ids = cap.indices.slice(index,index+3), points = ids.map(id => cap.positions.slice(id*3,id*3+3)), cx = points.reduce((sum,p)=>sum+p[0]/3,0), cz = points.reduce((sum,p)=>sum+p[2]/3,0);
    assert.ok(Math.hypot(cx,cz) > 1.2, "central chamber remains an open cap hole");
    const a=points[1].map((v,i)=>v-points[0][i]), b=points[2].map((v,i)=>v-points[0][i]), lhY=-(a[2]*b[0]-a[0]*b[2]); assert.ok(lhY>1e-10,"cap LH face points toward removed upper halfspace");
  }
});

test("cap generation never mutates physical cave compilation", () => {
  const layer = cave(), before = compileCaveVolume(layer, 11); buildCaveSectionCap(layer, 11, { normal: [0,1,0], offset: 0, cap: true }); const after = compileCaveVolume(layer, 11);
  assert.deepEqual(after, before);
});

test("scene validation rejects malformed planes and lock values", () => {
  const base: MapSpec = { name: "section", width: 1, depth: 1, tileSize: 1, seed: 1, sceneView: { target: [0,0,0], alpha: -2, beta: 1, height: 10 }, layers: [cave()] };
  assert.throws(() => validateMap({ ...base, sceneView: { ...base.sceneView!, section: { normal: [0,0,0], offset: 0 } } }), /non-zero plane/);
  assert.throws(() => validateMap({ ...base, sceneView: { ...base.sceneView!, section: { normal: [0,1,0], offset: Number.NaN } } }), /non-zero plane/);
  assert.throws(() => validateMap({ ...base, sceneView: { ...base.sceneView!, locked: "yes" as unknown as boolean } }), /locked must be boolean/);
  assert.throws(() => buildCaveSectionCap(cave(), 1, { normal: [1,0,0], offset: 0, cap: true }), /upward-facing/);
});
