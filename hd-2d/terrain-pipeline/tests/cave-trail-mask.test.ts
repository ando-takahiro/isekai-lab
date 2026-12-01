import assert from "node:assert/strict";
import test from "node:test";
import { buildCaveTrailMask } from "../src/cave-trail-mask.ts";
import type { CaveWalkway, MapSpec } from "../src/contracts.ts";

const route = (id: string, y: number, surface: CaveWalkway["surface"] = "terrain", z = 0): CaveWalkway => ({
  id, points: [[0, y, z], [6, y, z]], width: 4, laneWidth: 1, headroom: 2, surface,
});
const fixture = (walkways: CaveWalkway[]): MapSpec => ({
  name: "trail test", width: 32, depth: 32, tileSize: .5, seed: 7,
  layers: [{ id: "test-cave", type: "cave-volume", domain: { min: [-8, -4, -8], max: [8, 8, 8] },
    voxelSize: .5, chunkSize: 3, chambers: [], rifts: [], walkways }],
});

test("trampling follows the lane width with a graduated edge", () => {
  const mask = buildCaveTrailMask(fixture([route("bank", 0)]))!;
  assert.equal(mask.sample(3, 0, 0), 1);
  const edge = mask.sample(3, 0, .75);
  assert.ok(edge > 0 && edge < 1);
  assert.equal(mask.sample(3, 0, 1.65), 0, "the wider terrain-support footprint stays out of the mask");
  assert.equal(mask.texels.length, mask.width * mask.height);
  assert.deepEqual(mask.texels, buildCaveTrailMask(fixture([route("bank", 0)]))!.texels);
});

test("only terrain walks contribute to wear, including on stacked floors", () => {
  const mask = buildCaveTrailMask(fixture([route("lower", 0), route("upper", 2), route("bridge", 1, "clearance", .7)]))!;
  assert.ok(mask.sample(3, 0, 0) > .99);
  assert.ok(mask.sample(3, 2, 0) > .99);
  assert.equal(mask.sample(3, 1, 0), 0, "stacked floor masks do not project into the gap");
  assert.equal(mask.sample(3, 1, .7), 0);
  assert.equal(buildCaveTrailMask(fixture([route("bridge", 1, "clearance")])), undefined);
});
