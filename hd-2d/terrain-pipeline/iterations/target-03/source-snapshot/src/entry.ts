import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HemisphericLight, Mesh, MeshBuilder, Scene, StandardMaterial, Vector3, VertexBuffer, VertexData } from "@babylonjs/core";
import initialSpec from "../examples/cave.agent.json";
import { compileMap } from "./compile.ts";
import type { CompileResult, MapSpec, TerrainObject } from "./contracts.ts";
import { createTerrainTextures, type TerrainTextureName } from "./textures.ts";

declare global { interface Window { __terrainPipelineReady?: boolean; __terrainPipeline?: { stats: CompileResult["stats"]; spec: MapSpec; compile: CompileResult; textures: Record<string, string>; renderedMeshes: number }; __terrainPipelineLoad?: (spec: MapSpec) => Promise<void>; } }
const materialName: Record<number | "water", TerrainTextureName> = { 0: "rock", 1: "rock", 2: "stone", 3: "dirt", 4: "moss", 5: "wood", water: "water" };
const query = new URLSearchParams(location.search), staticMode = query.has("static");
const canvas = Object.assign(document.createElement("canvas"), { id: "terrain-view" }); document.body.append(canvas);
const engine = new Engine(canvas, !staticMode, {}, !staticMode); const scene = new Scene(engine); scene.clearColor = new Color4(.025, .045, .07, 1); scene.ambientColor = new Color3(.35, .38, .48);
const camera = new ArcRotateCamera("terrain-camera", -.72, 1.07, 24, new Vector3(5, 0, 5), scene); camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA; camera.attachControl(canvas, true); new HemisphericLight("cave-fill", new Vector3(0, 1, 0), scene).intensity = .7; const sun = new DirectionalLight("cave-rim", new Vector3(-.45, -1, .3), scene); sun.intensity = .7;
let current = initialSpec as MapSpec, result: CompileResult, root: Mesh[] = [], ownedMaterials: StandardMaterial[] = [], wire = false, heightMode = false, normalMode = false, litMode = false, topView = false;
const layerVisuals = new Map<string, Mesh[]>();
function cameraFrame(compiled: CompileResult, top = false): void {
  const [minX,minY,minZ]=compiled.bounds.min, [maxX,maxY,maxZ]=compiled.bounds.max;
  const aspect=Math.max(.1,engine.getRenderWidth()/Math.max(1,engine.getRenderHeight()));
  camera.target.set((minX+maxX)/2,(minY+maxY)/2,(minZ+maxZ)/2);
  camera.alpha=top?-.001:-.72;camera.beta=top?.03:1.07;
  const dx=maxX-minX,dy=maxY-minY,dz=maxZ-minZ;
  const projectedWidth=Math.abs(Math.sin(camera.alpha))*dx+Math.abs(Math.cos(camera.alpha))*dz;
  const projectedHeight=Math.abs(Math.cos(camera.alpha)*Math.cos(camera.beta))*dx+Math.sin(camera.beta)*dy+Math.abs(Math.sin(camera.alpha)*Math.cos(camera.beta))*dz;
  const halfHeight=Math.max(2,projectedHeight,projectedWidth/aspect)*.56;
  camera.orthoTop=halfHeight;camera.orthoBottom=-halfHeight;camera.orthoLeft=-halfHeight*aspect;camera.orthoRight=halfHeight*aspect;topView=top;
}
function material(name: TerrainTextureName, color: Color3): StandardMaterial { const m = new StandardMaterial(`mat-${name}`, scene); m.diffuseColor = color; m.specularColor = Color3.Black(); m.disableLighting = !litMode; if (name === "water") { m.alpha = .72; m.emissiveColor = color.scale(.24); } ownedMaterials.push(m); return m; }
function makeObject(object: TerrainObject, materials: Record<string, StandardMaterial>): Mesh[] { const all: Mesh[] = [], angle = object.rotation ?? 0, local = (dx: number, dz: number) => [object.x + dx * Math.cos(angle) - dz * Math.sin(angle), object.z + dx * Math.sin(angle) + dz * Math.cos(angle)] as const, add = (mesh: Mesh, mat: StandardMaterial, y = object.y, dx = 0, dz = 0) => { const [x, z] = local(dx, dz); mesh.position.set(x, y, z); mesh.rotation.y = angle; mesh.material = mat; all.push(mesh); return mesh; }, rock = materials.rock, stone = materials.stone, wood = materials.wood;
  if (object.kind === "bridge") { const count = Math.max(2, Math.round(object.width / .45)); for (let i = 0; i < count; i++) add(MeshBuilder.CreateBox(`bridge-${object.id}-${i}`, { width: object.width / count - .035, depth: object.depth, height: .16 }, scene), wood, object.y, -object.width / 2 + (i + .5) * object.width / count); for (const side of [-1, 1]) { add(MeshBuilder.CreateBox(`bridge-rail-${object.id}-${side}`, { width: object.width, depth: .09, height: .1 }, scene), wood, object.y + .28, 0, side * object.depth * .44); for (const end of [-1, 1]) add(MeshBuilder.CreateCylinder(`bridge-post-${object.id}-${side}-${end}`, { height: .55, diameter: .09, tessellation: 6 }, scene), wood, object.y + .27, end * object.width * .45, side * object.depth * .44); }
  } else if (object.kind === "stairs") { const steps = Math.max(2, Math.round(object.height / .22)); for (let i = 0; i < steps; i++) { const blockHeight = object.height * (i + 1) / steps; add(MeshBuilder.CreateBox(`stairs-${object.id}-${i}`, { width: object.width, depth: object.depth / steps + .03, height: blockHeight }), stone, object.y + blockHeight / 2, 0, -object.depth / 2 + (i + .5) * object.depth / steps); } }
  else if (object.kind === "lantern") { add(MeshBuilder.CreateCylinder(`lantern-post-${object.id}`, { height: object.height, diameter: .1, tessellation: 6 }, scene), wood, object.y + object.height / 2); add(MeshBuilder.CreateBox(`lantern-housing-${object.id}`, { width: .32, depth: .32, height: .38 }, scene), rock, object.y + object.height + .05); add(MeshBuilder.CreateSphere(`lantern-light-${object.id}`, { diameter: .18, segments: 6 }, scene), materials.lamp, object.y + object.height + .05); }
  else if (object.kind === "crystal") { add(MeshBuilder.CreateCylinder(`crystal-${object.id}`, { height: object.height, diameterTop: .03, diameterBottom: object.width, tessellation: 5 }, scene), materials.crystal, object.y + object.height / 2); }
  else if (object.kind === "stalactite") { add(MeshBuilder.CreateCylinder(`stalactite-${object.id}`, { height: object.height, diameterTop: object.width, diameterBottom: .02, tessellation: 6 }, scene), rock, object.y - object.height / 2); }
  else { add(object.kind === "pillar" ? MeshBuilder.CreateCylinder(`prop-${object.id}`, { height: object.height, diameter: object.width, tessellation: 7 }, scene) : MeshBuilder.CreateBox(`prop-${object.id}`, { width: object.width, height: object.height, depth: object.depth }, scene), object.kind === "crate" ? wood : rock, object.y + object.height / 2); } return all;
}
function render(spec: MapSpec): void { root.forEach((mesh) => mesh.dispose()); ownedMaterials.forEach((mat) => mat.dispose(true, true)); root = []; ownedMaterials = []; layerVisuals.clear(); result = compileMap(spec); const texture = createTerrainTextures(scene, spec.seed), mats: Record<string, StandardMaterial> = {}; for (const name of ["rock", "stone", "dirt", "moss", "wood", "water"] as const) { mats[name] = material(name, texture.colors[name]); mats[name].diffuseTexture = texture.tiles[name]; mats[name].emissiveTexture = texture.tiles[name]; mats[name].metadata = { texture: texture.tiles[name] }; mats[name].emissiveColor = Color3.White(); } mats.lamp = material("wood", Color3.FromHexString("#f6a83c")); mats.lamp.emissiveColor = Color3.FromHexString("#ff9d2e"); mats.crystal = material("water", Color3.FromHexString("#26d9df")); mats.crystal.emissiveColor = Color3.FromHexString("#159fae");
  for (const compiled of Object.values(result.meshes)) { const mesh = new Mesh(compiled.id, scene), data = new VertexData(); data.positions = compiled.positions; data.indices = compiled.indices; data.normals = compiled.normals; data.uvs = compiled.uvs; data.colors = compiled.colors; data.applyToMesh(mesh); const name = materialName[compiled.material]; mesh.material = mats[name]; mesh.metadata = { compiled }; root.push(mesh); const list = layerVisuals.get(compiled.layerId) ?? []; list.push(mesh); layerVisuals.set(compiled.layerId, list); } for (const layer of spec.layers) if (layer.type === "objects" && layer.visible !== false) { const meshes = layer.objects.flatMap((object) => makeObject(object, mats)); root.push(...meshes); layerVisuals.set(layer.id, meshes); } texture.atlas.dispose(); updateMode(); cameraFrame(result, topView); window.__terrainPipeline = { stats: result.stats, spec, compile: result, textures: Object.fromEntries(Object.entries(texture.tiles).map(([name, tile]) => [name, tile.getContext().canvas.toDataURL("image/png")])), renderedMeshes: root.length }; }
function updateMode(): void {
  for (const mat of ownedMaterials) {
    mat.wireframe = wire;
    const tile = (mat.metadata as { texture?: typeof mat.diffuseTexture } | undefined)?.texture;
    if (!tile) continue;
    mat.disableLighting = !litMode || heightMode || normalMode;
    mat.diffuseTexture = heightMode || normalMode ? null : tile;
    mat.emissiveTexture = heightMode || normalMode || litMode ? null : tile;
    mat.emissiveColor = litMode && !heightMode && !normalMode ? Color3.Black() : Color3.White();
    mat.diffuseColor = Color3.White();
  }
  for (const mesh of root) {
    const compiled = (mesh.metadata as { compiled?: { positions: number[]; colors: number[]; normals: number[] } } | undefined)?.compiled;
    if (!compiled) continue;
    const colors = compiled.colors.slice();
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
}
function button(label: string, action: () => void): HTMLButtonElement { const b = document.createElement("button"); b.textContent = label; b.onclick = action; return b; }
let panel: HTMLElement | undefined;
function controls(): void { if (query.has("clean")) return; panel?.remove(); panel = document.createElement("aside"); panel.innerHTML = `<strong>Terrain compiler</strong><small>Authored height samples → deterministic mesh</small>`; panel.append(button("Oblique", () => cameraFrame(result)), button("Top", () => cameraFrame(result, true)), button("Wireframe", () => { wire = !wire; updateMode(); }), button("Material mode", () => { heightMode = false; normalMode = false; updateMode(); }), button("Height mode", () => { heightMode = true; normalMode = false; updateMode(); }), button("Geometry normals", () => { normalMode = true; heightMode = false; updateMode(); }), button("Lit mode", () => { litMode = !litMode; updateMode(); }), button("Reset view", () => cameraFrame(result)), button("Regenerate", () => window.__terrainPipelineLoad?.({ ...current, seed: current.seed + 1 }))); for (const layer of current.layers) { const label = document.createElement("label"), check = document.createElement("input"); check.type = "checkbox"; check.checked = layer.visible !== false; check.onchange = () => { layer.visible = check.checked; render(current); controls(); }; label.append(check, ` ${layer.id}`); panel.append(label); } const download = (text: string, name: string, mime: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 0); }; panel.append(button("Export JSON", () => download(JSON.stringify(current, null, 2), `${current.name}.json`, "application/json")), button("Export OBJ (terrain)", () => { let offset = 1, obj = "# terrain pipeline terrain-only OBJ\n"; for (const mesh of Object.values(result.meshes)) { obj += `o ${mesh.id}\n`; for (let i = 0; i < mesh.positions.length; i += 3) obj += `v ${mesh.positions[i]} ${mesh.positions[i + 1]} ${mesh.positions[i + 2]}\n`; for (let i = 0; i < mesh.uvs.length; i += 2) obj += `vt ${mesh.uvs[i]} ${mesh.uvs[i + 1]}\n`; for (let i = 0; i < mesh.normals.length; i += 3) obj += `vn ${mesh.normals[i]} ${mesh.normals[i + 1]} ${mesh.normals[i + 2]}\n`; for (let i = 0; i < mesh.indices.length; i += 3) { const a = offset + mesh.indices[i], b = offset + mesh.indices[i + 2], c = offset + mesh.indices[i + 1]; obj += `f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}\n`; } offset += mesh.positions.length / 3; } download(obj, `${current.name}.terrain.obj`, "text/plain"); })); const file = document.createElement("input"); file.type = "file"; file.accept = "application/json"; const error = document.createElement("output"); file.onchange = async () => { const selected = file.files?.[0]; if (!selected) return; try { await window.__terrainPipelineLoad?.(JSON.parse(await selected.text()) as MapSpec); error.textContent = "Loaded."; } catch (reason) { error.textContent = `JSON rejected: ${(reason as Error).message}`; } }; panel.append(button("Export textures (6 PNG)", () => {
  for (const [name, data] of Object.entries(window.__terrainPipeline?.textures ?? {})) {
    const link = document.createElement("a"); link.href = data; link.download = `${name}.png`; link.click();
  }
})); panel.append(file, error); document.body.append(panel); }
const style = document.createElement("style"); style.textContent = `html,body,#terrain-view{margin:0;width:100%;height:100%;overflow:hidden;background:#07101a}aside{position:fixed;top:12px;left:12px;z-index:2;display:grid;gap:6px;width:210px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;padding:10px;border:1px solid #61758b;background:#101b29df;color:#dce8ed;font:12px system-ui}aside small{color:#9aabba}button,input{font:inherit}output{min-height:14px;color:#ffcc73}`; document.head.append(style);
window.__terrainPipelineLoad = async (spec: MapSpec) => { compileMap(spec); current = spec; render(spec); controls(); };
engine.resize(); render(current); controls(); engine.runRenderLoop(() => scene.render()); addEventListener("resize", () => { engine.resize(); cameraFrame(result, topView); }); window.__terrainPipelineReady = true;
