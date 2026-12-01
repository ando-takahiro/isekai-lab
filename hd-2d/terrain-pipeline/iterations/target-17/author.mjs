import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const here = import.meta.dirname;
const variant = process.argv[2] ?? "fault-clean";
if (!["fault", "fault-revised", "fault-clean"].includes(variant)) throw new Error(`Unknown variant: ${variant}`);
const out = resolve(process.argv[3] ?? `.local/artifacts/terrain-shape-target-17/${variant}`);
const map = JSON.parse(await readFile(resolve(here, "../target-16/cave-fracture.agent.json"), "utf8"));
const cave = map.layers.find((layer) => layer.type === "cave-volume");

const yaw = Math.PI / 2 - 2;
const right = [Math.sin(2), Math.cos(2)];
const depth = [-Math.cos(2), Math.sin(2)];
const round = (value) => +value.toFixed(5);
const point = (u, y, d) => [
  round(21 + right[0] * u + depth[0] * d), y,
  round(17 + right[1] * u + depth[1] * d),
];
const rift = (id, path, radii) => ({ id, path: path.map((p) => point(...p)), radii });
const ellipsoid = (id, center, radii, rotation = yaw) => ({
  id, kind: "ellipsoid", center: point(...center), radii, yaw: rotation,
});
const footprint = (outline) => outline.map(([u, d]) => {
  const [x, , z] = point(u, 0, d);
  return [x, z];
});

// The rear room boxes shared a frontal vertical jamb and a traversable-looking
// floor. Keep the middle room as the origin of the rock faces. Build the actual
// rear air as overlapping inclined fractures whose axes change across depth.
const replaced = new Set(["lower-distant-vault", "crooked-back-gallery", "hidden-lower-turn"]);
cave.chambers = cave.chambers.filter(({ id }) => !replaced.has(id));
const middle = cave.chambers.find(({ id }) => id === "offset-middle-vault");
middle.roundness = 7.4;
middle.yaw -= .11;

cave.rifts.push(
  rift("inclined-central-fault", [
    [-10.8, 5.7, 56.3], [-7.2, 4.1, 62.8], [-3.9, .5, 68.5],
    [1.6, -5.4, 75.5], [5.5, -11.7, 85.5], [7.4, -18.4, 99.0],
  ], [8.25, 7.5, 8.7]),
  rift("lower-offset-compartment", [
    [-7.5, -15.3, 55.5], [-4.3, -15.9, 72.8], [.3, -16.8, 90.6],
    [6.7, -18.2, 104.5], [3.0, -20.4, 118.7],
  ], [13.55, 7.15, 10.5]),
  rift("far-split-in-opposite-bank", [
    [2.0, -2.25, 85.8], [6.8, -5.8, 94.3], [10.4, -12.15, 105.2],
  ], [6.65, 6.25, 8.25]),
  rift("darker-lower-branch", [
    [1.4, -20.8, 93.6], [-3.3, -21.4, 107.1], [-4.7, -21.6, 119.5],
  ], [6.25, 5.05, 9.4]),
);

// Break the remaining front edge of the middle vault in short staggered
// pockets. The lower bite ends before the protected walking bank.
cave.scenicCuts.primitives = cave.scenicCuts.primitives.filter(({ id }) => id !== "receding-pocket");
cave.scenicCuts.primitives.push(
  ellipsoid("upper-fault-opening-left", [-6.5, 8.6, 58.7], [6.15, 4.45, 14], yaw - .22),
  ellipsoid("middle-fault-opening-right", [2.4, 2.2, 73.5], [8.85, 7.45, 17.4], yaw + .19),
  ellipsoid("crossing-low-bite", [1.5, -15.9, 36.2], [8.05, 10.95, 17.8], yaw - .19),
);

// Two short lips follow the opposite side of the fault. Their roots overlap
// the surrounding walls, while wider gaps remain above and below each lip.
const addShelf = (id, outline, top, bottom, bevel) => {
  cave.rockMasses.push({
    id,
    footprint: footprint(outline),
    top, bottom, bevel, baseExpand: .58,
    section: [
      { at: 0, offset: .35 }, { at: .56, offset: -.29 },
      { at: .82, offset: .18 }, { at: 1, offset: -.12 },
    ],
  });
};

addShelf("left-fault-offset-lip", [
  [-19.8, 56.4], [-17.7, 53.7], [-13.4, 54.65], [-10.1, 56.4], [-8.3, 58.5],
  [-8.9, 60.6], [-11.75, 62.45], [-15.45, 63.8], [-18.9, 65.65],
], -5.9, -25.6, .52);
addShelf("right-fault-lower-lip", [
  [16.9, 65.4], [14, 65.9], [11.8, 67.5], [10.3, 68.0], [8.7, 70.15],
  [9.7, 73.4], [12.15, 75.1], [16.4, 77.7], [18.5, 74.0],
], -10.3, -26.4, .45);

if (variant !== "fault") {
  // The old far shelf forms a tall projected jamb. Keep its left rock root
  // and let the long edge retreat diagonally into the depth of the fracture.
  const far = cave.rockMasses.find(({ id }) => id === "left-far-step");
  far.footprint = footprint([
    [-26, 58], [-20, 57.1], [-16.4, 59.25], [-13.6, 61.05], [-12.8, 63.45],
    [-11.7, 65.25], [-9.8, 67.85], [-8.4, 71.45], [-11.0, 73.55],
    [-17.2, 74.3], [-25.2, 72.4],
  ]);
  far.top = -10.65;
  far.baseExpand = .55;
  far.section = [
    { at: 0, offset: .32 }, { at: .54, offset: -.12 }, { at: .80, offset: -.65 },
    { at: .94, offset: .12 }, { at: 1, offset: -.26 },
  ];
  cave.rockVolumes = cave.rockVolumes.filter(({ id }) => !id.startsWith("ledge-left-far-step-"));

  // Shorten the facing shelf on the right, so the two rocks have separate
  // silhouettes instead of aligning as the opposite sides of a doorway.
  const rightShelf = cave.rockMasses.find(({ id }) => id === "right-inner-shelf");
  rightShelf.footprint = footprint([
    [13.5, 45.2], [10.0, 44.5], [8.7, 45.65], [7.7, 46.4], [7.45, 48.15],
    [8.6, 48.8], [9.5, 50.05], [11.5, 51.75], [14.6, 50.9],
  ]);
  rightShelf.top = -8.65;

  // The deeply enclosed floor takes less light. Shape comparisons continue
  // to use the fixed cave lights and clay materials.
  map.appearance.depthShade = { startY: -5.9, fullY: -22.5, intensity: .78 };
}

if (variant === "fault-clean") {
  // The new high air cut removes the original roots of these hanging pieces.
  const detached = new Set(["roof-blade-9", "roof-blade-10", "roof-blade-10-point"]);
  cave.rockVolumes = cave.rockVolumes.filter(({ id }) => !detached.has(id));
}

map.name = "洞窟17 · ずれた断層の裂け目";
await mkdir(out, { recursive: true });
await writeFile(resolve(out, "cave.agent.json"), JSON.stringify(map) + "\n");
console.log(resolve(out, "cave.agent.json"));
