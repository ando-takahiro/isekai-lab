import type { ContourPoint, ContourSegment, ContourSurface } from "./contour.ts";

export interface RimProfile { width: number; drop: number; variation?: number }

type IndexedSegment = { a: ContourPoint; b: ContourPoint; roundedA: number; roundedB: number };
type Nearest = { segment: IndexedSegment; distance: number; along: number };

const pointKey = (point: Pick<ContourPoint, "x" | "z">) => `${point.x.toFixed(7)}:${point.z.toFixed(7)}`;
const hash = (seed: number, x: number, z: number) => { let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const smoothNoise = (seed: number, x: number, z: number) => {
  const ix = Math.floor(x), iz = Math.floor(z), tx = x - ix, tz = z - iz, fade = (value: number) => value * value * (3 - 2 * value);
  const a = hash(seed, ix, iz), b = hash(seed, ix + 1, iz), c = hash(seed, ix, iz + 1), d = hash(seed, ix + 1, iz + 1), u = fade(tx), v = fade(tz);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
};

/** Bounded local lookup over the exact residual outer and hole contours. */
class BoundaryIndex {
  private readonly buckets = new Map<string, IndexedSegment[]>();
  private readonly bucketSize: number;

  constructor(segments: ContourSegment[], width: number, roundedHeight: (point: ContourPoint) => number) {
    const longest = segments.reduce((value, segment) => Math.max(value, Math.hypot(segment.b.x - segment.a.x, segment.b.z - segment.a.z)), 0);
    this.bucketSize = Math.max(width, longest, 1e-6);
    for (const source of segments) {
      const segment: IndexedSegment = { a: { ...source.a }, b: { ...source.b }, roundedA: roundedHeight(source.a), roundedB: roundedHeight(source.b) };
      const minX = Math.floor((Math.min(segment.a.x, segment.b.x) - width) / this.bucketSize), maxX = Math.floor((Math.max(segment.a.x, segment.b.x) + width) / this.bucketSize);
      const minZ = Math.floor((Math.min(segment.a.z, segment.b.z) - width) / this.bucketSize), maxZ = Math.floor((Math.max(segment.a.z, segment.b.z) + width) / this.bucketSize);
      for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
        const key = `${x}:${z}`, bucket = this.buckets.get(key) ?? []; bucket.push(segment); this.buckets.set(key, bucket);
      }
    }
  }

  nearest(point: Pick<ContourPoint, "x" | "z">): Nearest | undefined {
    const bucket = this.buckets.get(`${Math.floor(point.x / this.bucketSize)}:${Math.floor(point.z / this.bucketSize)}`); if (!bucket) return undefined;
    let result: Nearest | undefined;
    for (const segment of bucket) {
      const dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z, lengthSquared = dx * dx + dz * dz;
      const along = lengthSquared ? Math.max(0, Math.min(1, ((point.x - segment.a.x) * dx + (point.z - segment.a.z) * dz) / lengthSquared)) : 0;
      const distance = Math.hypot(point.x - segment.a.x - dx * along, point.z - segment.a.z - dz * along);
      if (!result || distance < result.distance) result = { segment, distance, along };
    }
    return result;
  }

  originalHeight(point: Pick<ContourPoint, "x" | "z">): number | undefined {
    const nearest = this.nearest(point); if (!nearest) return undefined;
    return nearest.segment.a.y + (nearest.segment.b.y - nearest.segment.a.y) * nearest.along;
  }
}

export interface RoundedRim {
  originalHeight(point: ContourPoint): number;
  boundaryHeight(point: ContourPoint): number;
}

/**
 * Lowers only the top band. The quarter-ellipse is flat at the band interior
 * and steep at the exposed lip; X/Z and every lower wall ring stay fixed.
 */
export function roundContourRim(surface: ContourSurface, profile: RimProfile, seed: number, baseHeight: number | ((point: Pick<ContourPoint, "x" | "z">) => number), firstWallAt: number): RoundedRim {
  const sourceSegments = surface.boundary.map(segment => ({ a: { ...segment.a }, b: { ...segment.b } }));
  const original = new Map<string, number>();
  // fairEdges can reuse one ContourPoint object in multiple polygons. Snapshot
  // every XZ before mutation so a repeated reference cannot descend twice.
  for (const polygon of surface.polygons) for (const point of polygon.points) if (!original.has(pointKey(point))) original.set(pointKey(point), point.y);
  for (const segment of sourceSegments) for (const point of [segment.a, segment.b]) if (!original.has(pointKey(point))) original.set(pointKey(point), point.y);
  const variation = profile.variation ?? 0, noiseScale = Math.max(profile.width * 8, 1);
  const requestedDrop = (point: Pick<ContourPoint, "x" | "z">, height: number) => {
    const noise = smoothNoise(seed ^ 0x6d2b79f5, point.x / noiseScale, point.z / noiseScale) * 2 - 1;
    const requested = profile.drop * (1 + noise * variation * .25);
    // Keep a definite interval to the first legacy ring on low supports.
    const lower = typeof baseHeight === "function" ? baseHeight(point) : baseHeight;
    const safeDrop = Math.max(0, height - lower) * firstWallAt * .8;
    return Math.min(requested, safeDrop);
  };
  const index = new BoundaryIndex(sourceSegments, profile.width, point => point.y - requestedDrop(point, point.y)), rounded = new Map<string, number>();
  for (const segment of sourceSegments) for (const point of [segment.a, segment.b]) rounded.set(pointKey(point), point.y - requestedDrop(point, point.y));
  const roundedTop = new Map<string, number>();
  const topHeight = (point: ContourPoint) => {
    const key = pointKey(point), saved = roundedTop.get(key); if (saved !== undefined) return saved;
    const height = original.get(key) ?? point.y, boundary = rounded.get(key); if (boundary !== undefined) { roundedTop.set(key, boundary); return boundary; }
    const nearest = index.nearest(point); if (!nearest || nearest.distance >= profile.width) { roundedTop.set(key, height); return height; }
    const t = nearest.distance / profile.width, amount = 1 - Math.sqrt(Math.max(0, t * (2 - t)));
    const result = height - requestedDrop(point, height) * amount; roundedTop.set(key, result); return result;
  };
  for (const polygon of surface.polygons) for (const point of polygon.points) point.y = topHeight(point);
  for (const segment of surface.boundary) for (const point of [segment.a, segment.b]) point.y = topHeight(point);
  return {
    originalHeight: point => original.get(pointKey(point)) ?? index.originalHeight(point) ?? point.y,
    boundaryHeight: point => {
      const exact = rounded.get(pointKey(point)); if (exact !== undefined) return exact;
      const nearest = index.nearest(point); if (!nearest) return point.y;
      return nearest.segment.roundedA + (nearest.segment.roundedB - nearest.segment.roundedA) * nearest.along;
    },
  };
}
