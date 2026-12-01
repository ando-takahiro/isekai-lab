import { MATERIALS, type Bounds, type CliffEdge, type CompileResult, type CompiledMesh, type MapSpec, type MaterialId, type ObjectsLayer, type TerrainLayer, type TerrainObject, type WaterLayer } from "./contracts.ts";
import { buildContourSurface, sampleContourOccupancy, type ContourPoint } from "./contour.ts";
import { planSelectiveBoundarySections } from "./boundary-runs.ts";
import { roundContourRim } from "./rim.ts";
import { createLowerSampler } from "./heightfield.ts";
import { compileCaveVolume, validateCaveVolume } from "./cave-volume.ts";

const MAX_CELLS = 16_384, MAX_LAYERS = 64, MAX_OBJECTS = 1_024;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const fail = (message: string): never => { throw new Error(`MapSpec: ${message}`); };

/** Throws a human-readable error before any mesh allocation. */
export function validateMap(spec: MapSpec): void {
  if (!spec || typeof spec !== "object") fail("must be an object");
  if (spec.version !== undefined && spec.version !== 1) fail("version must be 1");
  if (typeof spec.name !== "string" || !spec.name.trim()) fail("name must be a non-empty string");
  for (const key of ["width", "depth", "tileSize", "seed"] as const) if (!finite(spec[key])) fail(`${key} must be finite`);
  if (!Number.isInteger(spec.width) || !Number.isInteger(spec.depth) || spec.width < 1 || spec.depth < 1 || spec.width * spec.depth > MAX_CELLS) fail(`width * depth must be 1..${MAX_CELLS}`);
  if (spec.tileSize <= 0 || spec.tileSize > 100) fail("tileSize must be > 0 and <= 100");
  if (!Array.isArray(spec.layers) || !spec.layers.length || spec.layers.length > MAX_LAYERS) fail(`layers must contain 1..${MAX_LAYERS} layers`);
  if (spec.sceneView !== undefined) {
    const view = spec.sceneView, vector = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(finite);
    if (!view || !vector(view.target) || !finite(view.alpha) || !finite(view.beta) || !finite(view.height) || view.height <= 0 || view.height > 10_000) fail("sceneView target, angles, and positive height must be finite");
    if (view.beta <= 0 || view.beta >= Math.PI) fail("sceneView beta must be between 0 and PI");
    if (view.cutaway !== undefined && (!view.cutaway || !vector(view.cutaway.focus) || !finite(view.cutaway.radius) || view.cutaway.radius <= 0 || view.cutaway.radius > 10_000)) fail("sceneView cutaway requires a finite focus and positive radius");
    if (view.locked !== undefined && typeof view.locked !== "boolean") fail("sceneView locked must be boolean");
    if (view.perspective !== undefined) {
      const perspective = view.perspective, near = perspective?.near ?? .15, far = perspective?.far ?? 200;
      if (!perspective || !vector(perspective.position) || Math.hypot(...perspective.position.map((value, axis) => value - view.target[axis])) < 1e-8 || !finite(perspective.fov) || perspective.fov <= 0 || perspective.fov >= Math.PI) fail("sceneView perspective requires a finite position away from target and fov between 0 and PI");
      if (!finite(near) || near <= 0 || !finite(far) || far <= near || far > 100_000) fail("sceneView perspective requires 0 < near < far <= 100000");
    }
    if (view.section !== undefined) {
      const section = view.section;
      if (!section || !vector(section.normal) || Math.hypot(...section.normal) < 1e-8 || !finite(section.offset)) fail("sceneView section requires a finite non-zero plane");
      if (section.cap !== undefined && typeof section.cap !== "boolean") fail("sceneView section cap must be boolean");
    }
  }
  if (spec.appearance !== undefined && (!spec.appearance || spec.appearance.preset !== "cave-materials-v1" || !["proof", "cave"].includes(spec.appearance.scope) || (spec.appearance.stoneStyle !== undefined && spec.appearance.stoneStyle !== "bonded"))) fail("appearance must use cave-materials-v1 with proof or cave scope and an optional bonded stoneStyle");
  if (spec.appearance?.vegetation !== undefined) {
    const { scope, vegetation } = spec.appearance;
    if (scope !== "cave" || !["cave-understory-v1", "cave-understory-v2", "cave-understory-v3", "cave-understory-v4"].includes(vegetation)) fail("appearance vegetation requires cave scope and a supported cave-understory version");
  }
  if (spec.appearance?.depthShade !== undefined) {
    const shade = spec.appearance.depthShade;
    if (!shade || !finite(shade.startY) || !finite(shade.fullY) || shade.fullY >= shade.startY || !finite(shade.intensity) || shade.intensity < 0 || shade.intensity > 1) fail("appearance depthShade requires finite fullY < startY and intensity 0..1");
  }
  const ids = new Set<string>(); let objectCount = 0;
  for (const layer of spec.layers) {
    if (!layer || typeof layer.id !== "string" || !layer.id || ids.has(layer.id)) fail("layer ids must be unique non-empty strings"); ids.add(layer.id);
    if (layer.visible !== undefined && typeof layer.visible !== "boolean") fail(`layer ${layer.id} visible must be boolean`);
    if (layer.type === "terrain") validateTerrain(spec, layer);
    else if (layer.type === "water") validateWater(spec, layer);
    else if (layer.type === "objects") { objectCount += layer.objects?.length ?? 0; validateObjects(spec, layer); }
    else if (layer.type === "cave-volume") validateCaveVolume(layer);
    else fail("layer has unknown type");
  }
  if (objectCount > MAX_OBJECTS) fail(`objects must not exceed ${MAX_OBJECTS}`);
}
function validateTiles(spec: MapSpec, tiles: number[], id: string): void {
  if (!Array.isArray(tiles) || tiles.length !== spec.width * spec.depth) fail(`layer ${id} tiles has wrong length`);
  tiles.forEach((tile, i) => { if (!Number.isInteger(tile) || tile < 0 || tile >= MATERIALS.length) fail(`layer ${id} tile ${i} must be a material id`); });
}
function validateTerrain(spec: MapSpec, layer: TerrainLayer): void {
  if (!finite(layer.baseHeight) || Math.abs(layer.baseHeight) > 10_000) fail(`layer ${layer.id} baseHeight is invalid`);
  if (layer.bottomCap !== undefined && typeof layer.bottomCap !== "boolean") fail(`layer ${layer.id} bottomCap must be boolean`);
  if (layer.cameraOccluder !== undefined && typeof layer.cameraOccluder !== "boolean") fail(`layer ${layer.id} cameraOccluder must be boolean`);
  validateTiles(spec, layer.tiles, layer.id);
  if (!Array.isArray(layer.heights) || layer.heights.length !== (spec.width + 1) * (spec.depth + 1)) fail(`layer ${layer.id} heights has wrong length`);
  layer.heights.forEach((height, i) => { if (height !== null && (!finite(height) || Math.abs(height) > 10_000)) fail(`layer ${layer.id} height ${i} is invalid`); });
  if (layer.baseHeights !== undefined) {
    if (!Array.isArray(layer.baseHeights) || layer.baseHeights.length !== (spec.width + 1) * (spec.depth + 1)) fail(`layer ${layer.id} baseHeights has wrong length`);
    layer.baseHeights.forEach((height, i) => { if (height !== null && (!finite(height) || Math.abs(height) > 10_000 || height < layer.baseHeight)) fail(`layer ${layer.id} baseHeight sample ${i} is invalid or below baseHeight`); });
  }
  let lowest = Infinity; for (let z = 0; z < spec.depth; z++) for (let x = 0; x < spec.width; x++) if (layer.tiles[z * spec.width + x]) {
    for (const offset of [z * (spec.width + 1) + x, z * (spec.width + 1) + x + 1, (z + 1) * (spec.width + 1) + x, (z + 1) * (spec.width + 1) + x + 1]) {
      if (layer.heights[offset] === null) fail(`layer ${layer.id} uses null height at corner ${offset}`);
      if (layer.baseHeights && !finite(layer.baseHeights[offset])) fail(`layer ${layer.id} uses non-finite baseHeight at corner ${offset}`);
      if (layer.baseHeights && (layer.baseHeights[offset] as number) >= (layer.heights[offset] as number)) fail(`layer ${layer.id} baseHeight sample ${offset} must be below its used height`);
      lowest = Math.min(lowest, layer.heights[offset] as number);
    }
  }
  if (layer.baseHeight > lowest) fail(`layer ${layer.id} baseHeight must not exceed used heights`);
  if (layer.bottomCap) {
    if (layer.profile !== undefined && (!layer.profile.section || (layer.profile.selectiveSection?.baseInset ?? 0) !== 0)) fail(`layer ${layer.id} bottomCap requires an unprofiled layer or a stable-footprint authored section`);
    if (layer.baseHeight >= lowest) fail(`layer ${layer.id} bottomCap requires baseHeight below every used height`);
  }
  if (layer.profile !== undefined) {
    const profile = layer.profile;
    if (!profile || profile.kind !== "rock") fail(`layer ${layer.id} profile kind must be rock`);
    if (profile.contour !== undefined && (!finite(profile.contour) || profile.contour < 0 || profile.contour > 1)) fail(`layer ${layer.id} profile contour must be 0..1`);
    if ((profile.edgeScale === undefined) !== (profile.edgeStrength === undefined)) fail(`layer ${layer.id} profile edgeScale and edgeStrength must be supplied together`);
    if (profile.edgeScale !== undefined && (!finite(profile.edgeScale) || profile.edgeScale <= 0 || profile.edgeScale > 100)) fail(`layer ${layer.id} profile edgeScale must be >0..100 world units`);
    if (profile.edgeStrength !== undefined && (!finite(profile.edgeStrength) || profile.edgeStrength < 0 || profile.edgeStrength > 1)) fail(`layer ${layer.id} profile edgeStrength must be 0..1`);
    if (profile.section !== undefined) {
      if (!Array.isArray(profile.section) || profile.section.length < 3 || profile.section.length > 12) fail(`layer ${layer.id} profile section must contain 3..12 knots`);
      for (let index = 0; index < profile.section.length; index++) {
        const knot = profile.section[index];
        if (!knot || !finite(knot.at) || knot.at < 0 || knot.at > 1 || (index && knot.at <= profile.section[index - 1].at)) fail(`layer ${layer.id} profile section at values must be finite, strictly ascending, and 0..1`);
        if (!finite(knot.offset) || Math.abs(knot.offset) > 2) fail(`layer ${layer.id} profile section offsets must be finite world units in -2..2`);
      }
      const first = profile.section[0], last = profile.section[profile.section.length - 1];
      if (first.at !== 0 || first.offset !== 0 || last.at !== 1 || last.offset !== 0) fail(`layer ${layer.id} profile section must start at (0,0) and end at (1,0)`);
    }
    if (profile.selectiveSection !== undefined) {
      const selective = profile.selectiveSection;
      if (profile.section === undefined) fail(`layer ${layer.id} profile selectiveSection requires section`);
      if (!finite(selective.span) || selective.span <= 0 || selective.span > 100) fail(`layer ${layer.id} profile selectiveSection span must be >0..100 world units`);
      if (!finite(selective.coverage) || selective.coverage < 0 || selective.coverage > 1) fail(`layer ${layer.id} profile selectiveSection coverage must be 0..1`);
      if (selective.maxEvents !== undefined && (!Number.isInteger(selective.maxEvents) || selective.maxEvents < 1 || selective.maxEvents > 16)) fail(`layer ${layer.id} profile selectiveSection maxEvents must be an integer 1..16`);
      if (selective.baseInset !== undefined && (!finite(selective.baseInset) || selective.baseInset < 0 || selective.baseInset > 2)) fail(`layer ${layer.id} profile selectiveSection baseInset must be 0..2 world units`);
      if (selective.minRunLength !== undefined && (!finite(selective.minRunLength) || selective.minRunLength <= 0 || selective.minRunLength > 100)) fail(`layer ${layer.id} profile selectiveSection minRunLength must be >0..100 world units`);
    }
    if (profile.rim !== undefined) {
      const rim = profile.rim;
      if (!(profile.contour && profile.contour > 0)) fail(`layer ${layer.id} profile rim requires contour > 0`);
      if (!rim || !finite(rim.width) || rim.width <= 0 || rim.width > 2) fail(`layer ${layer.id} profile rim width must be >0..2 world units`);
      if (!finite(rim.drop) || rim.drop <= 0 || rim.drop > 2) fail(`layer ${layer.id} profile rim drop must be >0..2 world units`);
      if (rim.variation !== undefined && (!finite(rim.variation) || rim.variation < 0 || rim.variation > 1)) fail(`layer ${layer.id} profile rim variation must be 0..1`);
    }
    if (!finite(profile.roughness) || profile.roughness < 0 || profile.roughness > 1) fail(`layer ${layer.id} profile roughness must be 0..1`);
    if (!Number.isInteger(profile.strata) || profile.strata < 5 || profile.strata > 10) fail(`layer ${layer.id} profile strata must be an integer 5..10`);
    if (!finite(profile.bevel) || profile.bevel < 0 || profile.bevel > .45) fail(`layer ${layer.id} profile bevel must be 0..0.45`);
    if (profile.wallMaterial !== undefined && (!Number.isInteger(profile.wallMaterial) || profile.wallMaterial < 1 || profile.wallMaterial >= MATERIALS.length)) fail(`layer ${layer.id} profile wallMaterial must be a non-empty material id`);
  }
}
function validateWater(spec: MapSpec, layer: WaterLayer): void { if (!finite(layer.level) || Math.abs(layer.level) > 10_000) fail(`layer ${layer.id} level is invalid`); validateTiles(spec, layer.tiles, layer.id); }
function validateObjects(spec: MapSpec, layer: ObjectsLayer): void {
  if (!Array.isArray(layer.objects)) fail(`layer ${layer.id} objects must be an array`);
  const ids = new Set<string>(), kinds = new Set(["bridge", "stairs", "lantern", "crystal", "pillar", "crate", "stalactite"]);
  for (const object of layer.objects) {
    if (!object || !object.id || ids.has(object.id) || !kinds.has(object.kind)) fail(`layer ${layer.id} has invalid object id or kind`); ids.add(object.id);
    for (const key of ["x", "z", "y", "width", "depth", "height"] as const) if (!finite(object[key])) fail(`object ${object.id} ${key} must be finite`);
    if (object.rotation !== undefined && !finite(object.rotation)) fail(`object ${object.id} rotation must be finite`);
    if (object.width <= 0 || object.depth <= 0 || object.height <= 0 || object.width > 100 || object.depth > 100 || object.height > 100) fail(`object ${object.id} dimensions must be 0..100`);
    if (object.x < 0 || object.z < 0 || object.x > spec.width * spec.tileSize || object.z > spec.depth * spec.tileSize) fail(`object ${object.id} anchor is outside map`);
  }
}

interface Builder { mesh: CompiledMesh; lookup: Map<string, number>; }
const key = (x: number, y: number, z: number, u: number, v: number, seam: string) => `${x.toFixed(5)}:${y.toFixed(5)}:${z.toFixed(5)}:${u.toFixed(5)}:${v.toFixed(5)}:${seam}`;
const UV_DENSITY = 1.25;
const surfaceUV = (x: number, z: number): [number, number] => [x / UV_DENSITY, z / UV_DENSITY];
const cliffUV = (distance: number, y: number): [number, number] => [distance / UV_DENSITY, y / UV_DENSITY];
const hash = (seed: number, x: number, z: number) => { let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
function builder(id: string, layerId: string, material: MaterialId | "water"): Builder { return { mesh: { id, layerId, material, positions: [], normals: [], uvs: [], colors: [], indices: [] }, lookup: new Map() }; }
function vertex(out: Builder, x: number, y: number, z: number, seed: number, uv: [number, number], seam = "top"): number {
  const saved = out.lookup.get(key(x, y, z, uv[0], uv[1], seam)); if (saved !== undefined) return saved;
  const index = out.mesh.positions.length / 3, shade = .88 + hash(seed, Math.round(x * 17), Math.round(z * 17)) * .12;
  out.lookup.set(key(x, y, z, uv[0], uv[1], seam), index); out.mesh.positions.push(x, y, z); out.mesh.normals.push(0, 0, 0); out.mesh.uvs.push(...uv); out.mesh.colors.push(shade, shade, shade, 1); return index;
}
function face(out: Builder, a: number, b: number, c: number): void { out.mesh.indices.push(a, b, c); }
function finish(out: Builder): CompiledMesh { const { positions, normals, indices } = out.mesh; for (let i = 0; i < indices.length; i += 3) { const ia = indices[i] * 3, ib = indices[i + 1] * 3, ic = indices[i + 2] * 3; const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2], bx = positions[ib], by = positions[ib + 1], bz = positions[ib + 2], cx = positions[ic], cy = positions[ic + 1], cz = positions[ic + 2]; const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az, nx = -(uy * vz - uz * vy), ny = -(uz * vx - ux * vz), nz = -(ux * vy - uy * vx); for (const p of [ia, ib, ic]) { normals[p] += nx; normals[p + 1] += ny; normals[p + 2] += nz; } } for (let i = 0; i < normals.length; i += 3) { const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1; normals[i] /= length; normals[i + 1] /= length; normals[i + 2] /= length; } return out.mesh; }

type RockPoint = { x: number; y: number; z: number };
type RockSegment = { a: RockPoint; b: RockPoint };

const smoothNoise = (seed: number, x: number, z: number) => {
  const ix = Math.floor(x), iz = Math.floor(z), tx = x - ix, tz = z - iz, fade = (v: number) => v * v * (3 - 2 * v);
  const a = hash(seed, ix, iz), b = hash(seed, ix + 1, iz), c = hash(seed, ix, iz + 1), d = hash(seed, ix + 1, iz + 1), u = fade(tx), v = fade(tz);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
};

function sectionOffset(spec: MapSpec, layer: TerrainLayer, source: RockPoint, nx: number, nz: number, authored: number): number {
  if (!authored) return 0;
  const sign = Math.sign(authored), step = spec.tileSize / 8, limit = Math.abs(authored) / .25 + step * 2, expectsSolid = sign < 0; let entered = false;
  for (let distance = step / 2; distance <= limit; distance += step) {
    const solid = sampleContourOccupancy(layer, spec.width, spec.depth, source.x + nx * sign * distance, source.z + nz * sign * distance, spec.tileSize) >= .5;
    if (solid === expectsSolid) entered = true;
    else if (entered) return sign * Math.min(Math.abs(authored), Math.max(0, (distance - step) * .25));
  }
  return entered ? authored : 0;
}

function sectionRings(spec: MapSpec, layer: TerrainLayer, contours: RockSegment[], levels: Array<{ at: number; offset: number }>, normals: Map<string, { x: number; z: number }>, keyOf: (point: RockPoint) => string, weights?: Map<string, number>, baseInset = 0, originalHeight?: (point: RockPoint) => number, lowerHeight?: (x: number, z: number) => number): Map<string, RockPoint> {
  const offsets = new Map<string, { nx: number; nz: number; value: number }>(), factors = new Map<string, number>();
  for (const segment of contours) for (const point of [segment.a, segment.b]) {
    const direction = normals.get(keyOf(point)) ?? { x: 0, z: 0 }, length = Math.hypot(direction.x, direction.z) || 1, nx = direction.x / length, nz = direction.z / length;
    for (let level = 0; level < levels.length; level++) { const key = `${keyOf(point)}:${level}`; if (!offsets.has(key)) {
      const weight = weights ? (weights.get(keyOf(point)) ?? weights.get(`${point.x.toFixed(6)}:${point.z.toFixed(6)}`) ?? 0) : 1, plain = -baseInset * levels[level].at;
      const requested = plain * (1 - weight) + levels[level].offset * weight;
      offsets.set(key, { nx, nz, value: sectionOffset(spec, layer, point, nx, nz, requested) }); factors.set(key, 1);
    } }
  }
  for (let pass = 0; pass < 16; pass++) {
    const unsafe = new Set<string>();
    for (const segment of contours) {
      const dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z, lengthSquared = dx * dx + dz * dz;
      const protectedEnd = baseInset > 0 ? levels.length : levels.length - 1;
      for (let level = 1; level < protectedEnd; level++) {
        const ak = `${keyOf(segment.a)}:${level}`, bk = `${keyOf(segment.b)}:${level}`, a = offsets.get(ak)!, b = offsets.get(bk)!;
        const ao = a.value * (factors.get(ak) ?? 1), bo = b.value * (factors.get(bk) ?? 1), qdx = segment.b.x + b.nx * bo - segment.a.x - a.nx * ao, qdz = segment.b.z + b.nz * bo - segment.a.z - a.nz * ao;
        if (qdx * dx + qdz * dz <= lengthSquared * .15) {
          unsafe.add(ak); unsafe.add(bk);
        }
      }
    }
    if (!unsafe.size) break; for (const key of unsafe) factors.set(key, (factors.get(key) ?? 1) * .5);
  }
  const result = new Map<string, RockPoint>();
  for (const segment of contours) for (const point of [segment.a, segment.b]) for (let level = 0; level < levels.length; level++) {
    const key = `${keyOf(point)}:${level}`, data = offsets.get(key)!, offset = data.value * (factors.get(key) ?? 1), fraction = levels[level].at;
    const top = originalHeight?.(point) ?? point.y;
    const x = point.x + data.nx * offset, z = point.z + data.nz * offset, lower = lowerHeight?.(x, z) ?? layer.baseHeight;
    result.set(key, { x, y: top + (lower - top) * fraction, z });
  }
  return result;
}

/** Chains the clockwise, exterior-facing mask edges into closed contours (including holes). */
function stitchRockContours(segments: RockSegment[]): RockSegment[] {
  const pointKey = (p: RockPoint) => `${p.x.toFixed(6)}:${p.z.toFixed(6)}`;
  const remaining = segments.map(segment => ({ ...segment })), ordered: RockSegment[] = [];
  while (remaining.length) {
    let current = remaining.pop()!, start = pointKey(current.a), end = pointKey(current.b); ordered.push(current);
    while (end !== start) {
      const index = remaining.findIndex(segment => pointKey(segment.a) === end);
      if (index < 0) break; // Defensive: validation and grid adjacency should always close the contour.
      const next = remaining.splice(index, 1)[0];
      ordered.push(next); end = pointKey(next.b);
    }
  }
  return ordered;
}

/**
 * Turns a tile mask into a lightly cut top outline and a single deterministic
 * stratified cliff skin.  Wall vertices are keyed from their source boundary
 * point, so two edge segments that meet always use the same displaced point.
 */
function compileRockTerrain(spec: MapSpec, layer: TerrainLayer, groups: Map<number, Builder>, cliffEdges: CliffEdge[]): number {
  const w = spec.width, d = spec.depth, t = spec.tileSize, profile = layer.profile!;
  const lowerHeight = createLowerSampler(layer, w, d, t);
  const h = (x: number, z: number) => layer.heights[z * (w + 1) + x] as number;
  const get = (material: number) => groups.get(material) ?? (groups.set(material, builder(`${layer.id}-${material}`, layer.id, material as MaterialId)), groups.get(material)!);
  const used: Array<[number, number]> = [];
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) if (layer.tiles[z * w + x]) used.push([x, z]);
  const centerX = used.reduce((sum, [x]) => sum + (x + .5) * t, 0) / used.length;
  const centerZ = used.reduce((sum, [, z]) => sum + (z + .5) * t, 0) / used.length;
  const walls: RockSegment[] = [];
  const point = (x: number, z: number, cellX: number, cellZ: number): RockPoint => {
    const u = (x / t) - cellX, v = (z / t) - cellZ;
    const y = h(cellX, cellZ) * (1 - u) * (1 - v) + h(cellX + 1, cellZ) * u * (1 - v) + h(cellX + 1, cellZ + 1) * u * v + h(cellX, cellZ + 1) * (1 - u) * v;
    return { x, y, z };
  };
  const addWall = (a: RockPoint, b: RockPoint) => { if (a.x !== b.x || a.z !== b.z) { walls.push({ a, b }); const edge: CliffEdge = { layerId: layer.id, a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], baseHeight: layer.baseHeight }; if (layer.baseHeights) { edge.baseA = lowerHeight(a.x, a.z); edge.baseB = lowerHeight(b.x, b.z); } cliffEdges.push(edge); } };
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const material = layer.tiles[z * w + x]; if (!material) continue;
    const north = !(z && layer.tiles[(z - 1) * w + x]), east = !(x + 1 < w && layer.tiles[z * w + x + 1]), south = !(z + 1 < d && layer.tiles[(z + 1) * w + x]), west = !(x && layer.tiles[z * w + x - 1]);
    const nw = north && west, ne = north && east, se = south && east, sw = south && west, b = profile.bevel * t;
    const x0 = x * t, x1 = x0 + t, z0 = z * t, z1 = z0 + t;
    const n0 = point(x0 + (nw ? b : 0), z0, x, z), n1 = point(x1 - (ne ? b : 0), z0, x, z);
    const e0 = point(x1, z0 + (ne ? b : 0), x, z), e1 = point(x1, z1 - (se ? b : 0), x, z);
    const s0 = point(x1 - (se ? b : 0), z1, x, z), s1 = point(x0 + (sw ? b : 0), z1, x, z);
    const w0 = point(x0, z1 - (sw ? b : 0), x, z), w1 = point(x0, z0 + (nw ? b : 0), x, z);
    const outline = [n0, n1, e0, e1, s0, s1, w0, w1].filter((p, i, points) => !i || p.x !== points[i - 1].x || p.z !== points[i - 1].z);
    if (outline.length > 1 && outline[0].x === outline[outline.length - 1].x && outline[0].z === outline[outline.length - 1].z) outline.pop();
    const out = get(material), cx = x0 + t / 2, cz = z0 + t / 2, cy = point(cx, cz, x, z).y, pivot = vertex(out, cx, cy, cz, spec.seed, surfaceUV(cx, cz), `rock-top-${x}-${z}`);
    // This shared seam identity welds same-material cells into one continuous floor.
    // A material boundary gets coincident geometry in each material mesh, never a gap.
    const ids = outline.map(p => vertex(out, p.x, p.y, p.z, spec.seed, surfaceUV(p.x, p.z), `rock-top-${material}`));
    for (let i = 0; i < ids.length; i++) face(out, pivot, ids[i], ids[(i + 1) % ids.length]);
    if (layer.bottomCap) {
      const seam = `rock-bottom-${material}`, bottomPivot = vertex(out, cx, lowerHeight(cx, cz), cz, spec.seed, surfaceUV(cx, cz), seam);
      const bottom = outline.map(p => vertex(out, p.x, lowerHeight(p.x, p.z), p.z, spec.seed, surfaceUV(p.x, p.z), seam));
      for (let i = 0; i < bottom.length; i++) face(out, bottomPivot, bottom[(i + 1) % bottom.length], bottom[i]);
    }
    if (north) addWall(n0, n1); if (east) addWall(e0, e1); if (south) addWall(s0, s1); if (west) addWall(w0, w1);
    if (ne) addWall(n1, e0); if (se) addWall(e1, s0); if (sw) addWall(s1, w0); if (nw) addWall(w1, n0);
  }
  const rawContours = stitchRockContours(walls), selected = profile.section && profile.selectiveSection ? planSelectiveBoundarySections(rawContours, t, profile.selectiveSection) : undefined;
  const contours = selected?.contours ?? rawContours, normalKey = (p: RockPoint) => `${p.x.toFixed(6)}:${p.z.toFixed(6)}`;
  // Average the explicitly exterior-facing contour-edge normals at each shared
  // endpoint. This survives concave bays and holes where a map centroid is wrong.
  const boundaryNormals = new Map<string, { x: number; z: number }>();
  for (const segment of contours) {
    const dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z, length = Math.hypot(dx, dz) || 1;
    const nx = dz / length, nz = -dx / length;
    for (const endpoint of [segment.a, segment.b]) { const key = normalKey(endpoint), prior = boundaryNormals.get(key) ?? { x: 0, z: 0 }; prior.x += nx; prior.z += nz; boundaryNormals.set(key, prior); }
  }
  const levels = profile.section ?? Array.from({ length: profile.strata }, (_, index) => ({ at: index / (profile.strata - 1), offset: 0 }));
  const authoredRings = profile.section ? sectionRings(spec, layer, contours, levels, boundaryNormals, normalKey, selected?.weights, profile.selectiveSection?.baseInset ?? 0, undefined, lowerHeight) : undefined;
  const wallMaterial = profile.wallMaterial ?? 1, wall = get(wallMaterial), ring = (source: RockPoint, index: number): RockPoint => {
    if (!index) return source;
    const fraction = levels[index].at, direction = boundaryNormals.get(normalKey(source)) ?? { x: 0, z: 0 }, length = Math.hypot(direction.x, direction.z) || 1, nx = direction.x / length, nz = direction.z / length;
    if (authoredRings) return authoredRings.get(`${normalKey(source)}:${index}`)!;
    const noise = hash(spec.seed + index * 101, Math.round(source.x * 31), Math.round(source.z * 31)) * 2 - 1;
    // Broad ledges plus a small point-stable chip read as planes, not scattered props.
    const ledge = Math.sin(index * 2.31 + hash(spec.seed, Math.round(source.x), Math.round(source.z)) * 2) * .10;
    // Wall relief scales with world cliff height, not tile size: denser masks keep
    // the same geological mass rather than turning into fine noisy corrugation.
    const lower = lowerHeight(source.x, source.z), relief = Math.min(.7, Math.max(.04, (source.y - lower) * .12));
    const offset = relief * profile.roughness * (.45 * fraction + ledge + noise * .055);
    const x = source.x + nx * offset, z = source.z + nz * offset;
    return { x, y: source.y + (lowerHeight(x, z) - source.y) * fraction, z };
  };
  const wallVertex = (p: RockPoint, index: number, band: number) => { const q = ring(p, index), seam = profile.section ? `rock-section-${band}` : `rock-wall-${index}`; return vertex(wall, q.x, q.y, q.z, spec.seed, cliffUV(Math.hypot(p.x - centerX, p.z - centerZ), q.y), seam); };
  for (const segment of contours) for (let level = 0; level < levels.length - 1; level++) {
    const a = wallVertex(segment.a, level, level), b = wallVertex(segment.b, level, level), lowA = wallVertex(segment.a, level + 1, level), lowB = wallVertex(segment.b, level + 1, level);
    // Clockwise contour direction plus this order yields Babylon's LH outward normal.
    face(wall, a, lowA, lowB); face(wall, a, lowB, b);
  }
  return walls.length;
}

/** Connected-region variant: clipped top fragments share one scalar field and
 * the wall is generated only from the exact residual rim after edge pairing. */
function compileContouredRockTerrain(spec: MapSpec, layer: TerrainLayer, groups: Map<number, Builder>, cliffEdges: CliffEdge[]): number {
  const profile = layer.profile!, surface = buildContourSurface(layer, spec.width, spec.depth, spec.tileSize), lowerHeight = createLowerSampler(layer, spec.width, spec.depth, spec.tileSize);
  const get = (material: number) => groups.get(material) ?? (groups.set(material, builder(`${layer.id}-${material}`, layer.id, material as MaterialId)), groups.get(material)!);
  const rawContours = stitchRockContours(surface.boundary as RockSegment[]), selected = profile.section && profile.selectiveSection ? planSelectiveBoundarySections(rawContours, spec.tileSize, profile.selectiveSection) : undefined;
  let contours = selected?.contours ?? rawContours;
  const levels = profile.section ?? Array.from({ length: profile.strata }, (_, index) => ({ at: index / (profile.strata - 1), offset: 0 }));
  let originalHeight: ((point: RockPoint) => number) | undefined;
  if (profile.rim) {
    const legacyContours = contours.map(segment => ({ a: { ...segment.a }, b: { ...segment.b } }));
    const rounded = roundContourRim(surface, profile.rim, spec.seed, layer.baseHeights ? point => lowerHeight(point.x, point.z) : layer.baseHeight, levels[1].at);
    originalHeight = rounded.originalHeight;
    contours = legacyContours.map(segment => ({
      a: { ...segment.a, y: rounded.boundaryHeight(segment.a) },
      b: { ...segment.b, y: rounded.boundaryHeight(segment.b) },
    }));
  }
  for (const polygon of surface.polygons) {
    const out = get(polygon.material), ids = polygon.points.map(point => vertex(out, point.x, point.y, point.z, spec.seed, surfaceUV(point.x, point.z), `contour-top-${polygon.material}`));
    for (let index = 1; index + 1 < ids.length; index++) face(out, ids[0], ids[index], ids[index + 1]);
    if (layer.bottomCap) {
      const bottom = polygon.points.map(point => vertex(out, point.x, lowerHeight(point.x, point.z), point.z, spec.seed, surfaceUV(point.x, point.z), `contour-bottom-${polygon.material}`));
      for (let index = 1; index + 1 < bottom.length; index++) face(out, bottom[0], bottom[index + 1], bottom[index]);
    }
  }
  const pointKey = (point: ContourPoint) => `${point.x.toFixed(7)}:${point.z.toFixed(7)}`;
  const boundaryNormals = new Map<string, { x: number; z: number }>();
  for (const segment of contours) {
    const edge: CliffEdge = { layerId: layer.id, a: [segment.a.x, segment.a.y, segment.a.z], b: [segment.b.x, segment.b.y, segment.b.z], baseHeight: layer.baseHeight };
    if (layer.baseHeights) { edge.baseA = lowerHeight(segment.a.x, segment.a.z); edge.baseB = lowerHeight(segment.b.x, segment.b.z); }
    cliffEdges.push(edge);
    const dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z, length = Math.hypot(dx, dz) || 1, nx = dz / length, nz = -dx / length;
    for (const endpoint of [segment.a, segment.b]) { const key = pointKey(endpoint), prior = boundaryNormals.get(key) ?? { x: 0, z: 0 }; prior.x += nx; prior.z += nz; boundaryNormals.set(key, prior); }
  }
  const authoredRings = profile.section ? sectionRings(spec, layer, contours, levels, boundaryNormals, pointKey, selected?.weights, profile.selectiveSection?.baseInset ?? 0, originalHeight, lowerHeight) : undefined;
  const wall = get(profile.wallMaterial ?? 1), ringPoint = (source: RockPoint, index: number): RockPoint => {
    if (!index) return source;
    const fraction = levels[index].at, direction = boundaryNormals.get(pointKey(source)) ?? { x: 0, z: 0 }, length = Math.hypot(direction.x, direction.z) || 1, nx = direction.x / length, nz = direction.z / length, top = originalHeight?.(source) ?? source.y;
    if (authoredRings) return authoredRings.get(`${pointKey(source)}:${index}`)!;
    // A continuous, multi-tile field displaces whole cliff planes together. It
    // deliberately avoids point hashes that repeat as full-height cell stripes.
    const noise = smoothNoise(spec.seed + index * 101, source.x / spec.tileSize / 2.5, source.z / spec.tileSize / 2.5) * 2 - 1;
    const lower = lowerHeight(source.x, source.z), relief = Math.min(.7, Math.max(.04, (top - lower) * .12));
    const ledge = Math.sin(index * 2.31 + noise * 1.2) * .10;
    const offset = relief * profile.roughness * (.45 * fraction + ledge + noise * .08);
    const x = source.x + nx * offset, z = source.z + nz * offset;
    return { x, y: top + (lowerHeight(x, z) - top) * fraction, z };
  };
  const wallVertex = (point: RockPoint, level: number, band: number) => { const displaced = ringPoint(point, level), seam = profile.section ? `contour-section-${band}` : `contour-wall-${level}`; return vertex(wall, displaced.x, displaced.y, displaced.z, spec.seed, cliffUV(point.x + point.z, displaced.y), seam); };
  for (const segment of contours) for (let level = 0; level < levels.length - 1; level++) {
    const a = wallVertex(segment.a, level, level), b = wallVertex(segment.b, level, level), lowA = wallVertex(segment.a, level + 1, level), lowB = wallVertex(segment.b, level + 1, level);
    face(wall, a, lowA, lowB); face(wall, a, lowB, b);
  }
  return surface.boundary.length;
}

/** Pure, Node-compatible compiler: produces no engine objects and makes every cliff edge explicit. */
export function compileMap(spec: MapSpec): CompileResult {
  validateMap(spec); const meshes: Record<string, CompiledMesh> = {}, objects: TerrainObject[] = [], warnings: string[] = [], cliffEdges: CliffEdge[] = []; const bounds: Bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; let terrainCells = 0, cliffs = 0, waterCells = 0;
  const include = (mesh: CompiledMesh) => { if (!mesh.indices.length) return; meshes[mesh.id] = mesh; for (let i = 0; i < mesh.positions.length; i += 3) for (let axis = 0; axis < 3; axis++) { bounds.min[axis] = Math.min(bounds.min[axis], mesh.positions[i + axis]); bounds.max[axis] = Math.max(bounds.max[axis], mesh.positions[i + axis]); } };
  for (const layer of spec.layers) { if (layer.visible === false) continue; if (layer.type === "cave-volume") { for (const mesh of compileCaveVolume(layer, spec.seed)) include(mesh); continue; } if (layer.type === "terrain") { const groups = new Map<number, Builder>(), w = spec.width, t = spec.tileSize, h = (x: number, z: number) => layer.heights[z * (w + 1) + x] as number, lowerHeight = createLowerSampler(layer, w, spec.depth, t); const get = (material: number) => groups.get(material) ?? (groups.set(material, builder(`${layer.id}-${material}`, layer.id, material as MaterialId)), groups.get(material)!);
    if (layer.profile) { terrainCells += layer.tiles.filter(Boolean).length; cliffs += layer.profile.contour ? compileContouredRockTerrain(spec, layer, groups, cliffEdges) : compileRockTerrain(spec, layer, groups, cliffEdges); groups.forEach((out) => include(finish(out))); continue; }
    for (let z = 0; z < spec.depth; z++) for (let x = 0; x < w; x++) { const material = layer.tiles[z * w + x]; if (!material) continue; terrainCells++; const out = get(material), x0 = x * t, x1 = (x + 1) * t, z0 = z * t, z1 = (z + 1) * t; const a = vertex(out, x0, h(x, z), z0, spec.seed, surfaceUV(x0, z0)), b = vertex(out, x1, h(x + 1, z), z0, spec.seed, surfaceUV(x1, z0)), c = vertex(out, x1, h(x + 1, z + 1), z1, spec.seed, surfaceUV(x1, z1)), d = vertex(out, x0, h(x, z + 1), z1, spec.seed, surfaceUV(x0, z1)); face(out, a, b, c); face(out, a, c, d);
      if (layer.bottomCap) {
        // Keep underside normals distinct from the coincident top and wall seams.
        const seam = `bottom-${material}`, ba = vertex(out, x0, lowerHeight(x0, z0), z0, spec.seed, surfaceUV(x0, z0), seam), bb = vertex(out, x1, lowerHeight(x1, z0), z0, spec.seed, surfaceUV(x1, z0), seam), bc = vertex(out, x1, lowerHeight(x1, z1), z1, spec.seed, surfaceUV(x1, z1), seam), bd = vertex(out, x0, lowerHeight(x0, z1), z1, spec.seed, surfaceUV(x0, z1), seam);
        // Reverse the LH top winding so the cap faces down.
        face(out, ba, bd, bc); face(out, ba, bc, bb);
      }
      const edge = (neighbor: number, p: number, q: number, distance: number, seam: string) => { if (neighbor) return; cliffs++; const pp = out.mesh.positions, px = pp[p * 3], py = pp[p * 3 + 1], pz = pp[p * 3 + 2], qx = pp[q * 3], qy = pp[q * 3 + 1], qz = pp[q * 3 + 2], lowPy = lowerHeight(px, pz), lowQy = lowerHeight(qx, qz), length = Math.hypot(qx - px, qz - pz), topP = vertex(out, px, py, pz, spec.seed, cliffUV(distance, py), seam), topQ = vertex(out, qx, qy, qz, spec.seed, cliffUV(distance + length, qy), seam), lowP = vertex(out, px, lowPy, pz, spec.seed, cliffUV(distance, lowPy), seam), lowQ = vertex(out, qx, lowQy, qz, spec.seed, cliffUV(distance + length, lowQy), seam), cliff: CliffEdge = { layerId: layer.id, a: [px, py, pz], b: [qx, qy, qz], baseHeight: layer.baseHeight }; if (layer.baseHeights) { cliff.baseA = lowPy; cliff.baseB = lowQy; } cliffEdges.push(cliff); face(out, topP, topQ, lowQ); face(out, topP, lowQ, lowP); };
      edge(z ? layer.tiles[(z - 1) * w + x] : 0, b, a, x0, `north-${x}-${z}`); edge(x + 1 < w ? layer.tiles[z * w + x + 1] : 0, c, b, z0, `east-${x}-${z}`); edge(z + 1 < spec.depth ? layer.tiles[(z + 1) * w + x] : 0, d, c, x0, `south-${x}-${z}`); edge(x ? layer.tiles[z * w + x - 1] : 0, a, d, z0, `west-${x}-${z}`);
    } groups.forEach((out) => include(finish(out)));
  } else if (layer.type === "water") { const out = builder(`${layer.id}-water`, layer.id, "water"), t = spec.tileSize; for (let z = 0; z < spec.depth; z++) for (let x = 0; x < spec.width; x++) if (layer.tiles[z * spec.width + x]) { waterCells++; const x0 = x * t, x1 = (x + 1) * t, z0 = z * t, z1 = (z + 1) * t, a = vertex(out, x0, layer.level, z0, spec.seed, surfaceUV(x0, z0)), b = vertex(out, x1, layer.level, z0, spec.seed, surfaceUV(x1, z0)), c = vertex(out, x1, layer.level, z1, spec.seed, surfaceUV(x1, z1)), d = vertex(out, x0, layer.level, z1, spec.seed, surfaceUV(x0, z1)); face(out, a, b, c); face(out, a, c, d); } include(finish(out));
  } else objects.push(...layer.objects); }
  for (const object of objects) {
    const angle=object.rotation??0, halfX=(Math.abs(Math.cos(angle))*object.width+Math.abs(Math.sin(angle))*object.depth)/2, halfZ=(Math.abs(Math.sin(angle))*object.width+Math.abs(Math.cos(angle))*object.depth)/2;
    bounds.min[0] = Math.min(bounds.min[0], object.x - halfX); bounds.max[0] = Math.max(bounds.max[0], object.x + halfX);
    bounds.min[1] = Math.min(bounds.min[1], object.kind === "stalactite" ? object.y-object.height : object.y); bounds.max[1] = Math.max(bounds.max[1], object.kind === "stalactite" ? object.y : object.y + object.height);
    bounds.min[2] = Math.min(bounds.min[2], object.z - halfZ); bounds.max[2] = Math.max(bounds.max[2], object.z + halfZ);
  }
  if (!Number.isFinite(bounds.min[0])) { bounds.min = [0, 0, 0]; bounds.max = [0, 0, 0]; warnings.push("No visible terrain, water, or objects."); }
  const values = Object.values(meshes), vertices = values.reduce((sum, mesh) => sum + mesh.positions.length / 3, 0), triangles = values.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0); return { meshes, objects, cliffs: cliffEdges, bounds, stats: { vertices, triangles, terrainCells, exposedCliffs: cliffs, waterCells, objects: objects.length }, warnings };
}
