import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { compileMap } from "../../src/compile.ts";

const variant = process.argv[2] ?? "ellipsoids-ravine";
if (!/^(wedge|ellipsoids|fault)(?:-[a-z0-9]+)?$/.test(variant)) throw new Error(`Unknown variant: ${variant}`);
const folder = resolve(process.argv[3] ?? ".local/artifacts/terrain-shape-target-16", variant);
const source = await readFile(resolve(folder, "cave.agent.json"));
const map = JSON.parse(source);
const baselinePath = process.argv[4] ?? resolve(import.meta.dirname, "../target-15/cave-detail.agent.json");
const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
const caveLayer = (value) => value.layers.find((layer) => layer.type === "cave-volume");
const cave = caveLayer(map);
assert.deepEqual(map.sceneView, baseline.sceneView);
const fixedAppearance = (value) => {
  const { depthShade: _depthShade, ...materials } = value.appearance ?? {};
  return materials;
};
assert.deepEqual(fixedAppearance(map), fixedAppearance(baseline));
assert.deepEqual(map.layers.filter((layer) => layer.type !== "cave-volume"),
  baseline.layers.filter((layer) => layer.type !== "cave-volume"));
for (const field of ["domain", "voxelSize", "viewCores", "walkways", "surfaceRelief"]) {
  assert.deepEqual(cave[field], caveLayer(baseline)[field], `Altered frozen field: ${field}`);
}
assert.ok(cave.scenicCuts.ceilingY <= cave.domain.max[1] - 3 * cave.voxelSize);

const start = performance.now();
const compiled = compileMap(map);
const compileSeconds = (performance.now() - start) / 1000;
const minBoundaryClearance = [Infinity, Infinity, Infinity];
for (const mesh of Object.values(compiled.meshes)) {
  if (mesh.layerId !== cave.id) continue;
  for (let index = 0; index < mesh.positions.length; index += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = mesh.positions[index + axis];
      minBoundaryClearance[axis] = Math.min(
        minBoundaryClearance[axis], value - cave.domain.min[axis], cave.domain.max[axis] - value,
      );
    }
  }
}
assert.ok(minBoundaryClearance.every((value) => value >= cave.voxelSize), "Cavity approaches modeled exterior");
await writeFile(resolve(folder, "scene.meshes.json"), JSON.stringify(compiled));
const receipt = {
  status: "passed", inputSha256: createHash("sha256").update(source).digest("hex"),
  stats: compiled.stats, compileSeconds, minBoundaryClearance,
  roofCutLimit: cave.scenicCuts.ceilingY,
  minDesignRoofThickness: cave.domain.max[1] - cave.scenicCuts.ceilingY,
  scope: "In-bounds physical scene, frozen input controls, and clearance to the modeled outer boundary.",
};
await writeFile(resolve(folder, "compile.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
