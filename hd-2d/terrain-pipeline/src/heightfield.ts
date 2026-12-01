import type { TerrainLayer } from "./contracts.ts";

/** Deterministically fills unused/null corner samples for contour points outside occupied cells. */
export function fillCornerSamples(samples: Array<number | null>, width: number, depth: number, fallback: number): number[] {
  const columns = width + 1, rows = depth + 1;
  const values = samples.map(value => value ?? NaN), queue: number[] = [];
  for (let index = 0; index < values.length; index++) if (Number.isFinite(values[index])) queue.push(index);
  if (!queue.length) return values.map(() => fallback);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor], x = index % columns, z = Math.floor(index / columns);
    for (const next of [x ? index - 1 : -1, x + 1 < columns ? index + 1 : -1, z ? index - columns : -1, z + 1 < rows ? index + columns : -1]) {
      if (next >= 0 && !Number.isFinite(values[next])) { values[next] = values[index]; queue.push(next); }
    }
  }
  return values;
}

/** Bilinear world-space sampler with the same edge clamp/fill policy as contour tops. */
export function createCornerSampler(samples: Array<number | null>, width: number, depth: number, tileSize: number, fallback: number): (worldX: number, worldZ: number) => number {
  const values = fillCornerSamples(samples, width, depth, fallback), columns = width + 1;
  return (worldX: number, worldZ: number) => {
    const x = Math.max(0, Math.min(width, worldX / tileSize)), z = Math.max(0, Math.min(depth, worldZ / tileSize));
    const ix = Math.min(width - 1, Math.floor(x)), iz = Math.min(depth - 1, Math.floor(z)), tx = x - ix, tz = z - iz;
    const a = values[iz * columns + ix], b = values[iz * columns + ix + 1], c = values[(iz + 1) * columns + ix + 1], d = values[(iz + 1) * columns + ix];
    return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * tx * tz + d * (1 - tx) * tz;
  };
}

/** Constant legacy base when omitted; authored bases are clamped to the scalar lower bound. */
export function createLowerSampler(layer: TerrainLayer, width: number, depth: number, tileSize: number): (worldX: number, worldZ: number) => number {
  if (!layer.baseHeights) return () => layer.baseHeight;
  const authored = createCornerSampler(layer.baseHeights, width, depth, tileSize, layer.baseHeight);
  return (worldX, worldZ) => Math.max(layer.baseHeight, authored(worldX, worldZ));
}
