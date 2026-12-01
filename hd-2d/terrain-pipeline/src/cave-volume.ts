import type { CaveRockMass, CaveScenicCutPrimitive, CaveSurfaceRole, CaveVolumeLayer, CaveWalkway, CompiledMesh, MaterialId } from "./contracts.ts";

const MAX_SAMPLES = 2_000_000;
const MAX_CHAMBERS = 32, MAX_RIFTS = 16, MAX_RIFT_POINTS = 128;
const MAX_VIEW_CORES = 16, MAX_ROCK_VOLUMES = 96;
const MAX_SCENIC_CUTS = 32;
const MAX_ROCK_MASSES = 16, MAX_ROCK_POINTS = 32;
const MAX_WALKWAYS = 16, MAX_WALKWAY_POINTS = 32, MAX_MASS_SECTION_POINTS = 12;
const UV_DENSITY = 1.25;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const fail = (message: string): never => { throw new Error(`CaveVolume: ${message}`); };
type Vec3 = [number, number, number];
type Vec2 = [number, number];
type SurfacePoint = { position: Vec3; normal: Vec3 };
type PreparedBox = { center: Vec3; halfSize: Vec3; roundness: number; c: number; s: number; extentX: number; extentZ: number; boundPad: number };
type PreparedRockMass = { source: CaveRockMass; min: Vec3; max: Vec3; boundPad: number };
type PreparedSampling = { chambers: PreparedBox[]; rockVolumes: PreparedBox[]; rockMasses: PreparedRockMass[] };

const hash = (seed: number, x: number, y: number, z: number) => { let h = (seed | 0) ^ Math.imul(x, 374761393) ^ Math.imul(y, 1103515245) ^ Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const smooth = (value: number) => value * value * (3 - 2 * value);
function noise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), tx = smooth(x - ix), ty = smooth(y - iy), tz = smooth(z - iz);
  const at = (dx: number, dy: number, dz: number) => hash(seed, ix + dx, iy + dy, iz + dz) * 2 - 1;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(mix(at(0,0,0), at(1,0,0), tx), mix(at(0,1,0), at(1,1,0), tx), ty), mix(mix(at(0,0,1), at(1,0,1), tx), mix(at(0,1,1), at(1,1,1), tx), ty), tz);
}
const vector = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every(finite);
const vector2 = (value: unknown): value is Vec2 => Array.isArray(value) && value.length === 2 && value.every(finite);

function orient(a: Vec2, b: Vec2, c: Vec2): number { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
function onSegment(a: Vec2, b: Vec2, point: Vec2): boolean { return Math.abs(orient(a, b, point)) < 1e-10 && point[0] >= Math.min(a[0], b[0]) - 1e-10 && point[0] <= Math.max(a[0], b[0]) + 1e-10 && point[1] >= Math.min(a[1], b[1]) - 1e-10 && point[1] <= Math.max(a[1], b[1]) + 1e-10; }
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const abC = orient(a,b,c), abD = orient(a,b,d), cdA = orient(c,d,a), cdB = orient(c,d,b);
  if (((abC > 0 && abD < 0) || (abC < 0 && abD > 0)) && ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))) return true;
  return (Math.abs(abC) < 1e-10 && onSegment(a,b,c)) || (Math.abs(abD) < 1e-10 && onSegment(a,b,d)) || (Math.abs(cdA) < 1e-10 && onSegment(c,d,a)) || (Math.abs(cdB) < 1e-10 && onSegment(c,d,b));
}
function validSimplePolygon(points: Vec2[]): boolean {
  if (points.length < 3 || points.length > MAX_ROCK_POINTS || !points.every(vector2)) return false;
  let area = 0; for (let index = 0; index < points.length; index++) { const a = points[index], b = points[(index + 1) % points.length]; if (Math.hypot(b[0]-a[0],b[1]-a[1]) < 1e-8) return false; area += a[0]*b[1]-a[1]*b[0]; }
  if (Math.abs(area) < 1e-8) return false;
  for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
    if (b === a + 1 || (a === 0 && b === points.length - 1)) continue;
    if (segmentsIntersect(points[a], points[(a+1)%points.length], points[b], points[(b+1)%points.length])) return false;
  }
  return true;
}

export function validateCaveVolume(layer: CaveVolumeLayer): void {
  if (!layer || layer.type !== "cave-volume") fail("type must be cave-volume");
  if (!layer.domain || !vector(layer.domain.min) || !vector(layer.domain.max) || layer.domain.min.some((value, axis) => value >= layer.domain.max[axis])) fail("domain must have finite increasing bounds");
  if (!finite(layer.voxelSize) || layer.voxelSize <= 0 || layer.voxelSize > 5) fail("voxelSize must be >0..5");
  if (!finite(layer.chunkSize) || layer.chunkSize < layer.voxelSize || layer.chunkSize > 100) fail("chunkSize must be between voxelSize and 100");
  const counts = layer.domain.max.map((value, axis) => Math.ceil((value - layer.domain.min[axis]) / layer.voxelSize) + 1);
  if (counts.reduce((product, value) => product * value, 1) > MAX_SAMPLES) fail(`sample count must not exceed ${MAX_SAMPLES}`);
  if (!Array.isArray(layer.chambers) || !Array.isArray(layer.rifts) || (!layer.chambers.length && !layer.rifts.length)) fail("at least one chamber or rift is required");
  if (layer.chambers.length > MAX_CHAMBERS || layer.rifts.length > MAX_RIFTS) fail(`features must not exceed ${MAX_CHAMBERS} chambers or ${MAX_RIFTS} rifts`);
  if (layer.viewCores !== undefined && (!Array.isArray(layer.viewCores) || layer.viewCores.length > MAX_VIEW_CORES)) fail(`viewCores must be an array with at most ${MAX_VIEW_CORES} cores`);
  if (layer.scenicCuts !== undefined && (!layer.scenicCuts || !Array.isArray(layer.scenicCuts.primitives) || layer.scenicCuts.primitives.length > MAX_SCENIC_CUTS)) fail(`scenicCuts primitives must be an array with at most ${MAX_SCENIC_CUTS} cuts`);
  if (layer.rockVolumes !== undefined && (!Array.isArray(layer.rockVolumes) || layer.rockVolumes.length > MAX_ROCK_VOLUMES)) fail(`rockVolumes must be an array with at most ${MAX_ROCK_VOLUMES} volumes`);
  if (layer.rockMasses !== undefined && (!Array.isArray(layer.rockMasses) || layer.rockMasses.length > MAX_ROCK_MASSES)) fail(`rockMasses must be an array with at most ${MAX_ROCK_MASSES} masses`);
  if (layer.walkways !== undefined && (!Array.isArray(layer.walkways) || layer.walkways.length > MAX_WALKWAYS)) fail(`walkways must be an array with at most ${MAX_WALKWAYS} paths`);
  const ids = new Set<string>();
  for (const chamber of layer.chambers) {
    if (!chamber || typeof chamber.id !== "string" || !chamber.id || ids.has(chamber.id)) fail("feature ids must be unique non-empty strings"); ids.add(chamber.id);
    if (!vector(chamber.center) || !vector(chamber.halfSize) || chamber.halfSize.some(value => value <= 0) || !finite(chamber.roundness) || chamber.roundness < 0 || chamber.roundness > Math.min(...chamber.halfSize) || (chamber.yaw !== undefined && !finite(chamber.yaw))) fail(`chamber ${chamber.id} is invalid`);
  }
  for (const rift of layer.rifts) {
    if (!rift || typeof rift.id !== "string" || !rift.id || ids.has(rift.id)) fail("feature ids must be unique non-empty strings"); ids.add(rift.id);
    if (!Array.isArray(rift.path) || rift.path.length < 2 || rift.path.length > MAX_RIFT_POINTS || !rift.path.every(vector) || !vector(rift.radii) || rift.radii.some(value => value <= 0)) fail(`rift ${rift.id} is invalid`);
  }
  for (const core of layer.viewCores ?? []) {
    if (!core || typeof core.id !== "string" || !core.id || ids.has(core.id)) fail("feature ids must be unique non-empty strings"); ids.add(core.id);
    if (!Array.isArray(core.path) || core.path.length < 2 || core.path.length > MAX_RIFT_POINTS || !core.path.every(vector) || !vector(core.radii) || core.radii.some(value => value <= 0)) fail(`viewCore ${core.id} is invalid`);
  }
  if (layer.scenicCuts) {
    const cuts = layer.scenicCuts;
    if (!finite(cuts.ceilingY) || cuts.ceilingY < layer.domain.min[1] || cuts.ceilingY > layer.domain.max[1]) fail("scenicCuts ceilingY must be within the finite domain Y bounds");
    for (const primitive of cuts.primitives) {
      if (!primitive || typeof primitive.id !== "string" || !primitive.id || ids.has(primitive.id)) fail("feature ids must be unique non-empty strings"); ids.add(primitive.id);
      if (primitive.kind === "wedge") {
        if (!vector(primitive.bottom) || !vector(primitive.top) || !vector2(primitive.bottomHalfSize) || !vector2(primitive.topHalfSize)) fail(`scenic wedge ${primitive.id} is invalid`);
        const height = primitive.top[1] - primitive.bottom[1], roundness = primitive.roundness ?? 0;
        if (primitive.bottomHalfSize.some(value => value <= 0 || value > 100) || primitive.topHalfSize.some(value => value <= 0 || value > 100) || primitive.topHalfSize.some((value, axis) => value < primitive.bottomHalfSize[axis]) || !finite(height) || height <= 0 || height > 100 || (primitive.yaw !== undefined && !finite(primitive.yaw)) || !finite(roundness) || roundness < 0 || roundness > Math.min(height / 2, ...primitive.bottomHalfSize, ...primitive.topHalfSize)) fail(`scenic wedge ${primitive.id} is invalid`);
      } else if (primitive.kind === "ellipsoid") {
        if (!vector(primitive.center) || !vector(primitive.radii) || primitive.radii.some(value => value <= 0 || value > 100) || (primitive.yaw !== undefined && !finite(primitive.yaw))) fail(`scenic ellipsoid ${primitive.id} is invalid`);
      } else fail("scenic cut has an unsupported kind");
    }
  }
  for (const volume of layer.rockVolumes ?? []) {
    if (!volume || typeof volume.id !== "string" || !volume.id || ids.has(volume.id)) fail("feature ids must be unique non-empty strings"); ids.add(volume.id);
    if (!vector(volume.center) || !vector(volume.halfSize) || volume.halfSize.some(value => value <= 0) || !finite(volume.roundness) || volume.roundness < 0 || volume.roundness > Math.min(...volume.halfSize) || (volume.yaw !== undefined && !finite(volume.yaw))) fail(`rockVolume ${volume.id} is invalid`);
  }
  for (const mass of layer.rockMasses ?? []) {
    if (!mass || typeof mass.id !== "string" || !mass.id || ids.has(mass.id)) fail("feature ids must be unique non-empty strings"); ids.add(mass.id);
    const halfThickness = (mass.top - mass.bottom) / 2, bevel = mass.bevel ?? 0, expand = mass.baseExpand ?? 0;
    if (!Array.isArray(mass.footprint) || !validSimplePolygon(mass.footprint)) fail(`rockMass ${mass.id} footprint must be a nondegenerate simple polygon with 3..${MAX_ROCK_POINTS} points`);
    if (!finite(mass.bottom) || !finite(mass.top) || mass.top <= mass.bottom) fail(`rockMass ${mass.id} requires finite top > bottom`);
    if (!finite(bevel) || bevel < 0 || bevel > Math.min(5, halfThickness)) fail(`rockMass ${mass.id} bevel is invalid`);
    if (!finite(expand) || expand < 0 || expand > 6) fail(`rockMass ${mass.id} baseExpand must be 0..6`);
    if (mass.section !== undefined) {
      if (!Array.isArray(mass.section) || mass.section.length < 2 || mass.section.length > MAX_MASS_SECTION_POINTS) fail(`rockMass ${mass.id} section must contain 2..${MAX_MASS_SECTION_POINTS} points`);
      for (let index = 0; index < mass.section.length; index++) { const knot = mass.section[index]; if (!knot || !finite(knot.at) || knot.at < 0 || knot.at > 1 || (index > 0 && knot.at <= mass.section[index-1].at) || !finite(knot.offset) || knot.offset < -12 || knot.offset > 12) fail(`rockMass ${mass.id} section must have strictly increasing finite at values and offsets in -12..12`); }
      if (mass.section[0].at !== 0 || mass.section[mass.section.length-1].at !== 1) fail(`rockMass ${mass.id} section endpoints must be exactly 0 and 1`);
    }
  }
  for (const walkway of layer.walkways ?? []) {
    if (!walkway || typeof walkway.id !== "string" || !walkway.id || ids.has(walkway.id)) fail("feature ids must be unique non-empty strings"); ids.add(walkway.id);
    if (!Array.isArray(walkway.points) || walkway.points.length < 2 || walkway.points.length > MAX_WALKWAY_POINTS || !walkway.points.every(vector)) fail(`walkway ${walkway.id} points must contain 2..${MAX_WALKWAY_POINTS} finite points`);
    for (let index = 0; index + 1 < walkway.points.length; index++) if (Math.hypot(walkway.points[index+1][0]-walkway.points[index][0], walkway.points[index+1][2]-walkway.points[index][2]) < 1e-8) fail(`walkway ${walkway.id} must have nonzero XZ segments`);
    if (!finite(walkway.width) || walkway.width <= 0 || walkway.width > 20) fail(`walkway ${walkway.id} width must be >0..20`);
    if (walkway.laneWidth !== undefined && (!finite(walkway.laneWidth) || walkway.laneWidth <= 0 || walkway.laneWidth > walkway.width)) fail(`walkway ${walkway.id} laneWidth must be >0 and <= width`);
    if (!finite(walkway.headroom) || walkway.headroom <= 0 || walkway.headroom > 10) fail(`walkway ${walkway.id} headroom must be >0..10`);
    if (walkway.surface !== "terrain" && walkway.surface !== "clearance") fail(`walkway ${walkway.id} surface must be terrain or clearance`);
  }
  if (layer.blend !== undefined && (!finite(layer.blend) || layer.blend < 0 || layer.blend > 10)) fail("blend must be 0..10");
  if (layer.warp !== undefined && (!finite(layer.warp.amplitude) || layer.warp.amplitude < 0 || layer.warp.amplitude > layer.voxelSize * 2 || !finite(layer.warp.scale) || layer.warp.scale <= 0 || layer.warp.scale > 100)) fail("warp amplitude/scale is invalid");
  if (layer.surfaceRelief !== undefined) {
    const relief = layer.surfaceRelief;
    if (!relief || !finite(relief.scale) || relief.scale <= 0 || relief.scale > 10) fail("surfaceRelief scale must be >0..10");
    for (const [name, amplitude] of [["floorAmplitude", relief.floorAmplitude], ["wallAmplitude", relief.wallAmplitude], ["ceilingAmplitude", relief.ceilingAmplitude]] as const) if (!finite(amplitude) || amplitude < 0 || amplitude > layer.voxelSize) fail(`surfaceRelief ${name} must be 0..voxelSize`);
    if (relief.ridged !== undefined && (!finite(relief.ridged) || relief.ridged < 0 || relief.ridged > 1)) fail("surfaceRelief ridged must be 0..1");
    if (relief.protection !== undefined && (!finite(relief.protection) || relief.protection < 0 || relief.protection > 2)) fail("surfaceRelief protection must be 0..2");
  }
  for (const material of Object.values(layer.materials ?? {})) if (material !== undefined && (!Number.isInteger(material) || material < 1 || material > 5)) fail("materials must be non-empty material ids");
}

function roundedBox(point: Vec3, center: Vec3, halfSize: Vec3, roundness: number, yaw = 0): number {
  const dx=point[0]-center[0],dz=point[2]-center[2],c=Math.cos(yaw),s=Math.sin(yaw),lx=dx*c+dz*s,ly=point[1]-center[1],lz=-dx*s+dz*c;
  const qx=Math.abs(lx)-Math.max(0,halfSize[0]-roundness),qy=Math.abs(ly)-Math.max(0,halfSize[1]-roundness),qz=Math.abs(lz)-Math.max(0,halfSize[2]-roundness);
  return Math.hypot(Math.max(qx,0),Math.max(qy,0),Math.max(qz,0))+Math.min(Math.max(qx,qy,qz),0)-roundness;
}
function prepareBox(source:{center:Vec3;halfSize:Vec3;roundness:number;yaw?:number}):PreparedBox{const yaw=source.yaw??0,c=Math.cos(yaw),s=Math.sin(yaw),extentX=Math.abs(c)*source.halfSize[0]+Math.abs(s)*source.halfSize[2],extentZ=Math.abs(s)*source.halfSize[0]+Math.abs(c)*source.halfSize[2],boundPad=1e-12*(1+Math.max(Math.abs(source.center[0]),Math.abs(source.center[1]),Math.abs(source.center[2]))+Math.max(extentX,source.halfSize[1],extentZ));return{center:source.center,halfSize:source.halfSize,roundness:source.roundness,c,s,extentX,extentZ,boundPad};}
function preparedBoxDistance(point:Vec3,box:PreparedBox):number{const dx=point[0]-box.center[0],dz=point[2]-box.center[2],lx=dx*box.c+dz*box.s,ly=point[1]-box.center[1],lz=-dx*box.s+dz*box.c,qx=Math.abs(lx)-Math.max(0,box.halfSize[0]-box.roundness),qy=Math.abs(ly)-Math.max(0,box.halfSize[1]-box.roundness),qz=Math.abs(lz)-Math.max(0,box.halfSize[2]-box.roundness);return Math.hypot(Math.max(qx,0),Math.max(qy,0),Math.max(qz,0))+Math.min(Math.max(qx,qy,qz),0)-box.roundness;}
function prepareRockMass(source: CaveRockMass): PreparedRockMass {
  const sectionExpand = Math.max(0, ...(source.section ?? []).map(point => point.offset));
  const expand = (source.baseExpand ?? 0) + sectionExpand;
  const xs = source.footprint.map(point => point[0]), zs = source.footprint.map(point => point[1]);
  const min: Vec3 = [Math.min(...xs) - expand, source.bottom, Math.min(...zs) - expand];
  const max: Vec3 = [Math.max(...xs) + expand, source.top, Math.max(...zs) + expand];
  const boundPad = 1e-12 * (1 + Math.max(...min.map(Math.abs), ...max.map(Math.abs)));
  return { source, min, max, boundPad };
}
function prepareSampling(layer:CaveVolumeLayer):PreparedSampling{return{chambers:layer.chambers.map(prepareBox),rockVolumes:(layer.rockVolumes??[]).map(prepareBox),rockMasses:(layer.rockMasses??[]).map(prepareRockMass)};}
function riftDistance(point: Vec3, path: Vec3[], radii: Vec3): number {
  let best = Infinity;
  for (let index = 0; index + 1 < path.length; index++) {
    const a = path[index], b = path[index + 1], p = point.map((value, axis) => value / radii[axis]) as Vec3, aa = a.map((value, axis) => value / radii[axis]) as Vec3, bb = b.map((value, axis) => value / radii[axis]) as Vec3;
    const d = bb.map((value, axis) => value - aa[axis]) as Vec3, length = d.reduce((sum, value) => sum + value * value, 0), t = length ? Math.max(0, Math.min(1, d.reduce((sum, value, axis) => sum + value * (p[axis] - aa[axis]), 0) / length)) : 0;
    best = Math.min(best, Math.hypot(...p.map((value, axis) => value - aa[axis] - d[axis] * t)) - 1);
  }
  return best * Math.min(...radii);
}
function polygonDistance(point: Vec2, polygon: Vec2[]): number {
  let distanceSquared = Infinity, inside = false;
  for (let index = 0, prior = polygon.length - 1; index < polygon.length; prior = index++) {
    const a = polygon[prior], b = polygon[index], dx = b[0] - a[0], dz = b[1] - a[1], length = dx*dx + dz*dz, t = length ? Math.max(0, Math.min(1, ((point[0]-a[0])*dx + (point[1]-a[1])*dz) / length)) : 0, qx = point[0]-a[0]-dx*t, qz = point[1]-a[1]-dz*t;
    distanceSquared = Math.min(distanceSquared, qx*qx + qz*qz);
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0]-a[0]) * (point[1]-a[1]) / (b[1]-a[1]) + a[0]) inside = !inside;
  }
  return Math.sqrt(distanceSquared) * (inside ? -1 : 1);
}
function rockMassDistance(point: Vec3, mass: CaveRockMass): number {
  const height = mass.top - mass.bottom, halfHeight = height / 2, centreY = (mass.top + mass.bottom) / 2, at = Math.max(0, Math.min(1, (point[1] - mass.bottom) / height)), down = 1 - at, expansion = (mass.baseExpand ?? 0) * down + (mass.section ? massSectionOffset(mass.section, at) : 0), bevel = mass.bevel ?? 0;
  const horizontal = polygonDistance([point[0], point[2]], mass.footprint) - expansion + bevel, vertical = Math.abs(point[1] - centreY) - (halfHeight - bevel), ox = Math.max(horizontal, 0), oy = Math.max(vertical, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(horizontal, vertical), 0) - bevel;
}
function massSectionOffset(section: NonNullable<CaveRockMass["section"]>, at: number): number {
  let index = 0; while (index + 1 < section.length - 1 && at > section[index+1].at) index++;
  const a = section[index], b = section[index+1], raw = (at - a.at) / (b.at - a.at), t = Math.max(0, Math.min(1, raw)), eased = smooth(t);
  return a.offset + (b.offset - a.offset) * eased;
}
function walkwaySample(point: Vec3, walkway: CaveWalkway): { horizontal: number; height: number } {
  let bestDistance = Infinity, bestHeight = walkway.points[0][1];
  for (let index = 0; index + 1 < walkway.points.length; index++) { const a = walkway.points[index], b = walkway.points[index+1], dx = b[0]-a[0], dz = b[2]-a[2], length = dx*dx+dz*dz, t = Math.max(0, Math.min(1, ((point[0]-a[0])*dx+(point[2]-a[2])*dz)/length)), qx = point[0]-a[0]-dx*t, qz = point[2]-a[2]-dz*t, distance = Math.hypot(qx,qz); if (distance < bestDistance) { bestDistance = distance; bestHeight = a[1]+(b[1]-a[1])*t; } }
  return { horizontal: bestDistance - walkway.width / 2, height: bestHeight };
}

/** Signed distance to the nearest protected 3D view core; negative is protected air. */
export function sampleCaveViewCore(layer: CaveVolumeLayer, x: number, y: number, z: number): number {
  let field = Infinity;
  for (const core of layer.viewCores ?? []) field = Math.min(field, riftDistance([x, y, z], core.path, core.radii));
  return field;
}
/** Signed field for bounded scenic air; the ceiling cap keeps these cuts inside the cave volume. */
export function sampleCaveScenicCuts(layer: CaveVolumeLayer, x: number, y: number, z: number): number {
  const cuts = layer.scenicCuts;
  if (!cuts?.primitives.length) return Infinity;
  let field = Infinity;
  for (const primitive of cuts.primitives) field = Math.min(field, Math.max(scenicPrimitiveDistance(primitive, [x, y, z]), y - cuts.ceilingY));
  return field;
}
function scenicPrimitiveDistance(primitive: CaveScenicCutPrimitive, point: Vec3): number {
  if (primitive.kind === "ellipsoid") {
    const yaw = primitive.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw), dx = point[0] - primitive.center[0], dz = point[2] - primitive.center[2], local: Vec3 = [dx*c + dz*s, point[1] - primitive.center[1], -dx*s + dz*c];
    return (Math.hypot(...local.map((value, axis) => value / primitive.radii[axis])) - 1) * Math.min(...primitive.radii);
  }
  const height = primitive.top[1] - primitive.bottom[1], at = Math.max(0, Math.min(1, (point[1] - primitive.bottom[1]) / height)), centerX = primitive.bottom[0] + (primitive.top[0] - primitive.bottom[0]) * at, centerZ = primitive.bottom[2] + (primitive.top[2] - primitive.bottom[2]) * at, halfX = primitive.bottomHalfSize[0] + (primitive.topHalfSize[0] - primitive.bottomHalfSize[0]) * at, halfZ = primitive.bottomHalfSize[1] + (primitive.topHalfSize[1] - primitive.bottomHalfSize[1]) * at, roundness = primitive.roundness ?? 0, yaw = primitive.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw), dx = point[0] - centerX, dz = point[2] - centerZ, lx = dx*c + dz*s, lz = -dx*s + dz*c;
  const qx = Math.abs(lx) - (halfX - roundness), qy = Math.max(primitive.bottom[1] - point[1], point[1] - primitive.top[1]) + roundness, qz = Math.abs(lz) - (halfZ - roundness);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - roundness;
}
const smoothMin = (a: number, b: number, radius: number) => { if (!Number.isFinite(a)) return b; if (!Number.isFinite(b)) return a; if (!radius) return Math.min(a, b); const h = Math.max(0, Math.min(1, .5 + .5 * (b - a) / radius)); return b + (a - b) * h - radius * h * (1 - h); };

/** Negative is authored air; positive is solid rock. */
export function sampleCaveAir(layer: CaveVolumeLayer, x: number, y: number, z: number, seed: number): number {
  return sampleCaveAirPrepared(layer,x,y,z,seed);
}
function sampleCaveAirPrepared(layer:CaveVolumeLayer,x:number,y:number,z:number,seed:number,prepared?:PreparedSampling):number{
  let px = x, pz = z;
  if (layer.warp?.amplitude) { const scale = layer.warp.scale; px += noise3(seed ^ 0x4f1bbcdc, x / scale, y / scale, z / scale) * layer.warp.amplitude; pz += noise3(seed ^ 0x68bc21eb, x / scale + 19.7, y / scale - 7.3, z / scale + 4.1) * layer.warp.amplitude; }
  const point: Vec3 = [px, y, pz], blend = layer.blend ?? 0; let field = Infinity;
  if(prepared)for(const chamber of prepared.chambers)field=smoothMin(field,preparedBoxDistance(point,chamber),blend);
  else for (const chamber of layer.chambers) field = smoothMin(field, roundedBox(point, chamber.center, chamber.halfSize, chamber.roundness, chamber.yaw), blend);
  for (const rift of layer.rifts) field = smoothMin(field, riftDistance(point, rift.path, rift.radii), blend);
  if(prepared)for(const mass of prepared.rockMasses){
    const ox=Math.max(mass.min[0]-point[0],point[0]-mass.max[0],0),oy=Math.max(mass.min[1]-point[1],point[1]-mass.max[1],0),oz=Math.max(mass.min[2]-point[2],point[2]-mass.max[2],0);
    if((ox!==0||oy!==0||oz!==0)&&-Math.max(0,Math.hypot(ox,oy,oz)-mass.boundPad)<=field)continue;
    field=Math.max(field,-rockMassDistance(point,mass.source));
  }
  else if (layer.rockMasses?.length) for (const mass of layer.rockMasses) field = Math.max(field, -rockMassDistance(point, mass));
  if(prepared)for(const volume of prepared.rockVolumes){const ox=Math.max(Math.abs(point[0]-volume.center[0])-volume.extentX-volume.boundPad,0),oy=Math.max(Math.abs(point[1]-volume.center[1])-volume.halfSize[1]-volume.boundPad,0),oz=Math.max(Math.abs(point[2]-volume.center[2])-volume.extentZ-volume.boundPad,0);if((ox!==0||oy!==0||oz!==0)&&-Math.hypot(ox,oy,oz)<=field)continue;field=Math.max(field,-preparedBoxDistance(point,volume));}
  else if (layer.rockVolumes?.length) for (const volume of layer.rockVolumes) field = Math.max(field, -roundedBox(point, volume.center, volume.halfSize, volume.roundness, volume.yaw));
  if (layer.scenicCuts?.primitives.length) field = Math.min(field, sampleCaveScenicCuts(layer, x, y, z));
  if (layer.viewCores?.length) field = Math.min(field, sampleCaveViewCore(layer, x, y, z));
  if (layer.walkways?.length) {
    const authoredPoint: Vec3 = [x,y,z];
    for (const walkway of layer.walkways) if (walkway.surface === "terrain") { const route = walkwaySample(authoredPoint, walkway), support = Math.max(route.horizontal, y - route.height); field = Math.max(field, -support); }
    for (const walkway of layer.walkways) { const route = walkwaySample(authoredPoint, walkway), clearance = Math.max(route.horizontal, Math.abs(y - (route.height + walkway.headroom / 2)) - walkway.headroom / 2); field = Math.min(field, clearance); }
  }
  return field;
}

function gradient(layer: CaveVolumeLayer, point: Vec3, seed: number, prepared?:PreparedSampling): Vec3 {
  const e = layer.voxelSize * .2, axis = (dx: number, dy: number, dz: number) => sampleCaveAirPrepared(layer, point[0] + dx, point[1] + dy, point[2] + dz, seed,prepared) - sampleCaveAirPrepared(layer, point[0] - dx, point[1] - dy, point[2] - dz, seed,prepared);
  const value: Vec3 = [axis(e,0,0), axis(0,e,0), axis(0,0,e)], length = Math.hypot(...value) || 1;
  return [-value[0] / length, -value[1] / length, -value[2] / length]; // rock into air
}

const normalize3 = (value: Vec3): Vec3 => { const length = Math.hypot(...value) || 1; return value.map(item => item / length) as Vec3; };
const surfaceKey = (point: Vec3): string => point.map(value => value.toFixed(12)).join(":");

function recomputeSharedNormals(triangles: SurfacePoint[][]): void {
  const sums = new Map<SurfacePoint, Vec3>();
  for (const triangle of triangles) {
    const [a,b,c] = triangle.map(point => point.position), u = b.map((value, axis) => value-a[axis]) as Vec3, v = c.map((value, axis) => value-a[axis]) as Vec3;
    // Extracted triangles use left-handed winding; negate the usual cross product
    // so the accumulated normal points from rock into air.
    const normal: Vec3 = [-(u[1]*v[2]-u[2]*v[1]), -(u[2]*v[0]-u[0]*v[2]), -(u[0]*v[1]-u[1]*v[0])];
    for (const point of triangle) { const sum = sums.get(point) ?? [0,0,0]; sum[0]+=normal[0]; sum[1]+=normal[1]; sum[2]+=normal[2]; sums.set(point,sum); }
  }
  for (const [point,sum] of sums) point.normal = normalize3(sum);
}

function reliefProtected(layer: CaveVolumeLayer, point: Vec3, amplitude: number): boolean {
  const margin = (layer.surfaceRelief?.protection ?? layer.voxelSize * .35) + amplitude;
  if (sampleCaveViewCore(layer, ...point) <= margin) return true;
  for (const walkway of layer.walkways ?? []) {
    const route = walkwaySample(point, walkway);
    if (route.horizontal <= margin && point[1] >= route.height-margin && point[1] <= route.height+walkway.headroom+margin) return true;
  }
  return false;
}

/** One uniform, globally shared 1-to-4 pass followed by bounded world-space relief. */
function refineSurface(layer: CaveVolumeLayer, triangles: SurfacePoint[][], seed: number): SurfacePoint[][] {
  const canonical = new Map<string, SurfacePoint>(), edgeMidpoints = new Map<string, SurfacePoint>();
  const shared = (point: SurfacePoint) => { const key = surfaceKey(point.position), saved = canonical.get(key); if (saved) return saved; const copy = { position: [...point.position] as Vec3, normal: [...point.normal] as Vec3 }; canonical.set(key,copy); return copy; };
  const midpoint = (a: SurfacePoint,b: SurfacePoint) => { const ak=surfaceKey(a.position),bk=surfaceKey(b.position),key=ak<bk?`${ak}|${bk}`:`${bk}|${ak}`,saved=edgeMidpoints.get(key); if(saved)return saved; const point={position:a.position.map((value,axis)=>(value+b.position[axis])*.5) as Vec3,normal:normalize3(a.normal.map((value,axis)=>value+b.normal[axis]) as Vec3)}; edgeMidpoints.set(key,point); canonical.set(surfaceKey(point.position),point); return point; };
  const refined: SurfacePoint[][] = [];
  for (const source of triangles) {
    const a=shared(source[0]),b=shared(source[1]),c=shared(source[2]),ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
    refined.push([a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]);
  }
  recomputeSharedNormals(refined);
  const relief=layer.surfaceRelief!, ridged=relief.ridged??.55;
  for (const point of canonical.values()) {
    const role:CaveSurfaceRole=point.normal[1]>.45?"floor":point.normal[1]<-.45?"ceiling":"wall", amplitude=role==="floor"?relief.floorAmplitude:role==="ceiling"?relief.ceilingAmplitude:relief.wallAmplitude;
    if (!amplitude || reliefProtected(layer,point.position,amplitude)) continue;
    const [x,y,z]=point.position, scale=relief.scale;
    const broad=noise3(seed^0x51f15e37,x/scale,y/scale,z/scale), middle=noise3(seed^0x2ac47d91,x/(scale*.47)+11.3,y/(scale*.47)-7.1,z/(scale*.47)+3.7), fine=noise3(seed^0x7e21b4c3,x/(scale*.23)-5.2,y/(scale*.23)+2.9,z/(scale*.23)+13.1);
    const signed=broad*.58+middle*.28+fine*.14, ridge=(1-2*Math.abs(middle))*.72+(1-2*Math.abs(fine))*.28, amount=Math.max(-1,Math.min(1,signed*(1-ridged)+ridge*ridged))*amplitude;
    point.position=point.position.map((value,axis)=>value+point.normal[axis]*amount) as Vec3;
  }
  recomputeSharedNormals(refined);
  return refined;
}

/** Compiles one scalar cavity boundary into deterministic XZ chunk/role meshes. */
export function compileCaveVolume(layer: CaveVolumeLayer, seed: number): CompiledMesh[] {
  validateCaveVolume(layer);
  const prepared=prepareSampling(layer);
  const counts = layer.domain.max.map((value, axis) => Math.ceil((value - layer.domain.min[axis]) / layer.voxelSize)) as Vec3;
  const coords = (axis: number, index: number) => Math.min(layer.domain.max[axis], layer.domain.min[axis] + index * layer.voxelSize);
  const nx = counts[0] + 1, ny = counts[1] + 1, nz = counts[2] + 1, values = new Float64Array(nx * ny * nz), node = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  // Keep authored zero planes away from lattice vertices; this avoids duplicate
  // or near-zero tetra faces while moving the surface by <0.1% of one voxel.
  const isoBias = layer.voxelSize * 1e-3;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) values[node(x,y,z)] = sampleCaveAirPrepared(layer, coords(0,x), coords(1,y), coords(2,z), seed,prepared) - isoBias;
  const cornerBits: Vec3[] = [[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]], tetra = [[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];
  const edgePoints = new Map<string, SurfacePoint>(), groups = new Map<string, { role: CaveSurfaceRole; material: MaterialId; cx: number; cz: number; triangles: SurfacePoint[][] }>(), rawTriangles: SurfacePoint[][] = [];
  const intersection = (ids: number[], points: Vec3[], fields: number[], a: number, b: number) => {
    const ia = ids[a], ib = ids[b], key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`, saved = edgePoints.get(key); if (saved) return saved;
    const t = fields[a] / (fields[a] - fields[b]), position = points[a].map((value, axis) => value + (points[b][axis] - value) * t) as Vec3, result = { position, normal: gradient(layer, position, seed,prepared) }; edgePoints.set(key, result); return result;
  };
  const groupTriangle = (triangle: SurfacePoint[]) => {
    const a = triangle[0].position, b = triangle[1].position, c = triangle[2].position, average = triangle.reduce((sum,p)=>sum.map((value,axis)=>value+p.normal[axis]/3) as Vec3,[0,0,0] as Vec3);
    const role: CaveSurfaceRole = average[1] > .45 ? "floor" : average[1] < -.45 ? "ceiling" : "wall", material = layer.materials?.[role] ?? 1, centroidX = (a[0]+b[0]+c[0])/3, centroidZ = (a[2]+b[2]+c[2])/3, cx = Math.floor((centroidX-layer.domain.min[0])/layer.chunkSize), cz = Math.floor((centroidZ-layer.domain.min[2])/layer.chunkSize), key = `${role}:${material}:${cx}:${cz}`;
    const group = groups.get(key) ?? { role, material, cx, cz, triangles: [] }; group.triangles.push(triangle); groups.set(key, group);
  };
  const emit = (triangle: SurfacePoint[]) => {
    const a=triangle[0].position,b=triangle[1].position,c=triangle[2].position,u=b.map((value,axis)=>value-a[axis]) as Vec3,v=c.map((value,axis)=>value-a[axis]) as Vec3,cross:Vec3=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],average=triangle.reduce((sum,p)=>sum.map((value,axis)=>value+p.normal[axis]/3) as Vec3,[0,0,0] as Vec3);
    if(cross[0]*average[0]+cross[1]*average[1]+cross[2]*average[2]>0)[triangle[1],triangle[2]]=[triangle[2],triangle[1]]; // LH face follows rock->air normal
    if(layer.surfaceRelief)rawTriangles.push(triangle);else groupTriangle(triangle);
  };
  for (let z=0;z<counts[2];z++) for (let y=0;y<counts[1];y++) for (let x=0;x<counts[0];x++) {
    const ids=cornerBits.map(([dx,dy,dz])=>node(x+dx,y+dy,z+dz)), points=cornerBits.map(([dx,dy,dz])=>[coords(0,x+dx),coords(1,y+dy),coords(2,z+dz)] as Vec3), fields=ids.map(id=>values[id]);
    for (const vertices of tetra) { const inside=vertices.filter(i=>fields[i]<0), outside=vertices.filter(i=>fields[i]>=0); if (!inside.length||!outside.length) continue; const cut: SurfacePoint[]=[]; for(const a of inside) for(const b of outside) cut.push(intersection(ids,points,fields,a,b));
      if(cut.length===3) emit(cut); else if(cut.length===4){ const centre=cut.reduce((sum,p)=>sum.map((v,i)=>v+p.position[i]/4) as Vec3,[0,0,0] as Vec3), n=cut[0].normal, helper:Vec3=Math.abs(n[1])<.9?[0,1,0]:[1,0,0], tangent:Vec3=[n[1]*helper[2]-n[2]*helper[1],n[2]*helper[0]-n[0]*helper[2],n[0]*helper[1]-n[1]*helper[0]], bitangent:Vec3=[n[1]*tangent[2]-n[2]*tangent[1],n[2]*tangent[0]-n[0]*tangent[2],n[0]*tangent[1]-n[1]*tangent[0]]; cut.sort((p,q)=>Math.atan2(p.position.reduce((s,v,i)=>s+(v-centre[i])*bitangent[i],0),p.position.reduce((s,v,i)=>s+(v-centre[i])*tangent[i],0))-Math.atan2(q.position.reduce((s,v,i)=>s+(v-centre[i])*bitangent[i],0),q.position.reduce((s,v,i)=>s+(v-centre[i])*tangent[i],0))); emit([cut[0],cut[1],cut[2]]); emit([cut[0],cut[2],cut[3]]); }
    }
  }
  if(layer.surfaceRelief)for(const triangle of refineSurface(layer,rawTriangles,seed))groupTriangle(triangle);
  const meshes: CompiledMesh[]=[];
  for (const group of groups.values()) { const mesh:CompiledMesh={id:`${layer.id}-${group.role}-${group.cx}-${group.cz}-${group.material}`,layerId:layer.id,material:group.material,surfaceRole:group.role,cameraOccluder:group.role!=="floor",positions:[],normals:[],uvs:[],colors:[],indices:[]}, lookup=new Map<string,number>();
    for(const triangle of group.triangles) for(const point of triangle){ const key=point.position.map(v=>v.toFixed(8)).join(":")+":"+point.normal.map(v=>v.toFixed(6)).join(":"), saved=lookup.get(key); if(saved!==undefined){mesh.indices.push(saved);continue;} const index=mesh.positions.length/3;lookup.set(key,index);mesh.indices.push(index);mesh.positions.push(...point.position);mesh.normals.push(...point.normal); const [px,py,pz]=point.position, [nx,,nz]=point.normal; mesh.uvs.push((group.role==="wall"?(Math.abs(nx)>Math.abs(nz)?pz:px):px)/UV_DENSITY,(group.role==="wall"?py:pz)/UV_DENSITY); const shade=.88+hash(seed,Math.round(px*17),Math.round(py*17),Math.round(pz*17))*.12;mesh.colors.push(shade,shade,shade,1); }
    meshes.push(mesh);
  }
  return meshes.sort((a,b)=>a.id.localeCompare(b.id));
}
