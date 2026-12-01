import type { MapSpec } from "./contracts.ts";

type XYZ = [number, number, number];
type Segment = { a: XYZ; b: XYZ; lane: number };
const heightInner = .17;
const heightOuter = .43;
const shoulder = .58;
const byteBudget = 512 * 1024;

export interface CaveTrailMask {
  origin: XYZ;
  step: XYZ;
  cells: XYZ;
  columns: number;
  width: number;
  height: number;
  texels: Uint8Array;
  /** Bare ground weight, filtered in the same three dimensions as the shader. */
  sample(x: number, y: number, z: number): number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (edge0: number, edge1: number, value: number) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

function footprintWeight({ a, b, lane }: Segment, x: number, y: number, z: number): number {
  const dx = b[0] - a[0], dz = b[2] - a[2], lengthSquared = dx * dx + dz * dz;
  const t = clamp(lengthSquared > 0
    ? ((x - a[0]) * dx + (z - a[2]) * dz) / lengthSquared
    : (y - a[1]) / (b[1] - a[1] || 1), 0, 1);
  const height = 1 - smooth(heightInner, heightOuter, Math.abs(y - mix(a[1], b[1], t)));
  if (!height) return 0;
  const distance = Math.hypot(x - mix(a[0], b[0], t), z - mix(a[2], b[2], t));
  const edge = .12 * Math.sin(x * 3.2 + z * 1.9) + .07 * Math.sin(z * 6.1 - x * 2.4);
  const inner = Math.max(lane * .31, lane * .48 + edge * .36);
  const outer = Math.max(inner + .2, lane * .5 + shoulder + edge);
  return height * (1 - smooth(inner, outer, distance));
}

export function buildCaveTrailMask(spec: MapSpec): CaveTrailMask | undefined {
  const segments: Segment[] = [];
  for (const layer of spec.layers) {
    if (layer.type !== "cave-volume" || layer.visible === false) continue;
    for (const route of layer.walkways ?? []) {
      if (route.surface !== "terrain") continue;
      const lane = route.laneWidth ?? route.width;
      for (let index = 1; index < route.points.length; index++) segments.push({ a: route.points[index - 1], b: route.points[index], lane });
    }
  }
  if (!segments.length) return undefined;

  const origin: XYZ = [Infinity, Infinity, Infinity], limit: XYZ = [-Infinity, -Infinity, -Infinity];
  const padding = (lane: number): XYZ => [lane * .5 + shoulder + .24, heightOuter + .12, lane * .5 + shoulder + .24];
  for (const { a, b, lane } of segments) for (const [axis, pad] of padding(lane).entries()) {
    origin[axis] = Math.min(origin[axis], Math.min(a[axis], b[axis]) - pad);
    limit[axis] = Math.max(limit[axis], Math.max(a[axis], b[axis]) + pad);
  }
  const step: XYZ = [.125, .20, .125];
  const layout = () => {
    const cells = limit.map((value, axis) => Math.ceil((value - origin[axis]) / step[axis]) + 1) as XYZ;
    const columns = clamp(Math.ceil(Math.sqrt(cells[1] * cells[2] / cells[0])), 1, cells[1]);
    return { cells, columns, width: cells[0] * columns, height: cells[2] * Math.ceil(cells[1] / columns) };
  };
  let { cells, columns, width, height } = layout();
  while (width * height > byteBudget || Math.max(width, height) > 2048) {
    for (let axis = 0; axis < step.length; axis++) step[axis] *= 1.5;
    ({ cells, columns, width, height } = layout());
  }
  const texels = new Uint8Array(width * height);
  // Each tile is a horizontal slice. Integer coordinates address within one tile.
  const indexOf = (x: number, y: number, z: number) => (Math.floor(y / columns) * cells[2] + z) * width + y % columns * cells[0] + x;
  for (const segment of segments) {
    const { a, b, lane } = segment, pads = padding(lane);
    const start = pads.map((pad, axis) => Math.max(0, Math.floor((Math.min(a[axis], b[axis]) - pad - origin[axis]) / step[axis])));
    const end = pads.map((pad, axis) => Math.min(cells[axis] - 1, Math.ceil((Math.max(a[axis], b[axis]) + pad - origin[axis]) / step[axis])));
    for (let y = start[1]; y <= end[1]; y++) for (let z = start[2]; z <= end[2]; z++) for (let x = start[0]; x <= end[0]; x++) {
      const weight = footprintWeight(segment, origin[0] + x * step[0], origin[1] + y * step[1], origin[2] + z * step[2]);
      const index = indexOf(x, y, z);
      texels[index] = Math.max(texels[index], Math.round(weight * 255));
    }
  }

  function sample(x: number, y: number, z: number): number {
    const grid = [(x - origin[0]) / step[0], (y - origin[1]) / step[1], (z - origin[2]) / step[2]];
    if (grid.some((value, axis) => value < 0 || value > cells[axis] - 1)) return 0;
    const low = grid.map(Math.floor), high = low.map((value, axis) => Math.min(value + 1, cells[axis] - 1));
    const [tx, ty, tz] = grid.map((value, axis) => value - low[axis]);
    const row = (slice: number, rowZ: number) => mix(texels[indexOf(low[0], slice, rowZ)], texels[indexOf(high[0], slice, rowZ)], tx);
    const plane = (slice: number) => mix(row(slice, low[2]), row(slice, high[2]), tz);
    return mix(plane(low[1]), plane(high[1]), ty) / 255;
  }
  return { origin, step, cells, columns, width, height, texels, sample };
}
