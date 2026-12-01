import type { MaterialId, TerrainLayer } from "./contracts.ts";

export interface ContourPoint { x: number; y: number; z: number }
export interface ContourSegment { a: ContourPoint; b: ContourPoint }
export interface ContourPolygon { material: MaterialId; points: ContourPoint[] }
export interface ContourSurface { polygons: ContourPolygon[]; boundary: ContourSegment[] }

const SUBDIVISIONS = 4;
// A tiny deterministic bias prevents four contours from meeting at an exact
// binary-field saddle. The offset is well below the 1/4-tile sampling scale.
const ISO = .5001;
const snap = (value: number) => Math.round(value * 1e8) / 1e8;
const pointKey = (point: Pick<ContourPoint, "x" | "z">) => `${point.x.toFixed(7)}:${point.z.toFixed(7)}`;

type FieldPoint = { x: number; z: number; value: number };

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** Samples a binary cell-centre field without moving its 0/1 topology anchors. */
function occupancy(layer: TerrainLayer, width: number, depth: number, x: number, z: number, strength: number): number {
  const gx = x - .5, gz = z - .5, ix = Math.floor(gx), iz = Math.floor(gz), tx = gx - ix, tz = gz - iz;
  const get = (cx: number, cz: number) => cx >= 0 && cz >= 0 && cx < width && cz < depth && layer.tiles[cz * width + cx] ? 1 : 0;
  const b00 = get(ix, iz), b10 = get(ix + 1, iz), b01 = get(ix, iz + 1), b11 = get(ix + 1, iz + 1);
  const linear = (b00 + (b10 - b00) * tx) * (1 - tz) + (b01 + (b11 - b01) * tx) * tz;
  if (!strength) return linear;
  const rows: number[] = [];
  for (let row = -1; row <= 2; row++) rows.push(cubic(get(ix - 1, iz + row), get(ix, iz + row), get(ix + 1, iz + row), get(ix + 2, iz + row), tx));
  const curved = Math.max(0, Math.min(1, cubic(rows[0], rows[1], rows[2], rows[3], tz)));
  return linear + (curved - linear) * strength;
}

/** Samples the same continuous occupancy field used to build a connected rim. */
export function sampleContourOccupancy(layer: TerrainLayer, width: number, depth: number, tileSize: number, worldX: number, worldZ: number): number {
  return occupancy(layer, width, depth, worldX / tileSize, worldZ / tileSize, layer.profile?.contour ?? 0);
}

function filledHeights(layer: TerrainLayer, width: number, depth: number): number[] {
  const columns = width + 1, rows = depth + 1, values = layer.heights.map(value => value ?? NaN), queue: number[] = [];
  for (let index = 0; index < values.length; index++) if (Number.isFinite(values[index])) queue.push(index);
  // Used cells guarantee at least one finite source. Multi-source Manhattan fill only
  // supplies authored-null corners reached by a rounded contour outside a used cell.
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor], x = index % columns, z = Math.floor(index / columns);
    for (const next of [x ? index - 1 : -1, x + 1 < columns ? index + 1 : -1, z ? index - columns : -1, z + 1 < rows ? index + columns : -1]) {
      if (next >= 0 && !Number.isFinite(values[next])) { values[next] = values[index]; queue.push(next); }
    }
  }
  return values;
}

function clipTriangle(points: FieldPoint[]): FieldPoint[] {
  const output: FieldPoint[] = [];
  for (let index = 0; index < points.length; index++) {
    const a = points[index], b = points[(index + 1) % points.length], aInside = a.value >= ISO, bInside = b.value >= ISO;
    if (aInside) output.push(a);
    if (aInside !== bInside) {
      const t = (ISO - a.value) / (b.value - a.value);
      output.push({ x: snap(a.x + (b.x - a.x) * t), z: snap(a.z + (b.z - a.z) * t), value: ISO });
    }
  }
  const cleaned = output.filter((point, index) => !index || point.x !== output[index - 1].x || point.z !== output[index - 1].z);
  if (cleaned.length > 1 && cleaned[0].x === cleaned[cleaned.length - 1].x && cleaned[0].z === cleaned[cleaned.length - 1].z) cleaned.pop();
  if (cleaned.length < 3) return [];
  let area = 0; for (let index = 0; index < cleaned.length; index++) area += cleaned[index].x * cleaned[(index + 1) % cleaned.length].z - cleaned[index].z * cleaned[(index + 1) % cleaned.length].x;
  return Math.abs(area) > 1e-10 ? cleaned : [];
}

type EdgeDisplacement = { point: ContourPoint; dx: number; dz: number };

/**
 * Fairs each closed rim in arclength space, then extends exactly that displacement
 * into a narrow top band. This removes sub-window cell cadence without detaching
 * the wall, folding the fine boundary triangles, or inventing per-cell noise.
 */
function fairEdges(polygons: ContourPolygon[], boundary: ContourSegment[], height: (x: number, z: number) => number, tileSize: number, edgeScale: number, edgeStrength: number): void {
  if (!edgeStrength || !boundary.length) return;
  const byStart = new Map<string, ContourSegment[]>();
  for (const segment of boundary) { const key = pointKey(segment.a), list = byStart.get(key) ?? []; list.push(segment); byStart.set(key, list); }
  const remaining = new Set(boundary), records: EdgeDisplacement[] = [];
  while (remaining.size) {
    const first = remaining.values().next().value as ContourSegment, loop: ContourSegment[] = []; let segment: ContourSegment | undefined = first;
    while (segment && remaining.delete(segment)) {
      loop.push(segment); const candidates = byStart.get(pointKey(segment.b)); segment = candidates?.find(candidate => remaining.has(candidate));
      if (segment === first) break;
    }
    if (loop.length < 3 || pointKey(loop[loop.length - 1].b) !== pointKey(loop[0].a)) continue;
    const lengths = [0]; for (const edge of loop) lengths.push(lengths[lengths.length - 1] + Math.hypot(edge.b.x - edge.a.x, edge.b.z - edge.a.z));
    const perimeter = lengths[lengths.length - 1]; if (!(perimeter > 0)) continue;
    const sample = (distance: number) => {
      distance = ((distance % perimeter) + perimeter) % perimeter;
      let low = 0, high = loop.length - 1;
      while (low < high) { const middle = Math.floor((low + high + 1) / 2); if (lengths[middle] <= distance) low = middle; else high = middle - 1; }
      const edge = loop[low], span = lengths[low + 1] - lengths[low] || 1, t = (distance - lengths[low]) / span;
      return { x: edge.a.x + (edge.b.x - edge.a.x) * t, z: edge.a.z + (edge.b.z - edge.a.z) * t };
    };
    const halfWindow = Math.min(edgeScale / 2, perimeter / 8), maxShift = tileSize * .20;
    for (let index = 0; index < loop.length; index++) {
      const point = loop[index].a, before = sample(lengths[index] - halfWindow), after = sample(lengths[index] + halfWindow);
      let dx = ((before.x + after.x) / 2 - point.x) * edgeStrength, dz = ((before.z + after.z) / 2 - point.z) * edgeStrength;
      const shift = Math.hypot(dx, dz); if (shift > maxShift) { dx *= maxShift / shift; dz *= maxShift / shift; }
      records.push({ point, dx, dz });
    }
  }
  if (!records.length) return;
  const exact = new Map(records.map(record => [pointKey(record.point), record])), nodes = new Map<string, ContourPoint>(), adjacency = new Map<string, Set<string>>();
  const connect = (a: ContourPoint, b: ContourPoint) => { const ak = pointKey(a), bk = pointKey(b); nodes.set(ak, a); nodes.set(bk, b); (adjacency.get(ak) ?? (adjacency.set(ak, new Set()), adjacency.get(ak)!)).add(bk); (adjacency.get(bk) ?? (adjacency.set(bk, new Set()), adjacency.get(bk)!)).add(ak); };
  for (const polygon of polygons) for (let index = 1; index + 1 < polygon.points.length; index++) {
    connect(polygon.points[0], polygon.points[index]); connect(polygon.points[index], polygon.points[index + 1]); connect(polygon.points[index + 1], polygon.points[0]);
  }
  let displacement = new Map<string, { dx: number; dz: number }>();
  for (const [key] of nodes) { const rim = exact.get(key); displacement.set(key, rim ? { dx: rim.dx, dz: rim.dz } : { dx: 0, dz: 0 }); }
  const iterations = Math.max(8, Math.min(32, Math.ceil(edgeScale / tileSize * 6)));
  for (let iteration = 0; iteration < iterations; iteration++) {
    const next = new Map(displacement);
    for (const [key, neighbors] of adjacency) if (!exact.has(key) && neighbors.size) {
      let dx = 0, dz = 0; for (const neighbor of neighbors) { const value = displacement.get(neighbor)!; dx += value.dx; dz += value.dz; }
      next.set(key, { dx: dx / neighbors.size, dz: dz / neighbors.size });
    }
    displacement = next;
  }
  const desired = new Map<string, ContourPoint>(), move = (point: ContourPoint) => {
    const key = pointKey(point), saved = desired.get(key); if (saved) return saved;
    const value = displacement.get(key) ?? { dx: 0, dz: 0 }, dx = value.dx, dz = value.dz;
    const result = { x: snap(point.x + dx), z: snap(point.z + dz), y: height(point.x + dx, point.z + dz) }; desired.set(key, result); return result;
  };
  const sources = polygons.map(polygon => polygon.points), destinations = sources.map(points => points.map(move));
  // Back off only vertices incident to a folded fine triangle. Broad walls keep
  // the requested fairing while tiny holes and thin supports retain local width.
  const factors = new Map<string, number>(); for (const points of sources) for (const point of points) factors.set(pointKey(point), 1);
  for (let pass = 0; pass < 24; pass++) {
    const unsafe = new Set<string>();
    for (let polygonIndex = 0; polygonIndex < sources.length; polygonIndex++) {
      const source = sources[polygonIndex], target = destinations[polygonIndex], blended = target.map((point, index) => { const factor = factors.get(pointKey(source[index])) ?? 1; return { x: source[index].x + (point.x - source[index].x) * factor, z: source[index].z + (point.z - source[index].z) * factor }; });
      for (let index = 1; index + 1 < blended.length; index++) {
        const a = blended[0], b = blended[index], c = blended[index + 1], area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
        if (area <= 1e-10) for (const vertex of [source[0], source[index], source[index + 1]]) unsafe.add(pointKey(vertex));
      }
    }
    if (!unsafe.size) break; for (const key of unsafe) factors.set(key, (factors.get(key) ?? 1) * .5);
  }
  const final = new Map<string, ContourPoint>(), apply = (point: ContourPoint) => {
    const key = pointKey(point), saved = final.get(key); if (saved) return saved; const target = move(point);
    const factor = factors.get(key) ?? 1, x = snap(point.x + (target.x - point.x) * factor), z = snap(point.z + (target.z - point.z) * factor), result = { x, z, y: height(x, z) }; final.set(key, result); return result;
  };
  for (let index = 0; index < polygons.length; index++) polygons[index].points = sources[index].map(apply);
  for (const segment of boundary) { segment.a = apply(segment.a); segment.b = apply(segment.b); }
}

/**
 * Produces a deterministic clipped top and its exact, joined rim. Fine triangles
 * are discarded after clipping; cancelling their paired edges leaves only the
 * connected-region boundary, including map edges and enclosed holes.
 */
export function buildContourSurface(layer: TerrainLayer, width: number, depth: number, tileSize: number): ContourSurface {
  const strength = layer.profile?.contour ?? 0, heights = filledHeights(layer, width, depth), polygons: ContourPolygon[] = [];
  const boundary = new Map<string, ContourSegment>();
  const height = (worldX: number, worldZ: number) => {
    const x = Math.max(0, Math.min(width - 1e-9, worldX / tileSize)), z = Math.max(0, Math.min(depth - 1e-9, worldZ / tileSize));
    const ix = Math.floor(x), iz = Math.floor(z), tx = x - ix, tz = z - iz, columns = width + 1;
    const a = heights[iz * columns + ix], b = heights[iz * columns + ix + 1], c = heights[(iz + 1) * columns + ix + 1], d = heights[(iz + 1) * columns + ix];
    return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * tx * tz + d * (1 - tx) * tz;
  };
  const materialAt = (x: number, z: number): MaterialId => {
    const cx = Math.max(0, Math.min(width - 1, Math.floor(x))), cz = Math.max(0, Math.min(depth - 1, Math.floor(z))), direct = layer.tiles[cz * width + cx];
    if (direct) return direct as MaterialId;
    let best = 0, bestDistance = Infinity;
    for (let radius = 1; radius <= 2 && !best; radius++) for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
      const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= width || nz >= depth) continue;
      const candidate = layer.tiles[nz * width + nx], distance = (nx + .5 - x) ** 2 + (nz + .5 - z) ** 2;
      if (candidate && distance < bestDistance) { best = candidate; bestDistance = distance; }
    }
    return best as MaterialId;
  };
  const addEdge = (a: ContourPoint, b: ContourPoint) => {
    const ak = pointKey(a), bk = pointKey(b); if (ak === bk) return;
    const edgeKey = ak < bk ? `${ak}|${bk}` : `${bk}|${ak}`;
    if (boundary.has(edgeKey)) boundary.delete(edgeKey); else boundary.set(edgeKey, { a, b });
  };
  const field = (x: number, z: number): FieldPoint => ({ x: snap(x), z: snap(z), value: occupancy(layer, width, depth, x, z, strength) });
  const step = 1 / SUBDIVISIONS;
  for (let iz = 0; iz < depth * SUBDIVISIONS; iz++) for (let ix = 0; ix < width * SUBDIVISIONS; ix++) {
    const x0 = ix * step, z0 = iz * step, x1 = x0 + step, z1 = z0 + step;
    const a = field(x0, z0), b = field(x1, z0), c = field(x1, z1), d = field(x0, z1), o = field((x0 + x1) / 2, (z0 + z1) / 2);
    const material = materialAt((x0 + x1) / 2, (z0 + z1) / 2); if (!material) continue;
    for (const triangle of [[a, b, o], [b, c, o], [c, d, o], [d, a, o]]) {
      const clipped = clipTriangle(triangle); if (clipped.length < 3) continue;
      const points = clipped.map(point => ({ x: point.x * tileSize, y: height(point.x * tileSize, point.z * tileSize), z: point.z * tileSize }));
      polygons.push({ material, points });
      for (let edge = 0; edge < points.length; edge++) addEdge(points[edge], points[(edge + 1) % points.length]);
    }
  }
  const edges = [...boundary.values()], edgeScale = layer.profile?.edgeScale, edgeStrength = layer.profile?.edgeStrength;
  if (edgeScale !== undefined && edgeStrength !== undefined) fairEdges(polygons, edges, height, tileSize, edgeScale, edgeStrength);
  return { polygons, boundary: edges };
}
