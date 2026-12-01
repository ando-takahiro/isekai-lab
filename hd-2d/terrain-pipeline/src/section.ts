import type { CaveVolumeLayer, CompiledMesh, SceneView } from "./contracts.ts";
import { sampleCaveAir } from "./cave-volume.ts";

export interface NormalizedSectionPlane { normal: [number, number, number]; offset: number }
type Point = { position: [number, number, number]; field: number };
const MAX_CAP_SAMPLES = 1_000_000, UV_DENSITY = 1.25;

export function normalizeSectionPlane(section: NonNullable<SceneView["section"]>): NormalizedSectionPlane {
  const { normal } = section, length = Math.hypot(...normal);
  if (!normal.every(Number.isFinite) || !Number.isFinite(section.offset) || length < 1e-8) throw new Error("Section: plane must be finite and non-zero");
  return { normal: [normal[0] / length, normal[1] / length, normal[2] / length], offset: section.offset / length };
}

export const sectionDistance = (plane: NormalizedSectionPlane, point: [number, number, number]): number => plane.normal[0] * point[0] + plane.normal[1] * point[1] + plane.normal[2] * point[2] + plane.offset;
export const sectionKeeps = (plane: NormalizedSectionPlane, point: [number, number, number]): boolean => sectionDistance(plane, point) <= 0;

function clipRock(points: Point[]): Point[] {
  const output: Point[] = [];
  for (let index = 0; index < points.length; index++) {
    const a = points[index], b = points[(index + 1) % points.length], aRock = a.field >= 0, bRock = b.field >= 0;
    if (aRock) output.push(a);
    if (aRock !== bRock) {
      const t = a.field / (a.field - b.field);
      output.push({ position: a.position.map((value, axis) => value + (b.position[axis] - value) * t) as [number, number, number], field: 0 });
    }
  }
  return output.filter((point, index) => !index || point.position.some((value, axis) => Math.abs(value - output[index - 1].position[axis]) > 1e-10));
}

/** Approximate render-only rock cross-section; it never enters CompileResult or OBJ export. */
export function buildCaveSectionCap(layer: CaveVolumeLayer, seed: number, authored: NonNullable<SceneView["section"]>): CompiledMesh {
  const plane = normalizeSectionPlane(authored), [nx, ny, nz] = plane.normal;
  if (ny <= 1e-6) throw new Error("Section: cap requires an upward-facing plane");
  const step = layer.voxelSize / 2, countX = Math.ceil((layer.domain.max[0] - layer.domain.min[0]) / step), countZ = Math.ceil((layer.domain.max[2] - layer.domain.min[2]) / step);
  if ((countX + 1) * (countZ + 1) > MAX_CAP_SAMPLES) throw new Error(`Section: cap samples must not exceed ${MAX_CAP_SAMPLES}`);
  const xAt = (index: number) => Math.min(layer.domain.max[0], layer.domain.min[0] + index * step), zAt = (index: number) => Math.min(layer.domain.max[2], layer.domain.min[2] + index * step);
  const nodes: Point[] = [], node = (x: number, z: number) => z * (countX + 1) + x;
  for (let z = 0; z <= countZ; z++) for (let x = 0; x <= countX; x++) {
    const px = xAt(x), pz = zAt(z), py = -(nx * px + nz * pz + plane.offset) / ny, insideY = py >= layer.domain.min[1] && py <= layer.domain.max[1];
    nodes.push({ position: [px, py, pz], field: insideY ? sampleCaveAir(layer, px, py, pz, seed) : -Infinity });
  }
  const material = layer.materials?.wall ?? 1, mesh: CompiledMesh = { id: `${layer.id}-section-cap`, layerId: layer.id, material, surfaceRole: "wall", cameraOccluder: false, positions: [], normals: [], uvs: [], colors: [], indices: [] }, lookup = new Map<string, number>(), epsilon = layer.voxelSize * 2e-3;
  const vertex = (point: Point) => {
    const position = point.position.map((value, axis) => value - plane.normal[axis] * epsilon) as [number, number, number], key = position.map(value => value.toFixed(8)).join(":"), saved = lookup.get(key); if (saved !== undefined) return saved;
    const index = mesh.positions.length / 3; lookup.set(key, index); mesh.positions.push(...position); mesh.normals.push(...plane.normal); mesh.uvs.push(position[0] / UV_DENSITY, position[2] / UV_DENSITY); mesh.colors.push(1, 1, 1, 1); return index;
  };
  for (let z = 0; z < countZ; z++) for (let x = 0; x < countX; x++) {
    const a = nodes[node(x,z)], b = nodes[node(x+1,z)], c = nodes[node(x+1,z+1)], d = nodes[node(x,z+1)];
    for (const source of [[a,b,c],[a,c,d]]) { const polygon = clipRock(source); if (polygon.length < 3) continue; for (let index = 1; index + 1 < polygon.length; index++) { const ids = [vertex(polygon[0]), vertex(polygon[index]), vertex(polygon[index+1])], p = ids.map(id => mesh.positions.slice(id*3,id*3+3)), u = p[1].map((value,axis)=>value-p[0][axis]), v = p[2].map((value,axis)=>value-p[0][axis]), area = Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]); if (area > 1e-10) mesh.indices.push(...ids); } }
  }
  return mesh;
}
