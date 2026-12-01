import { Color3, Mesh, Scene, StandardMaterial, VertexData } from "@babylonjs/core";
import type { CompileResult, MapSpec } from "./contracts.ts";

export interface CaveVegetationGeometry {
  meshes: Mesh[];
  dispose(): void;
  count: { tuft: number; vine: number; bone: number; trailScatter: number };
  triangles: number;
}

type GroundPoint = readonly [number, number, number];
type GeometryBuilder = { positions: number[]; normals: number[]; colors: number[]; indices: number[] };
type TrailMask = { sample(x: number, y: number, z: number): number };
type FloorTriangle = { a: GroundPoint; b: GroundPoint; c: GroundPoint; minX: number; maxX: number; minZ: number; maxZ: number };
type FloorQueryArea = { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };

const COLORS = {
  dry: new Color3(.49, .40, .25),
  olive: new Color3(.47, .49, .22),
  vine: new Color3(.30, .35, .16),
  leafLight: new Color3(.62, .63, .27),
  leafShadow: new Color3(.20, .28, .12),
  groundLight: new Color3(.66, .65, .36),
  groundDry: new Color3(.58, .55, .37),
  bone: new Color3(.58, .50, .37),
  flower: new Color3(.81, .75, .59),
};

function builder(): GeometryBuilder {
  return { positions: [], normals: [], colors: [], indices: [] };
}

function addTriangle(target: GeometryBuilder, a: GroundPoint, b: GroundPoint, c: GroundPoint, color: Color3): void {
  const base = target.positions.length / 3;
  target.positions.push(...a, ...b, ...c);
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const length = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) || 1;
  const normal: GroundPoint = [(uz * vy - uy * vz) / length, (ux * vz - uz * vx) / length, (uy * vx - ux * vy) / length];
  target.normals.push(...normal, ...normal, ...normal);
  target.colors.push(color.r, color.g, color.b, 1, color.r, color.g, color.b, 1, color.r, color.g, color.b, 1);
  target.indices.push(base, base + 1, base + 2);
}

function meshFrom(name: string, scene: Scene, source: GeometryBuilder, material: StandardMaterial): Mesh | null {
  if (!source.indices.length) return null;
  const mesh = new Mesh(name, scene), data = new VertexData();
  data.positions = source.positions;
  data.normals = source.normals;
  data.colors = source.colors;
  data.indices = source.indices;
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.metadata = { caveVegetation: true };
  return mesh;
}

/** Snap an authored site to the nearest eligible face around its design height/depth. */
function surfaceContact(result: CompileResult, point: GroundPoint, axis: 1 | 2): number | undefined {
  const side = axis === 1 ? 2 : 1;
  let contact: number | undefined, nearest = .32;
  for (const mesh of Object.values(result.meshes)) {
    if (axis === 1 ? mesh.surfaceRole !== "floor" : !mesh.surfaceRole && mesh.material !== 2) continue;
    const { positions, indices } = mesh;
    for (let index = 0; index < mesh.indices.length; index += 3) {
      const a = indices[index] * 3, b = indices[index + 1] * 3, c = indices[index + 2] * 3;
      const ax = positions[a], bx = positions[b], cx = positions[c];
      if (point[0] < Math.min(ax, bx, cx) || point[0] > Math.max(ax, bx, cx)) continue;
      const ay = positions[a + side], by = positions[b + side], cy = positions[c + side];
      if (point[side] < Math.min(ay, by, cy) || point[side] > Math.max(ay, by, cy)) continue;
      const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(denominator) < .00001) continue;
      const u = ((by - cy) * (point[0] - cx) + (cx - bx) * (point[side] - cy)) / denominator;
      const v = ((cy - ay) * (point[0] - cx) + (ax - cx) * (point[side] - cy)) / denominator;
      const w = 1 - u - v;
      if (Math.min(u, v, w) < -.0001) continue;
      const candidate = positions[a + axis] * u + positions[b + axis] * v + positions[c + axis] * w;
      const distance = Math.abs(candidate - point[axis]);
      if (distance < nearest) { nearest = distance; contact = candidate; }
    }
  }
  return contact;
}

function addTuft(target: GeometryBuilder, x: number, y: number, z: number, seed: number): void {
  for (let blade = 0; blade < 5; blade += 1) {
    const angle = seed * 2.17 + blade * 2.07;
    const width = .009 + ((seed * 19 + blade * 7) % 5) * .004;
    const height = .10 + ((seed * 11 + blade * 5) % 7) * .024;
    const lean = .032 + ((seed * 3 + blade * 5) % 5) * .025;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const sidewaysX = -dz * width, sidewaysZ = dx * width;
    const base: GroundPoint = [x - sidewaysX, y, z - sidewaysZ];
    const side: GroundPoint = [x + sidewaysX, y, z + sidewaysZ];
    const kink: GroundPoint = [x + dx * lean * .34, y + height * .64, z + dz * lean * .34];
    const tip: GroundPoint = [x + dx * lean, y + height, z + dz * lean];
    const color = blade === 2 ? COLORS.olive : COLORS.dry;
    addTriangle(target, base, side, kink, color);
    addTriangle(target, side, tip, kink, color);
    if (blade === 1 || (blade === 3 && seed % 3 === 0)) {
      const seedBase: GroundPoint = [tip[0] - dx * .018, tip[1] - .015, tip[2] - dz * .018];
      const seedTip: GroundPoint = [tip[0] + dx * .017, tip[1] + .027, tip[2] + dz * .017];
      const seedEdge: GroundPoint = [tip[0] + dz * .017, tip[1] + .004, tip[2] - dx * .017];
      addTriangle(target, seedBase, seedTip, seedEdge, COLORS.bone);
      addTriangle(target, seedTip, seedBase, [tip[0] - dz * .012, tip[1] + .004, tip[2] + dx * .012], COLORS.dry);
    }
  }
}

function addVine(target: GeometryBuilder, x: number, y: number, z: number, length: number, seed: number): void {
  const segments = Math.max(3, Math.round(length / .105));
  for (let segment = 0; segment < segments; segment += 1) {
    const at = segment / segments, next = (segment + 1) / segments;
    const sway = (Math.sin(at * 6.8 + seed) - Math.sin(seed)) * .105;
    const nextSway = (Math.sin(next * 6.8 + seed) - Math.sin(seed)) * .105;
    const depth = z - Math.min(.25, at * 1.5), nextDepth = z - Math.min(.25, next * 1.5);
    const width = .020 * (1 - at * .65);
    const leafY = y - at * length;
    const start: GroundPoint = [x + sway - width, leafY, depth], end: GroundPoint = [x + sway + width, leafY, depth];
    const edge: GroundPoint = [x + nextSway + width, y - next * length, nextDepth];
    addTriangle(target, start, end, edge, COLORS.vine);
    addTriangle(target, start, edge, [x + nextSway - width, y - next * length, nextDepth], COLORS.vine);
    if (segment === 0 || segment % 4 === 3) continue;
    const side = (segment + Math.floor(seed)) % 2 ? 1 : -1;
    const breadth = (.16 + .045 * Math.sin(seed + segment * 2)) * (1 - at * .69);
    const fold: GroundPoint = [x + sway + side * breadth * .49, leafY - breadth * .12, depth - breadth * .30];
    const tip: GroundPoint = [x + sway + side * breadth, leafY - breadth * .48, depth + breadth * .15];
    const upper: GroundPoint = [fold[0], leafY + breadth * .34, depth];
    const lower: GroundPoint = [fold[0], leafY - breadth * .62, depth];
    addTriangle(target, end, upper, fold, COLORS.olive);
    addTriangle(target, upper, tip, fold, COLORS.olive);
    addTriangle(target, tip, lower, fold, COLORS.vine);
    addTriangle(target, lower, end, fold, COLORS.vine);
  }
}

/**
 * A wider, deliberately legible hanging plant family for the gameplay camera.
 * The long leaf ribbons give it a silhouette before the small leaf variation
 * becomes visible, so it does not depend on a highlight or bloom to read.
 */
function addReadableVineCluster(target: GeometryBuilder, x: number, y: number, z: number, length: number): void {
  const stems = 3;
  for (let stem = 0; stem < stems; stem += 1) {
    const baseX = x + (stem - 1) * .105;
    const baseZ = z - stem * .026;
    const stemLength = length * (.77 + stem * .12);
    const segments = 5 + stem;
    for (let segment = 0; segment < segments; segment += 1) {
      const at = segment / segments;
      const next = (segment + 1) / segments;
      const arc = Math.sin((at * 1.18 + .10 * stem) * Math.PI) * (.17 + stem * .018);
      const nextArc = Math.sin((next * 1.18 + .10 * stem) * Math.PI) * (.17 + stem * .018);
      const currentY = y - at * stemLength;
      const nextY = y - next * stemLength;
      const width = .026 * (1 - at * .48);
      const a: GroundPoint = [baseX + arc - width, currentY, baseZ - at * .11];
      const b: GroundPoint = [baseX + arc + width, currentY, baseZ - at * .11];
      const c: GroundPoint = [baseX + nextArc + width, nextY, baseZ - next * .11];
      const d: GroundPoint = [baseX + nextArc - width, nextY, baseZ - next * .11];
      addTriangle(target, a, b, c, COLORS.vine);
      addTriangle(target, a, c, d, COLORS.vine);

      if (segment === 0 || segment === segments - 1) continue;
      const side = (segment + stem) % 2 ? 1 : -1;
      const leafWidth = (.22 - at * .07) * (stem === 1 ? 1.15 : .9);
      const centre: GroundPoint = [baseX + arc, currentY - .02, baseZ - at * .11];
      const outer: GroundPoint = [centre[0] + side * leafWidth, centre[1] - .10, centre[2] + .038];
      const tip: GroundPoint = [centre[0] + side * leafWidth * 1.30, centre[1] - .24, centre[2] - .012];
      const lower: GroundPoint = [centre[0] + side * leafWidth * .27, centre[1] - .19, centre[2] - .025];
      addTriangle(target, centre, outer, tip, segment % 3 === 0 ? COLORS.leafLight : COLORS.olive);
      addTriangle(target, centre, tip, lower, COLORS.leafShadow);
    }
  }
}

/** A clump has enough volume at a distance to read as dry grass, rather than a V-shaped mark. */
function addReadableReedClump(target: GeometryBuilder, x: number, y: number, z: number, seed: number): void {
  for (let stalk = 0; stalk < 7; stalk += 1) {
    const angle = seed * .81 + stalk * .91;
    const spread = .045 + (stalk % 3) * .030;
    const rootX = x + Math.cos(angle) * spread;
    const rootZ = z + Math.sin(angle) * spread;
    const basal = stalk % 3 === 0;
    const height = (basal ? .15 : .27) + ((seed + stalk * 3) % 5) * .047;
    const lean = (basal ? .24 : .14) + ((seed * 7 + stalk) % 4) * .032;
    const dx = Math.cos(angle + .35), dz = Math.sin(angle + .35);
    const width = (basal ? .050 : .025) + (stalk % 2) * .007;
    const color = stalk % 4 === 0 ? COLORS.leafLight : stalk % 3 === 0 ? COLORS.olive : COLORS.dry;
    const edge = (at: number, side: number): GroundPoint => {
      const breadth = width * Math.sin(Math.PI * at) + .008 * (1 - at);
      const arc = Math.pow(at, 1.55) * lean;
      const rise = height * (at + (basal ? .34 : .15) * Math.sin(Math.PI * at));
      return [rootX + dx * arc - dz * breadth * side, y + rise - Math.abs(side) * breadth * .6,
        rootZ + dz * arc + dx * breadth * side];
    };
    for (let section = 0; section < 3; section++) {
      const at = section / 3, next = (section + 1) / 3;
      const middle = edge(at, 0), nextMiddle = edge(next, 0);
      for (const side of [-1, 1]) {
        const a = edge(at, side), b = edge(next, side);
        const face = side === -1 ? color : basal ? COLORS.leafShadow : COLORS.dry;
        addTriangle(target, a, middle, nextMiddle, face);
        if (section < 2) addTriangle(target, a, nextMiddle, b, face);
      }
    }
    const tip: GroundPoint = [rootX + dx * lean, y + height, rootZ + dz * lean];
    if (!basal && stalk % 2 === 0) {
      const seedHead: GroundPoint = [tip[0] - dx * .025, tip[1] - .028, tip[2] - dz * .025];
      const outer: GroundPoint = [tip[0] + dx * .03, tip[1] + .045, tip[2] + dz * .03];
      const a: GroundPoint = [tip[0] - dz * .022, tip[1] + .01, tip[2] + dx * .022];
      const b: GroundPoint = [tip[0] + dz * .022, tip[1] + .015, tip[2] - dx * .022];
      addTriangle(target, seedHead, a, outer, COLORS.bone);
      addTriangle(target, seedHead, outer, b, COLORS.dry);
    }
  }
}

function addRib(target: GeometryBuilder, x: number, y: number, z: number, radius: number, direction: number): void {
  const steps = 5;
  for (let step = 0; step < steps; step += 1) {
    const from = step / steps, to = (step + 1) / steps;
    const a: GroundPoint = [x + Math.cos(direction) * from * .18, y + Math.sin(from * Math.PI) * radius, z + Math.sin(direction) * from * .18];
    const b: GroundPoint = [x + Math.cos(direction) * to * .18, y + Math.sin(to * Math.PI) * radius, z + Math.sin(direction) * to * .18];
    const offset: GroundPoint = [-Math.sin(direction) * .025, .018, Math.cos(direction) * .025];
    addTriangle(target, [a[0] - offset[0], a[1], a[2] - offset[2]], [a[0] + offset[0], a[1], a[2] + offset[2]], [b[0] + offset[0], b[1], b[2] + offset[2]], COLORS.bone);
    addTriangle(target, [a[0] - offset[0], a[1], a[2] - offset[2]], [b[0] + offset[0], b[1], b[2] + offset[2]], [b[0] - offset[0], b[1], b[2] - offset[2]], COLORS.bone);
  }
}

function addFlower(target: GeometryBuilder, x: number, y: number, z: number, height: number): void {
  const stemTop: GroundPoint = [x + .031, y + height, z];
  addTriangle(target, [x - .012, y, z], [x + .012, y, z], stemTop, COLORS.vine);
  for (let petal = 0; petal < 5; petal += 1) {
    const angle = petal * Math.PI * .4 + .25;
    const outer: GroundPoint = [stemTop[0] + Math.cos(angle) * .077, stemTop[1] + .026, z + Math.sin(angle) * .077];
    const side: GroundPoint = [stemTop[0] + Math.cos(angle + .59) * .049, stemTop[1] - .008, z + Math.sin(angle + .59) * .049];
    addTriangle(target, stemTop, outer, side, COLORS.flower);
  }
}

/** Small, low contrast ground cover.  It reads as a patch at camera distance, not isolated bright dots. */
function addTrailGroundCluster(target: GeometryBuilder, x: number, y: number, z: number, seed: number, sparse: boolean): void {
  const blades = 3 + Math.floor(seed * 5) % 3;
  for (let blade = 0; blade < blades; blade += 1) {
    const angle = seed * 7.31 + blade * 2.23;
    const reach = (.075 + ((seed * 29 + blade * 17) % 7) * .012) * 1.28;
    const width = (.018 + ((seed * 13 + blade * 11) % 4) * .006) * 1.34;
    const lift = (.025 + ((seed * 23 + blade * 5) % 5) * .012) * 1.22;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const sx = -dz * width, sz = dx * width;
    const base: GroundPoint = [x - sx, y, z - sz];
    const side: GroundPoint = [x + sx, y, z + sz];
    const middle: GroundPoint = [x + dx * reach * .52, y + lift, z + dz * reach * .52];
    const tip: GroundPoint = [x + dx * reach, y + lift * .55, z + dz * reach];
    const color = blade % 4 === 0 ? COLORS.groundLight : blade % 5 === 0 ? COLORS.olive : COLORS.groundDry;
    // The low leaves face up toward the camera/light; their reverse side remains visible through the shared two-sided material.
    addTriangle(target, base, middle, side, color);
    addTriangle(target, side, middle, tip, color);
  }
  // Flowers are deliberately rare and sit inside a plant patch, avoiding a uniform point-light pattern.
  if (Math.floor(seed * 97) % 13 === 0) {
    const stem: GroundPoint = [x, y + (sparse ? .088 : .052), z];
    addTriangle(target, [x - .008, y, z], [x + .008, y, z], stem, COLORS.vine);
    for (let petal = 0; petal < 3; petal += 1) {
      const angle = seed * 2.1 + petal * Math.PI * 2 / 3;
      const radius = sparse ? .046 : .035;
      const outer: GroundPoint = [stem[0] + Math.cos(angle) * radius, stem[1] + .009, stem[2] + Math.sin(angle) * radius];
      const next: GroundPoint = [stem[0] + Math.cos(angle + .75) * .022, stem[1], stem[2] + Math.sin(angle + .75) * .022];
      addTriangle(target, stem, outer, next, COLORS.flower);
    }
  }
}

function hash01(value: number): number {
  const fraction = Math.sin(value * 12.9898 + 78.233) * 43758.5453 % 1;
  return fraction < 0 ? fraction + 1 : fraction;
}

/**
 * Build one spatial index for all floor queries.  Scatter candidates can then
 * be grounded without repeating the old full surfaceContact scan per plant.
 */
export function buildFloorSampler(result: CompileResult, areas: readonly FloorQueryArea[]): (x: number, z: number, expectedY: number) => number | undefined {
  const cellSize = 1.25;
  const cells = new Map<string, FloorTriangle[]>();
  const key = (x: number, z: number) => `${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`;
  for (const mesh of Object.values(result.meshes)) {
    if (mesh.surfaceRole !== "floor") continue;
    const { positions, indices } = mesh;
    for (let index = 0; index < indices.length; index += 3) {
      const ia = indices[index] * 3, ib = indices[index + 1] * 3, ic = indices[index + 2] * 3;
      const a: GroundPoint = [positions[ia], positions[ia + 1], positions[ia + 2]];
      const b: GroundPoint = [positions[ib], positions[ib + 1], positions[ib + 2]];
      const c: GroundPoint = [positions[ic], positions[ic + 1], positions[ic + 2]];
      const minX = Math.min(a[0], b[0], c[0]), maxX = Math.max(a[0], b[0], c[0]);
      const minZ = Math.min(a[2], b[2], c[2]), maxZ = Math.max(a[2], b[2], c[2]);
      const minY = Math.min(a[1], b[1], c[1]), maxY = Math.max(a[1], b[1], c[1]);
      if (!areas.some((area) => maxX >= area.minX && minX <= area.maxX && maxY >= area.minY && minY <= area.maxY && maxZ >= area.minZ && minZ <= area.maxZ)) continue;
      const triangle: FloorTriangle = { a, b, c, minX, maxX, minZ, maxZ };
      for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
        for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
          const cellKey = `${gx}:${gz}`;
          const bucket = cells.get(cellKey);
          if (bucket) bucket.push(triangle); else cells.set(cellKey, [triangle]);
        }
      }
    }
  }
  return (x, z, expectedY) => {
    let closest: number | undefined, distance = .9;
    for (const triangle of cells.get(key(x, z)) ?? []) {
      if (x < triangle.minX || x > triangle.maxX || z < triangle.minZ || z > triangle.maxZ) continue;
      const { a, b, c } = triangle;
      const denominator = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(denominator) < .00001) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / denominator;
      const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / denominator;
      const w = 1 - u - v;
      if (Math.min(u, v, w) < -.0001) continue;
      const candidate = a[1] * u + b[1] * v + c[1] * w;
      const candidateDistance = Math.abs(candidate - expectedY);
      if (candidateDistance < distance) { distance = candidateDistance; closest = candidate; }
    }
    return closest;
  };
}

function isWaterAt(spec: MapSpec, x: number, y: number, z: number): boolean {
  const tileX = Math.floor(x / spec.tileSize), tileZ = Math.floor(z / spec.tileSize);
  if (tileX < 0 || tileZ < 0 || tileX >= spec.width || tileZ >= spec.depth) return false;
  const tile = tileZ * spec.width + tileX;
  return spec.layers.some((layer) => layer.type === "water" && layer.visible !== false && y <= layer.level + .18 && layer.tiles[tile] > 0);
}

function addTrailScatter(spec: MapSpec, result: CompileResult, trail: TrailMask, target: GeometryBuilder, sparse: boolean): number {
  const areas: FloorQueryArea[] = [];
  for (const layer of spec.layers) if (layer.type === "cave-volume" && layer.visible !== false) {
    for (const route of layer.walkways ?? []) {
      if (route.surface !== "terrain") continue;
      for (let segment = 1; segment < route.points.length; segment += 1) {
        const a = route.points[segment - 1], b = route.points[segment];
        areas.push({ minX: Math.min(a[0], b[0]) - 2.1, maxX: Math.max(a[0], b[0]) + 2.1,
          minY: Math.min(a[1], b[1]) - .9, maxY: Math.max(a[1], b[1]) + .9,
          minZ: Math.min(a[2], b[2]) - 2.1, maxZ: Math.max(a[2], b[2]) + 2.1 });
      }
    }
  }
  const sampleFloor = buildFloorSampler(result, areas);
  let count = 0, seedIndex = 0;
  for (const layer of spec.layers) {
    if (layer.type !== "cave-volume" || layer.visible === false) continue;
    for (const route of layer.walkways ?? []) {
      if (route.surface !== "terrain") continue;
      for (let segment = 1; segment < route.points.length; segment += 1) {
        const a = route.points[segment - 1], b = route.points[segment];
        const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
        if (length < .01) continue;
        const nx = -dz / length, nz = dx / length;
        const bands = Math.ceil(length / (sparse ? .94 : .72));
        for (const side of [-1, 1]) for (let band = 0; band < bands; band += 1) {
          const bandSeed = 941 + seedIndex++ * 17.17;
          // Repeated dense little colonies separated by bare intervals, rather than a planted edge.
          if (hash01(bandSeed) < (sparse ? .52 : .20)) continue;
          const at = Math.min(.96, (band + .17 + hash01(bandSeed + 1) * .65) / bands);
          const baseX = a[0] + dx * at, baseY = a[1] + (b[1] - a[1]) * at, baseZ = a[2] + dz * at;
          const colonySize = sparse ? 2 + Math.floor(hash01(bandSeed + 2) * 3) : 4 + Math.floor(hash01(bandSeed + 2) * 4);
          for (let plant = 0; plant < colonySize; plant += 1) {
            if (count >= 350) return count;
            const plantSeed = bandSeed + plant * 31.41;
            const shoulder = .67 + hash01(plantSeed + 3) * .95;
            const along = (hash01(plantSeed + 4) - .5) * .46;
            const spread = (hash01(plantSeed + 5) - .5) * .28;
            const x = baseX + dx / length * along + nx * side * shoulder + nx * spread;
            const z = baseZ + dz / length * along + nz * side * shoulder + nz * spread;
            const y = sampleFloor(x, z, baseY);
            if (y === undefined || !clearsWalkRoute(spec, x, y, z) || isWaterAt(spec, x, y, z)) continue;
            const vegetation = Math.max(0, Math.min(1, 1 - trail.sample(x, y, z)));
            if (vegetation < .14 || hash01(plantSeed + 6) > vegetation * vegetation) continue;
            addTrailGroundCluster(target, x, y - .006, z, plantSeed, sparse);
            count += 1;
          }
        }
      }
    }
  }
  return count;
}

function clearsWalkRoute(spec: MapSpec, x: number, y: number, z: number): boolean {
  for (const layer of spec.layers) {
    if (layer.type !== "cave-volume" || layer.visible === false) continue;
    for (const route of layer.walkways ?? []) for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i], dx = b[0] - a[0], dz = b[2] - a[2];
      const progress = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
      const distance = Math.hypot(x - a[0] - dx * progress, z - a[2] - dz * progress);
      if (distance < (route.laneWidth ?? route.width) * .5 + .18 && Math.abs(y - a[1] - (b[1] - a[1]) * progress) < .75) return false;
    }
  }
  return true;
}

export function createCaveVegetationGeometry(scene: Scene, spec: MapSpec, result: CompileResult, trail?: TrailMask): CaveVegetationGeometry {
  const material = new StandardMaterial("cave-vegetation", scene);
  material.specularColor = Color3.Black();
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
  const bank = builder(), ledges = builder(), vines = builder(), remains = builder(), trailScatter = builder();
  const readable = spec.appearance?.vegetation === "cave-understory-v2" || trail !== undefined;
  const sparse = spec.appearance?.vegetation === "cave-understory-v4";
  const groundSites: readonly GroundPoint[] = [
    [12.018, .737, 19.278], [13.700, .720, 19.359],
    [17.832, .693, 12.502], [18.480, .715, 12.669],
    [22.395, .687, 12.050], [23.583, .718, 12.256], [24.654, .621, 12.190], [27.87, .649, 10.73],
    [40.034, -3.565, 35.591], [41.137, -3.491, 35.165], [42.682, -3.442, 35.422],
    [49.396, .189, 37.994], [50.231, .067, 37.090],
  ];
  let tuftCount = 0;
  for (const [siteIndex, site] of groundSites.entries()) {
    if (sparse && ![0, 2, 6, 9, 11].includes(siteIndex)) continue;
    const [x, , z] = site;
    const y = surfaceContact(result, site, 1);
    if (y === undefined || !clearsWalkRoute(spec, x, y, z)) continue;
    const destination = z < 30 ? bank : ledges;
    const shapeIndex = sparse ? siteIndex : tuftCount;
    if (readable && [0, 2, 4, 6, 9].includes(shapeIndex)) {
      addReadableReedClump(destination, x, y - .011, z, tuftCount + 10);
    } else {
      addTuft(destination, x, y - .011, z, tuftCount);
    }
    tuftCount += 1;
  }

  // Root the long stems on the natural ledge and the short ones on the front of the altar.
  const hangingSites: readonly [GroundPoint, number][] = [
    [[10.91, 6.28, 40.04], 1.80], [[11.17, 6.31, 40.10], 1.27],
    [[12.08, 3.048, 40.90], 1.47], [[12.31, 3.066, 40.88], .92], [[12.637, 3.02, 40.858], 1.15],
    [[13.866, 3.158, 40.972], 1.05], [[14.063, 3.145, 41.00], .64],
    [[13.205, 2.765, 19.50], .51], [[13.385, 2.745, 19.50], .78], [[13.657, 2.692, 19.50], .40],
  ];
  let vineCount = 0;
  for (const [site, length] of hangingSites) {
    const z = surfaceContact(result, site, 2);
    if (z === undefined) continue;
    if (readable && (vineCount === 0 || vineCount === 2 || vineCount === 7)) {
      addReadableVineCluster(vines, site[0], site[1], z + .018, length * 1.12);
    } else {
      addVine(vines, site[0], site[1], z + .015, length, vineCount * 1.67 + .35);
    }
    vineCount += 1;
  }

  const boneSite: GroundPoint = [12.448, .779, 19.369];
  const [boneX, , boneZ] = boneSite;
  const boneY = surfaceContact(result, boneSite, 1);
  const hasBones = boneY !== undefined && clearsWalkRoute(spec, boneX, boneY, boneZ);
  if (hasBones) {
    addRib(remains, boneX, boneY - .041, boneZ, .14, -.4);
    addRib(remains, boneX + .12, boneY - .041, boneZ - .07, .19, -.4);
    addRib(remains, boneX + .24, boneY - .041, boneZ - .14, .16, -.4);
    addFlower(remains, boneX + .14, boneY, boneZ - .04, readable ? .40 : .29);
    addFlower(remains, boneX + .19, boneY, boneZ - .12, readable ? .31 : .20);
  }

  const trailScatterCount = trail ? addTrailScatter(spec, result, trail, trailScatter, sparse) : 0;

  const batches = [["bank", bank], ["ledges", ledges], ["vines", vines], ["remains", remains], ["trail-scatter", trailScatter]] as const;
  const meshes = batches.map(([name, batch]) => meshFrom(`cave-vegetation-${name}`, scene, batch, material))
    .filter((mesh): mesh is Mesh => mesh !== null);
  const triangles = meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0);
  return {
    meshes,
    count: { tuft: tuftCount, vine: vineCount, bone: Number(hasBones), trailScatter: trailScatterCount },
    triangles,
    dispose: () => {
      meshes.forEach((mesh) => mesh.dispose());
      material.dispose();
    },
  };
}
