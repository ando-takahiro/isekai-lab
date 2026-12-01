import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HemisphericLight, Mesh, MeshBuilder, Plane, Scene, StandardMaterial, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import initialSpec from "../examples/cave.agent.json";
import { compileMap } from "./compile.ts";
import type { Bounds, CompiledMesh, CompileResult, MapSpec, TerrainObject } from "./contracts.ts";
import { createTerrainTextures, type TerrainTextureName } from "./textures.ts";
import { arcViewForCameraPosition, shouldHideCameraOccluder } from "./view.ts";
import { buildCaveSectionCap, normalizeSectionPlane } from "./section.ts";
import { applyTerrainAppearance, type AppearanceDiagnostics, type AppearanceHandle, type AppearanceLook } from "./appearance.ts";
import floorPaletteUrl from "../../src/maps/assets/cave-palette/floor-stone-colors-v1.png";
import agedWoodUrl from "../../src/maps/assets/cave-aged-wood/wood-aged-v1.png";
import caveRockUrl from "../../src/maps/assets/cave-limestone-albedo-v1.png";
import caveEarthUrl from "../../src/maps/assets/cave-ground-albedo-v1.png";
import masonryUrl from "../../src/maps/assets/cave-surface/masonry-v1.png";
import { cloneStandardMaterialWithSharedTextures } from "./material-clone.ts";
import { createCaveVegetationGeometry } from "./cave-vegetation-geometry.ts";
import { buildCaveTrailMask, type CaveTrailMask } from "./cave-trail-mask.ts";
import { createCaveLighting, type CaveLightingMode } from "./cave-lighting.ts";
import { buildCaveBankStudy } from "./cave-bank-study.ts";
import { buildContinuousCaveBank } from "./cave-bank-continuous.ts";

interface CameraPoseDiagnostic { alpha: number; beta: number; radius: number; position: [number, number, number]; target: [number, number, number]; projection: "perspective" | "orthographic"; mode: number; fov: number; near: number; far: number; ortho: { left: number | null; right: number | null; top: number | null; bottom: number | null }; inertia: { alpha: number; beta: number; radius: number; panX: number; panY: number } }
type VegetationMode = "off" | "surface" | "full";
interface VegetationDiagnostics {
  mode: VegetationMode;
  surfaceTextureBytes: number;
  batches: number;
  visibleBatches: number;
  triangles: number;
  count: { tuft: number; vine: number; bone: number; trailScatter?: number };
  trailMask?: { atlasWidth: number; atlasHeight: number; slices: number; bytes: number };
}
declare global { interface Window { __terrainPipelineReady?: boolean; __terrainPipeline?: { stats: CompileResult["stats"]; spec: MapSpec; compile: CompileResult; textures: Record<string, string>; renderedMeshes: number; renderReady: boolean; cutawayActive: boolean; cutawayHiddenLayers: string[]; cutawayHiddenMeshes: string[]; sectionActive: boolean; sectionPlane?: { normal: [number, number, number]; offset: number }; sectionCapTriangles: number; cameraLocked: boolean; walkwaysVisible: boolean; appearance: AppearanceDiagnostics; setLook: (look: AppearanceLook) => void; cameraPose: CameraPoseDiagnostic; vegetation: VegetationDiagnostics | undefined; setVegetationMode: (mode: VegetationMode) => void; lightingMode: CaveLightingMode | undefined; bankStudy?: ReturnType<typeof buildCaveBankStudy>["diagnostics"]; continuousBank?: ReturnType<typeof buildContinuousCaveBank>["diagnostics"] }; __terrainPipelineLoad?: (spec: MapSpec) => Promise<void>; } }
const materialName: Record<number | "water", TerrainTextureName> = { 0: "rock", 1: "rock", 2: "stone", 3: "dirt", 4: "moss", 5: "wood", water: "water" };
const query = new URLSearchParams(location.search), staticMode = query.has("static");
const bankStudyMode = query.get("bankStudy");
const lightingRevision = query.get("lightingStudy") === "contrast" ? "contrast" : undefined;
const lightingChoices: readonly (readonly [CaveLightingMode, string])[] = lightingRevision
  ? [["current", "現行"], ["local", "照明"], ["ramp", "岩肌"], ["fog", "薄い霞"], ["finish", "発光あり"]]
  : [["current", "現行"], ["local", "局所光"], ["ramp", "階調"], ["fog", "霞あり"]];
let lightingMode = lightingChoices.find(([mode]) => mode === query.get("lighting"))?.[0];
let caveLighting: ReturnType<typeof createCaveLighting> | undefined;
let lightingPanel: HTMLElement | undefined;
const requestedVegetation = query.get("vegetation");
let vegetationMode: VegetationMode = requestedVegetation === "off" || requestedVegetation === "surface" ? requestedVegetation : "full";
let vegetationGeometry: ReturnType<typeof createCaveVegetationGeometry> | undefined;
let caveTrail: CaveTrailMask | undefined;
let clayMode = query.get("diagnostic") === "clay";
const canvas = Object.assign(document.createElement("canvas"), { id: "terrain-view" }); document.body.append(canvas);
const engine = new Engine(canvas, !staticMode, {}, !staticMode); const scene = new Scene(engine); scene.clearColor = new Color4(.025, .045, .07, 1); scene.ambientColor = new Color3(.35, .38, .48);
const camera = new ArcRotateCamera("terrain-camera", -.72, 1.07, 24, new Vector3(5, 0, 5), scene); camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA; camera.attachControl(canvas, true); const fill = new HemisphericLight("cave-fill", new Vector3(0, 1, 0), scene); fill.intensity = .7; const sun = new DirectionalLight("cave-rim", new Vector3(-.45, -1, .3), scene); sun.intensity = .7;
let current = initialSpec as MapSpec, result: CompileResult, root: Mesh[] = [], ownedMaterials: StandardMaterial[] = [], walkwayOverlays: Mesh[] = [], walkwayOverlayMaterial: StandardMaterial | undefined, wire = false, heightMode = false, normalMode = false, litMode = false, topView = false, underView = query.get("view") === "under", cutawayEnabled = query.get("cutaway") !== "off", sectionEnabled = query.get("section") !== "off", sectionCapEnabled = query.get("sectionCap") !== "off", routesEnabled = query.get("routes") === "1", sectionCapVisual: Mesh | undefined, caveSectionMaterials: StandardMaterial[] = [];
let appearanceHandle: AppearanceHandle | undefined, appearanceFixedLighting = false;
let cameraControlsAttached = true;
const layerVisuals = new Map<string, Mesh[]>();
const layerBounds = new Map<string, Bounds>();
const meshBounds = new Map<string, Bounds>();
function cameraFrame(compiled: CompileResult, top = false, under = underView): void {
  const authored = current.sceneView;
  if (!top && !under && authored?.perspective) {
    const perspective = authored.perspective, arc = arcViewForCameraPosition(perspective.position, authored.target);
    camera.mode = ArcRotateCamera.PERSPECTIVE_CAMERA; camera.target.set(...authored.target); camera.alpha = arc.alpha; camera.beta = arc.beta; camera.radius = arc.radius; camera.fov = perspective.fov; camera.minZ = perspective.near ?? .15; camera.maxZ = perspective.far ?? 200; topView = false; underView = false; return;
  }
  if (!top && !under && authored) {
    camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA; camera.target.set(...authored.target); camera.alpha = authored.alpha; camera.beta = authored.beta; camera.radius = Math.max(24, authored.height * 2);
    const aspect = Math.max(.1, engine.getRenderWidth() / Math.max(1, engine.getRenderHeight())), halfHeight = authored.height / 2;
    camera.orthoTop = halfHeight; camera.orthoBottom = -halfHeight; camera.orthoLeft = -halfHeight * aspect; camera.orthoRight = halfHeight * aspect; topView = false; underView = false; return;
  }
  const [minX,minY,minZ]=compiled.bounds.min, [maxX,maxY,maxZ]=compiled.bounds.max;
  camera.mode=ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  const aspect=Math.max(.1,engine.getRenderWidth()/Math.max(1,engine.getRenderHeight()));
  camera.target.set((minX+maxX)/2,(minY+maxY)/2,(minZ+maxZ)/2);
  camera.alpha=top?-.001:-.72;camera.beta=top?.03:under?1.85:1.07;
  const dx=maxX-minX,dy=maxY-minY,dz=maxZ-minZ;
  const projectedWidth=Math.abs(Math.sin(camera.alpha))*dx+Math.abs(Math.cos(camera.alpha))*dz;
  const projectedHeight=Math.abs(Math.cos(camera.alpha)*Math.cos(camera.beta))*dx+Math.sin(camera.beta)*dy+Math.abs(Math.sin(camera.alpha)*Math.cos(camera.beta))*dz;
  const halfHeight=Math.max(2,projectedHeight,projectedWidth/aspect)*.56;
  camera.orthoTop=halfHeight;camera.orthoBottom=-halfHeight;camera.orthoLeft=-halfHeight*aspect;camera.orthoRight=halfHeight*aspect;topView=top;underView=!top&&under;
}
function material(name: TerrainTextureName, color: Color3): StandardMaterial { const m = new StandardMaterial(`mat-${name}`, scene); m.diffuseColor = color; m.specularColor = Color3.Black(); m.disableLighting = !litMode; if (name === "water") { m.alpha = .72; m.emissiveColor = color.scale(.24); } ownedMaterials.push(m); return m; }
function cameraPose(): CameraPoseDiagnostic { return { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, position: [camera.position.x, camera.position.y, camera.position.z], target: [camera.target.x, camera.target.y, camera.target.z], projection: camera.mode === ArcRotateCamera.PERSPECTIVE_CAMERA ? "perspective" : "orthographic", mode: camera.mode, fov: camera.fov, near: camera.minZ, far: camera.maxZ, ortho: { left: camera.orthoLeft ?? null, right: camera.orthoRight ?? null, top: camera.orthoTop ?? null, bottom: camera.orthoBottom ?? null }, inertia: { alpha: camera.inertialAlphaOffset, beta: camera.inertialBetaOffset, radius: camera.inertialRadiusOffset, panX: camera.inertialPanningX, panY: camera.inertialPanningY } }; }
function clearCameraInertia(): void { camera.inertialAlphaOffset = camera.inertialBetaOffset = camera.inertialRadiusOffset = camera.inertialPanningX = camera.inertialPanningY = 0; camera.movement.resetPanVelocity(); camera.stopInterpolation(); }
function resetCameraView(): void { cameraFrame(result, false, false); clearCameraInertia(); }
function applyCameraLock(): void {
  if (current.sceneView?.locked) {
    clearCameraInertia();
    if (cameraControlsAttached) { camera.detachControl(); cameraControlsAttached = false; }
  } else if (!cameraControlsAttached) { camera.attachControl(canvas, true); cameraControlsAttached = true; }
}
function updateSection(): void {
  const authored = current.sceneView?.section, active = sectionEnabled && Boolean(authored), plane = authored ? normalizeSectionPlane(authored) : undefined, clip = active && plane ? new Plane(...plane.normal, plane.offset) : null;
  for (const material of caveSectionMaterials) material.clipPlane = clip;
  const capActive = Boolean(active && authored?.cap && sectionCapEnabled); sectionCapVisual?.setEnabled(capActive);
  if (window.__terrainPipeline) { window.__terrainPipeline.sectionActive = active; window.__terrainPipeline.sectionPlane = active ? plane : undefined; window.__terrainPipeline.sectionCapTriangles = capActive ? (((sectionCapVisual?.metadata as { compiled?: CompiledMesh } | undefined)?.compiled?.indices.length ?? 0) / 3) : 0; window.__terrainPipeline.cameraLocked = current.sceneView?.locked === true; }
}
function makeObject(object: TerrainObject, materials: Record<string, StandardMaterial>): Mesh[] { const all: Mesh[] = [], angle = object.rotation ?? 0, local = (dx: number, dz: number) => [object.x + dx * Math.cos(angle) - dz * Math.sin(angle), object.z + dx * Math.sin(angle) + dz * Math.cos(angle)] as const, add = (mesh: Mesh, mat: StandardMaterial, y = object.y, dx = 0, dz = 0) => { const [x, z] = local(dx, dz); mesh.position.set(x, y, z); mesh.rotation.y = angle; mesh.material = mat; mesh.metadata = { terrainObjectId: object.id, terrainObjectKind: object.kind }; all.push(mesh); return mesh; }, rock = materials.rock, stone = materials.stone, wood = materials.wood;
  if (object.kind === "bridge") { const count = Math.max(2, Math.round(object.width / .45)); for (let i = 0; i < count; i++) add(MeshBuilder.CreateBox(`bridge-${object.id}-${i}`, { width: object.width / count - .035, depth: object.depth, height: .16 }, scene), wood, object.y, -object.width / 2 + (i + .5) * object.width / count); for (const side of [-1, 1]) { add(MeshBuilder.CreateBox(`bridge-rail-${object.id}-${side}`, { width: object.width, depth: .09, height: .1 }, scene), wood, object.y + .28, 0, side * object.depth * .44); for (const end of [-1, 1]) add(MeshBuilder.CreateCylinder(`bridge-post-${object.id}-${side}-${end}`, { height: .55, diameter: .09, tessellation: 6 }, scene), wood, object.y + .27, end * object.width * .45, side * object.depth * .44); }
  } else if (object.kind === "stairs") { const steps = Math.max(2, Math.round(object.height / .22)); for (let i = 0; i < steps; i++) { const blockHeight = object.height * (i + 1) / steps; add(MeshBuilder.CreateBox(`stairs-${object.id}-${i}`, { width: object.width, depth: object.depth / steps + .03, height: blockHeight }), stone, object.y + blockHeight / 2, 0, -object.depth / 2 + (i + .5) * object.depth / steps); } }
  else if (object.kind === "lantern") { add(MeshBuilder.CreateCylinder(`lantern-post-${object.id}`, { height: object.height, diameter: .1, tessellation: 6 }, scene), wood, object.y + object.height / 2); add(MeshBuilder.CreateBox(`lantern-housing-${object.id}`, { width: .32, depth: .32, height: .38 }, scene), rock, object.y + object.height + .05); add(MeshBuilder.CreateSphere(`lantern-light-${object.id}`, { diameter: .18, segments: 6 }, scene), materials.lamp, object.y + object.height + .05); }
  else if (object.kind === "crystal") { add(MeshBuilder.CreateCylinder(`crystal-${object.id}`, { height: object.height, diameterTop: .03, diameterBottom: object.width, tessellation: 5 }, scene), materials.crystal, object.y + object.height / 2); }
  else if (object.kind === "stalactite") { add(MeshBuilder.CreateCylinder(`stalactite-${object.id}`, { height: object.height, diameterTop: object.width, diameterBottom: .02, tessellation: 6 }, scene), rock, object.y - object.height / 2); }
  else { add(object.kind === "pillar" ? MeshBuilder.CreateCylinder(`prop-${object.id}`, { height: object.height, diameter: object.width, tessellation: 7 }, scene) : MeshBuilder.CreateBox(`prop-${object.id}`, { width: object.width, height: object.height, depth: object.depth }, scene), object.kind === "crate" ? wood : rock, object.y + object.height / 2); } return all;
}
function updateWalkwayVisibility(): void { const visible = routesEnabled && walkwayOverlays.length > 0; for (const mesh of walkwayOverlays) mesh.setEnabled(visible); if (window.__terrainPipeline) window.__terrainPipeline.walkwaysVisible = visible; }
function buildWalkwayOverlays(spec: MapSpec): void { const walkways = spec.layers.filter((layer): layer is Extract<typeof layer, { type: "cave-volume" }> => layer.type === "cave-volume" && layer.visible !== false && Boolean(layer.walkways?.length)); if (!walkways.length) return; walkwayOverlayMaterial = new StandardMaterial("walkway-debug", scene); walkwayOverlayMaterial.diffuseColor = Color3.FromHexString("#25d9e8"); walkwayOverlayMaterial.emissiveColor = Color3.FromHexString("#168b9a"); walkwayOverlayMaterial.alpha = .42; walkwayOverlayMaterial.backFaceCulling = false; walkwayOverlayMaterial.disableLighting = true;
  for (const layer of walkways) for (const walkway of layer.walkways ?? []) { const positions: number[] = [], indices: number[] = [], normals: number[] = []; for (let index = 0; index + 1 < walkway.points.length; index++) { const a = walkway.points[index], b = walkway.points[index + 1], dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz); if (!length) continue; const laneWidth = walkway.laneWidth ?? walkway.width, x = -dz / length * laneWidth / 2, z = dx / length * laneWidth / 2, base = positions.length / 3; positions.push(a[0] + x, a[1] + .04, a[2] + z, a[0] - x, a[1] + .04, a[2] - z, b[0] - x, b[1] + .04, b[2] - z, b[0] + x, b[1] + .04, b[2] + z); indices.push(base, base + 1, base + 2, base, base + 2, base + 3); normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0); } if (!positions.length) continue; const mesh = new Mesh(`walkway-debug-${layer.id}-${walkway.id}`, scene), data = new VertexData(); data.positions = positions; data.indices = indices; data.normals = normals; data.applyToMesh(mesh); mesh.material = walkwayOverlayMaterial; mesh.isPickable = false; walkwayOverlays.push(mesh); }
}
function render(spec: MapSpec): void { caveLighting?.dispose(); caveLighting = undefined; vegetationGeometry?.dispose(); vegetationGeometry = undefined; appearanceHandle?.dispose(); appearanceHandle = undefined; root.forEach((mesh) => mesh.dispose()); ownedMaterials.forEach((mat) => mat.dispose(true, true)); walkwayOverlays.forEach((mesh) => mesh.dispose()); walkwayOverlayMaterial?.dispose(true, true); root = []; ownedMaterials = []; walkwayOverlays = []; walkwayOverlayMaterial = undefined; sectionCapVisual = undefined; caveSectionMaterials = []; layerVisuals.clear(); layerBounds.clear(); meshBounds.clear(); result = compileMap(spec); appearanceFixedLighting = Boolean(spec.appearance); const texture = createTerrainTextures(scene, spec.seed), mats: Record<string, StandardMaterial> = {}; for (const name of ["rock", "stone", "dirt", "moss", "wood", "water"] as const) { mats[name] = material(name, texture.colors[name]); mats[name].diffuseTexture = texture.tiles[name]; mats[name].emissiveTexture = texture.tiles[name]; mats[name].metadata = { texture: texture.tiles[name] }; mats[name].emissiveColor = Color3.White(); } mats.lamp = material("wood", Color3.FromHexString("#f6a83c")); mats.lamp.emissiveColor = Color3.FromHexString("#ff9d2e"); mats.crystal = material("water", Color3.FromHexString("#26d9df")); mats.crystal.emissiveColor = Color3.FromHexString("#159fae"); const caveMats: Record<string, StandardMaterial> = {}; for (const name of ["rock", "stone", "dirt", "moss", "wood"] as const) { caveMats[name] = cloneStandardMaterialWithSharedTextures(mats[name],`cave-${name}`); caveMats[name].backFaceCulling = false; ownedMaterials.push(caveMats[name]); } caveSectionMaterials = Object.values(caveMats);
  const bankStudy = bankStudyMode === "1" && spec.appearance?.scope === "cave" ? buildCaveBankStudy(spec, result) : undefined;
  const continuousBank = bankStudyMode === "continuous" && spec.appearance?.scope === "cave" ? buildContinuousCaveBank(spec, result) : undefined;
  const visualResult = continuousBank?.diagnostics.changedMeshes ? { ...result, meshes: { ...result.meshes, ...continuousBank.overrides } } : result;
  const bankMaterial = bankStudy?.meshes.length ? cloneStandardMaterialWithSharedTextures(mats.rock, "bank-study-rock") : undefined;
  if (bankMaterial) ownedMaterials.push(bankMaterial);
  for (const compiled of [...Object.values(visualResult.meshes), ...(bankStudy?.meshes ?? [])]) { const mesh = new Mesh(compiled.id, scene), data = new VertexData(); data.positions = compiled.positions; data.indices = compiled.indices; data.normals = compiled.normals; data.uvs = compiled.uvs; data.colors = compiled.colors; data.applyToMesh(mesh); const name = materialName[compiled.material]; mesh.material = compiled.layerId === "cave-bank-study" && bankMaterial ? bankMaterial : compiled.surfaceRole ? caveMats[name] : mats[name]; mesh.metadata = { compiled }; root.push(mesh); const list = layerVisuals.get(compiled.layerId) ?? []; list.push(mesh); layerVisuals.set(compiled.layerId, list); const bounds = layerBounds.get(compiled.layerId) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] } as Bounds, own = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] } as Bounds; for (let index = 0; index < compiled.positions.length; index += 3) for (let axis = 0; axis < 3; axis++) { bounds.min[axis] = Math.min(bounds.min[axis], compiled.positions[index + axis]); bounds.max[axis] = Math.max(bounds.max[axis], compiled.positions[index + axis]); own.min[axis] = Math.min(own.min[axis], compiled.positions[index + axis]); own.max[axis] = Math.max(own.max[axis], compiled.positions[index + axis]); } layerBounds.set(compiled.layerId, bounds); meshBounds.set(compiled.id, own); }
  for (const layer of spec.layers) if (layer.type === "cave-volume" && layer.visible !== false && spec.sceneView?.section?.cap) { const compiled = buildCaveSectionCap(layer, spec.seed, spec.sceneView.section), mesh = new Mesh(compiled.id, scene), data = new VertexData(); data.positions = compiled.positions; data.indices = compiled.indices; data.normals = compiled.normals; data.uvs = compiled.uvs; data.colors = compiled.colors; data.applyToMesh(mesh); mesh.material = caveMats[materialName[compiled.material]]; mesh.metadata = { compiled, sectionCap: true }; root.push(mesh); sectionCapVisual = mesh; }
  const objectMeshes: Mesh[] = []; for (const layer of spec.layers) if (layer.type === "objects" && layer.visible !== false) { const meshes = layer.objects.flatMap((object) => makeObject(object, mats)); root.push(...meshes); objectMeshes.push(...meshes); layerVisuals.set(layer.id, meshes); } buildWalkwayOverlays(spec); texture.atlas.dispose(); const requested = query.get("look"), initialLook: AppearanceLook = requested === "baseline" || requested === "surface" || requested === "crafted" ? requested : "crafted"; const vegetationPreset = spec.appearance?.vegetation;
  caveTrail = vegetationPreset === "cave-understory-v3" || vegetationPreset === "cave-understory-v4" ? buildCaveTrailMask(spec) : undefined;
  appearanceHandle = applyTerrainAppearance({ scene, spec, trailMask: caveTrail, terrainMeshes: root.filter((mesh) => Boolean((mesh.metadata as { compiled?: CompiledMesh } | undefined)?.compiled)), objectMeshes, directionalLight: sun, hemisphericLight: fill, initialLook, floorTextureUrl: floorPaletteUrl, woodTextureUrl: agedWoodUrl, rockTextureUrl: caveRockUrl, earthTextureUrl: caveEarthUrl, masonryTextureUrl: masonryUrl });
  if (spec.appearance?.vegetation && spec.layers.some(layer => layer.type === "cave-volume" && layer.visible !== false)) {
    vegetationGeometry = createCaveVegetationGeometry(scene, spec, visualResult, caveTrail);
  }
  if (lightingMode && spec.appearance?.scope === "cave" && vegetationPreset === "cave-understory-v4") {
    caveLighting = createCaveLighting(scene, spec, sun, fill, lightingRevision, Boolean(bankStudy?.meshes.length || continuousBank?.diagnostics.changedMeshes));
  }
  syncLightingPanel();
  updateMode(); cameraFrame(result, topView); applyCameraLock(); syncResetViewButton(); const diagnostics = { stats: result.stats, spec, compile: result, textures: Object.fromEntries(Object.entries(texture.tiles).map(([name, tile]) => [name, tile.getContext().canvas.toDataURL("image/png")])), renderedMeshes: root.length, renderReady: scene.isReady(), cutawayActive: false, cutawayHiddenLayers: [] as string[], cutawayHiddenMeshes: [] as string[], sectionActive: false, sectionCapTriangles: 0, cameraLocked: false, walkwaysVisible: false, appearance: appearanceHandle.diagnostics, setLook: (look: AppearanceLook) => { appearanceHandle?.setLook(look); syncVegetation(); controls(); }, get vegetation() { return vegetationDiagnostics(); }, setVegetationMode, bankStudy: bankStudy?.diagnostics, continuousBank: continuousBank?.diagnostics, get lightingMode() { return caveLighting ? lightingMode : undefined; }, cameraPose: cameraPose() }; Object.defineProperties(diagnostics, { cameraPose: { configurable: true, enumerable: true, get: cameraPose }, renderReady: { configurable: true, enumerable: true, get: () => scene.isReady() } }); window.__terrainPipeline = diagnostics; updateWalkwayVisibility(); updateSection(); updateCutaway(); }
function updateCutaway(): void {
  const cutaway = current.sceneView?.cutaway, active = !current.sceneView?.section && cutawayEnabled && Boolean(cutaway), hidden: string[] = [], hiddenMeshes: string[] = [];
  for (const layer of current.layers) {
    if (layer.visible === false || (layer.type !== "terrain" && layer.type !== "cave-volume")) continue;
    const meshes = layerVisuals.get(layer.id) ?? [];
    if (layer.type === "terrain") { if (!layer.cameraOccluder) continue; const bounds = layerBounds.get(layer.id), hide = Boolean(active && cutaway && bounds && shouldHideCameraOccluder(bounds, [camera.position.x, camera.position.y, camera.position.z], [camera.target.x, camera.target.y, camera.target.z], cutaway.focus, cutaway.radius)); for (const mesh of meshes) mesh.setEnabled(!hide); if (hide) { hidden.push(layer.id); hiddenMeshes.push(...meshes.map(mesh => mesh.name)); } continue; }
    let layerHidden = false; for (const mesh of meshes) { const compiled = (mesh.metadata as { compiled?: CompiledMesh } | undefined)?.compiled, bounds = compiled && meshBounds.get(compiled.id), hide = Boolean(compiled?.cameraOccluder && active && cutaway && bounds && shouldHideCameraOccluder(bounds, [camera.position.x, camera.position.y, camera.position.z], [camera.target.x, camera.target.y, camera.target.z], cutaway.focus, cutaway.radius)); mesh.setEnabled(!hide); if (hide) { layerHidden = true; hiddenMeshes.push(mesh.name); } } if (layerHidden) hidden.push(layer.id);
  }
  if (window.__terrainPipeline) { window.__terrainPipeline.cutawayActive = active; window.__terrainPipeline.cutawayHiddenLayers = hidden; window.__terrainPipeline.cutawayHiddenMeshes = hiddenMeshes; }
}
function updateMode(): void {
  const diagnosticMode = wire || heightMode || normalMode || clayMode;
  appearanceHandle?.setDiagnosticMode(diagnosticMode);
  syncVegetation();
  for (const mat of ownedMaterials) {
    mat.wireframe = wire;
    const tile = (mat.metadata as { texture?: typeof mat.diffuseTexture } | undefined)?.texture;
    if (!tile) continue;
    mat.disableLighting = (!clayMode && !litMode && !appearanceFixedLighting) || heightMode || normalMode;
    mat.diffuseTexture = heightMode || normalMode || clayMode ? null : tile;
    mat.emissiveTexture = heightMode || normalMode || clayMode || litMode || appearanceFixedLighting ? null : tile;
    mat.emissiveColor = (clayMode || litMode || appearanceFixedLighting) && !heightMode && !normalMode ? Color3.Black() : Color3.White();
    mat.diffuseColor = clayMode ? new Color3(.65, .65, .65) : Color3.White();
    if (mat.name === "bank-study-rock" && !diagnosticMode) mat.emissiveColor.set(.071, .054, .039);
  }
  for (const mesh of root) {
    const compiled = (mesh.metadata as { compiled?: { positions: number[]; colors: number[]; normals: number[] } } | undefined)?.compiled;
    if (!compiled) continue;
    const colors = clayMode ? new Array<number>(compiled.colors.length).fill(1) : compiled.colors.slice();
    if (heightMode) for (let i = 0; i < colors.length; i += 4) {
      const h = Math.max(0, Math.min(1, (compiled.positions[(i / 4) * 3 + 1] - result.bounds.min[1]) / Math.max(.001, result.bounds.max[1] - result.bounds.min[1])));
      colors[i] = h; colors[i + 1] = .25 + .75 * (1 - h); colors[i + 2] = 1 - h * .65;
    }
    if (normalMode) for (let i = 0; i < colors.length; i += 4) {
      const vertex = i / 4;
      for (let axis = 0; axis < 3; axis++) colors[i + axis] = compiled.normals[vertex * 3 + axis] * .5 + .5;
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
  }
  if (lightingMode) caveLighting?.setMode(diagnosticMode ? "current" : lightingMode);
}
function syncVegetation(): void {
  if (!current.appearance?.vegetation || !appearanceHandle) return;
  const inMaterialMode = !wire && !heightMode && !normalMode && !clayMode && appearanceHandle.diagnostics.look !== "baseline";
  const showSurface = inMaterialMode && vegetationMode !== "off";
  const cutaway = !current.sceneView?.section && cutawayEnabled && Boolean(current.sceneView?.cutaway);
  const section = sectionEnabled && Boolean(current.sceneView?.section);
  const showGeometry = showSurface && vegetationMode === "full" && !cutaway && !section;
  appearanceHandle.setVegetationEnabled(showSurface);
  vegetationGeometry?.meshes.forEach(mesh => mesh.setEnabled(showGeometry));
}
function setVegetationMode(mode: VegetationMode): void {
  if (!["off", "surface", "full"].includes(mode) || mode === vegetationMode) return;
  vegetationMode = mode;
  syncVegetation();
  controls();
}
function vegetationDiagnostics(): VegetationDiagnostics | undefined {
  if (!current.appearance?.vegetation || !appearanceHandle) return;
  return {
    mode: vegetationMode,
    surfaceTextureBytes: appearanceHandle.vegetationSurfaceBytes,
    batches: vegetationGeometry?.meshes.length ?? 0,
    visibleBatches: vegetationGeometry?.meshes.filter(mesh => mesh.isEnabled()).length ?? 0,
    triangles: vegetationGeometry?.triangles ?? 0,
    count: vegetationGeometry?.count ?? { tuft: 0, vine: 0, bone: 0 },
    ...(caveTrail ? { trailMask: { atlasWidth: caveTrail.width, atlasHeight: caveTrail.height, slices: caveTrail.cells[1], bytes: caveTrail.texels.byteLength } } : {}),
  };
}
function button(label: string, action: () => void): HTMLButtonElement { const b = document.createElement("button"); b.textContent = label; b.onclick = action; return b; }
function syncLightingPanel(): void {
  lightingPanel?.remove();
  lightingPanel = undefined;
  if (!caveLighting) return;
  const panel = document.createElement("nav");
  panel.id = "terrain-lighting";
  panel.setAttribute("aria-label", "洞窟の照明");
  const choices = lightingChoices.map(([mode, label]) => {
    const control = button(label, () => {
      lightingMode = mode;
      caveLighting?.setMode(wire || heightMode || normalMode || clayMode ? "current" : mode);
      for (const [choiceMode, choice] of choices) choice.setAttribute("aria-pressed", String(choiceMode === mode));
    });
    control.dataset.lighting = mode;
    control.setAttribute("aria-pressed", String(mode === lightingMode));
    panel.append(control);
    return [mode, control] as const;
  });
  lightingPanel = panel;
  document.body.append(panel);
}

function setSurfaceMode(mode: "material" | "height" | "normal" | "clay"): void {
  heightMode = mode === "height";
  normalMode = mode === "normal";
  clayMode = mode === "clay";
  updateMode();
}
let panel: HTMLElement | undefined;
let resetViewButton: HTMLButtonElement | undefined;
function syncResetViewButton(): void { if (current.sceneView?.locked) { resetViewButton?.remove(); resetViewButton = undefined; return; } if (!resetViewButton) { resetViewButton = button("視点を戻す", resetCameraView); resetViewButton.id = "terrain-reset-view"; resetViewButton.title = "初期視点に戻す"; document.body.append(resetViewButton); } }
function controls(): void { if (query.has("clean")) return; panel?.remove(); panel = document.createElement("aside"); const section = current.sceneView?.section, locked = current.sceneView?.locked === true, hasWalkways = current.layers.some((layer) => layer.type === "cave-volume" && Boolean(layer.walkways?.length)); panel.innerHTML = `<strong>Terrain compiler</strong><small>${locked ? "Fixed viewpoint" : "Authored height samples → deterministic mesh"}</small>`; if (!locked) { const help = document.createElement("small"); help.className = "camera-help"; help.textContent = "ドラッグで回転、右ドラッグ／二本指で移動、ホイール／ピンチで拡大縮小"; panel.append(help, button("Oblique", resetCameraView), button("Top", () => cameraFrame(result, true, false)), button("Underside", () => cameraFrame(result, false, true))); } if (appearanceHandle?.diagnostics.configured) for (const look of ["baseline", "surface", "crafted"] as const) panel.append(button(`Look ${look}${appearanceHandle.diagnostics.look === look ? " ✓" : ""}`, () => { window.__terrainPipeline?.setLook(look); })); if (current.appearance?.vegetation) {
    const choices = [["off", "植生なし"], ["surface", "岩肌の植生"], ["full", "岩肌＋立体植物"]] as const;
    for (const [mode, label] of choices) {
      const choice = button(label, () => setVegetationMode(mode));
      choice.setAttribute("aria-pressed", String(mode === vegetationMode));
      panel.append(choice);
    }
  }
  if (hasWalkways) panel.append(button(`歩行エリア: ${routesEnabled ? "on" : "off"}`, () => { routesEnabled = !routesEnabled; updateWalkwayVisibility(); controls(); })); if (section) { panel.append(button(sectionEnabled ? "Section: on" : "Section: off", () => { sectionEnabled = !sectionEnabled; updateSection(); updateCutaway(); syncVegetation(); controls(); })); if (section.cap) panel.append(button(sectionCapEnabled ? "Section cap: on" : "Section cap: off", () => { sectionCapEnabled = !sectionCapEnabled; updateSection(); controls(); })); } else if (current.sceneView?.cutaway) panel.append(button(cutawayEnabled ? "Cutaway: on" : "Cutaway: off", () => { cutawayEnabled = !cutawayEnabled; updateCutaway(); syncVegetation(); controls(); })); panel.append(button("Wireframe", () => { wire = !wire; updateMode(); }), button("Material mode", () => setSurfaceMode("material")), button("Clay mode", () => setSurfaceMode("clay")), button("Height mode", () => setSurfaceMode("height")), button("Geometry normals", () => setSurfaceMode("normal")), ...(appearanceFixedLighting ? [] : [button("Lit mode", () => { litMode = !litMode; updateMode(); })]), ...(locked ? [] : [button("Reset view", resetCameraView)]), button("Regenerate", () => window.__terrainPipelineLoad?.({ ...current, seed: current.seed + 1 }))); for (const layer of current.layers) { const label = document.createElement("label"), check = document.createElement("input"); check.type = "checkbox"; check.checked = layer.visible !== false; check.onchange = () => { layer.visible = check.checked; render(current); controls(); }; label.append(check, ` ${layer.id}`); panel.append(label); } const download = (text: string, name: string, mime: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 0); }; panel.append(button("Export JSON", () => download(JSON.stringify(current, null, 2), `${current.name}.json`, "application/json")), button("Export OBJ (terrain)", () => { let offset = 1, obj = "# terrain pipeline terrain-only OBJ\n"; for (const mesh of Object.values(result.meshes)) { obj += `o ${mesh.id}\n`; for (let i = 0; i < mesh.positions.length; i += 3) obj += `v ${mesh.positions[i]} ${mesh.positions[i + 1]} ${mesh.positions[i + 2]}\n`; for (let i = 0; i < mesh.uvs.length; i += 2) obj += `vt ${mesh.uvs[i]} ${mesh.uvs[i + 1]}\n`; for (let i = 0; i < mesh.normals.length; i += 3) obj += `vn ${mesh.normals[i]} ${mesh.normals[i + 1]} ${mesh.normals[i + 2]}\n`; for (let i = 0; i < mesh.indices.length; i += 3) { const a = offset + mesh.indices[i], b = offset + mesh.indices[i + 2], c = offset + mesh.indices[i + 1]; obj += `f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}\n`; } offset += mesh.positions.length / 3; } download(obj, `${current.name}.terrain.obj`, "text/plain"); })); const file = document.createElement("input"); file.type = "file"; file.accept = "application/json"; const error = document.createElement("output"); file.onchange = async () => { const selected = file.files?.[0]; if (!selected) return; try { await window.__terrainPipelineLoad?.(JSON.parse(await selected.text()) as MapSpec); error.textContent = "Loaded."; } catch (reason) { error.textContent = `JSON rejected: ${(reason as Error).message}`; } }; panel.append(button("Export textures (6 PNG)", () => {
  for (const [name, data] of Object.entries(window.__terrainPipeline?.textures ?? {})) {
    const link = document.createElement("a"); link.href = data; link.download = `${name}.png`; link.click();
  }
})); panel.append(file, error); document.body.append(panel); }
const style = document.createElement("style"); style.textContent = `html,body,#terrain-view{margin:0;width:100%;height:100%;overflow:hidden;background:#07101a}aside{position:fixed;top:12px;left:12px;z-index:2;display:grid;gap:6px;width:210px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;padding:10px;border:1px solid #61758b;background:#101b29df;color:#dce8ed;font:12px system-ui}aside small{color:#9aabba}.camera-help{line-height:1.35}button,input{font:inherit}#terrain-reset-view{position:fixed;right:12px;bottom:12px;z-index:2;min-height:44px;padding:6px 9px;border:1px solid #61758b;border-radius:4px;background:#101b29df;color:#dce8ed;font:12px system-ui}output{min-height:14px;color:#ffcc73}#terrain-lighting{position:fixed;left:12px;bottom:12px;z-index:2;display:flex;flex-wrap:wrap;gap:4px;max-width:calc(100vw - 115px)}#terrain-lighting button{min-height:44px;padding:5px 9px;border:1px solid #61758b;border-radius:4px;background:#101b29ed;color:#dce8ed;font:12px system-ui;cursor:pointer}#terrain-lighting button[aria-pressed=true]{border-color:#e8b16e;background:#463420;color:#fff2db}`; document.head.append(style);
window.__terrainPipelineLoad = async (spec: MapSpec) => { compileMap(spec); current = spec; render(spec); controls(); };
engine.resize(); render(current); controls(); scene.onBeforeRenderObservable.add(updateCutaway); engine.runRenderLoop(() => scene.render()); addEventListener("resize", () => { engine.resize(); if (camera.mode === ArcRotateCamera.ORTHOGRAPHIC_CAMERA || current.sceneView?.locked) cameraFrame(result, topView); }); window.__terrainPipelineReady = true;
