import { MATERIALS, type Bounds, type CliffEdge, type CompileResult, type CompiledMesh, type MapSpec, type MaterialId, type ObjectsLayer, type TerrainLayer, type TerrainObject, type WaterLayer } from "./contracts.ts";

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
  const ids = new Set<string>(); let objectCount = 0;
  for (const layer of spec.layers) {
    if (!layer || typeof layer.id !== "string" || !layer.id || ids.has(layer.id)) fail("layer ids must be unique non-empty strings"); ids.add(layer.id);
    if (layer.visible !== undefined && typeof layer.visible !== "boolean") fail(`layer ${layer.id} visible must be boolean`);
    if (layer.type === "terrain") validateTerrain(spec, layer);
    else if (layer.type === "water") validateWater(spec, layer);
    else if (layer.type === "objects") { objectCount += layer.objects?.length ?? 0; validateObjects(spec, layer); }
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
  validateTiles(spec, layer.tiles, layer.id);
  if (!Array.isArray(layer.heights) || layer.heights.length !== (spec.width + 1) * (spec.depth + 1)) fail(`layer ${layer.id} heights has wrong length`);
  layer.heights.forEach((height, i) => { if (height !== null && (!finite(height) || Math.abs(height) > 10_000)) fail(`layer ${layer.id} height ${i} is invalid`); });
  let lowest = Infinity; for (let z = 0; z < spec.depth; z++) for (let x = 0; x < spec.width; x++) if (layer.tiles[z * spec.width + x]) {
    for (const offset of [z * (spec.width + 1) + x, z * (spec.width + 1) + x + 1, (z + 1) * (spec.width + 1) + x, (z + 1) * (spec.width + 1) + x + 1]) if (layer.heights[offset] === null) fail(`layer ${layer.id} uses null height at corner ${offset}`);
    for (const offset of [z * (spec.width + 1) + x, z * (spec.width + 1) + x + 1, (z + 1) * (spec.width + 1) + x, (z + 1) * (spec.width + 1) + x + 1]) lowest = Math.min(lowest, layer.heights[offset] as number);
  }
  if (layer.baseHeight > lowest) fail(`layer ${layer.id} baseHeight must not exceed used heights`);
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

/** Pure, Node-compatible compiler: produces no engine objects and makes every cliff edge explicit. */
export function compileMap(spec: MapSpec): CompileResult {
  validateMap(spec); const meshes: Record<string, CompiledMesh> = {}, objects: TerrainObject[] = [], warnings: string[] = [], cliffEdges: CliffEdge[] = []; const bounds: Bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; let terrainCells = 0, cliffs = 0, waterCells = 0;
  const include = (mesh: CompiledMesh) => { if (!mesh.indices.length) return; meshes[mesh.id] = mesh; for (let i = 0; i < mesh.positions.length; i += 3) for (let axis = 0; axis < 3; axis++) { bounds.min[axis] = Math.min(bounds.min[axis], mesh.positions[i + axis]); bounds.max[axis] = Math.max(bounds.max[axis], mesh.positions[i + axis]); } };
  for (const layer of spec.layers) { if (layer.visible === false) continue; if (layer.type === "terrain") { const groups = new Map<number, Builder>(), w = spec.width, t = spec.tileSize, h = (x: number, z: number) => layer.heights[z * (w + 1) + x] as number; const get = (material: number) => groups.get(material) ?? (groups.set(material, builder(`${layer.id}-${material}`, layer.id, material as MaterialId)), groups.get(material)!);
    for (let z = 0; z < spec.depth; z++) for (let x = 0; x < w; x++) { const material = layer.tiles[z * w + x]; if (!material) continue; terrainCells++; const out = get(material), x0 = x * t, x1 = (x + 1) * t, z0 = z * t, z1 = (z + 1) * t; const a = vertex(out, x0, h(x, z), z0, spec.seed, surfaceUV(x0, z0)), b = vertex(out, x1, h(x + 1, z), z0, spec.seed, surfaceUV(x1, z0)), c = vertex(out, x1, h(x + 1, z + 1), z1, spec.seed, surfaceUV(x1, z1)), d = vertex(out, x0, h(x, z + 1), z1, spec.seed, surfaceUV(x0, z1)); face(out, a, b, c); face(out, a, c, d);
      const edge = (neighbor: number, p: number, q: number, distance: number, seam: string) => { if (neighbor) return; cliffs++; const pp = out.mesh.positions, px = pp[p * 3], py = pp[p * 3 + 1], pz = pp[p * 3 + 2], qx = pp[q * 3], qy = pp[q * 3 + 1], qz = pp[q * 3 + 2], length = Math.hypot(qx - px, qz - pz), topP = vertex(out, px, py, pz, spec.seed, cliffUV(distance, py), seam), topQ = vertex(out, qx, qy, qz, spec.seed, cliffUV(distance + length, qy), seam), lowP = vertex(out, px, layer.baseHeight, pz, spec.seed, cliffUV(distance, layer.baseHeight), seam), lowQ = vertex(out, qx, layer.baseHeight, qz, spec.seed, cliffUV(distance + length, layer.baseHeight), seam); cliffEdges.push({ layerId: layer.id, a: [px, py, pz], b: [qx, qy, qz], baseHeight: layer.baseHeight }); face(out, topP, topQ, lowQ); face(out, topP, lowQ, lowP); };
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
