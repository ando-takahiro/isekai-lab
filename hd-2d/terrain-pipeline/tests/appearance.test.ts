import assert from "node:assert/strict";
import test from "node:test";
import { DirectionalLight, HemisphericLight, MeshBuilder, NullEngine, RawTexture, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { applyTerrainAppearance } from "../src/appearance.ts";
import { compileMap, validateMap } from "../src/compile.ts";
import type { MapSpec } from "../src/contracts.ts";
import { cloneStandardMaterialWithSharedTextures } from "../src/material-clone.ts";
import { bondedStoneCellAt, createBondedStoneMaterial, createCaveTriplanarMaterial } from "../src/appearance-materials.ts";

const bridge = { id: "river-crossing", kind: "bridge" as const, x: 26.3, z: 14.9, y: .68, width: 6.2, depth: 1.6, height: .8, rotation: Math.PI / 2 };
const spec = (appearance: MapSpec["appearance"] = { preset: "cave-materials-v1", scope: "proof" }): MapSpec => ({
  version: 1, name: "appearance proof", width: 64, depth: 64, tileSize: .5, seed: 7, appearance,
  layers: [{ id: "ground", type: "terrain", baseHeight: -1, heights: Array(65 * 65).fill(0), tiles: [3, ...Array(64 * 64 - 1).fill(0)] }, { id: "objects", type: "objects", objects: [bridge] }],
});

test("appearance input is opt-in, bounded, and compile-neutral", () => {
  const withAppearance = spec(), without = structuredClone(withAppearance); delete without.appearance;
  assert.deepEqual(compileMap(withAppearance), compileMap(without));
  const withVegetation = spec({ preset: "cave-materials-v1", scope: "cave", vegetation: "cave-understory-v1" });
  assert.deepEqual(compileMap(withVegetation), compileMap(without));
  assert.deepEqual(compileMap(spec({ preset: "cave-materials-v1", scope: "cave", vegetation: "cave-understory-v2" })), compileMap(without));
  assert.throws(() => validateMap(spec({ preset: "cave-materials-v1", scope: "proof", vegetation: "cave-understory-v1" })), /vegetation/);
  assert.doesNotThrow(() => validateMap(withAppearance));
  assert.throws(() => validateMap({ ...withAppearance, appearance: { preset: "other" as "cave-materials-v1", scope: "proof" } }), /appearance/);
  assert.throws(() => validateMap({ ...withAppearance, appearance: { preset: "cave-materials-v1", scope: "all" as "proof" } }), /appearance/);
  assert.throws(() => validateMap({ ...withAppearance, appearance: { preset: "cave-materials-v1", scope: "cave", stoneStyle: "loose" as "bonded" } }), /appearance/);
  assert.doesNotThrow(() => validateMap({ ...withAppearance, appearance: { preset: "cave-materials-v1", scope: "cave", depthShade: { startY: 2, fullY: -3, intensity: .65 } } }));
  assert.throws(() => validateMap({ ...withAppearance, appearance: { preset: "cave-materials-v1", scope: "cave", depthShade: { startY: 2, fullY: 2, intensity: .65 } } }), /depthShade/);
  assert.throws(() => validateMap({ ...withAppearance, appearance: { preset: "cave-materials-v1", scope: "cave", depthShade: { startY: 2, fullY: -3, intensity: 1.1 } } }), /depthShade/);
  assert.throws(() => validateMap({ ...withAppearance, appearance: { preset: "cave-materials-v1", scope: "cave", depthShade: null as unknown as { startY: number; fullY: number; intensity: number } } }), /depthShade/);
});

test("cave material clones preserve shared texture identity without allocating a clone", () => {
  const engine = new NullEngine(), scene = new Scene(engine), source = new StandardMaterial("source",scene), texture = RawTexture.CreateRGBATexture(new Uint8Array([120,90,70,255]),1,1,scene,false,false);
  source.diffuseTexture=texture; source.emissiveTexture=texture; const before=engine.getLoadedTexturesCache().length, clone=cloneStandardMaterialWithSharedTextures(source,"shared-clone");
  assert.equal(source.diffuseTexture,texture); assert.equal(source.emissiveTexture,texture); assert.equal(clone.diffuseTexture,texture); assert.equal(clone.emissiveTexture,texture); assert.equal(engine.getLoadedTexturesCache().length,before);
  clone.dispose(false,false); assert.equal(source.diffuseTexture,texture); assert.equal(scene.textures.includes(texture),true); assert.equal(engine.getLoadedTexturesCache().length,before); source.diffuseTexture=null; source.emissiveTexture=null; texture.dispose(); source.dispose(); scene.dispose(); engine.dispose();
});

test("proof look switches preserve compile arrays and exact bridge support without rebuilding", async () => {
  const engine = new NullEngine(), scene = new Scene(engine), floor = MeshBuilder.CreateGround("cave-rock-floor-8-8-3", { width: 2, height: 2 }, scene);
  const baseline = new StandardMaterial("baseline", scene); floor.material = baseline; floor.useVertexColors = true; floor.hasVertexAlpha = true;
  const compiled = { positions: [0,0,0, 1,0,0, 1,0,1], normals: [0,1,0, 0,1,0, 0,1,0], uvs: [0,0, 1,0, 1,1], indices: [0,1,2] };
  floor.metadata = { compiled };
  const source = MeshBuilder.CreateBox("bridge-river-crossing-0", { width: bridge.width / 14 - .035, height: .16, depth: bridge.depth }, scene);
  source.position.set(bridge.x, bridge.y, bridge.z); source.rotation.y = bridge.rotation; source.metadata = { terrainObjectId: bridge.id, terrainObjectKind: bridge.kind };
  const sourceTransform = [source.position.asArray(), source.rotation.asArray(), source.scaling.asArray()], arrays = structuredClone(compiled), materialCount = scene.materials.length;
  const directional = new DirectionalLight("directional", new Vector3(0,-1,0), scene), hemispheric = new HemisphericLight("hemispheric", new Vector3(0,1,0), scene), lightBefore = { direction: directional.direction.asArray(), directionalIntensity: directional.intensity, hemiIntensity: hemispheric.intensity, ground: hemispheric.groundColor.asArray() };
  const handle = applyTerrainAppearance({ scene, spec: spec(), terrainMeshes: [floor], objectMeshes: [source], directionalLight: directional, hemisphericLight: hemispheric, initialLook: "baseline", floorTextureUrl: null, woodTextureUrl: null });
  await handle.ready;
  assert.equal(handle.diagnostics.ready, true); assert.equal(handle.diagnostics.resources.craftedMeshes, 20); assert.equal(handle.diagnostics.resources.textures, 0);
  assert.equal(floor.material, baseline); assert.equal(source.isEnabled(false), true); assert.equal(scene.meshes.filter(mesh => mesh.name.startsWith("appearance-aged-") && mesh.isEnabled(false)).length, 0);
  handle.setLook("surface"); assert.notEqual(floor.material, baseline); assert.equal(floor.useVertexColors, false); assert.equal(floor.hasVertexAlpha, true); assert.equal(source.isEnabled(false), true);
  handle.setLook("crafted"); assert.notEqual(floor.material, baseline); assert.equal(source.isEnabled(false), false);
  const crafted = scene.meshes.filter(mesh => mesh.name.startsWith("appearance-aged-") && mesh.isEnabled(false)); assert.equal(crafted.length, 20);
  const firstDeck = crafted.find(mesh => mesh.name === "appearance-aged-deck-0")!; firstDeck.computeWorldMatrix(true); firstDeck.refreshBoundingInfo({});
  const size = firstDeck.getBoundingInfo().boundingBox.maximumWorld.subtract(firstDeck.getBoundingInfo().boundingBox.minimumWorld);
  const nominalPlankWidth = bridge.width / 14 - .035;
  assert.ok(Math.abs(size.x - bridge.depth) < 1e-6, "fixed end rings keep the exact bridge span");
  assert.ok(size.y >= .16 && size.y < .18, "aged deformation stays bounded around exact source thickness");
  assert.ok(size.z >= nominalPlankWidth && size.z < nominalPlankWidth + .02, "aged deformation stays bounded around exact source plank width");
  assert.equal(handle.diagnostics.invariants.fixedEndRingMaxDelta, 0); assert.equal(handle.diagnostics.invariants.lookSwitchCompiles, 0);
  assert.deepEqual(compiled, arrays); assert.deepEqual([source.position.asArray(), source.rotation.asArray(), source.scaling.asArray()], sourceTransform);
  assert.equal(handle.diagnostics.invariants.compileArraysUnchanged, true); assert.equal(handle.diagnostics.invariants.sourceTransformsUnchanged, true); assert.equal(handle.diagnostics.invariants.supportDescriptorUnchanged, true);
  handle.setDiagnosticMode(true); assert.equal(floor.material, baseline); assert.equal(floor.useVertexColors, true); assert.equal(floor.hasVertexAlpha, true); assert.equal(source.isEnabled(false), true); assert.equal(crafted.filter(mesh => mesh.isEnabled(false)).length, 0);
  handle.setDiagnosticMode(false); assert.notEqual(floor.material, baseline); assert.equal(source.isEnabled(false), false); assert.equal(crafted.filter(mesh => mesh.isEnabled(false)).length, 20);
  handle.dispose(); assert.equal(floor.material, baseline); assert.equal(floor.useVertexColors, true); assert.equal(floor.hasVertexAlpha, true); assert.equal(source.isEnabled(false), true); assert.equal(scene.meshes.filter(mesh => mesh.name.startsWith("appearance-aged-")).length, 0); assert.equal(scene.materials.length, materialCount);
  assert.deepEqual({ direction: directional.direction.asArray(), directionalIntensity: directional.intensity, hemiIntensity: hemispheric.intensity, ground: hemispheric.groundColor.asArray() }, lightBefore);
  floor.dispose(); source.dispose(); baseline.dispose(); scene.dispose(); engine.dispose();
});

test("cave scope binds all authored groups and rebuilds four times without resource growth", async () => {
  const engine = new NullEngine(), scene = new Scene(engine), baseline = new StandardMaterial("cave-baseline", scene);
  const makeTerrain = (name: string, layerId: string, material: number, surfaceRole?: string) => { const mesh = MeshBuilder.CreateGround(name, { width: 1, height: 1 }, scene); mesh.material = baseline; mesh.useVertexColors = true; mesh.metadata = { compiled: { layerId, material, surfaceRole, positions: [0,0,0,1,0,0,1,0,1], normals: [0,1,0,0,1,0,0,1,0], uvs: [0,0,1,0,1,1], indices: [0,1,2] } }; return mesh; };
  const natural = makeTerrain("cave-natural-floor", "cave-rock", 3, "floor"), landingTop = makeTerrain("03-supported-stone-landing-2", "03-supported-stone-landing", 2), landingWall = makeTerrain("03-supported-stone-landing-1", "03-supported-stone-landing", 1);
  const bridgeSource = MeshBuilder.CreateBox("bridge-river-crossing-0", { size: 1 }, scene), stairSource = MeshBuilder.CreateBox("stairs-landing-stairs-0", { size: 1 }, scene), pillar = MeshBuilder.CreateBox("prop-left-ruin-pier", { size: 1 }, scene), rightPillar = MeshBuilder.CreateBox("prop-right-ruin-pier", { size: 1 }, scene);
  for (const mesh of [bridgeSource, stairSource, pillar, rightPillar]) mesh.material = baseline;
  bridgeSource.metadata = { terrainObjectId: "river-crossing", terrainObjectKind: "bridge" }; stairSource.metadata = { terrainObjectId: "landing-stairs", terrainObjectKind: "stairs" }; pillar.metadata = { terrainObjectId: "left-ruin-pier", terrainObjectKind: "pillar" }; rightPillar.metadata = { terrainObjectId: "right-ruin-pier", terrainObjectKind: "pillar" };
  const cave = spec({ preset: "cave-materials-v1", scope: "cave" }), objects = cave.layers.find((layer) => layer.type === "objects")!; assert.equal(objects.type, "objects"); objects.objects.push({ id: "landing-stairs", kind: "stairs", x: 16.5, z: 18.5, y: .65, width: 2.3, depth: 2.5, height: 2.15, rotation: 0 }, { id: "left-ruin-pier", kind: "pillar", x: 13, z: 21.5, y: 2.8, width: .75, depth: .75, height: 2.2 }, { id: "right-ruin-pier", kind: "pillar", x: 17.8, z: 22.1, y: 2.8, width: .65, depth: .65, height: 1.5 });
  const directional = new DirectionalLight("cave-directional", new Vector3(0,-1,0), scene), hemispheric = new HemisphericLight("cave-hemispheric", new Vector3(0,1,0), scene), terrain = [natural, landingTop, landingWall], objectMeshes = [bridgeSource, stairSource, pillar, rightPillar];
  const stable = { meshes: scene.meshes.length, materials: scene.materials.length, geometries: scene.getGeometries().length, textures: engine.getLoadedTexturesCache().length };
  for (let rebuild = 0; rebuild < 4; rebuild++) {
    const handle = applyTerrainAppearance({ scene, spec: cave, terrainMeshes: terrain, objectMeshes, directionalLight: directional, hemisphericLight: hemispheric, floorTextureUrl: null, woodTextureUrl: null, rockTextureUrl: null, earthTextureUrl: null, masonryTextureUrl: null }); await handle.ready;
    assert.deepEqual({ natural: handle.diagnostics.coverage.naturalMeshIds.length, floor: handle.diagnostics.coverage.floorMeshIds.length, masonry: handle.diagnostics.coverage.masonryMeshIds.length, stairs: handle.diagnostics.coverage.stairObjectIds.length, crafted: handle.diagnostics.coverage.craftedMeshCount }, { natural: 1, floor: 1, masonry: 4, stairs: 1, crafted: 204 });
    assert.deepEqual(handle.diagnostics.coverage.textureTransforms, { floor: .44921875, terrainMasonry: .44921875, sourceMasonryWorld: .359375, craftedMasonry: 1.35 }); assert.ok(handle.diagnostics.invariants.stairTopHeightMaxDelta < 1e-6); assert.ok(handle.diagnostics.invariants.pillarBoundsMaxDelta < 1e-6);
    handle.setLook("surface"); assert.equal(bridgeSource.isEnabled(false), true); assert.equal(stairSource.isEnabled(false), true); assert.notEqual(natural.material, baseline); assert.equal(scene.meshes.filter(mesh => mesh.name.startsWith("appearance-worn-stair-") && mesh.isEnabled(false)).length, 0);
    handle.setLook("crafted"); assert.equal(bridgeSource.isEnabled(false), false); assert.equal(stairSource.isEnabled(false), false); assert.equal(scene.meshes.filter(mesh => mesh.name.startsWith("crafted-stair-") && mesh.isEnabled(false)).length, 165);
    assert.equal(handle.diagnostics.invariants.compileArraysUnchanged, true); assert.equal(handle.diagnostics.invariants.supportDescriptorUnchanged, true);
    handle.setDiagnosticMode(true); assert.equal(natural.material, baseline); assert.equal(natural.useVertexColors, true); assert.equal(bridgeSource.isEnabled(false), true); assert.equal(stairSource.isEnabled(false), true);
    handle.dispose(); assert.deepEqual({ meshes: scene.meshes.length, materials: scene.materials.length, geometries: scene.getGeometries().length, textures: engine.getLoadedTexturesCache().length }, stable);
  }
  for (const mesh of [...terrain, ...objectMeshes]) mesh.dispose(); baseline.dispose(); scene.dispose(); engine.dispose();
});

test("hidden object layers produce no crafted replacements and do not abort surface rendering", async () => {
  const engine = new NullEngine(), scene = new Scene(engine), baseline = new StandardMaterial("hidden-baseline", scene), natural = MeshBuilder.CreateGround("hidden-natural", { width: 1, height: 1 }, scene); natural.material = baseline; natural.metadata = { compiled: { layerId: "cave-rock", material: 3, surfaceRole: "floor", positions: [0,0,0], normals: [0,1,0], uvs: [0,0], indices: [] } };
  const hidden = spec({ preset: "cave-materials-v1", scope: "cave" }), objectLayer = hidden.layers.find((layer) => layer.type === "objects")!; assert.equal(objectLayer.type, "objects"); objectLayer.visible = false;
  const directional = new DirectionalLight("hidden-directional", new Vector3(0,-1,0), scene), hemispheric = new HemisphericLight("hidden-hemispheric", new Vector3(0,1,0), scene);
  const handle = applyTerrainAppearance({ scene, spec: hidden, terrainMeshes: [natural], objectMeshes: [], directionalLight: directional, hemisphericLight: hemispheric, rockTextureUrl: null, earthTextureUrl: null }); await handle.ready;
  assert.equal(handle.diagnostics.coverage.bridgeObjectIds.length, 0); assert.equal(handle.diagnostics.coverage.stairObjectIds.length, 0); assert.equal(handle.diagnostics.coverage.craftedMeshCount, 0); assert.equal(handle.diagnostics.coverage.naturalMeshIds.length, 1);
  handle.setLook("crafted"); assert.notEqual(natural.material, baseline); handle.dispose(); assert.equal(natural.material, baseline);
  natural.dispose(); baseline.dispose(); scene.dispose(); engine.dispose();
});

test("bonded stone continues across the altar corner and changes below the cap course",()=>{
  const top = bondedStoneCellAt([14, 2.818, 19.525]);
  const side = bondedStoneCellAt([14, 2.790, 19.5]);
  const lowerCourse = bondedStoneCellAt([14, 2.50, 19.5]);
  assert.deepEqual(side, top, "adjacent samples across the top and face share stone identity");
  assert.notEqual(lowerCourse.cell[1], side.cell[1], "the lower course belongs to a different stone");
  const engine=new NullEngine(),scene=new Scene(engine),texture=RawTexture.CreateRGBATexture(new Uint8Array([150,140,120,255]),1,1,scene,false,false),material=createBondedStoneMaterial("bonded",scene,texture),plugins=(material as StandardMaterial&{pluginManager?:{getPlugin(name:string):unknown}}).pluginManager;
  assert.ok(plugins?.getPlugin("bonded-stone-world-cells")); material.dispose(false,false); assert.equal(scene.textures.includes(texture),true,"material disposal never owns the accepted masonry bitmap"); texture.dispose();scene.dispose();engine.dispose();
});

test("depth shade is opt-in on natural cave rock only",()=>{
  const engine=new NullEngine(),scene=new Scene(engine),rock=RawTexture.CreateRGBATexture(new Uint8Array([150,140,120,255]),1,1,scene,false,false),earth=RawTexture.CreateRGBATexture(new Uint8Array([110,90,70,255]),1,1,scene,false,false);
  const plain=createCaveTriplanarMaterial("plain-cave",scene,rock,earth),shaded=createCaveTriplanarMaterial("shaded-cave",scene,rock,earth,{startY:2,fullY:-3,intensity:.65}),zero=createCaveTriplanarMaterial("zero-cave",scene,rock,earth,{startY:2,fullY:-3,intensity:0});
  const code=(material:StandardMaterial)=>(material as StandardMaterial&{pluginManager?:{getPlugin(name:string):{getCustomCode(type:string):Record<string,string>|null}|undefined}}).pluginManager?.getPlugin("cave-world-triplanar")?.getCustomCode("fragment")?.CUSTOM_FRAGMENT_BEFORE_LIGHTS ?? "";
  assert.equal(code(plain).includes("caveDepth"),false); assert.equal(code(zero).includes("caveDepth"),false,"intensity zero retains the existing rock shader"); assert.equal(code(shaded).includes("1.0-smoothstep(caveDepthFullY,caveDepthStartY,vPositionW.y)"),true);
  plain.dispose(false,false);shaded.dispose(false,false);zero.dispose(false,false);rock.dispose();earth.dispose();scene.dispose();engine.dispose();
});
