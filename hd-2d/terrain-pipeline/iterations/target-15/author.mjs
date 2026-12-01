import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { sampleCaveAir } from "../../src/cave-volume.ts";

const here = import.meta.dirname;
const spec = JSON.parse(await readFile(resolve(here, "../target-14/cave-integrated.agent.json"), "utf8"));
const cave = spec.layers.find((layer) => layer.type === "cave-volume");
const seed = spec.seed;
const right = [Math.sin(2), Math.cos(2)];
const forward = [-Math.cos(2), Math.sin(2)];
const beddingYaw = Math.atan2(right[1], right[0]);
const round = (value) => +value.toFixed(5);
const point = (u, y, d) => [21 + right[0] * u + forward[0] * d, y, 17 + right[1] * u + forward[1] * d];
const random = (n) => {
  const value = Math.sin(n * 17.127 + seed) * 43758.5453;
  return value - Math.floor(value);
};

// Carve protected air in 3D, including a wider corridor farther into the cave.
// These paths are independent of the walking and architectural support layer.
cave.viewCores = [
  { id: "view-main-interior", path: [spec.sceneView.perspective.position, [49, -5, 75]], radii: [1.65, 1.15, 1.65] },
  { id: "view-altar", path: [spec.sceneView.perspective.position, [16.5, 4.05, 20.5]], radii: [.8, .65, .8] },
  { id: "view-bridge", path: [spec.sceneView.perspective.position, [26.3, 1.95, 14.9]], radii: [.8, .65, .8] },
  { id: "view-distant-opening", path: [[28.5, 3, 32], [40, -.3, 53], [51, -7, 83]], radii: [3.4, 1.8, 3.4] },
];
cave.surfaceRelief = {
  scale: .94, floorAmplitude: .25, wallAmplitude: .42, ceilingAmplitude: .46, ridged: .46, protection: .37,
};

// Staggered recesses break the two straight cross-cave ceiling lips. Their
// centers follow the existing openings and extend into rock above the route.
const roofRecesses = [
  { id: "first-roof-left-fracture", path: [[-12.1, 7.3, 36], [-11.3, 9.6, 40], [-8.0, 11.1, 44.5]], radii: [1.72, 1.85, 2.0] },
  { id: "first-roof-right-fracture", path: [[3.8, 8.1, 35], [4.8, 10.1, 38.4], [7.2, 10.6, 44]], radii: [1.49, 1.72, 2.1] },
  { id: "distant-roof-fracture", path: [[-7.2, 4.1, 60], [-5.6, 6.6, 64.5], [-3.1, 8.3, 70]], radii: [2.14, 1.85, 2.34] },
  { id: "distant-roof-offset", path: [[7.9, 4.7, 62], [9.3, 7.1, 67], [8.4, 8.1, 73]], radii: [1.69, 1.72, 2.1] },
];
cave.rifts.push(...roofRecesses.map((recess) => ({
  ...recess, path: recess.path.map(([u, y, d]) => point(u, y, d).map(round)),
})));

// Break the ends of existing shelves while preserving each shelf's deep root.
// Offsets act in the horizontal section, so the break carries down the rock face.
const chippedEdges = new Map([
  ["left-near-promontory", [[3, -.70], [4, 1.38], [5, -.52], [6, .94]]],
  ["right-middle-shelf", [[2, -.64], [3, .98], [5, 1.49], [6, -.60]]],
  ["left-middle-buttress", [[2, .76], [4, -.47], [5, 1.16], [6, -.62]]],
  ["right-distant-ledge", [[2, -.56], [3, .90], [4, 1.22], [5, -.58]]],
  ["left-far-step", [[2, .67], [3, -.57], [5, 1.26], [6, -.56]]],
  ["left-upper-stratum", [[2, .69], [3, 1.06], [4, -1.14], [5, .73]]],
  ["right-upper-stratum", [[1, .81], [2, -.66], [3, .90], [4, -.60]]],
]);
const ledgeEdges = [];
for (const mass of cave.rockMasses) {
  const chips = chippedEdges.get(mass.id);
  if (!chips) continue;
  const polygon = mass.footprint;
  const side = Math.sign(polygon.reduce((sum, [x, z], index) => {
    const [nextX, nextZ] = polygon[(index + 1) % polygon.length];
    return sum + x * nextZ - nextX * z;
  }, 0));
  const byEdge = new Map(chips);
  mass.footprint = polygon.flatMap(([x, z], index) => {
    const offset = byEdge.get(index);
    if (offset === undefined) return [[x, z]];
    const [nextX, nextZ] = polygon[(index + 1) % polygon.length];
    const dx = nextX - x, dz = nextZ - z;
    const length = Math.hypot(dx, dz);
    const inward = [-side * dz / length, side * dx / length];
    const along = (t, inset) => [round(x + t * dx + inward[0] * inset), round(z + t * dz + inward[1] * inset)];
    const center = along(.38, offset);
    if (offset < 0) ledgeEdges.push({ id: mass.id, point: center, inward, height: mass.top, yaw: Math.atan2(-dz, dx) });
    return [[x, z], along(.20, offset * .40), center, along(.68, offset * -.20)];
  });
}

const base = { ...cave, viewCores: undefined, surfaceRelief: undefined };
const field = ([x, y, z]) => sampleCaveAir(base, x, y, z, seed);
const volumes = [], anchors = [];

function addRock(id, center, halfSize, yaw, roundness) {
  const rock = { id, center: center.map(round), halfSize: halfSize.map(round), yaw: round(yaw), roundness };
  volumes.push(rock);
  return rock;
}

function roofAt(u, d) {
  let upper = 20;
  for (let y = upper - .35; y >= 2.4; y -= .35) {
    if (field(point(u, y, d)) >= -.045) {
      upper = y;
      continue;
    }
    let lower = y;
    for (let step = 0; step < 13; step++) {
      const mid = (lower + upper) / 2;
      if (field(point(u, mid, d)) < 0) lower = mid;
      else upper = mid;
    }
    return (lower + upper) / 2;
  }
  return null;
}

// Unequal groups with room between them. Some tips lean off the side of a parent
// so the staggered profile survives at the fixed game camera.
const roofClusters = [
  [-12, 11, 2, .80], [-5, 17, 2, 1.0], [14, 22, 2, .93], [-15, 25, 2, 1.05],
  [-8, 29, 2, 1.07], [11, 32, 2, 1.08], [20, 33, 2, .87],
  [-14, 39, 2, 1.05], [16, 45, 2, .90], [-10, 54, 2, 1.03],
  [-9, 64, 2, 1.12], [15, 69, 2, .91], [-1, 78, 2, .93],
];
for (const [cluster, [u, d, count, dropScale]] of roofClusters.entries()) {
  for (let column = 0; column < count; column++) {
    const index = 9 * cluster + column;
    const lateral = u + (column - (count - 1) / 2) * 1.16 + (random(index + 1) - .5) * .66;
    const depth = d + (random(index + 251) - .5) * 2.12;
    const roof = roofAt(lateral, depth);
    if (roof === null || roof < (d < 58 ? 7.35 : 3.7)) continue;
    const signature = column === cluster % count;
    const drop = dropScale * (.78 + random(index + 501) * .69 + (signature ? .39 : 0));
    const overlap = .95;
    const width = .64 + random(index + 751) * .33;
    const reach = .51 + random(index + 1001) * .34;
    const angle = beddingYaw + (random(index + 1251) - .5) * 1.75;
    const id = `roof-${cluster}-${column}`;
    addRock(id, point(lateral, roof + (overlap - drop) / 2, depth), [width, (overlap + drop) / 2, reach], angle, .24);
    anchors.push({ id, sourceValue: field(point(lateral, roof + .60, depth)) });
    if (!signature || cluster % 5 === 0) continue;
    const bottom = roof - drop;
    const taper = .58 + random(index + 1501) * .63;
    const lean = (random(index + 1751) - .5) * .84;
    addRock(`${id}-tip`, point(lateral + lean, bottom + (.66 - taper) / 2, depth + .17), [width * .69, (.66 + taper) / 2, reach * .70], angle + .33, .22);
  }
}

// The undersides of two vaults face the camera. Find their front rock boundary
// at a different height for each narrow blade, then offset individual tips
// below the lip. Placement in depth avoids another shelf across the opening.
const roofBlades = [
  [-13.7, 8.7, 36, 46, 1.2], [-10.1, 9.1, 35, 47, .95], [-6.6, 8.4, 36, 46, 1.5],
  [-4.9, 9.25, 36, 45, .86], [-.4, 9.2, 37, 47, 1.15], [2.1, 8.5, 35, 46, .97],
  [7.7, 8.9, 36, 46, 1.5], [10.0, 8.4, 36, 46, .93], [13.4, 9.6, 34, 45, 1.26],
  [-11.2, 6.0, 60, 76, 1.1], [-4.4, 6.4, 62, 76, 1.34], [1.5, 6.05, 59, 78, .87],
  [4.8, 6.8, 61, 76, 1.46], [13.0, 6.20, 61, 78, .95],
];
for (const [index, [u, y, from, to, drop]] of roofBlades.entries()) {
  let air = false;
  for (let d = from; d < to; d += .22) {
    const source = point(u, y, d);
    const sourceValue = field(source);
    if (sourceValue < -.25) air = true;
    if (!air || sourceValue < .28) continue;
    const id = `roof-blade-${index}`;
    const yaw = beddingYaw + (random(index + 3101) - .5) * 1.3;
    const width = .52 + random(index + 3301) * .28;
    addRock(id, point(u, y - drop * .32, d - .32), [width, .47 + drop * .49, 1.02], yaw, .26);
    anchors.push({ id, sourceValue });
    if (drop > 1.23) {
      const lean = (random(index + 3501) - .5) * .61;
      addRock(`${id}-point`, point(u + lean, y - drop * .91, d - .42), [width * .74, .64, .62], yaw - .28, .24);
    }
    break;
  }
}

// Attach short wall ridges across several heights. Leave space between clusters
// so they read as local bedding instead of repeating ribs across the opening.
const wallSites = [
  [-1, 15, 5.4], [-1, 19, 3.9], [-1, 23, 6.6], [1, 19, 5.3], [1, 23, 4.1],
  [-1, 31, 6.7], [1, 27, 6.1], [1, 32, 7.4], [-1, 39, 2.6], [1, 41, 4.5],
  [-1, 49, 5.8], [1, 50, 3.2], [-1, 55, 1.8], [1, 57, 5.2],
];
for (const [index, [side, d, y]] of wallSites.entries()) {
  let lastAir = null;
  for (let u = 4; u < 36; u += .33) {
    const position = point(side * u, y, d);
    const value = field(position);
    if (value < -.16) lastAir = u;
    if (lastAir === null || value <= .22) continue;
    const id = `wall-${index}`;
    const depth = .66 + random(index + 2001) * .43;
    const height = .64 + random(index + 2251) * .45;
    const angle = beddingYaw + (random(index + 2501) - .5) * 1.36;
    addRock(id, position, [depth + .20, height, .72], angle, .22);
    anchors.push({ id, sourceValue: value });
    if (index % 3 !== 1) {
      addRock(`${id}-chip`, point(side * (u - .44), y - .43, d + .37), [depth * .69, height * .67, .57], angle + .21, .19);
    }
    break;
  }
}

for (const [index, edge] of ledgeEdges.entries()) {
  const [x, z] = edge.point;
  const [dx, dz] = edge.inward;
  const sourceY = edge.height - .70 - random(index + 2751) * .23;
  const source = [x + dx * .67, sourceY, z + dz * .67];
  const sourceValue = field(source);
  if (sourceValue <= .13) continue;
  const id = `ledge-${edge.id}-${index}`;
  const y = sourceY + (index % 3 === 0 ? .34 : .04);
  addRock(id, [x + dx * .09, y, z + dz * .09], [.64, .84 + random(index + 3001) * .54, .77], edge.yaw + .18, .19);
  anchors.push({ id, sourceValue });
}

cave.rockVolumes = volumes;
spec.appearance.stoneStyle = "bonded";
spec.name = "洞窟15 · 眺望コアと岩の細部";
await writeFile(resolve(here, "cave-detail.agent.json"), JSON.stringify(spec) + "\n");
const counts = {
  volumes: volumes.length,
  roofRoots: anchors.filter((anchor) => anchor.id.startsWith("roof")).length,
  wallRoots: anchors.filter((anchor) => anchor.id.startsWith("wall")).length,
  ledgeRoots: anchors.filter((anchor) => anchor.id.startsWith("ledge")).length,
};
await writeFile(resolve(here, "geology-design.json"), JSON.stringify({
  viewCores: cave.viewCores, relief: cave.surfaceRelief, volumes, anchors, counts,
  roofRecesses: roofRecesses.map((recess) => recess.id), shelvedMasses: [...chippedEdges.keys()],
}, null, 2) + "\n");
console.log(JSON.stringify(counts));
