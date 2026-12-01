import { Color3, Matrix, Mesh, StandardMaterial, Texture, TransformNode, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import type { AbstractMesh, Material } from "@babylonjs/core";
import type { WorldHandle } from "./world.ts";

type Bounds = Readonly<{ min: readonly [number, number, number]; max: readonly [number, number, number] }>;
export type CaveCraftCoverage = Readonly<{
  roles: readonly string[]; replacedNames: readonly string[]; meshCount: number; triangleCount: number;
  maxDeformations: Readonly<{ intendedCaps: Readonly<{ stone: number; wood: number }>; measured: Readonly<{ stone: number; wood: number }> }>;
  measuredGeometry: Readonly<{
    stairTopHeights: readonly number[];
    bridge: Readonly<{ deckSpan: number; deckWidth: number; deckCenterY: number; deckTopY: number; pierCenterY: number }>;
    supportPiers: Readonly<{ sourceLocal: Bounds; outputLocal: Bounds; sourceWorld: Bounds; outputWorld: Bounds }>;
    sourceTransformMaxDelta: Readonly<{ groups: number; woodMembers: number }>;
  }>;
  invariants: Readonly<{
    footprint: "replacement bounds are measured against the original stair, bridge, and ruin parents";
    supports: "bridge members derive from original support transforms and keep fixed end rings";
    walk: "walk data and source parent transforms are not modified";
  }>;
}>;
export type CaveWoodStudyMode = "aged";
export type CaveWoodAgingCoverage = Readonly<{
  mode: CaveWoodStudyMode;
  material: "cave-crafted-aged-wood";
  texture: "wood-aged-v1" | "unbound-audit";
  meshCount: number;
  triangleCount: number;
  cornerProfilePoints: 12;
  cornerRadiusFraction: .28;
  fixedEndRingMaxDelta: number;
  deckWidth: number;
  supportPiers: Readonly<{ sourceLocal: Bounds; outputLocal: Bounds }>;
}>;
export type CaveCraftHandle = Readonly<{ dispose: () => void; coverage: CaveCraftCoverage; woodAgingCoverage?: CaveWoodAgingCoverage }>;

type Role = "stair-step" | "bridge-deck" | "bridge-rail" | "bridge-post" | "bridge-pier" | "broken-wall" | "ruin-column" | "fallen-stone";
type Original = Readonly<{ mesh: AbstractMesh; role: Role; enabled: boolean }>;
type Made = Readonly<{ mesh: Mesh; displacement: number; fixedEndDisplacement?: number }>;
const roles: readonly Role[] = ["stair-step", "bridge-deck", "bridge-rail", "bridge-post", "bridge-pier", "broken-wall", "ruin-column", "fallen-stone"];
const masonryScale = 1.35;
const patches = [[.06, .04, .24, .12], [.29, .045, .46, .125], [.52, .04, .69, .12], [.075, .205, .245, .285], [.31, .205, .48, .285], [.55, .205, .72, .285]] as const;

function roleOf(mesh: AbstractMesh): Role | undefined { return roles.find((role) => mesh.name.startsWith(role)); }
function parentNamed(mesh: AbstractMesh, name: string): boolean {
  for (let parent = mesh.parent; parent; parent = parent.parent) if (parent.name === name) return true;
  return false;
}
function findNode(world: WorldHandle, name: string): TransformNode {
  const found = world.root.getDescendants(false).find((item): item is TransformNode => item instanceof TransformNode && item.name === name);
  if (!found) throw new Error(`Cave craft study could not find ${name}`);
  return found;
}
function collect(world: WorldHandle): Original[] {
  const result: Original[] = [];
  for (const mesh of world.root.getChildMeshes(false)) {
    const role = roleOf(mesh);
    if (role && (parentNamed(mesh, "stairs") || parentNamed(mesh, "wood-bridge") || parentNamed(mesh, "ruin"))) result.push({ mesh, role, enabled: mesh.isEnabled(false) });
  }
  return result;
}
function findMaterial(items: readonly Original[], role: Role, parent: string): StandardMaterial {
  const material = items.find((item) => item.role === role && parentNamed(item.mesh, parent))?.mesh.material;
  if (!(material instanceof StandardMaterial)) throw new Error(`Cave craft study could not find ${parent}/${role} material`);
  return material;
}
function copyTransform(target: TransformNode, source: TransformNode): void {
  target.position.copyFrom(source.position); target.rotation.copyFrom(source.rotation); target.scaling.copyFrom(source.scaling);
  target.rotationQuaternion = source.rotationQuaternion?.clone() ?? null;
}
function copyGroup(root: TransformNode, source: TransformNode, name: string): TransformNode {
  const result = new TransformNode(name, root.getScene()); result.parent = root; copyTransform(result, source); return result;
}
function randomish(seed: number): number { const x = Math.sin(seed * 91.733 + 17.17) * 43758.5453; return x - Math.floor(x); }
function useBabylonFrontWinding(indices: number[]): void {
  // Built-in boxes use the opposite of the geometric outward cross product:
  // this is the front-facing order under Babylon's RH scene culling convention.
  for (let index = 0; index < indices.length; index += 3) [indices[index + 1], indices[index + 2]] = [indices[index + 2], indices[index + 1]];
}

function createAgedWoodMaterial(parent: TransformNode, textureUrl: string | null): { material: StandardMaterial; texture: Texture | null } {
  const scene = parent.getScene();
  const material = new StandardMaterial("cave-crafted-aged-wood", scene);
  material.diffuseColor = Color3.FromHexString("#d2bca3");
  material.specularColor = Color3.Black();
  const texture = textureUrl ? new Texture(textureUrl, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE) : null;
  if (texture) {
    texture.name = "wood-aged-v1";
    texture.wrapU = Texture.MIRROR_ADDRESSMODE;
    texture.wrapV = Texture.MIRROR_ADDRESSMODE;
    texture.uScale = .82;
    texture.vScale = .82;
    texture.gammaSpace = true;
    material.diffuseTexture = texture;
  }
  return { material, texture };
}

function face(
  positions: number[], indices: number[], uvs: number[], colors: number[], points: readonly Vector3[], outward: Vector3,
  uv: readonly [number, number, number, number], tint: readonly [number, number, number],
): void {
  const first = positions.length / 3;
  for (const point of points) positions.push(point.x, point.y, point.z);
  const [u0, v0, u1, v1] = uv.map((value) => value / masonryScale) as unknown as [number, number, number, number];
  if (points.length === 3) uvs.push(u0, v1, u1, v1, (u0 + u1) / 2, v0); else uvs.push(u0, v1, u1, v1, u1, v0, u0, v0);
  for (let i = 0; i < points.length; i += 1) colors.push(...tint, 1);
  const reverse = Vector3.Dot(points[1].subtract(points[0]).cross(points[2].subtract(points[0])), outward) < 0;
  if (points.length === 3) indices.push(first, first + (reverse ? 2 : 1), first + (reverse ? 1 : 2));
  else if (reverse) indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
  else indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
}

/** Closed block: broad nominal planes, twelve cut rims, and eight corner chips. */
function stone(name: string, parent: TransformNode, center: Vector3, size: Vector3, material: Material, seed: number, rotation = Vector3.Zero()): Made {
  const h = size.scale(.5); const nominal = Math.min(.011, Math.min(size.x, size.y, size.z) * .1);
  const hasExposedChip = randomish(seed * 41) < .62;
  const chipX = randomish(seed * 43) < .5 ? -1 : 1, chipZ = randomish(seed * 47) < .5 ? -1 : 1;
  const bevel = (x: number, y: number, z: number): number => {
    if (hasExposedChip && y === 1 && x === chipX && z === chipZ) return .025 + randomish(seed * 53) * .005;
    return nominal * (.58 + randomish(seed * 31 + x * 7 + y * 11 + z * 13) * .48);
  };
  const corner = (x: number, y: number, z: number, plane: "x" | "y" | "z"): Vector3 => {
    const b = bevel(x, y, z); return new Vector3(x * (plane === "x" ? h.x : h.x - b), y * (plane === "y" ? h.y : h.y - b), z * (plane === "z" ? h.z : h.z - b));
  };
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [], colors: number[] = [];
  // Three neighboring stones share a broad value/temperature family. Most
  // groups neutralize the brown source patch; warm lights and cool shadows
  // remain limited accents instead of alternating block-by-block noise.
  const clusterSeed = Math.floor(seed / 3), family = randomish(clusterSeed * 59), value = .97 + randomish(clusterSeed * 61) * .05;
  const base = family < .62 ? [1.1, 1.18, 1.28] : family < .84 ? [1.24, 1.18, 1.06] : [.82, .89, .97];
  const broad: [number, number, number] = [base[0] * value, base[1] * value, base[2] * value];
  const rim: [number, number, number] = [broad[0] * .94, broad[1] * .94, broad[2] * .94];
  const chipTint = (x: number, y: number, z: number): [number, number, number] => {
    const shade = bevel(x, y, z) > .02 ? .78 : .9;
    return [broad[0] * shade, broad[1] * shade, broad[2] * (shade + .02)];
  };
  const uv = patches[seed % patches.length]; const pairs = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  for (const x of [-1, 1]) face(positions, indices, uvs, colors, pairs.map(([y, z]) => corner(x, y, z, "x")), new Vector3(x, 0, 0), uv, broad);
  for (const y of [-1, 1]) face(positions, indices, uvs, colors, pairs.map(([x, z]) => corner(x, y, z, "y")), new Vector3(0, y, 0), uv, broad);
  for (const z of [-1, 1]) face(positions, indices, uvs, colors, pairs.map(([x, y]) => corner(x, y, z, "z")), new Vector3(0, 0, z), uv, broad);
  for (const x of [-1, 1]) for (const y of [-1, 1]) face(positions, indices, uvs, colors, [corner(x, y, -1, "x"), corner(x, y, 1, "x"), corner(x, y, 1, "y"), corner(x, y, -1, "y")], new Vector3(x, y, 0), uv, rim);
  for (const x of [-1, 1]) for (const z of [-1, 1]) face(positions, indices, uvs, colors, [corner(x, -1, z, "x"), corner(x, 1, z, "x"), corner(x, 1, z, "z"), corner(x, -1, z, "z")], new Vector3(x, 0, z), uv, rim);
  for (const y of [-1, 1]) for (const z of [-1, 1]) face(positions, indices, uvs, colors, [corner(-1, y, z, "y"), corner(1, y, z, "y"), corner(1, y, z, "z"), corner(-1, y, z, "z")], new Vector3(0, y, z), uv, rim);
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) face(positions, indices, uvs, colors, [corner(x, y, z, "x"), corner(x, y, z, "y"), corner(x, y, z, "z")], new Vector3(x, y, z), uv, chipTint(x, y, z));
  useBabylonFrontWinding(indices);
  const normals: number[] = []; VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals; data.uvs = uvs; data.colors = colors;
  const mesh = new Mesh(name, parent.getScene()); data.applyToMesh(mesh); mesh.parent = parent; mesh.position.copyFrom(center); mesh.rotation.copyFrom(rotation); mesh.material = material; mesh.receiveShadows = true; mesh.isPickable = false;
  let maximum = 0; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) maximum = Math.max(maximum, bevel(x, y, z));
  return { mesh, displacement: Math.SQRT2 * maximum };
}

function axisVector(axis: number, value: number): Vector3 { return axis === 0 ? new Vector3(value, 0, 0) : axis === 1 ? new Vector3(0, value, 0) : new Vector3(0, 0, value); }
function component(v: Vector3, axis: number): number { return axis === 0 ? v.x : axis === 1 ? v.y : v.z; }

/** Closed six-ring sweep. End rings are undeformed and every face has independent, noncollapsed UVs. */
function woodMember(name: string, parent: TransformNode, source: AbstractMesh, material: Material, seed: number, aged = false): Made {
  const scale = source.scaling, dims = [Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z)];
  const long = dims.indexOf(Math.max(...dims)), [aAxis, bAxis] = long === 0 ? [1, 2] : long === 1 ? [2, 0] : [0, 1];
  const ha = dims[aAxis] / 2, hb = dims[bAxis] / 2, cut = Math.min(ha, hb) * .28;
  const cornerMid = cut / Math.SQRT2;
  const cross: readonly (readonly [number, number])[] = aged
    ? [[-ha + cut, -hb], [ha - cut, -hb], [ha - cut + cornerMid, -hb + cut - cornerMid], [ha, -hb + cut], [ha, hb - cut], [ha - cut + cornerMid, hb - cut + cornerMid], [ha - cut, hb], [-ha + cut, hb], [-ha + cut - cornerMid, hb - cut + cornerMid], [-ha, hb - cut], [-ha, -hb + cut], [-ha + cut - cornerMid, -hb + cut - cornerMid]]
    : [[-ha + cut, -hb], [ha - cut, -hb], [ha, -hb + cut], [ha, hb - cut], [ha - cut, hb], [-ha + cut, hb], [-ha, hb - cut], [-ha, -hb + cut]];
  const sideCount = cross.length;
  const rings = 6, positions: number[] = [], baseline: number[] = [], indices: number[] = [], uvs: number[] = [], colors: number[] = [];
  const ampA = Math.min(.006 + randomish(seed * 7) * .004, dims[aAxis] * .045), ampB = Math.min(.004 + randomish(seed * 11) * .004, dims[bAxis] * .045);
  const twistPeak = (randomish(seed * 13) > .5 ? 1 : -1) * (.006 + randomish(seed * 17) * .004);
  const point = (longValue: number, a: number, b: number): Vector3 => axisVector(long, longValue / dims[long]).add(axisVector(aAxis, a / dims[aAxis])).add(axisVector(bAxis, b / dims[bAxis]));
  const ringPoint = (ring: number, side: number, deformed: boolean): Vector3 => {
    const t = ring / (rings - 1), envelope = Math.sin(Math.PI * t), [ca, cb] = cross[side], twist = deformed ? twistPeak * envelope : 0;
    const ra = ca * Math.cos(twist) - cb * Math.sin(twist), rb = ca * Math.sin(twist) + cb * Math.cos(twist);
    return point((t - .5) * dims[long], ra + (deformed ? ampA * envelope * (seed % 2 ? 1 : -1) : 0), rb + (deformed ? ampB * envelope * envelope : 0));
  };
  const vertex = (p: Vector3, base: Vector3, u: number, v: number, shade: number): number => { const i = positions.length / 3; positions.push(p.x, p.y, p.z); baseline.push(base.x, base.y, base.z); uvs.push(u, v); colors.push(shade * 1.02, shade, shade * .96, 1); return i; };
  for (let ring = 0; ring < rings - 1; ring += 1) for (let side = 0; side < sideCount; side += 1) {
    const next = (side + 1) % sideCount, u0 = ring / (rings - 1), u1 = (ring + 1) / (rings - 1), shade = .94 + side % 4 * .012 + randomish(seed) * .025;
    const aa = vertex(ringPoint(ring, side, true), ringPoint(ring, side, false), u0, .08, shade), bb = vertex(ringPoint(ring, next, true), ringPoint(ring, next, false), u0, .92, shade);
    const cc = vertex(ringPoint(ring + 1, next, true), ringPoint(ring + 1, next, false), u1, .92, shade), dd = vertex(ringPoint(ring + 1, side, true), ringPoint(ring + 1, side, false), u1, .08, shade);
    indices.push(aa, bb, cc, aa, cc, dd);
  }
  for (const end of [0, rings - 1]) {
    const t = end === 0 ? 0 : 1, origin = point((t - .5) * dims[long], 0, 0), center = vertex(origin, origin, .87, .87, .88);
    for (let side = 0; side < sideCount; side += 1) {
      const next = (side + 1) % sideCount, p = ringPoint(end, side, true), q = ringPoint(end, next, true);
      const pi = vertex(p, ringPoint(end, side, false), .81 + (component(p, aAxis) + .5) * .12, .81 + (component(p, bAxis) + .5) * .12, .88);
      const qi = vertex(q, ringPoint(end, next, false), .81 + (component(q, aAxis) + .5) * .12, .81 + (component(q, bAxis) + .5) * .12, .88);
      if (end === 0) indices.push(center, qi, pi); else indices.push(center, pi, qi);
    }
  }
  useBabylonFrontWinding(indices);
  const normals: number[] = []; VertexData.ComputeNormals(positions, indices, normals); const data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals; data.uvs = uvs; data.colors = colors;
  const mesh = new Mesh(name, parent.getScene()); data.applyToMesh(mesh); mesh.parent = parent; mesh.position.copyFrom(source.position); mesh.rotation.copyFrom(source.rotation); mesh.rotationQuaternion = source.rotationQuaternion?.clone() ?? null; mesh.scaling.copyFrom(source.scaling); mesh.material = material; mesh.receiveShadows = true; mesh.isPickable = false;
  let displacement = 0, fixedEndDisplacement = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const delta = Math.hypot((positions[i] - baseline[i]) * dims[0], (positions[i + 1] - baseline[i + 1]) * dims[1], (positions[i + 2] - baseline[i + 2]) * dims[2]);
    displacement = Math.max(displacement, delta);
    if (Math.abs(Math.abs(positions[i + long]) - .5) < 1e-9) fixedEndDisplacement = Math.max(fixedEndDisplacement, delta);
  }
  return { mesh, displacement, fixedEndDisplacement };
}

/**
 * Geometry-only adapter for renderers that already own the source transform.
 * The caller owns the returned mesh, source proxy, material, and texture.
 */
export function makeCaveAgedWoodMember(name: string, parent: TransformNode, source: AbstractMesh, material: Material, seed: number): Made {
  return woodMember(name, parent, source, material, seed, true);
}

/** Geometry-only worn stone block using an exact unit-box proxy transform. */
export function makeCaveWornStoneBlock(name: string, parent: TransformNode, source: AbstractMesh, material: Material, seed: number): Made {
  return stone(name, parent, source.position.clone(), source.scaling.clone(), material, seed, source.rotation.clone());
}

/** Existing accepted three-block-per-course stair treatment on an exact proxy. */
export function makeCaveWornStairBlocks(source: AbstractMesh, parent: TransformNode, material: Material, courseHeight: number, seed: number): Made[] {
  return stairBlocks(source, parent, material, courseHeight, seed);
}

/** Existing accepted coursed masonry treatment on an exact proxy. */
export function makeCaveCoursedStone(source: AbstractMesh, parent: TransformNode, material: Material, seed: number): Made[] {
  return coursed(source, parent, material, seed);
}

function offset(source: AbstractMesh, local: Vector3): Vector3 {
  return source.position.add(Vector3.TransformNormal(local, Matrix.RotationYawPitchRoll(source.rotation.y, source.rotation.x, source.rotation.z)));
}
function stairBlocks(source: AbstractMesh, parent: TransformNode, material: Material, courseHeight: number, seedStart: number): Made[] {
  const result: Made[] = [], size = source.scaling, courses = Math.max(1, Math.round(size.y / courseHeight)), nominal = size.y / courses, gapX = Math.min(.016, size.x * .015), gapY = Math.min(.014, nominal * .09); let seed = seedStart;
  for (let course = 0; course < courses; course += 1) {
    const proportions = course % 2 ? [.36, .3, .34] : [.29, .36, .35], available = size.x - gapX * 2; let cursor = -size.x / 2;
    const bottom = -size.y / 2 + course * nominal + (course ? gapY : 0), top = -size.y / 2 + (course + 1) * nominal;
    for (let block = 0; block < 3; block += 1) { const width = available * proportions[block], local = new Vector3(cursor + width / 2, (bottom + top) / 2, 0); result.push(stone(`crafted-stair-${source.name}-c${course}-b${block}`, parent, offset(source, local), new Vector3(width, top - bottom, size.z), material, seed++, source.rotation)); cursor += width + gapX; }
  }
  return result;
}
function coursed(source: AbstractMesh, parent: TransformNode, material: Material, seedStart: number): Made[] {
  const result: Made[] = [], size = source.scaling, courses = Math.max(1, Math.ceil(size.y / .2)), nominal = size.y / courses, gapY = Math.min(.014, nominal * .09); let seed = seedStart;
  for (let course = 0; course < courses; course += 1) {
    const count = size.x > .8 ? (course % 2 ? Math.max(2, Math.round(size.x / .55) - 1) : Math.max(2, Math.round(size.x / .55))) : 1, gapX = count > 1 ? .015 : 0, width = (size.x - gapX * (count - 1)) / count;
    const bottom = -size.y / 2 + course * nominal + (course ? gapY : 0), top = -size.y / 2 + (course + 1) * nominal;
    for (let block = 0; block < count; block += 1) { const local = new Vector3(-size.x / 2 + width / 2 + block * (width + gapX), (bottom + top) / 2, 0); result.push(stone(`crafted-${source.name}-c${course}-b${block}`, parent, offset(source, local), new Vector3(width, top - bottom, size.z), material, seed++, source.rotation)); }
  }
  return result;
}

function bounds(meshes: readonly AbstractMesh[], relative?: TransformNode): Bounds {
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity), inverse = relative ? Matrix.Invert(relative.computeWorldMatrix(true)) : undefined;
  for (const mesh of meshes) { const positions = mesh.getVerticesData(VertexBuffer.PositionKind); if (!positions) continue; const world = mesh.computeWorldMatrix(true); for (let i = 0; i < positions.length; i += 3) { let p = Vector3.TransformCoordinates(Vector3.FromArray(positions, i), world); if (inverse) p = Vector3.TransformCoordinates(p, inverse); min.minimizeInPlace(p); max.maximizeInPlace(p); } }
  const tuple = (p: Vector3): [number, number, number] => [p.x, p.y, p.z].map((v) => Number(v.toFixed(6))) as [number, number, number]; return { min: tuple(min), max: tuple(max) };
}
function transformDelta(a: TransformNode, b: TransformNode): number {
  return Math.max(Vector3.Distance(a.position, b.position), Vector3.Distance(a.rotation, b.rotation), Vector3.Distance(a.scaling, b.scaling), a.rotationQuaternion && b.rotationQuaternion ? 1 - Math.abs(a.rotationQuaternion.dot(b.rotationQuaternion)) : a.rotationQuaternion === b.rotationQuaternion ? 0 : 1);
}

/** Opt-in replacement of the selected cave's construction meshes. */
export function applyCaveCraftStudy(world: WorldHandle, woodStudy?: CaveWoodStudyMode, agedTextureUrl: string | null = null): CaveCraftHandle {
  const stairs = findNode(world, "stairs"), bridge = findNode(world, "wood-bridge"), ruin = findNode(world, "ruin"), originals = collect(world);
  const masonry = findMaterial(originals, "broken-wall", "ruin"), wood = findMaterial(originals, "bridge-deck", "wood-bridge");
  const agedResources = woodStudy === "aged" ? createAgedWoodMaterial(bridge, agedTextureUrl) : undefined;
  const bridgeWood = agedResources?.material ?? wood;
  const groups = [copyGroup(world.root, stairs, "cave-crafted-stairs"), copyGroup(world.root, bridge, "cave-crafted-wood-bridge"), copyGroup(world.root, ruin, "cave-crafted-ruin")], [stairGroup, bridgeGroup, ruinGroup] = groups;
  const created: Mesh[] = []; let stoneDisplacement = 0, woodDisplacement = 0, fixedEndRingMaxDelta = 0;
  const add = (made: readonly Made[], kind: "stone" | "wood"): void => { for (const item of made) { created.push(item.mesh); if (kind === "stone") stoneDisplacement = Math.max(stoneDisplacement, item.displacement); else woodDisplacement = Math.max(woodDisplacement, item.displacement); } };
  const stairSources = originals.filter((item) => item.role === "stair-step").map((item) => item.mesh).sort((a, b) => a.position.y - b.position.y), baseCourse = Math.min(...stairSources.map((mesh) => Math.abs(mesh.scaling.y)));
  stairSources.forEach((source, index) => add(stairBlocks(source, stairGroup, masonry, baseCourse, 100 + index * 40), "stone"));
  const woodSources = originals.filter((item) => parentNamed(item.mesh, "wood-bridge")), woodPairs: [AbstractMesh, Mesh][] = [];
  woodSources.forEach((source, index) => { const made = woodMember(`crafted-${source.role}-${index}`, bridgeGroup, source.mesh, bridgeWood, 300 + index, woodStudy === "aged"); add([made], "wood"); fixedEndRingMaxDelta = Math.max(fixedEndRingMaxDelta, made.fixedEndDisplacement ?? 0); woodPairs.push([source.mesh, made.mesh]); });
  const ruinSources = originals.filter((item) => parentNamed(item.mesh, "ruin"));
  ruinSources.forEach((source, index) => add(source.role === "fallen-stone" ? [stone(`crafted-${source.mesh.name}`, ruinGroup, source.mesh.position, source.mesh.scaling, masonry, 700 + index, source.mesh.rotation)] : coursed(source.mesh, ruinGroup, masonry, 700 + index * 80), "stone"));
  for (const item of originals) item.mesh.setEnabled(false);
  const stairTops = stairSources.map((source) => bounds(created.filter((mesh) => mesh.name.startsWith(`crafted-stair-${source.name}-`)), stairGroup).max[1]);
  const deckSources = originals.filter((item) => item.role === "bridge-deck").map((item) => item.mesh), deckOutputs = woodPairs.filter(([source]) => deckSources.includes(source)).map(([, output]) => output), deckBounds = bounds(deckOutputs, bridgeGroup);
  const pierSources = originals.filter((item) => item.role === "bridge-pier").map((item) => item.mesh), pierOutputs = woodPairs.filter(([source]) => pierSources.includes(source)).map(([, output]) => output), sourcePierLocal = bounds(pierSources, bridge), outputPierLocal = bounds(pierOutputs, bridgeGroup);
  const round = (value: number): number => Number(value.toFixed(6));
  return {
    dispose: () => { for (const mesh of created) mesh.dispose(false, false); for (const group of groups) group.dispose(true, false); for (const item of originals) item.mesh.setEnabled(item.enabled); agedResources?.material.dispose(true, true); },
    coverage: {
      roles: ["stairs", "wood bridge", "masonry ruin"], replacedNames: originals.map((item) => item.mesh.name), meshCount: created.length,
      triangleCount: created.reduce((sum, mesh) => sum + (mesh.getTotalIndices() ?? 0) / 3, 0),
      maxDeformations: { intendedCaps: { stone: .05, wood: .02 }, measured: { stone: round(stoneDisplacement), wood: round(woodDisplacement) } },
      measuredGeometry: {
        stairTopHeights: stairTops.map(round),
        bridge: { deckSpan: round(deckBounds.max[0] - deckBounds.min[0]), deckWidth: round(deckBounds.max[2] - deckBounds.min[2]), deckCenterY: round((deckBounds.min[1] + deckBounds.max[1]) / 2), deckTopY: round(deckBounds.max[1]), pierCenterY: round((outputPierLocal.min[1] + outputPierLocal.max[1]) / 2) },
        supportPiers: { sourceLocal: sourcePierLocal, outputLocal: outputPierLocal, sourceWorld: bounds(pierSources), outputWorld: bounds(pierOutputs) },
        sourceTransformMaxDelta: { groups: round(Math.max(transformDelta(stairs, stairGroup), transformDelta(bridge, bridgeGroup), transformDelta(ruin, ruinGroup))), woodMembers: round(Math.max(0, ...woodPairs.map(([source, output]) => transformDelta(source, output)))) },
      },
      invariants: { footprint: "replacement bounds are measured against the original stair, bridge, and ruin parents", supports: "bridge members derive from original support transforms and keep fixed end rings", walk: "walk data and source parent transforms are not modified" },
    },
    woodAgingCoverage: woodStudy === "aged" ? {
      mode: "aged",
      material: "cave-crafted-aged-wood",
      texture: agedResources?.texture ? "wood-aged-v1" : "unbound-audit",
      meshCount: woodPairs.length,
      triangleCount: woodPairs.reduce((sum, [, mesh]) => sum + (mesh.getTotalIndices() ?? 0) / 3, 0),
      cornerProfilePoints: 12,
      cornerRadiusFraction: .28,
      fixedEndRingMaxDelta: round(fixedEndRingMaxDelta),
      deckWidth: round(deckBounds.max[2] - deckBounds.min[2]),
      supportPiers: { sourceLocal: sourcePierLocal, outputLocal: outputPierLocal },
    } : undefined,
  };
}
