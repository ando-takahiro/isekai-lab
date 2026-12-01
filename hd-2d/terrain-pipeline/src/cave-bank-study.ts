/**
 * A deliberately local, Tiled-derived shore treatment.  This is not another
 * terrain compiler: it reads the existing water tiles, main-bank walkway and
 * compiled floor, then puts a few physical, faceted stones on the dry side of
 * the actual water edge.  Keeping it here makes the experiment removable and
 * prevents it from changing collision/navigation authored in the map.
 */
import type { CompiledMesh, CompileResult, MapSpec } from "./contracts.ts";
import { buildFloorSampler } from "./cave-vegetation-geometry.ts";

type Point = readonly [number, number, number];
type Builder = { positions: number[]; normals: number[]; uvs: number[]; colors: number[]; indices: number[] };
type Route = { id: string; points: Array<[number, number, number]>; laneWidth?: number; width: number };
type BankSite = { x: number; z: number; inwardX: number; inwardZ: number; ground: number; span: number; height: number; seed: number };

export interface CaveBankStudyDiagnostics {
  routeId: string | null;
  waterLayerId: string | null;
  candidateSites: number;
  groundedSites: number;
  skippedNoFloor: number;
  skippedLane: number;
  laneClearance: number;
  minRockToLane: number;
  shoreFaces: number;
  shoulderSlabs: number;
  deterministic: true;
  notes: string[];
}

export interface CaveBankStudy { meshes: CompiledMesh[]; diagnostics: CaveBankStudyDiagnostics }

const STUDY_MIN_X = 16.65;
const STUDY_MAX_X = 24.8;
const STAIR_HEIGHT = .215;

function hash01(value: number): number {
  const value01 = Math.sin(value * 12.9898 + 78.233) * 43758.5453 % 1;
  return value01 < 0 ? value01 + 1 : value01;
}

function newBuilder(): Builder { return { positions: [], normals: [], uvs: [], colors: [], indices: [] }; }

function addTriangle(target: Builder, a: Point, b: Point, c: Point, color: readonly [number, number, number]): void {
  const base = target.positions.length / 3;
  target.positions.push(...a, ...b, ...c);
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  // The terrain renderer's existing vertex winding uses this (inverted from
  // the common cross-product spelling) orientation.
  const length = Math.hypot(uz * vy - uy * vz, ux * vz - uz * vx, uy * vx - ux * vy) || 1;
  const normal: Point = [(uz * vy - uy * vz) / length, (ux * vz - uz * vx) / length, (uy * vx - ux * vy) / length];
  target.normals.push(...normal, ...normal, ...normal);
  for (let index = 0; index < 3; index += 1) target.colors.push(color[0], color[1], color[2], 1);
  target.uvs.push(a[0] * .33, a[2] * .33, b[0] * .33, b[2] * .33, c[0] * .33, c[2] * .33);
  target.indices.push(base, base + 1, base + 2);
}

function isWaterAt(spec: MapSpec, x: number, z: number): boolean {
  const tileX = Math.floor(x / spec.tileSize), tileZ = Math.floor(z / spec.tileSize);
  if (tileX < 0 || tileZ < 0 || tileX >= spec.width || tileZ >= spec.depth) return false;
  const index = tileZ * spec.width + tileX;
  return spec.layers.some((layer) => layer.type === "water" && layer.visible !== false && layer.tiles[index] > 0);
}

function mainBankRoute(spec: MapSpec): Route | undefined {
  for (const layer of spec.layers) if (layer.type === "cave-volume" && layer.visible !== false) {
    const route = layer.walkways?.find((candidate) => candidate.id === "walk-main-bank" && candidate.surface === "terrain");
    if (route) return route;
  }
  return undefined;
}

function waterLayerId(spec: MapSpec): string | null {
  return spec.layers.find((layer) => layer.type === "water" && layer.visible !== false)?.id ?? null;
}

function waterLevel(spec: MapSpec): number | undefined {
  const water = spec.layers.find((layer) => layer.type === "water" && layer.visible !== false);
  return water?.type === "water" ? water.level : undefined;
}

function pointAt(route: Route, desiredDistance: number): { x: number; z: number; tx: number; tz: number } | undefined {
  let remaining = desiredDistance;
  for (let index = 1; index < route.points.length; index += 1) {
    const a = route.points[index - 1], b = route.points[index];
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
    if (length < .0001) continue;
    if (remaining <= length) return { x: a[0] + dx * remaining / length, z: a[2] + dz * remaining / length, tx: dx / length, tz: dz / length };
    remaining -= length;
  }
  return undefined;
}

function squaredDistanceToSegment(x: number, z: number, a: Point, b: Point): number {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const denominator = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / denominator));
  const px = a[0] + dx * t, pz = a[2] + dz * t;
  return (x - px) ** 2 + (z - pz) ** 2;
}

function clearsLane(route: Route, x: number, z: number, radius: number): boolean {
  const clearance = (route.laneWidth ?? 1) * .5 + .16 + radius;
  for (let index = 1; index < route.points.length; index += 1) {
    if (squaredDistanceToSegment(x, z, route.points[index - 1], route.points[index]) < clearance * clearance) return false;
  }
  // The two adjacent clearance routes are stable authored contacts, not visual guesses.
  return Math.hypot(x - 16.5, z - 17.35) > .92 && Math.hypot(x - 26.3, z - 18.15) > .98;
}

/** Find the closest wet tile from a route point; return the dry-side rim normal. */
function shoreDirection(spec: MapSpec, x: number, z: number, tx: number, tz: number): { x: number; z: number; inwardX: number; inwardZ: number } | undefined {
  const nx = -tz, nz = tx;
  let selected: { distance: number; side: number } | undefined;
  for (const side of [-1, 1]) for (let distance = .18; distance <= 3.2; distance += .125) {
    if (isWaterAt(spec, x + nx * side * distance, z + nz * side * distance) && (!selected || distance < selected.distance)) selected = { distance, side };
  }
  if (!selected) return undefined;
  // Move a small amount toward the route (dry side) from the first wet cell.
  const wetX = x + nx * selected.side * selected.distance, wetZ = z + nz * selected.side * selected.distance;
  return { x: wetX - nx * selected.side * .22, z: wetZ - nz * selected.side * .22, inwardX: -nx * selected.side, inwardZ: -nz * selected.side };
}

function addFacetedStone(target: Builder, site: BankSite, ordinal: number): void {
  const sides = 5 + Math.floor(hash01(site.seed + ordinal * 13) * 2);
  const angleBase = hash01(site.seed + ordinal * 7) * Math.PI * 2;
  const root: Point[] = [], crown: Point[] = [];
  const sideColor: readonly [number, number, number] = [.43 + hash01(site.seed) * .08, .325 + hash01(site.seed + 2) * .06, .205 + hash01(site.seed + 4) * .05];
  const topColor: readonly [number, number, number] = [.62 + hash01(site.seed + 3) * .08, .49 + hash01(site.seed + 5) * .06, .31 + hash01(site.seed + 7) * .05];
  for (let index = 0; index < sides; index += 1) {
    const angle = angleBase + index / sides * Math.PI * 2;
    const jitter = .76 + hash01(site.seed + ordinal * 37 + index) * .38;
    const radius = site.span * jitter;
    // Narrow across the path, longer along the rim: clustered bank fragments
    // read as a broken shoreline rather than circular boulders on the floor.
    const tx = -site.inwardZ, tz = site.inwardX;
    const along = Math.cos(angle) * radius * 1.48;
    const across = Math.sin(angle) * radius * .58;
    const x = site.x + tx * along + site.inwardX * across, z = site.z + tz * along + site.inwardZ * across;
    // Root penetration avoids a floating decal when the compiled floor is irregular.
    root.push([x, site.ground - .075 - hash01(site.seed + index) * .035, z]);
    crown.push([site.x + tx * along * (.48 + hash01(site.seed + index + 17) * .12) + site.inwardX * across * (.48 + hash01(site.seed + index + 17) * .12),
      site.ground + site.height * (.76 + hash01(site.seed + index + 29) * .22),
      site.z + tz * along * (.48 + hash01(site.seed + index + 43) * .12) + site.inwardZ * across * (.48 + hash01(site.seed + index + 43) * .12)]);
  }
  const peak: Point = [site.x + (hash01(site.seed + 61) - .5) * site.span * .34, site.ground + site.height, site.z + (hash01(site.seed + 67) - .5) * site.span * .34];
  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    addTriangle(target, root[index], root[next], crown[next], sideColor);
    addTriangle(target, root[index], crown[next], crown[index], sideColor);
    addTriangle(target, crown[index], crown[next], peak, topColor);
  }
}

/** A low rock shelf with a buried rear edge and a broken face above the wet toe. */
function addBankFace(target: Builder, site: BankSite, ordinal: number, level: number): void {
  const tx = -site.inwardZ, tz = site.inwardX;
  const half = site.span * (1.63 + hash01(site.seed + 73) * .31);
  const reach = .48 + hash01(site.seed + 79) * .23;
  const point = (distance: number, along: number, y: number): Point => [
    site.x - site.inwardX * distance + tx * along, y,
    site.z - site.inwardZ * distance + tz * along,
  ];
  const crest = site.ground + site.height;
  const frontY = Math.max(level + .11, site.ground - .22);
  const skew = (hash01(site.seed + 89) - .5) * .13;
  const back = [point(-.21, -half, site.ground - .06), point(-.18, half, site.ground - .05)] as const;
  const rim = [point(reach * .47 + skew, -half * .94, crest), point(reach * .44 - skew, half, crest - .038)] as const;
  const step = [point(reach * .78, -half * .81, frontY + .034), point(reach * .84, half * .88, frontY)] as const;
  const toe = [point(reach, -half * .78, level - .05), point(reach * .96, half * .84, level - .075)] as const;
  const shade = hash01(site.seed + ordinal) * .10;
  const top: readonly [number, number, number] = [.80 + shade, .73 + shade, .62 + shade];
  const face: readonly [number, number, number] = [.72 + shade, .64 + shade, .54 + shade];
  const root: readonly [number, number, number] = [.57 + shade, .50 + shade, .42 + shade];
  const band = (upper: readonly [Point, Point], lower: readonly [Point, Point], color: readonly [number, number, number]) => {
    addTriangle(target, upper[0], upper[1], lower[1], color);
    addTriangle(target, upper[0], lower[1], lower[0], color);
  };
  band(back, rim, top);
  band(rim, step, face);
  band(step, toe, root);
  addTriangle(target, back[0], rim[0], step[0], face);
  addTriangle(target, back[0], step[0], toe[0], root);
  addTriangle(target, back[1], step[1], rim[1], face);
  addTriangle(target, back[1], toe[1], step[1], root);
}

function meshFrom(builder: Builder): CompiledMesh | undefined {
  if (!builder.indices.length) return undefined;
  return { id: "cave-bank-study-rim", layerId: "cave-bank-study", material: 1,
    positions: builder.positions, normals: builder.normals, uvs: builder.uvs, colors: builder.colors, indices: builder.indices };
}

/**
 * Make a near-river geological rim without expanding Tiled's schema.  Its
 * placements are derived from the currently-authored water cells and walkway,
 * while y is snapped to the compiled cave floor.
 */
export function buildCaveBankStudy(spec: MapSpec, result: CompileResult): CaveBankStudy {
  const route = mainBankRoute(spec);
  const level = waterLevel(spec);
  const diagnostics: CaveBankStudyDiagnostics = { routeId: route?.id ?? null, waterLayerId: waterLayerId(spec), candidateSites: 0,
    groundedSites: 0, skippedNoFloor: 0, skippedLane: 0, laneClearance: route ? (route.laneWidth ?? 1) * .5 + .16 : 0,
    minRockToLane: Number.POSITIVE_INFINITY, shoreFaces: 0, shoulderSlabs: 0, deterministic: true,
    notes: ["Derived from water-mask boundary and walk-main-bank; source MapSpec and compiled result are not modified."] };
  if (!route || !diagnostics.waterLayerId || level === undefined) { diagnostics.notes.push("No active main-bank route or water layer."); return { meshes: [], diagnostics }; }

  const floor = buildFloorSampler(result, [{ minX: STUDY_MIN_X - 1, maxX: STUDY_MAX_X + 1, minY: -.7, maxY: 1.8, minZ: 13.1, maxZ: 18.2 }]);
  const builder = newBuilder();
  // Arc distances deliberately avoid regular tile cadence.  The visual grouping
  // is a handful of rocks and slabs, not a repeated prop strip.
  const distances = [.34, 1.18, 2.08, 3.04, 4.08, 5.17, 6.35, 7.65];
  for (let ordinal = 0; ordinal < distances.length; ordinal += 1) {
    const routePoint = pointAt(route, distances[ordinal]);
    if (!routePoint || routePoint.x < STUDY_MIN_X || routePoint.x > STUDY_MAX_X) continue;
    const shore = shoreDirection(spec, routePoint.x, routePoint.z, routePoint.tx, routePoint.tz);
    if (!shore) continue;
    diagnostics.candidateSites += 1;
    // Offset into dry ground; the largest forms use the route-facing shoulder,
    // but its center still clears the authored one-tile walking lane.
    const span = .20 + hash01(spec.seed + ordinal * 17) * .14;
    // `shore` has already crossed to the first dry sample.  Do not take a
    // second large step toward the lane: that was the source of the sparse,
    // isolated first trial.
    const expectedY = .65;
    // A one-tile water mask cannot tell us where the extracted cave floor
    // turns vertical. Probe both sides of that nominal boundary; the first
    // grounded point that retains the real lane margin wins deterministically.
    let placement: { x: number; z: number; ground: number } | undefined;
    let hadLaneCandidate = false;
    for (const offset of [-.18, 0, .10]) {
      const x = shore.x + shore.inwardX * offset, z = shore.z + shore.inwardZ * offset;
      if (!clearsLane(route, x, z, 0)) continue;
      hadLaneCandidate = true;
      const ground = floor(x, z, expectedY);
      if (ground !== undefined) { placement = { x, z, ground }; break; }
    }
    if (!placement) { if (hadLaneCandidate) diagnostics.skippedNoFloor += 1; else diagnostics.skippedLane += 1; continue; }
    const { x, z, ground } = placement;
    const site: BankSite = { x, z, inwardX: shore.inwardX, inwardZ: shore.inwardZ, ground, span,
      height: STAIR_HEIGHT * (.31 + hash01(spec.seed + ordinal * 31) * .34), seed: spec.seed + ordinal * 101.17 };
    addBankFace(builder, site, ordinal, level);
    diagnostics.shoreFaces += 1;
    let nearest = Number.POSITIVE_INFINITY;
    for (let segment = 1; segment < route.points.length; segment += 1) nearest = Math.min(nearest, Math.sqrt(squaredDistanceToSegment(site.x, site.z, route.points[segment - 1], route.points[segment])) - site.span);
    diagnostics.minRockToLane = Math.min(diagnostics.minRockToLane, nearest);
    // Two sites get a lower companion on the dry shoulder.  This breaks the
    // flat visual field without invading the traversable route.
    if (ordinal === 1 || ordinal === 3 || ordinal === 5 || ordinal === 7) {
      // Keep low profiles beside the rim, offset along it rather than toward
      // the lane.  They receive their own floor query, not the parent height.
      const tx = -site.inwardZ, tz = site.inwardX;
      const shoulderX = site.x + tx * (.26 + hash01(site.seed) * .16) - site.inwardX * .035;
      const shoulderZ = site.z + tz * (.26 + hash01(site.seed + 1) * .16) - site.inwardZ * .035;
      const shoulderGround = floor(shoulderX, shoulderZ, expectedY);
      const shoulder: BankSite = { ...site, x: shoulderX, z: shoulderZ, ground: shoulderGround ?? site.ground,
        span: site.span * 1.28, height: .05 + hash01(site.seed + 2) * .06, seed: site.seed + 401 };
      if (shoulderGround !== undefined && clearsLane(route, shoulder.x, shoulder.z, 0)) { addFacetedStone(builder, shoulder, ordinal + 10); diagnostics.shoulderSlabs += 1; }
    }
    diagnostics.groundedSites += 1;
  }
  // This is measured from all generated vertices rather than the optimistic
  // site center: it includes the water-facing wedges and shoulder slabs.
  diagnostics.minRockToLane = Number.POSITIVE_INFINITY;
  for (let vertex = 0; vertex < builder.positions.length; vertex += 3) {
    for (let segment = 1; segment < route.points.length; segment += 1) {
      diagnostics.minRockToLane = Math.min(diagnostics.minRockToLane,
        Math.sqrt(squaredDistanceToSegment(builder.positions[vertex], builder.positions[vertex + 2], route.points[segment - 1], route.points[segment])));
    }
  }
  if (!Number.isFinite(diagnostics.minRockToLane)) diagnostics.minRockToLane = 0;
  if (!diagnostics.groundedSites) diagnostics.notes.push("No floor supports found in the local bank window; no geometry emitted.");
  else diagnostics.notes.push(`${diagnostics.groundedSites} anchored bank groups / ${diagnostics.shoreFaces} water-descending faces / ${diagnostics.shoulderSlabs} shallow shoulder slabs; roots penetrate sampled floor by 0.075–0.11 world units.`);
  const mesh = meshFrom(builder);
  return { meshes: mesh ? [mesh] : [], diagnostics };
}
