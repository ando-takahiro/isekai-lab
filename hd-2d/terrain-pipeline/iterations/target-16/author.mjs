import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const variant = process.argv[2] ?? "ellipsoids-ravine";
if (!["wedge", "ellipsoids", "ellipsoids-ravine"].includes(variant)) throw new Error(`Unknown variant: ${variant}`);
const here = import.meta.dirname;
const out = resolve(process.argv[3] ?? `.local/artifacts/terrain-shape-target-16/${variant}`);
const baseline = JSON.parse(await readFile(resolve(here, "../target-15/cave-detail.agent.json"), "utf8"));
const map = structuredClone(baseline);
const cave = map.layers.find((layer) => layer.type === "cave-volume");

const yaw = Math.PI / 2 - 2;
const origin = [21, 17];
const right = [Math.sin(2), Math.cos(2)];
const forward = [-Math.cos(2), Math.sin(2)];
const round = (value) => +value.toFixed(5);
const point = (u, y, d) => [
  round(origin[0] + right[0] * u + forward[0] * d), y,
  round(origin[1] + right[1] * u + forward[1] * d),
];
const ellipsoid = (id, [u, y, d], radii) => ({
  id, kind: "ellipsoid", center: point(u, y, d), radii, yaw,
});

const cutVariants = {
  wedge: [{
    id: "tilted-main-fracture", kind: "wedge", yaw,
    bottom: point(-2.3, -16.7, 43), bottomHalfSize: [2.25, 28],
    top: point(4.4, 11.8, 58.2), topHalfSize: [5.65, 32.4],
    roundness: 1.25,
  }, ellipsoid("offset-upper-cavity", [5.8, 3.15, 87], [9.8, 8.3, 25])],
  ellipsoids: [
    ellipsoid("lower-oblique-fracture", [-1.8, -8.9, 36.5], [8.4, 14.7, 27]),
    ellipsoid("upper-fracture-shoulder", [2.6, 6.1, 61], [9.9, 6.25, 28]),
    ellipsoid("offset-upper-cavity", [4.6, 2.5, 88], [10.5, 9.1, 26]),
  ],
  "ellipsoids-ravine": [
    ellipsoid("near-ravine", [-0.55, -6.4, 18.8], [6.0, 7.9, 12.0]),
    ellipsoid("lower-ravine", [-0.8, -13.35, 37], [6.45, 12.3, 27.1]),
    ellipsoid("upper-offset", [4.6, 8.85, 60], [9.1, 4.7, 31]),
    ellipsoid("receding-pocket", [2.65, 1.8, 89], [8.65, 7.85, 24]),
  ],
};
cave.scenicCuts = { ceilingY: 14.1, primitives: cutVariants[variant] };

// Shift the two existing shelves together in both first trials.
for (const mass of variant === "ellipsoids-ravine" ? [] : cave.rockMasses) {
  if (mass.id === "left-middle-buttress") {
    mass.top = -3.4;
    mass.footprint = mass.footprint.map(([x, z]) => [round(x + right[0] * 1.05), round(z + right[1] * 1.05)]);
  }
  if (mass.id === "right-distant-ledge") {
    mass.top = -7.8;
    mass.footprint = mass.footprint.map(([x, z]) => [
      round(x - right[0] * 1.25 + forward[0] * 3.6), round(z - right[1] * 1.25 + forward[1] * 3.6),
    ]);
  }
}

if (variant === "ellipsoids-ravine") {
  // Leave a waist between the upper pocket and the cut below the path. Both
  // side shelves reach that waist from attached rock, at different depths.
  const addShelf = (id, outline, top) => {
    cave.rockMasses.push({
      id,
      footprint: outline.map(([u, d]) => {
        const [x, , z] = point(u, 0, d);
        return [x, z];
      }),
      bottom: -27, top, bevel: .48, baseExpand: .55,
      section: [{ at: 0, offset: .65 }, { at: .69, offset: .12 }, { at: .86, offset: -.38 },
        { at: .97, offset: .33 }, { at: 1, offset: .13 }],
    });
  };
  addShelf("left-ravine-lip", [[-11.5, 29.4], [-9, 27.8], [-6.1, 28.8], [-5.0, 30.1],
    [-4.65, 31.7], [-5.6, 32.0], [-6.1, 34.2], [-8.0, 35.6], [-11.8, 37.2]], -2.65);
  addShelf("right-inner-shelf", [[13.1, 45.2], [10.0, 43.4], [7.4, 43.0], [5.7, 44.2],
    [4.65, 45.5], [5.2, 47.5], [6.8, 48.9], [8.9, 49.2], [11.2, 51.8], [14.6, 50.9]], -7.55);
}

map.name = {
  wedge: "洞窟16 · 斜めに開く裂け目",
  ellipsoids: "洞窟16 · ずれた楕円体の空洞",
  "ellipsoids-ravine": "洞窟16 · 岩棚の間を落ちる裂け目",
}[variant];
await mkdir(out, { recursive: true });
await writeFile(resolve(out, "cave.agent.json"), JSON.stringify(map) + "\n");
console.log(resolve(out, "cave.agent.json"));
