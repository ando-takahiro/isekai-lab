import {
  Color3, DirectionalLight, HemisphericLight, Mesh, MeshBuilder, Scene,
  StandardMaterial, Texture, TransformNode, Vector3,
} from "@babylonjs/core";
import { makeCaveAgedWoodMember, makeCaveCoursedStone, makeCaveWornStairBlocks } from "../../src/maps/cave-crafted-parts.ts";
import type { MapSpec, TerrainObject } from "./contracts.ts";
import { createBondedStoneMaterial, createCaveTriplanarMaterial, createSlopeBlendTriplanarMaterial, createWorldTriplanarMaterial } from "./appearance-materials.ts";
import { createCaveUnderstorySurface } from "./cave-vegetation-surface.ts";
import type { CaveTrailMask } from "./cave-trail-mask.ts";

export type AppearanceLook = "baseline" | "surface" | "crafted";
export interface AppearanceDiagnostics {
  configured: boolean;
  ready: boolean;
  errors: string[];
  preset?: "cave-materials-v1";
  scope?: "proof" | "cave";
  look: AppearanceLook;
  coverage: {
    floorMeshIds: string[];
    naturalMeshIds: string[];
    masonryMeshIds: string[];
    bridgeObjectIds: string[];
    stairObjectIds: string[];
    craftedMeshCount: number;
    assetPaths: string[];
    textureTransforms: { floor: number; terrainMasonry: number; sourceMasonryWorld: number; craftedMasonry: number };
    excluded: string[];
  };
  invariants: {
    compileArraysUnchanged: boolean;
    sourceTransformsUnchanged: boolean;
    supportDescriptorUnchanged: boolean;
    lookSwitchCompiles: 0;
    fixedEndRingMaxDelta: number;
    stairTopHeightMaxDelta: number;
    pillarBoundsMaxDelta: number;
  };
  resources: {
    materials: number; textures: number; craftedMeshes: number; sourceMeshes: number;
    live: { meshes: number; materials: number; geometries: number; textures: number };
  };
}
export interface AppearanceHandle {
  readonly diagnostics: AppearanceDiagnostics;
  readonly ready: Promise<void>;
  readonly vegetationSurfaceBytes: number;
  setLook(look: AppearanceLook): void;
  setDiagnosticMode(active: boolean): void;
  setVegetationEnabled(enabled: boolean): void;
  dispose(): void;
}

interface ApplyOptions {
  scene: Scene;
  spec: MapSpec;
  terrainMeshes: readonly Mesh[];
  objectMeshes: readonly Mesh[];
  directionalLight: DirectionalLight;
  hemisphericLight: HemisphericLight;
  initialLook?: AppearanceLook;
  floorTextureUrl?: string | null;
  woodTextureUrl?: string | null;
  rockTextureUrl?: string | null;
  earthTextureUrl?: string | null;
  masonryTextureUrl?: string | null;
  trailMask?: CaveTrailMask;
}

const PROOF_FLOOR_ID = "cave-rock-floor-8-8-3";
const PROOF_BRIDGE_ID = "river-crossing";
const CAVE_STAIRS_ID = "landing-stairs";
const cloneNumbers = (value: readonly number[] | null): number[] | null => value ? Array.from(value) : null;
const sameNumbers = (a: readonly number[] | null, b: readonly number[] | null): boolean => a === null ? b === null : b !== null && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const transformKey = (mesh: Mesh): number[] => [mesh.position.x, mesh.position.y, mesh.position.z, mesh.rotation.x, mesh.rotation.y, mesh.rotation.z, mesh.scaling.x, mesh.scaling.y, mesh.scaling.z];

function loadTexture(url: string | null, name: string, scene: Scene, errors: string[]): { texture: Texture | null; ready: Promise<void> } {
  if (url === null) return { texture: null, ready: Promise.resolve() };
  let complete = () => {};
  const ready = new Promise<void>((resolve) => { complete = resolve; });
  const texture = new Texture(url, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE, complete, (message, exception) => {
    errors.push(`${name}: ${message || exception?.message || "texture load failed"}`); complete();
  });
  texture.name = name;
  if (texture.isReady()) complete();
  return { texture, ready };
}

function configureProofLights(directional: DirectionalLight, hemispheric: HemisphericLight): void {
  directional.direction.set(-.48, -1, .30);
  directional.intensity = 1.65;
  directional.diffuse = Color3.FromHexString("#fff0cc");
  directional.specular = Color3.Black();
  hemispheric.direction.set(0, 1, 0);
  hemispheric.intensity = .18;
  hemispheric.diffuse = Color3.FromHexString("#b7d0d0");
  hemispheric.groundColor = Color3.FromHexString("#40535a");
  hemispheric.specular = Color3.Black();
}

function objectById(spec: MapSpec, id: string): TerrainObject | undefined {
  for (const layer of spec.layers) if (layer.type === "objects" && layer.visible !== false) {
    const found = layer.objects.find((object) => object.id === id);
    if (found) return found;
  }
  return undefined;
}

function localPosition(object: TerrainObject, dx: number, dz: number, y: number): Vector3 {
  const angle = object.rotation ?? 0;
  return new Vector3(object.x + dx * Math.cos(angle) - dz * Math.sin(angle), y, object.z + dx * Math.sin(angle) + dz * Math.cos(angle));
}

function createAgedBridge(scene: Scene, object: TerrainObject, material: StandardMaterial): { root: TransformNode; meshes: Mesh[]; fixedEndRingMaxDelta: number } {
  const root = new TransformNode(`appearance-bridge-${object.id}`, scene), meshes: Mesh[] = [];
  let seed = 1400, fixedEndRingMaxDelta = 0;
  const add = (name: string, dimensions: readonly [number, number, number], position: Vector3) => {
    // woodMember consumes an exact unit-box proxy transform; it does not infer supports.
    const proxy = MeshBuilder.CreateBox(`appearance-source-proxy-${name}`, { size: 1 }, scene);
    proxy.position.copyFrom(position); proxy.rotation.y = object.rotation ?? 0; proxy.scaling.set(...dimensions); proxy.setEnabled(false);
    const made = makeCaveAgedWoodMember(`appearance-aged-${name}`, root, proxy, material, seed++);
    fixedEndRingMaxDelta = Math.max(fixedEndRingMaxDelta, made.fixedEndDisplacement ?? 0);
    meshes.push(made.mesh); proxy.dispose();
  };
  const plankCount = Math.max(2, Math.round(object.width / .45));
  for (let index = 0; index < plankCount; index++) {
    const dx = -object.width / 2 + (index + .5) * object.width / plankCount;
    add(`deck-${index}`, [object.width / plankCount - .035, .16, object.depth], localPosition(object, dx, 0, object.y));
  }
  for (const side of [-1, 1]) {
    add(`rail-${side}`, [object.width, .1, .09], localPosition(object, 0, side * object.depth * .44, object.y + .28));
    for (const end of [-1, 1]) add(`post-${side}-${end}`, [.09, .55, .09], localPosition(object, end * object.width * .45, side * object.depth * .44, object.y + .27));
  }
  return { root, meshes, fixedEndRingMaxDelta };
}

function createWornStairs(scene: Scene, object: TerrainObject, material: StandardMaterial): { root: TransformNode; meshes: Mesh[] } {
  const root = new TransformNode(`appearance-stairs-${object.id}`, scene), meshes: Mesh[] = [], steps = Math.max(2, Math.round(object.height / .22));
  for (let index = 0; index < steps; index++) {
    const blockHeight = object.height * (index + 1) / steps, dz = -object.depth / 2 + (index + .5) * object.depth / steps;
    const proxy = MeshBuilder.CreateBox(`appearance-stair-source-proxy-${index}`, { size: 1 }, scene);
    proxy.position.copyFrom(localPosition(object, 0, dz, object.y + blockHeight / 2)); proxy.rotation.y = object.rotation ?? 0; proxy.scaling.set(object.width, blockHeight, object.depth / steps + .03); proxy.setEnabled(false);
    meshes.push(...makeCaveWornStairBlocks(proxy, root, material, object.height / steps, 2400 + index * 100).map((made) => made.mesh)); proxy.dispose();
  }
  return { root, meshes };
}

function createCoursedPillars(scene: Scene, objects: TerrainObject[], material: StandardMaterial): { root: TransformNode; meshes: Mesh[] } {
  const root = new TransformNode("appearance-coursed-pillars", scene), meshes: Mesh[] = [];
  objects.forEach((object, index) => { const proxy = MeshBuilder.CreateBox(`appearance-pillar-source-proxy-${object.id}`, { size: 1 }, scene); proxy.position.set(object.x, object.y + object.height / 2, object.z); proxy.rotation.y = object.rotation ?? 0; proxy.scaling.set(object.width, object.height, object.depth); proxy.setEnabled(false); meshes.push(...makeCaveCoursedStone(proxy, root, material, 4000 + index * 200).map((made) => made.mesh)); proxy.dispose(); });
  return { root, meshes };
}

function meshBounds(meshes: Mesh[]): { min: Vector3; max: Vector3 } {
  const min = new Vector3(Infinity,Infinity,Infinity), max = new Vector3(-Infinity,-Infinity,-Infinity);
  for (const mesh of meshes) { mesh.computeWorldMatrix(true); mesh.refreshBoundingInfo({}); min.minimizeInPlace(mesh.getBoundingInfo().boundingBox.minimumWorld); max.maximizeInPlace(mesh.getBoundingInfo().boundingBox.maximumWorld); }
  return { min, max };
}

export function applyTerrainAppearance(options: ApplyOptions): AppearanceHandle {
  const configured = options.spec.appearance?.preset === "cave-materials-v1";
  const live = {} as AppearanceDiagnostics["resources"]["live"];
  Object.defineProperties(live, {
    meshes: { enumerable: true, get: () => options.scene.meshes.length },
    materials: { enumerable: true, get: () => options.scene.materials.length },
    geometries: { enumerable: true, get: () => options.scene.getGeometries().length },
    textures: { enumerable: true, get: () => options.scene.getEngine().getLoadedTexturesCache().length },
  });
  const diagnostics: AppearanceDiagnostics = {
    configured, ready: !configured, errors: [], preset: options.spec.appearance?.preset, scope: options.spec.appearance?.scope,
    look: configured ? (options.initialLook ?? "crafted") : "baseline",
    coverage: { floorMeshIds: [], naturalMeshIds: [], masonryMeshIds: [], bridgeObjectIds: [], stairObjectIds: [], craftedMeshCount: 0, assetPaths: [], textureTransforms: { floor: .44921875, terrainMasonry: .44921875, sourceMasonryWorld: .359375, craftedMasonry: 1.35 }, excluded: ["RockFace/Boulder atlases", "objects other than river-crossing/landing-stairs/two authored ruin pillars"] },
    invariants: { compileArraysUnchanged: true, sourceTransformsUnchanged: true, supportDescriptorUnchanged: true, lookSwitchCompiles: 0, fixedEndRingMaxDelta: 0, stairTopHeightMaxDelta: 0, pillarBoundsMaxDelta: 0 },
    resources: { materials: 0, textures: 0, craftedMeshes: 0, sourceMeshes: 0, live },
  };
  if (!configured) return { diagnostics, ready: Promise.resolve(), vegetationSurfaceBytes: 0, setLook: () => {}, setDiagnosticMode: () => {}, setVegetationEnabled: () => {}, dispose: () => {} };

  const lightSnapshot = {
    direction: options.directionalLight.direction.clone(), directionalIntensity: options.directionalLight.intensity,
    directionalDiffuse: options.directionalLight.diffuse.clone(), directionalSpecular: options.directionalLight.specular.clone(),
    hemiDirection: options.hemisphericLight.direction.clone(), hemiIntensity: options.hemisphericLight.intensity,
    hemiDiffuse: options.hemisphericLight.diffuse.clone(), hemiSpecular: options.hemisphericLight.specular.clone(), ground: options.hemisphericLight.groundColor.clone(),
  };
  configureProofLights(options.directionalLight, options.hemisphericLight);
  const caveScope = options.spec.appearance?.scope === "cave", proofFloor = options.terrainMeshes.find((mesh) => mesh.name === PROOF_FLOOR_ID);
  const bondedStone = caveScope && options.spec.appearance?.stoneStyle === "bonded";
  const bridge = objectById(options.spec, PROOF_BRIDGE_ID), stairs = caveScope ? objectById(options.spec, CAVE_STAIRS_ID) : undefined, pillars = caveScope ? [objectById(options.spec,"left-ruin-pier"),objectById(options.spec,"right-ruin-pier")].filter((object): object is TerrainObject => object?.kind === "pillar") : [];
  const objectMetadata = (mesh: Mesh) => mesh.metadata as { terrainObjectId?: string; terrainObjectKind?: string } | undefined;
  const sourceBridge = bridge?.kind === "bridge" ? options.objectMeshes.filter((mesh) => objectMetadata(mesh)?.terrainObjectId === bridge.id) : [];
  const sourceStairs = caveScope && stairs?.kind === "stairs" ? options.objectMeshes.filter((mesh) => objectMetadata(mesh)?.terrainObjectId === stairs.id) : [];
  const pillarIds = new Set(pillars.map((pillar) => pillar.id)), sourcePillars = options.objectMeshes.filter((mesh) => pillarIds.has(objectMetadata(mesh)?.terrainObjectId ?? ""));

  const compiledOf = (mesh: Mesh) => (mesh.metadata as { compiled?: { layerId: string; material: number | "water"; surfaceRole?: string; positions: number[]; normals: number[]; uvs: number[]; indices: number[] } } | undefined)?.compiled;
  const naturalTargets = caveScope ? options.terrainMeshes.filter((mesh) => Boolean(compiledOf(mesh)?.surfaceRole)) : [];
  const floorTargets = caveScope ? options.terrainMeshes.filter((mesh) => compiledOf(mesh)?.layerId === "03-supported-stone-landing" && compiledOf(mesh)?.material === 2) : (proofFloor ? [proofFloor] : []);
  const terrainMasonryTargets = caveScope ? options.terrainMeshes.filter((mesh) => compiledOf(mesh)?.layerId === "03-supported-stone-landing" && compiledOf(mesh)?.material !== 2) : [], sourceMasonryTargets = caveScope ? [...sourceStairs, ...sourcePillars] : [], masonryTargets = [...terrainMasonryTargets,...sourceMasonryTargets];

  const floorMaterial = new StandardMaterial("appearance-proof-floor-stone", options.scene);
  floorMaterial.diffuseColor = Color3.White(); floorMaterial.specularColor = Color3.Black(); floorMaterial.emissiveColor = Color3.Black(); floorMaterial.backFaceCulling = false;
  const floorAsset = loadTexture(options.floorTextureUrl ?? null, "floor-stone-colors-v1", options.scene, diagnostics.errors), floorTexture = floorAsset.texture;
  if (floorTexture) { floorTexture.wrapU = Texture.WRAP_ADDRESSMODE; floorTexture.wrapV = Texture.WRAP_ADDRESSMODE; floorTexture.uScale = floorTexture.vScale = .44921875; floorTexture.gammaSpace = true; floorMaterial.diffuseTexture = floorTexture; }
  const woodMaterial = new StandardMaterial("appearance-proof-aged-wood", options.scene);
  woodMaterial.diffuseColor = Color3.FromHexString("#d2bca3"); woodMaterial.specularColor = Color3.Black(); woodMaterial.emissiveColor = Color3.Black();
  const woodAsset = loadTexture(options.woodTextureUrl ?? null, "wood-aged-v1", options.scene, diagnostics.errors), woodTexture = woodAsset.texture;
  if (woodTexture) { woodTexture.wrapU = Texture.MIRROR_ADDRESSMODE; woodTexture.wrapV = Texture.MIRROR_ADDRESSMODE; woodTexture.uScale = woodTexture.vScale = .82; woodTexture.gammaSpace = true; woodMaterial.diffuseTexture = woodTexture; }
  const rockAsset = loadTexture(caveScope ? (options.rockTextureUrl ?? null) : null, "cave-limestone-albedo-v1", options.scene, diagnostics.errors), rockTexture = rockAsset.texture;
  const earthAsset = loadTexture(caveScope ? (options.earthTextureUrl ?? null) : null, "cave-ground-albedo-v1", options.scene, diagnostics.errors), earthTexture = earthAsset.texture;
  for (const texture of [rockTexture, earthTexture]) if (texture) { texture.wrapU = Texture.WRAP_ADDRESSMODE; texture.wrapV = Texture.WRAP_ADDRESSMODE; texture.gammaSpace = true; }
  const naturalMaterial = caveScope && rockTexture && earthTexture ? createCaveTriplanarMaterial("appearance-cave-world-triplanar", options.scene, rockTexture, earthTexture, options.spec.appearance?.depthShade) : new StandardMaterial("appearance-cave-world-triplanar-audit", options.scene);
  naturalMaterial.specularColor = Color3.Black(); naturalMaterial.emissiveColor = Color3.Black(); naturalMaterial.backFaceCulling = false;
  const terrainMasonryMaterial = new StandardMaterial("appearance-cave-terrain-masonry", options.scene); terrainMasonryMaterial.diffuseColor = Color3.White(); terrainMasonryMaterial.specularColor = Color3.Black(); terrainMasonryMaterial.emissiveColor = Color3.Black();
  const masonryAsset = loadTexture(caveScope ? (options.masonryTextureUrl ?? null) : null, "masonry-terrain-v1", options.scene, diagnostics.errors), masonryTexture = masonryAsset.texture;
  if (masonryTexture) { masonryTexture.wrapU = Texture.WRAP_ADDRESSMODE; masonryTexture.wrapV = Texture.WRAP_ADDRESSMODE; masonryTexture.uScale = masonryTexture.vScale = .44921875; masonryTexture.gammaSpace = true; terrainMasonryMaterial.diffuseTexture = masonryTexture; }
  const craftedMasonryAsset = loadTexture(caveScope ? (options.masonryTextureUrl ?? null) : null, "masonry-crafted-v1", options.scene, diagnostics.errors), craftedMasonryTexture = craftedMasonryAsset.texture;
  if (craftedMasonryTexture) { craftedMasonryTexture.wrapU = Texture.WRAP_ADDRESSMODE; craftedMasonryTexture.wrapV = Texture.WRAP_ADDRESSMODE; craftedMasonryTexture.uScale = craftedMasonryTexture.vScale = 1.35; craftedMasonryTexture.gammaSpace = true; }
  const bondedGrain = rockTexture ?? masonryTexture;
  const sourceMasonryMaterial = caveScope && bondedStone && bondedGrain ? createBondedStoneMaterial("appearance-cave-bonded-masonry", options.scene, bondedGrain) : caveScope && craftedMasonryTexture ? createWorldTriplanarMaterial("appearance-cave-source-masonry", options.scene, craftedMasonryTexture, .359375) : new StandardMaterial("appearance-cave-source-masonry-audit", options.scene), craftedMasonryMaterial = new StandardMaterial("appearance-cave-crafted-masonry", options.scene);
  sourceMasonryMaterial.specularColor = Color3.Black(); sourceMasonryMaterial.emissiveColor = Color3.Black(); craftedMasonryMaterial.specularColor = Color3.Black(); craftedMasonryMaterial.emissiveColor = Color3.Black(); craftedMasonryMaterial.diffuseTexture = craftedMasonryTexture;
  const mixedStoneMaterial = caveScope && masonryTexture && floorTexture ? createSlopeBlendTriplanarMaterial("appearance-cave-landing-slope-blend",options.scene,masonryTexture,floorTexture,.359375) : new StandardMaterial("appearance-cave-landing-slope-blend-audit",options.scene); mixedStoneMaterial.specularColor=Color3.Black(); mixedStoneMaterial.emissiveColor=Color3.Black();

  const vegetation = options.spec.appearance?.vegetation && rockTexture && earthTexture
    ? createCaveUnderstorySurface(options.scene, options.spec, options.trailMask) : undefined;
  vegetation?.bind(naturalMaterial);
  if (bondedStone && bondedGrain) vegetation?.bind(sourceMasonryMaterial, true);

  const boundTargets = [...new Set([...naturalTargets, ...floorTargets, ...masonryTargets])], originals = new Map(boundTargets.map((mesh) => [mesh, { material: mesh.material, useVertexColors: mesh.useVertexColors, hasVertexAlpha: mesh.hasVertexAlpha }]));
  const sourceMeshes = [...sourceBridge, ...sourceStairs, ...sourcePillars], originalSourceEnabled = sourceMeshes.map((mesh) => mesh.isEnabled(false));
  const compileRecords = options.terrainMeshes.map((mesh) => compiledOf(mesh)).filter((value): value is NonNullable<typeof value> => Boolean(value)).map((compiled) => ({ compiled, snapshot: [cloneNumbers(compiled.positions), cloneNumbers(compiled.normals), cloneNumbers(compiled.uvs), cloneNumbers(compiled.indices)] }));
  const sourceTransformSnapshot = sourceMeshes.map(transformKey), descriptorSnapshot = JSON.stringify({ bridge, stairs });
  const craftedBridge = bridge?.kind === "bridge" && sourceBridge.length ? createAgedBridge(options.scene, bridge, woodMaterial) : { root: undefined, meshes: [] as Mesh[], fixedEndRingMaxDelta: 0 }, craftedStairs = caveScope && stairs?.kind === "stairs" && sourceStairs.length ? createWornStairs(options.scene, stairs, craftedMasonryMaterial) : { root: undefined, meshes: [] as Mesh[] }, craftedPillars = sourcePillars.length ? createCoursedPillars(options.scene,pillars,craftedMasonryMaterial) : { root: undefined, meshes: [] as Mesh[] };
  const craftedMeshes = [...craftedBridge.meshes, ...craftedStairs.meshes, ...craftedPillars.meshes]; for (const mesh of craftedMeshes) mesh.setEnabled(false);

  diagnostics.coverage.floorMeshIds.push(...floorTargets.map((mesh) => mesh.name)); diagnostics.coverage.naturalMeshIds.push(...naturalTargets.map((mesh) => mesh.name)); diagnostics.coverage.masonryMeshIds.push(...masonryTargets.map((mesh) => mesh.name)); if (bridge && sourceBridge.length) diagnostics.coverage.bridgeObjectIds.push(bridge.id); if (stairs && sourceStairs.length) diagnostics.coverage.stairObjectIds.push(stairs.id); diagnostics.coverage.craftedMeshCount = craftedMeshes.length;
  diagnostics.coverage.assetPaths.push("floor-stone-colors-v1.png", "wood-aged-v1.png", ...(caveScope ? ["cave-limestone-albedo-v1.png", "cave-ground-albedo-v1.png", "masonry-v1.png"] : []));
  diagnostics.invariants.fixedEndRingMaxDelta = craftedBridge.fixedEndRingMaxDelta;
  if (stairs && craftedStairs.meshes.length) { const top = Math.max(...craftedStairs.meshes.map((mesh) => meshBounds([mesh]).max.y)); diagnostics.invariants.stairTopHeightMaxDelta = Math.abs(top-(stairs.y+stairs.height)); }
  if (pillars.length && craftedPillars.meshes.length) { const actual = meshBounds(craftedPillars.meshes), expectedMin = new Vector3(Math.min(...pillars.map((p)=>p.x-p.width/2)),Math.min(...pillars.map((p)=>p.y)),Math.min(...pillars.map((p)=>p.z-p.depth/2))), expectedMax = new Vector3(Math.max(...pillars.map((p)=>p.x+p.width/2)),Math.max(...pillars.map((p)=>p.y+p.height)),Math.max(...pillars.map((p)=>p.z+p.depth/2))); diagnostics.invariants.pillarBoundsMaxDelta = Math.max(...actual.min.subtract(expectedMin).asArray().map(Math.abs),...actual.max.subtract(expectedMax).asArray().map(Math.abs)); }
  const materials = [floorMaterial, woodMaterial, ...(caveScope ? [naturalMaterial, terrainMasonryMaterial, sourceMasonryMaterial, craftedMasonryMaterial,mixedStoneMaterial] : [])], textures = [floorTexture, woodTexture, rockTexture, earthTexture, masonryTexture, craftedMasonryTexture].filter((texture): texture is Texture => Boolean(texture));
  if (!caveScope) { naturalMaterial.dispose(); terrainMasonryMaterial.dispose(); sourceMasonryMaterial.dispose(); craftedMasonryMaterial.dispose(); mixedStoneMaterial.dispose(); }
  diagnostics.resources = { materials: materials.length, textures: textures.length, craftedMeshes: craftedMeshes.length, sourceMeshes: sourceMeshes.length, live };
  let look = diagnostics.look, diagnosticMode = false, disposed = false;
  const verify = () => {
    diagnostics.invariants.compileArraysUnchanged = compileRecords.every(({ compiled, snapshot }) => snapshot.every((value, index) => sameNumbers(value, [compiled.positions, compiled.normals, compiled.uvs, compiled.indices][index])));
    diagnostics.invariants.sourceTransformsUnchanged = sourceMeshes.every((mesh, index) => sameNumbers(sourceTransformSnapshot[index], transformKey(mesh)));
    diagnostics.invariants.supportDescriptorUnchanged = descriptorSnapshot === JSON.stringify({ bridge, stairs });
  };
  const bind = () => {
    const effective: AppearanceLook = diagnosticMode ? "baseline" : look;
    for (const mesh of boundTargets) { const original = originals.get(mesh)!; mesh.material = effective === "baseline" ? original.material : naturalTargets.includes(mesh) ? naturalMaterial : floorTargets.includes(mesh) ? (bondedStone ? sourceMasonryMaterial : caveScope ? mixedStoneMaterial : floorMaterial) : terrainMasonryTargets.includes(mesh) ? (bondedStone ? sourceMasonryMaterial : terrainMasonryMaterial) : sourceMasonryMaterial; mesh.useVertexColors = effective === "baseline" ? original.useVertexColors : false; mesh.hasVertexAlpha = original.hasVertexAlpha; }
    sourceMeshes.forEach((mesh, index) => mesh.setEnabled(effective !== "crafted" && originalSourceEnabled[index]));
    craftedMeshes.forEach((mesh) => mesh.setEnabled(effective === "crafted"));
    diagnostics.look = look; verify();
  };
  bind();
  const ready = Promise.all([floorAsset.ready, woodAsset.ready, rockAsset.ready, earthAsset.ready, masonryAsset.ready, craftedMasonryAsset.ready]).then(() => { if (!disposed) diagnostics.ready = diagnostics.errors.length === 0; });
  return {
    diagnostics, ready, vegetationSurfaceBytes: vegetation?.textureBytes ?? 0,
    setLook(next) { if (disposed || !["baseline", "surface", "crafted"].includes(next)) return; look = next; bind(); },
    setDiagnosticMode(active) { if (disposed) return; diagnosticMode = active; bind(); },
    setVegetationEnabled(enabled) { if (!disposed) vegetation?.setEnabled(enabled); },
    dispose() {
      if (disposed) return; diagnosticMode = true; bind(); disposed = true;
      craftedMeshes.forEach((mesh) => mesh.dispose()); craftedBridge.root?.dispose(); craftedStairs.root?.dispose(); craftedPillars.root?.dispose();
      floorMaterial.diffuseTexture = null; woodMaterial.diffuseTexture = null; terrainMasonryMaterial.diffuseTexture = null; craftedMasonryMaterial.diffuseTexture = null;
      materials.forEach((material) => material.dispose(false, false)); textures.forEach((texture) => texture.dispose());
      vegetation?.dispose();
      options.directionalLight.direction.copyFrom(lightSnapshot.direction); options.directionalLight.intensity = lightSnapshot.directionalIntensity; options.directionalLight.diffuse.copyFrom(lightSnapshot.directionalDiffuse); options.directionalLight.specular.copyFrom(lightSnapshot.directionalSpecular);
      options.hemisphericLight.direction.copyFrom(lightSnapshot.hemiDirection); options.hemisphericLight.intensity = lightSnapshot.hemiIntensity; options.hemisphericLight.diffuse.copyFrom(lightSnapshot.hemiDiffuse); options.hemisphericLight.specular.copyFrom(lightSnapshot.hemiSpecular); options.hemisphericLight.groundColor.copyFrom(lightSnapshot.ground);
      diagnostics.ready = false; diagnostics.resources = { materials: 0, textures: 0, craftedMeshes: 0, sourceMeshes: sourceMeshes.length, live };
    },
  };
}
