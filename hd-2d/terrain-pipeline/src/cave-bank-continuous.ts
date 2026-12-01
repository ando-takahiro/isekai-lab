/**
 * A removable bank-shape experiment that operates on the cave compiler output.
 * It has no independent rocks or collision representation.  The visible shape
 * remains the original extraction, with a small continuous displacement around
 * the water boundary that is already authored in the MapSpec.
 */
import type { CompiledMesh, CompileResult, MapSpec } from "./contracts.ts";

type Route = { id: string; points: Array<[number, number, number]>; laneWidth?: number; surface: string };

export interface ContinuousBankDiagnostics {
  routeId: string | null;
  waterLayerId: string | null;
  changedMeshes: number;
  movedVertices: number;
  maxDisplacement: number;
  protectedLaneMovedVertices: number;
  sharedPositionPairs: number;
  sharedPositionMismatches: number;
  triangleCountChangedMeshes: number;
  footprint: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  notes: string[];
}

export interface ContinuousCaveBank {
  overrides: Record<string, CompiledMesh>;
  diagnostics: ContinuousBankDiagnostics;
}

// The open middle stretch of walk-main-bank.  z=16 is the dry-side edge of
// river-cut here.  The broad fade prevents a visible end cap at either side.
const FOOTPRINT = { minX: 20.35, maxX: 25.9, minZ: 13, maxZ: 18.2 };
const HEIGHT_MIN = -1.6;
const HEIGHT_MAX = 2.15;

function smooth01(value: number): number {
  const bounded = Math.max(0, Math.min(1, value));
  return bounded * bounded * (3 - 2 * bounded);
}

function routeFrom(spec: MapSpec): Route | undefined {
  for (const layer of spec.layers) if (layer.type === "cave-volume" && layer.visible !== false) {
    const route = layer.walkways?.find((candidate) => candidate.id === "walk-main-bank" && candidate.surface === "terrain");
    if (route) return route;
  }
  return undefined;
}

function squaredDistanceToRoute(x: number, z: number, route: Route): number {
  let closest = Number.POSITIVE_INFINITY;
  for (let index = 1; index < route.points.length; index += 1) {
    const a = route.points[index - 1], b = route.points[index];
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const length2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / length2));
    const px = a[0] + dx * t, pz = a[2] + dz * t;
    closest = Math.min(closest, (x - px) ** 2 + (z - pz) ** 2);
  }
  return closest;
}

function bankWater(spec: MapSpec): { id: string; level: number; edgeAt: (x: number) => number | undefined } | undefined {
  const layer = spec.layers.find((candidate) => candidate.type === "water" && candidate.visible !== false);
  if (!layer || layer.type !== "water") return undefined;
  // For each tiled column, find the dry-side edge of the local river.  Linear
  // interpolation keeps the result continuous across tile columns while the
  // actual side and distance still come from the authored water mask.
  const columnEdges = new Map<number, number>();
  for (let tileX = 0; tileX < spec.width; tileX += 1) {
    let edge: number | undefined;
    for (let tileZ = 0; tileZ < spec.depth; tileZ += 1) {
      const z = tileZ * spec.tileSize;
      if (z < 13 || z > 17 || layer.tiles[tileZ * spec.width + tileX] <= 0) continue;
      edge = z + spec.tileSize;
    }
    if (edge !== undefined) columnEdges.set(tileX, edge);
  }
  const columnEdge = (tileX: number): number | undefined => columnEdges.get(tileX);
  let hasAdjacentWater = false;
  for (let x = 20.5; x < 25.75; x += spec.tileSize) if (columnEdge(Math.floor(x / spec.tileSize)) !== undefined) hasAdjacentWater = true;
  if (!hasAdjacentWater) return undefined;
  return { id: layer.id, level: layer.level, edgeAt(x: number): number | undefined {
    const coordinate = x / spec.tileSize, left = Math.floor(coordinate), fraction = coordinate - left;
    const a = columnEdge(left), b = columnEdge(left + 1);
    if (a === undefined) return b;
    if (b === undefined) return a;
    return a + (b - a) * fraction;
  } };
}

function displacement(x: number, y: number, z: number, route: Route, water: NonNullable<ReturnType<typeof bankWater>>): readonly [number, number, number] {
  if (x < FOOTPRINT.minX || x > FOOTPRINT.maxX || z < FOOTPRINT.minZ || z > FOOTPRINT.maxZ || y < HEIGHT_MIN || y > HEIGHT_MAX) return [0, 0, 0];
  const edge = water?.edgeAt(x);
  if (edge === undefined || z < edge - 1.55 || z > edge + 1.34) return [0, 0, 0];
  // The protected centre lane stays exactly at compiler output coordinates.
  if (squaredDistanceToRoute(x, z, route) < ((route.laneWidth ?? 1) * .5 + .14) ** 2) return [0, 0, 0];
  const along = smooth01((x - FOOTPRINT.minX) / (FOOTPRINT.maxX - FOOTPRINT.minX)) * (1 - smooth01((x - FOOTPRINT.minX) / (FOOTPRINT.maxX - FOOTPRINT.minX)));
  const shore = smooth01((z - (edge - 1.55)) / .82) * (1 - smooth01((z - edge) / 1.34));
  const vertical = smooth01((y - (water.level - 1.48)) / .68) * (1 - smooth01((y - (water.level + 1.1)) / 1.17));
  const weight = along * 4 * shore * vertical;
  if (weight < .00001) return [0, 0, 0];
  // A low, irregular crest follows the shoreline.  The variation is broad on
  // purpose, so it reads as one fractured mass rather than a prop cadence.
  const chip = .82 + .13 * Math.sin((x - 20.1) * 2.23) + .07 * Math.sin((x - 20.1) * 5.11 + .7);
  // The upper shoulder leans farther over the lower toe.  That makes a broad
  // cross-section change, while the wide x folds keep it geological in view.
  const lean = .62 + .38 * smooth01((y - (water.level - .72)) / 1.22);
  return [0, .34 * weight * chip, -.23 * weight * lean * (.86 + .14 * Math.sin(x * 3.1))];
}

function mappedNormal(x: number, y: number, z: number, nx: number, ny: number, nz: number, route: Route, water: NonNullable<ReturnType<typeof bankWater>>): readonly [number, number, number] {
  const original = displacement(x, y, z, route, water);
  if (!original[0] && !original[1] && !original[2]) return [nx, ny, nz];
  // n' = inverse(transpose(J)) n, with J estimated from the same world-space
  // mapping as the positions.  This preserves untouched normals and gives a
  // consistent answer at a shared source vertex in separate compiler chunks.
  const e = .003;
  const sample = (ax: number, ay: number, az: number): readonly [number, number, number] => {
    const d = displacement(ax, ay, az, route, water);
    return [ax + d[0], ay + d[1], az + d[2]];
  };
  const p = sample(x, y, z), px = sample(x + e, y, z), py = sample(x, y + e, z), pz = sample(x, y, z + e);
  const a = (px[0] - p[0]) / e, b = (py[0] - p[0]) / e, c = (pz[0] - p[0]) / e;
  const d = (px[1] - p[1]) / e, f = (py[1] - p[1]) / e, g = (pz[1] - p[1]) / e;
  const h = (px[2] - p[2]) / e, i = (py[2] - p[2]) / e, j = (pz[2] - p[2]) / e;
  const determinant = a * (f * j - g * i) - b * (d * j - g * h) + c * (d * i - f * h);
  if (Math.abs(determinant) < .00001) return [nx, ny, nz];
  const tx = ((f * j - g * i) * nx + (g * h - d * j) * ny + (d * i - f * h) * nz) / determinant;
  const ty = ((c * i - b * j) * nx + (a * j - c * h) * ny + (b * h - a * i) * nz) / determinant;
  const tz = ((b * g - c * f) * nx + (c * d - a * g) * ny + (a * f - b * d) * nz) / determinant;
  const length = Math.hypot(tx, ty, tz) || 1;
  return [tx / length, ty / length, tz / length];
}

/**
 * Copies only chunks whose existing vertices move.  `result` itself remains
 * suitable for its canonical hash and all navigation stays source-authored.
 */
export function buildContinuousCaveBank(spec: MapSpec, result: CompileResult): ContinuousCaveBank {
  const route = routeFrom(spec), water = bankWater(spec);
  const diagnostics: ContinuousBankDiagnostics = { routeId: route?.id ?? null, waterLayerId: water?.id ?? null,
    changedMeshes: 0, movedVertices: 0, maxDisplacement: 0, protectedLaneMovedVertices: 0,
    sharedPositionPairs: 0, sharedPositionMismatches: 0, triangleCountChangedMeshes: 0,
    footprint: route && water ? FOOTPRINT : null, notes: [] };
  if (!route || !water) { diagnostics.notes.push("No active walk-main-bank route or adjacent tiled water cells."); return { overrides: {}, diagnostics }; }
  const overrides: Record<string, CompiledMesh> = {};
  const mapped = new Map<string, string>();
  for (const [id, mesh] of Object.entries(result.meshes)) {
    if (mesh.layerId !== "cave-rock" || mesh.surfaceRole === "ceiling") continue;
    const positions = mesh.positions.slice();
    let moved = 0;
    for (let offset = 0; offset < positions.length; offset += 3) {
      const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
      const [dx, dy, dz] = displacement(x, y, z, route, water);
      if (!dx && !dy && !dz) continue;
      positions[offset] += dx; positions[offset + 1] += dy; positions[offset + 2] += dz;
      moved += 1; diagnostics.movedVertices += 1; diagnostics.maxDisplacement = Math.max(diagnostics.maxDisplacement, Math.hypot(dx, dy, dz));
      if (squaredDistanceToRoute(x, z, route) < ((route.laneWidth ?? 1) * .5 + .14) ** 2) diagnostics.protectedLaneMovedVertices += 1;
      const source = `${x},${y},${z}`, destination = `${positions[offset]},${positions[offset + 1]},${positions[offset + 2]}`;
      const prior = mapped.get(source);
      if (prior !== undefined) { diagnostics.sharedPositionPairs += 1; if (prior !== destination) diagnostics.sharedPositionMismatches += 1; }
      else mapped.set(source, destination);
    }
    if (!moved) continue;
    const normals = mesh.normals.slice();
    for (let offset = 0; offset < positions.length; offset += 3) {
      const sourceX = mesh.positions[offset], sourceY = mesh.positions[offset + 1], sourceZ = mesh.positions[offset + 2];
      const [nx, ny, nz] = mappedNormal(sourceX, sourceY, sourceZ, normals[offset], normals[offset + 1], normals[offset + 2], route, water);
      normals[offset] = nx; normals[offset + 1] = ny; normals[offset + 2] = nz;
    }
    overrides[id] = { ...mesh, positions, normals };
    diagnostics.changedMeshes += 1;
    diagnostics.triangleCountChangedMeshes += mesh.indices.length / 3;
  }
  diagnostics.notes.push("Existing cave-rock vertices are displaced in x=20.35..25.9 around each tiled river column's dry-side edge, then smoothly fade to original geometry.");
  diagnostics.notes.push("The crest is gated by the walk-main-bank lane plus 0.14 world units, the water-mask edge, and the authored water level.");
  return { overrides, diagnostics };
}
