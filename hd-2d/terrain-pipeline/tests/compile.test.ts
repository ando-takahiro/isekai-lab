import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { compileMap, validateMap } from "../src/compile.ts";
import type { MapSpec } from "../src/contracts.ts";
import { planSelectiveBoundarySections } from "../src/boundary-runs.ts";

const map = (overrides: Partial<MapSpec> = {}): MapSpec => ({ version: 1, name: "test", width: 2, depth: 1, tileSize: 1, seed: 7, layers: [{ id: "ground", type: "terrain", baseHeight: -2, heights: [0, 0, 0, 0, 0, 0], tiles: [2, 2] }], ...overrides });

test("terrain has finite unit normals and upward surface winding", () => {
  const compiled = compileMap(map()), mesh = compiled.meshes["ground-2"];
  assert.ok(mesh.indices.length > 0); for (const normal of mesh.normals) assert.ok(Number.isFinite(normal));
  for (let i = 0; i < mesh.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]) - 1) < 1e-8);
  const [ia, ib, ic] = mesh.indices, p = mesh.positions;
  const ax = p[ia * 3], az = p[ia * 3 + 2], bx = p[ib * 3], bz = p[ib * 3 + 2], cx = p[ic * 3], cz = p[ic * 3 + 2];
  assert.ok((bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0); // Babylon LH front face (CreateGround-compatible)
});
test("shared corners stay welded and only exposed boundaries receive cliff faces", () => {
  const compiled = compileMap(map()), mesh = compiled.meshes["ground-2"];
  assert.equal(compiled.stats.exposedCliffs, 6); // perimeter of a 2x1 solid rectangle
  // The interior tile seam has no generated vertical face; UV seams may duplicate vertices.
  assert.equal(mesh.indices.length / 3, 16); // 4 top faces + 6 exposed cliff quads
  const holed = compileMap(map({ layers: [{ id: "ground", type: "terrain", baseHeight: -2, heights: [0, 0, 0, 0, 0, 0], tiles: [2, 0] }] }));
  assert.equal(holed.stats.exposedCliffs, 4);
});
test("seeded compile is deterministic", () => {
  const first = compileMap(map()), second = compileMap(map()); assert.deepEqual(second, first);
  const changed = compileMap(map({ seed: 8 })); assert.notDeepEqual(changed.meshes["ground-2"].colors, first.meshes["ground-2"].colors);
});
test("rejects invalid used null heights, oversized maps, and out-of-bounds objects", () => {
  assert.throws(() => validateMap(map({ layers: [{ id: "ground", type: "terrain", baseHeight: 0, heights: [null, 0, 0, 0, 0, 0], tiles: [1, 0] }] })), /uses null height/);
  assert.throws(() => validateMap(map({ width: 200, depth: 200 })), /width \* depth/);
  assert.throws(() => validateMap(map({ layers: [{ id: "props", type: "objects", objects: [{ id: "x", kind: "crate", x: 99, z: 0, y: 0, width: 1, depth: 1, height: 1 }] }] })), /outside map/);
});
test("layer isolation excludes hidden mesh and objects", () => {
  const compiled = compileMap(map({ layers: [{ id: "hidden", type: "terrain", visible: false, baseHeight: 0, heights: [0, 0, 0, 0, 0, 0], tiles: [1, 1] }, { id: "props", type: "objects", visible: false, objects: [{ id: "crate", kind: "crate", x: 0, z: 0, y: 0, width: 1, depth: 1, height: 1 }] }] }));
  assert.equal(Object.keys(compiled.meshes).length, 0); assert.equal(compiled.objects.length, 0);
});

test("cliff faces point outward in Babylon LH and vertical UVs retain area", () => {
  const mesh = compileMap(map()).meshes['ground-2'];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const ids = mesh.indices.slice(i, i + 3);
    const p = ids.map(id => mesh.positions.slice(id * 3, id * 3 + 3));
    if (p.every(v => v[1] === 0)) continue;
    const center = p.reduce((a, v) => a.map((n, k) => n + v[k] / 3), [0, 0, 0]);
    const a = p[1].map((v, k) => v - p[0][k]), b = p[2].map((v, k) => v - p[0][k]);
    const normal = [-(a[1]*b[2]-a[2]*b[1]), -(a[2]*b[0]-a[0]*b[2]), -(a[0]*b[1]-a[1]*b[0])];
    assert.ok(normal[0]*(center[0]-1)+normal[2]*(center[2]-.5)>0, 'cliff front faces exterior');
    const uv = ids.map(id => mesh.uvs.slice(id * 2, id * 2 + 2));
    assert.ok(Math.abs((uv[1][0]-uv[0][0])*(uv[2][1]-uv[0][1])-(uv[1][1]-uv[0][1])*(uv[2][0]-uv[0][0]))>.001);
  }
});
test("overlapping surfaces preserve both heights and underside limits", () => {
  const spec = map(); const lower = spec.layers[0]; assert.equal(lower.type, 'terrain');
  const stacked = compileMap({...spec, layers: [lower, {...lower, id:'upper', baseHeight:2.8, heights:[3,3,3,3,3,3]}]});
  assert.ok(stacked.meshes['ground-2'].positions.some((v,i)=>i%3===1&&v===0));
  assert.ok(stacked.meshes['upper-2'].positions.some((v,i)=>i%3===1&&v===3));
  assert.throws(()=>validateMap({...spec,layers:[{...lower,baseHeight:1}]}), /baseHeight/);
});

test("optional bottom caps bound unprofiled slabs with downward normals", () => {
  const lower = { id: "lower", type: "terrain" as const, baseHeight: 0, heights: [1, 1, 1, 1, 1, 1], tiles: [2, 2] };
  const upper = { id: "upper", type: "terrain" as const, baseHeight: 3, heights: [4, 4, 4, 4, 4, 4], tiles: [2, 2], bottomCap: true };
  const spec = map({ layers: [lower, upper] }), compiled = compileMap(spec), mesh = compiled.meshes["upper-2"];
  assert.ok(compiled.meshes["lower-2"].positions.every((value, index) => index % 3 !== 1 || value <= 1), "overlapping slabs retain a vertical air gap");
  const capTriangles: number[][] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const ids = mesh.indices.slice(i, i + 3);
    if (ids.every(id => mesh.positions[id * 3 + 1] === 3)) capTriangles.push(ids);
  }
  assert.equal(capTriangles.length, 4, "adds one flat cap quad per occupied cell");
  for (const id of new Set(capTriangles.flat())) assert.ok(mesh.normals[id * 3 + 1] < -.999999, "bottom seam remains downward-facing");
  const points = new Set(Array.from({ length: mesh.positions.length / 3 }, (_, index) => mesh.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(6)).join(":")));
  for (const edge of compiled.cliffs.filter(edge => edge.layerId === "upper")) for (const endpoint of [edge.a, edge.b]) assert.ok(points.has([endpoint[0], 3, endpoint[2]].map(value => value.toFixed(6)).join(":")), "cap shares exact lower-wall positions");
  const disabled = compileMap({ ...spec, layers: [lower, { ...upper, bottomCap: false }] });
  assert.deepEqual(compileMap({ ...spec, layers: [lower, { ...upper, bottomCap: undefined }] }), disabled, "omitted and false retain exact legacy geometry");
});

test("bottom caps preserve holes and reject invalid terrain combinations", () => {
  const holed = compileMap(map({ width: 3, depth: 2, layers: [{ id: "slab", type: "terrain", baseHeight: 0, heights: Array(12).fill(1), tiles: [2, 2, 2, 2, 0, 2], bottomCap: true }] })).meshes["slab-2"];
  let bottomTriangles = 0;
  for (let i = 0; i < holed.indices.length; i += 3) if (holed.indices.slice(i, i + 3).every(id => holed.positions[id * 3 + 1] === 0)) bottomTriangles++;
  assert.equal(bottomTriangles, 10, "hole mask leaves the bottom cap open");
  const terrain = map().layers[0]; assert.equal(terrain.type, "terrain");
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, bottomCap: 1 as unknown as boolean }] }), /bottomCap must be boolean/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, bottomCap: true, profile: { kind: "rock", roughness: .2, strata: 7, bevel: .2 } }] }), /requires an unprofiled/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, baseHeight: 0, bottomCap: true }] }), /below every used height/);
});

test("rock profile cuts convex tile corners into a welded, stratified cliff skin", () => {
  const ledgeTiles = [2, 2, 2, 0];
  const profiled = map({ width: 2, depth: 2, tileSize: 2, seed: 19, layers: [{
    id: "ledge", type: "terrain", baseHeight: -4,
    // Deliberately non-flat: relief stays on the authored walking surface.
    heights: [1, 1.1, 1, 1.05, 1.2, 1.1, .95, 1.05, 1], tiles: ledgeTiles,
    profile: { kind: "rock", roughness: .8, strata: 7, bevel: .3, wallMaterial: 1 },
  }] });
  const first = compileMap(profiled), second = compileMap(profiled), top = first.meshes["ledge-2"], wall = first.meshes["ledge-1"];
  assert.deepEqual(second, first);
  assert.ok(top && wall); assert.ok(wall.indices.length / 3 >= first.cliffs.length * 12, "six strata intervals create angular wall planes");
  assert.ok(first.cliffs.some(edge => edge.a[0] !== edge.b[0] && edge.a[2] !== edge.b[2]), "convex corner is diagonal rather than a stair step");
  const positionSet = (mesh: typeof wall) => new Set(Array.from({ length: mesh.positions.length / 3 }, (_, i) => mesh.positions.slice(i * 3, i * 3 + 3).map(v => v.toFixed(6)).join(":")));
  const topPositions = positionSet(top), wallPositions = positionSet(wall);
  for (const edge of first.cliffs) for (const endpoint of [edge.a, edge.b]) {
    const point = endpoint.map(v => v.toFixed(6)).join(":");
    assert.ok(topPositions.has(point), "top rim endpoint is retained by the cut footprint");
    assert.ok(wallPositions.has(point), "wall ring zero exactly meets that top rim endpoint");
  }
  for (const normal of wall.normals) assert.ok(Number.isFinite(normal));
  const exteriorOfMask = (x: number, z: number) => {
    const cellX = Math.floor(x / 2), cellZ = Math.floor(z / 2);
    return cellX < 0 || cellZ < 0 || cellX >= 2 || cellZ >= 2 || !ledgeTiles[cellZ * 2 + cellX];
  };
  for (let i = 0; i < wall.indices.length; i += 3) {
    const ids = wall.indices.slice(i, i + 3), p = ids.map(id => wall.positions.slice(id * 3, id * 3 + 3));
    const u = p[1].map((v, axis) => v - p[0][axis]), v = p[2].map((value, axis) => value - p[0][axis]);
    const normal = [-(u[1] * v[2] - u[2] * v[1]), -(u[2] * v[0] - u[0] * v[2]), -(u[0] * v[1] - u[1] * v[0])];
    const center = p.reduce((sum, point) => sum.map((value, axis) => value + point[axis] / 3), [0, 0, 0]);
    const length = Math.hypot(normal[0], normal[2]);
    assert.ok(exteriorOfMask(center[0] + normal[0] / length * .75, center[2] + normal[2] / length * .75), "profile wall faces into semantic mask exterior in Babylon LH");
  }
});

test("profile winding remains outward at concave bays and enclosed holes", () => {
  const verify = (tiles: number[], id: string) => {
    const compiled = compileMap(map({ width: 3, depth: 3, tileSize: 2, layers: [{ id, type: "terrain", baseHeight: -3, heights: Array(16).fill(1), tiles, profile: { kind: "rock", roughness: .6, strata: 6, bevel: .25 } }] }));
    const wall = compiled.meshes[`${id}-1`]; assert.ok(wall);
    const outside = (x: number, z: number) => { const ix = Math.floor(x / 2), iz = Math.floor(z / 2); return ix < 0 || iz < 0 || ix >= 3 || iz >= 3 || !tiles[iz * 3 + ix]; };
    for (let i = 0; i < wall.indices.length; i += 3) {
      const ids = wall.indices.slice(i, i + 3), p = ids.map(index => wall.positions.slice(index * 3, index * 3 + 3));
      const u = p[1].map((value, axis) => value - p[0][axis]), v = p[2].map((value, axis) => value - p[0][axis]);
      const nx = -(u[1] * v[2] - u[2] * v[1]), nz = -(u[0] * v[1] - u[1] * v[0]), length = Math.hypot(nx, nz);
      const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cz = (p[0][2] + p[1][2] + p[2][2]) / 3;
      assert.ok(outside(cx + nx / length * .75, cz + nz / length * .75), `${id} face ${i / 3} is not backfacing into solid terrain`);
    }
  };
  verify([2, 0, 2, 2, 0, 2, 2, 2, 2], "u-bay");
  verify([2, 2, 2, 2, 0, 2, 2, 2, 2], "ring-hole");
});

test("rock profile inputs are bounded and retain the legacy profile-free compiler", () => {
  const terrain = map().layers[0]; assert.equal(terrain.type, "terrain");
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", roughness: 1.1, strata: 7, bevel: .2 } }] }), /roughness/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", roughness: .2, strata: 4, bevel: .2 } }] }), /strata/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", roughness: .2, strata: 7, bevel: .5 } }] }), /bevel/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: 1.1, roughness: .2, strata: 7, bevel: .2 } }] }), /contour/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, edgeScale: 2, roughness: .2, strata: 7, bevel: .2 } }] }), /supplied together/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, edgeScale: 0, edgeStrength: .8, roughness: .2, strata: 7, bevel: .2 } }] }), /edgeScale/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, edgeScale: 2, edgeStrength: 1.1, roughness: .2, strata: 7, bevel: .2 } }] }), /edgeStrength/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, roughness: .2, strata: 7, bevel: .2, section: [{ at: 0, offset: 0 }, { at: .5, offset: .2 }] } }] }), /3..12/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, roughness: .2, strata: 7, bevel: .2, section: [{ at: 0, offset: 0 }, { at: .5, offset: 2.1 }, { at: 1, offset: 0 }] } }] }), /offsets/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, roughness: .2, strata: 7, bevel: .2, section: [{ at: 0, offset: 0 }, { at: .5, offset: .2 }, { at: .5, offset: 0 }, { at: 1, offset: 0 }] } }] }), /strictly ascending/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", roughness: .2, strata: 7, bevel: .2, rim: { width: .3, drop: .1 } } }] }), /requires contour > 0/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, roughness: .2, strata: 7, bevel: .2, rim: { width: 0, drop: .1 } } }] }), /rim width/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, roughness: .2, strata: 7, bevel: .2, rim: { width: .3, drop: 2.1 } } }] }), /rim drop/);
  assert.throws(() => validateMap({ ...map(), layers: [{ ...terrain, profile: { kind: "rock", contour: .8, roughness: .2, strata: 7, bevel: .2, rim: { width: .3, drop: .1, variation: 1.1 } } }] }), /rim variation/);
});

test("rounded contour rims change only a bounded top band and stay welded through holes, thin supports, and materials", () => {
  const width = 5, depth = 5, tiles = [
    0, 3, 3, 0, 0,
    3, 3, 2, 0, 2,
    3, 0, 2, 2, 2,
    3, 3, 2, 0, 2,
    0, 3, 3, 0, 0,
  ];
  const heights = Array.from({ length: 36 }, (_, index) => 1.2 + (index % 6) * .01 + Math.floor(index / 6) * .015);
  const section = [{ at: 0, offset: 0 }, { at: .25, offset: .18 }, { at: .65, offset: -.08 }, { at: 1, offset: 0 }];
  const layer = {
    id: "rim", type: "terrain" as const, baseHeight: -1, heights, tiles,
    profile: { kind: "rock" as const, contour: .85, roughness: 0, strata: 7, bevel: .2, wallMaterial: 1 as const, section },
  };
  const legacySpec = map({ name: "rim-topology", width, depth, tileSize: 1, seed: 29, layers: [layer] });
  const legacy = compileMap(legacySpec), rimWidth = .34;
  const rimSpec = structuredClone(legacySpec); const rimLayer = rimSpec.layers[0]; assert.equal(rimLayer.type, "terrain");
  rimLayer.profile!.rim = { width: rimWidth, drop: .2, variation: .65 };
  const rounded = compileMap(rimSpec), repeated = compileMap(rimSpec);
  assert.deepEqual(repeated, rounded, "seeded continuous rim variation is deterministic");
  assert.deepEqual(rounded.stats, legacy.stats, "rounding adds no cells, objects, or global tessellation");

  const distanceToSegment = (x: number, z: number, edge: typeof legacy.cliffs[number]) => {
    const dx = edge.b[0] - edge.a[0], dz = edge.b[2] - edge.a[2], lengthSquared = dx * dx + dz * dz;
    const t = lengthSquared ? Math.max(0, Math.min(1, ((x - edge.a[0]) * dx + (z - edge.a[2]) * dz) / lengthSquared)) : 0;
    return Math.hypot(x - edge.a[0] - dx * t, z - edge.a[2] - dz * t);
  };
  let changedTop = 0, unchangedTop = 0;
  for (const material of [2, 3] as const) {
    const before = legacy.meshes[`rim-${material}`], after = rounded.meshes[`rim-${material}`]; assert.ok(before && after);
    assert.equal(after.positions.length, before.positions.length);
    for (let index = 0; index < after.positions.length; index += 3) {
      assert.equal(after.positions[index], before.positions[index], "rim preserves every top X coordinate");
      assert.equal(after.positions[index + 2], before.positions[index + 2], "rim preserves every top Z coordinate");
      const delta = before.positions[index + 1] - after.positions[index + 1];
      if (delta > 1e-10) {
        changedTop++;
        const distance = Math.min(...legacy.cliffs.map(edge => distanceToSegment(before.positions[index], before.positions[index + 2], edge)));
        assert.ok(distance <= rimWidth + 1e-7, `changed top vertex is inside the ${rimWidth}-unit band, got ${distance}`);
      } else { assert.ok(Math.abs(delta) < 1e-10); unchangedTop++; }
    }
  }
  assert.ok(changedTop > 0 && unchangedTop > 0, "edge vertices descend while interior vertices retain authored height");

  const positions = (mesh: typeof rounded.meshes[string]) => new Set(Array.from({ length: mesh.positions.length / 3 }, (_, index) => mesh.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(6)).join(":")));
  const allTop = new Set([...positions(rounded.meshes["rim-2"]), ...positions(rounded.meshes["rim-3"])]), wallPoints = positions(rounded.meshes["rim-1"]);
  for (const edge of rounded.cliffs) for (const endpoint of [edge.a, edge.b]) {
    const key = endpoint.map(value => value.toFixed(6)).join(":");
    assert.ok(allTop.has(key), "rounded top owns every exact wall rim endpoint");
    assert.ok(wallPoints.has(key), "wall ring zero exactly meets the rounded top");
  }
  const materialHeights = (mesh: typeof rounded.meshes[string]) => {
    const result = new Map<string, number>(); for (let index = 0; index < mesh.positions.length; index += 3) result.set(`${mesh.positions[index].toFixed(7)}:${mesh.positions[index + 2].toFixed(7)}`, mesh.positions[index + 1]); return result;
  };
  const dirt = materialHeights(rounded.meshes["rim-3"]), stone = materialHeights(rounded.meshes["rim-2"]), shared = [...dirt.keys()].filter(key => stone.has(key));
  assert.ok(shared.length > 0, "fixture contains a coplanar internal material boundary");
  for (const key of shared) assert.ok(Math.abs(dirt.get(key)! - stone.get(key)!) < 1e-10, "materials share exact geometry positions");

  const beforeWall = legacy.meshes["rim-1"], afterWall = rounded.meshes["rim-1"]; assert.equal(afterWall.positions.length, beforeWall.positions.length);
  let changedWall = 0;
  for (let index = 0; index < afterWall.positions.length; index += 3) {
    assert.equal(afterWall.positions[index], beforeWall.positions[index]); assert.equal(afterWall.positions[index + 2], beforeWall.positions[index + 2]);
    if (afterWall.positions[index + 1] !== beforeWall.positions[index + 1]) { changedWall++; assert.ok(afterWall.positions[index + 1] < beforeWall.positions[index + 1], "only ring zero descends"); }
  }
  assert.ok(changedWall > 0 && changedWall < afterWall.positions.length / 3, "authored lower section rings and creases remain fixed");
  for (const mesh of Object.values(rounded.meshes)) for (let index = 0; index < mesh.indices.length; index += 3) {
    const points = mesh.indices.slice(index, index + 3).map(id => mesh.positions.slice(id * 3, id * 3 + 3));
    const a = points[1].map((value, axis) => value - points[0][axis]), b = points[2].map((value, axis) => value - points[0][axis]);
    const area = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
    assert.ok(Number.isFinite(area) && area > 1e-10, `rounded triangle ${mesh.id}:${index / 3} remains finite and non-degenerate`);
  }
  const bands = section.length - 1;
  for (let triangle = 0; triangle < afterWall.indices.length / 3; triangle++) {
    const segment = rounded.cliffs[Math.floor(triangle / (bands * 2))], ids = afterWall.indices.slice(triangle * 3, triangle * 3 + 3), points = ids.map(id => afterWall.positions.slice(id * 3, id * 3 + 3));
    const a = points[1].map((value, axis) => value - points[0][axis]), b = points[2].map((value, axis) => value - points[0][axis]);
    const nx = -(a[1] * b[2] - a[2] * b[1]), nz = -(a[0] * b[1] - a[1] * b[0]), dx = segment.b[0] - segment.a[0], dz = segment.b[2] - segment.a[2];
    assert.ok(nx * dz - nz * dx > 1e-10, `wall triangle ${triangle} keeps LH outward winding`);
  }
  const low = compileMap(map({ width: 1, depth: 1, layers: [{
    id: "low", type: "terrain", baseHeight: 0, heights: [.05, .05, .05, .05], tiles: [3],
    profile: { kind: "rock", contour: .8, roughness: 0, strata: 5, bevel: .2, rim: { width: .3, drop: .2 } },
  }] }));
  const lowRim = Math.min(...low.cliffs.flatMap(edge => [edge.a[1], edge.b[1]]));
  assert.ok(Math.abs(lowRim - .04) < 1e-10, "low support clamps the lip above its unchanged first wall ring");
});

test("omitting rim retains the exact pre-rim contour compiler result", () => {
  const width = 3, depth = 3, spec = map({ name: "rim-legacy", width, depth, tileSize: 1, seed: 29, layers: [{
    id: "ledge", type: "terrain", baseHeight: -2,
    heights: Array.from({ length: 16 }, (_, index) => 1 + (index % 4) * .03 + Math.floor(index / 4) * .02), tiles: [3, 3, 2, 3, 0, 2, 3, 3, 2],
    profile: { kind: "rock", contour: .8, roughness: .35, strata: 6, bevel: .2, wallMaterial: 1 },
  }] });
  const compiled = compileMap(spec), hash = createHash("sha256").update(JSON.stringify(compiled)).digest("hex");
  assert.equal(hash, "2e866af772b1007ac36a9e17c615345e4ce9833eb24e25f1d203cb5789073ab1");
  const explicitUndefined = structuredClone(spec); const layer = explicitUndefined.layers[0]; assert.equal(layer.type, "terrain"); layer.profile!.rim = undefined;
  assert.deepEqual(compileMap(explicitUndefined), compiled);
});

test("rim composes idempotently with edge fairing and keeps selective-section lower rings fixed", () => {
  const width = 5, depth = 5, tiles = Array(25).fill(2); tiles[12] = 0;
  const heights = Array.from({ length: 36 }, (_, index) => 1 + (index % 6) * .02 + Math.floor(index / 6) * .03);
  const profile = {
    kind: "rock" as const, contour: .9, edgeScale: 2, edgeStrength: .7, roughness: 0, strata: 7, bevel: .2, wallMaterial: 1 as const,
    section: [{ at: 0, offset: 0 }, { at: .35, offset: .2 }, { at: .7, offset: -.08 }, { at: 1, offset: 0 }],
    selectiveSection: { span: 1.5, coverage: .4, maxEvents: 2, baseInset: .1, minRunLength: 1 },
  };
  const legacySpec = map({ name: "rim-composition", width, depth, tileSize: 1, seed: 31, layers: [{ id: "combined", type: "terrain", baseHeight: -2, heights, tiles, profile }] });
  const rimSpec = structuredClone(legacySpec), layer = rimSpec.layers[0]; assert.equal(layer.type, "terrain"); layer.profile!.rim = { width: .3, drop: .2 };
  const legacy = compileMap(legacySpec), rounded = compileMap(rimSpec), beforeTop = legacy.meshes["combined-2"], afterTop = rounded.meshes["combined-2"];
  assert.equal(afterTop.positions.length, beforeTop.positions.length); let changedTop = 0, unchangedTop = 0;
  for (let index = 0; index < afterTop.positions.length; index += 3) {
    assert.equal(afterTop.positions[index], beforeTop.positions[index]); assert.equal(afterTop.positions[index + 2], beforeTop.positions[index + 2]);
    const drop = beforeTop.positions[index + 1] - afterTop.positions[index + 1];
    assert.ok(drop >= -1e-10 && drop <= .2 + 1e-10, `shared fairing point descends at most once, got ${drop}`);
    if (drop > 1e-10) changedTop++; else unchangedTop++;
  }
  assert.ok(changedTop > 0 && unchangedTop > 0);
  const beforeWall = legacy.meshes["combined-1"], afterWall = rounded.meshes["combined-1"], originalRim = new Map<string, number>();
  for (const edge of legacy.cliffs) for (const point of [edge.a, edge.b]) originalRim.set(`${point[0].toFixed(7)}:${point[2].toFixed(7)}`, point[1]);
  assert.equal(afterWall.positions.length, beforeWall.positions.length); let changedWall = 0;
  for (let index = 0; index < afterWall.positions.length; index += 3) {
    assert.equal(afterWall.positions[index], beforeWall.positions[index]); assert.equal(afterWall.positions[index + 2], beforeWall.positions[index + 2]);
    if (afterWall.positions[index + 1] === beforeWall.positions[index + 1]) continue;
    changedWall++; const key = `${beforeWall.positions[index].toFixed(7)}:${beforeWall.positions[index + 2].toFixed(7)}`, rimHeight = originalRim.get(key);
    assert.ok(rimHeight !== undefined && Math.abs(beforeWall.positions[index + 1] - rimHeight) < 1e-7, "only selective-section ring zero may descend");
  }
  assert.ok(changedWall > 0, "combined option creates a rounded wall join");
});

test("connected contours preserve cell-centre topology, authored heights, rim seams, and LH winding", () => {
  const width = 5, depth = 5, tileSize = 2;
  const tiles = [
    0, 2, 2, 2, 0,
    2, 2, 2, 2, 2,
    2, 2, 0, 2, 2,
    2, 2, 2, 2, 2,
    0, 2, 2, 2, 0,
  ];
  const heights = Array.from({ length: (width + 1) * (depth + 1) }, (_, index) => {
    const x = index % (width + 1), z = Math.floor(index / (width + 1)); return 1 + x * .1 + z * .2;
  });
  const spec = map({ width, depth, tileSize, seed: 41, layers: [{
    id: "contour", type: "terrain", baseHeight: -3, heights, tiles,
    profile: { kind: "rock", contour: .9, edgeScale: 4, edgeStrength: .85, roughness: 0, strata: 6, bevel: .25, wallMaterial: 1 },
  }] });
  const compiled = compileMap(spec), repeated = compileMap(spec), top = compiled.meshes["contour-2"], wall = compiled.meshes["contour-1"];
  assert.deepEqual(repeated, compiled, "contour compile remains deterministic"); assert.ok(top && wall && compiled.cliffs.length > 20);
  const contains = (x: number, z: number) => {
    for (let i = 0; i < top.indices.length; i += 3) {
      const points = top.indices.slice(i, i + 3).map(id => [top.positions[id * 3], top.positions[id * 3 + 2]]);
      const [a, b, c] = points, cross = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (cross(a, b, [x, z]) >= -1e-7 && cross(b, c, [x, z]) >= -1e-7 && cross(c, a, [x, z]) >= -1e-7) return true;
    }
    return false;
  };
  for (let z = 0; z < depth; z++) for (let x = 0; x < width; x++) assert.equal(contains((x + .5) * tileSize, (z + .5) * tileSize), Boolean(tiles[z * width + x]), `cell-centre anchor ${x},${z}`);
  for (const [dx, dz] of [[-.2, 0], [.2, 0], [0, -.2], [0, .2]]) assert.equal(contains((2.5 + dx) * tileSize, (2.5 + dz) * tileSize), false, "one-cell hole retains useful width after fairing");
  for (let i = 0; i < top.positions.length; i += 3) {
    const x = top.positions[i], y = top.positions[i + 1], z = top.positions[i + 2];
    assert.ok(Math.abs(y - (1 + x / tileSize * .1 + z / tileSize * .2)) < 1e-7, "numeric height field remains the top source");
  }
  for (let i = 0; i < top.indices.length; i += 3) {
    const points = top.indices.slice(i, i + 3).map(index => [top.positions[index * 3], top.positions[index * 3 + 2]]);
    const area = (points[1][0] - points[0][0]) * (points[2][1] - points[0][1]) - (points[1][1] - points[0][1]) * (points[2][0] - points[0][0]);
    assert.ok(area > 1e-9, `faired top face ${i / 3} retains upward LH winding without a fold`);
  }
  const positions = (mesh: typeof top) => new Set(Array.from({ length: mesh.positions.length / 3 }, (_, index) => mesh.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(6)).join(":")));
  const topPoints = positions(top), wallPoints = positions(wall);
  for (const edge of compiled.cliffs) for (const endpoint of [edge.a, edge.b]) {
    const key = endpoint.map(value => value.toFixed(6)).join(":");
    assert.ok(topPoints.has(key), "clipped top owns every rim endpoint"); assert.ok(wallPoints.has(key), "ring zero exactly owns every rim endpoint");
  }
  for (let i = 0; i < wall.indices.length; i += 3) {
    const ids = wall.indices.slice(i, i + 3), points = ids.map(id => wall.positions.slice(id * 3, id * 3 + 3));
    const u = points[1].map((value, axis) => value - points[0][axis]), v = points[2].map((value, axis) => value - points[0][axis]);
    const nx = -(u[1] * v[2] - u[2] * v[1]), nz = -(u[0] * v[1] - u[1] * v[0]), length = Math.hypot(nx, nz);
    const cx = (points[0][0] + points[1][0] + points[2][0]) / 3, cz = (points[0][2] + points[1][2] + points[2][2]) / 3;
    assert.ok(length > 1e-8 && !contains(cx + nx / length * .01, cz + nz / length * .01), `wall face ${i / 3} points outside the continuous top in Babylon LH`);
  }
  const unfairedLayer = structuredClone(spec.layers[0]); assert.equal(unfairedLayer.type, "terrain"); delete unfairedLayer.profile!.edgeScale; delete unfairedLayer.profile!.edgeStrength;
  const unfaired = compileMap({ ...spec, layers: [unfairedLayer] }); assert.equal(unfaired.cliffs.length, compiled.cliffs.length);
  const maxRimShift = Math.max(...compiled.cliffs.map((edge, index) => Math.hypot(edge.a[0] - unfaired.cliffs[index].a[0], edge.a[2] - unfaired.cliffs[index].a[2])));
  assert.ok(maxRimShift > tileSize * .05, "world-scale fairing materially moves the rim rather than becoming a no-op safety fallback");
});

test("authored cliff sections create shared broad planes and preserve useful hole clearance", () => {
  const width = 5, depth = 5, tileSize = 2, tiles = Array(25).fill(2); tiles[12] = 0;
  const section = [{ at: 0, offset: 0 }, { at: .5, offset: 1 }, { at: 1, offset: 0 }];
  const spec = map({ width, depth, tileSize, seed: 3, layers: [{
    id: "section", type: "terrain", baseHeight: -3, heights: Array(36).fill(1), tiles,
    profile: { kind: "rock", contour: .9, roughness: 1, strata: 10, bevel: .3, wallMaterial: 1, section },
  }] });
  const compiled = compileMap(spec), wall = compiled.meshes["section-1"], reseeded = compileMap({ ...spec, seed: 99 }); assert.ok(wall);
  assert.deepEqual(reseeded.meshes["section-1"].positions, wall.positions, "authored section positions contain no generic seeded ring noise");
  assert.equal(wall.indices.length / 3, compiled.cliffs.length * 2 * (section.length - 1), "section knots replace the generic strata count");
  const mid = Array.from({ length: wall.positions.length / 3 }, (_, index) => wall.positions.slice(index * 3, index * 3 + 3)).filter(point => Math.abs(point[1] + 1) < 1e-8);
  assert.ok(mid.some(point => Math.abs(point[2] + 1) < 1e-6), "an open outer cliff retains the full authored one-world-unit offset");
  const horizontal = mid.filter(point => Math.abs(point[2] - 5) < .15), left = horizontal.filter(point => point[0] < 5).map(point => point[0]), right = horizontal.filter(point => point[0] > 5).map(point => point[0]);
  assert.ok(left.length && right.length); const opening = Math.min(...right) - Math.max(...left);
  assert.ok(opening >= tileSize * .5, `opposing hole walls retain at least half the authored cell width, got ${opening}`);
  const creaseNormals = new Map<string, number[][]>();
  for (let index = 0; index < wall.positions.length / 3; index++) if (Math.abs(wall.positions[index * 3 + 1] + 1) < 1e-8) {
    const key = wall.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(6)).join(":"), list = creaseNormals.get(key) ?? [];
    list.push(wall.normals.slice(index * 3, index * 3 + 3)); creaseNormals.set(key, list);
  }
  assert.ok([...creaseNormals.values()].some(normals => normals.length > 1 && normals.some((normal, index) => normals.slice(index + 1).some(other => normal.reduce((sum, value, axis) => sum + value * other[axis], 0) < .99))), "section knots retain a visible normal crease between adjacent broad bands");
  for (let segment = 0; segment < compiled.cliffs.length; segment++) for (let band = 0; band < section.length - 1; band++) {
    const offset = (segment * (section.length - 1) + band) * 6, ids = wall.indices.slice(offset, offset + 6), source = compiled.cliffs[segment], dx = source.b[0] - source.a[0], dz = source.b[2] - source.a[2], lengthSquared = dx * dx + dz * dz;
    const point = (id: number) => [wall.positions[id * 3], wall.positions[id * 3 + 2]], topA = point(ids[0]), lowA = point(ids[1]), lowB = point(ids[2]), topB = point(ids[5]);
    for (const [a, b] of [[topA, topB], [lowA, lowB]]) assert.ok((b[0] - a[0]) * dx + (b[1] - a[1]) * dz > lengthSquared * .14, "local section offset backs off before a ring edge reverses or collapses");
  }
  const rim = new Set(Array.from({ length: wall.positions.length / 3 }, (_, index) => wall.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(6)).join(":")));
  for (const edge of compiled.cliffs) for (const endpoint of [edge.a, edge.b]) assert.ok(rim.has(endpoint.map(value => value.toFixed(6)).join(":")), "section rim stays exactly joined");
});

test("selective sections cap broad events and leave most physical boundary points quiet", () => {
  const boundary = [
    { a: { x: 0, y: 1, z: 0 }, b: { x: 8, y: 1, z: 0 } },
    { a: { x: 8, y: 1, z: 0 }, b: { x: 8, y: 1, z: 6 } },
    { a: { x: 8, y: 1, z: 6 }, b: { x: 0, y: 1, z: 6 } },
    { a: { x: 0, y: 1, z: 6 }, b: { x: 0, y: 1, z: 0 } },
  ];
  const option = { span: 3, coverage: .2, maxEvents: 2, minRunLength: 4 };
  const first = planSelectiveBoundarySections(boundary, 1, option), second = planSelectiveBoundarySections(boundary, 1, option);
  assert.deepEqual(second, first, "run selection is deterministic");
  assert.equal(first.events.length, 2); const eventLength = first.events.reduce((sum, event) => sum + event.end - event.start, 0);
  assert.ok(eventLength <= 28 * option.coverage + 1e-8, "global coverage is a hard cap");
  assert.ok(first.events.every(event => event.end - event.start <= option.span + 1e-8), "each run contributes at most one bounded event");
  const weights = [...first.weights.values()]; assert.ok(weights.some(weight => weight > .99), "event centre is fully authored");
  assert.ok(weights.filter(weight => weight < 1e-8).length > weights.length / 2, "the majority of rim samples remain plain");
  assert.ok(weights.some(weight => weight === 0), "event endpoints share the exact quiet envelope");
  for (const segment of first.contours) for (const point of [segment.a, segment.b]) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z));
  const quiet = planSelectiveBoundarySections(boundary, 1, { ...option, coverage: 0 }); assert.equal(quiet.events.length, 0, "coverage zero is an explicit quiet descent");
});

test("selective sections keep holed contour walls finite and non-collapsed", () => {
  const width = 5, depth = 5, tileSize = 2, tiles = Array(25).fill(2); tiles[12] = 0;
  const section = [{ at: 0, offset: 0 }, { at: .5, offset: 1 }, { at: 1, offset: 0 }];
  const spec = map({ width, depth, tileSize, seed: 3, layers: [{
    id: "selective-hole", type: "terrain", baseHeight: -3, heights: Array(36).fill(1), tiles,
    profile: { kind: "rock", contour: .9, roughness: 0, strata: 8, bevel: .3, wallMaterial: 1, section, selectiveSection: { span: 3, coverage: .3, maxEvents: 2, baseInset: .2, minRunLength: 3 } },
  }] });
  const compiled = compileMap(spec), repeated = compileMap(spec), wall = compiled.meshes["selective-hole-1"];
  assert.deepEqual(repeated, compiled); assert.ok(wall);
  for (let index = 0; index < wall.indices.length; index += 3) {
    const ids = wall.indices.slice(index, index + 3), points = ids.map(id => wall.positions.slice(id * 3, id * 3 + 3));
    const u = points[1].map((value, axis) => value - points[0][axis]), v = points[2].map((value, axis) => value - points[0][axis]);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    assert.ok(Number.isFinite(area) && area > 1e-9, `section triangle ${index / 3} is finite and non-collapsed`);
  }
});

test("variable lower fields join plain slab walls and downward caps exactly", () => {
  const layer = { id: "gradient", type: "terrain" as const, baseHeight: 2, baseHeights: [4, 5, 6, 7], heights: [10, 10, 10, 10], tiles: [2], bottomCap: true };
  const compiled = compileMap(map({ width: 1, depth: 1, layers: [layer] })), mesh = compiled.meshes["gradient-2"];
  assert.equal(compiled.cliffs.length, 4); assert.ok(compiled.cliffs.every(edge => edge.baseA !== undefined && edge.baseB !== undefined));
  const lower = (x: number, z: number) => 4 + x + 2 * z, baseVertices: number[] = [];
  for (let index = 0; index < mesh.positions.length / 3; index++) {
    const x = mesh.positions[index * 3], y = mesh.positions[index * 3 + 1], z = mesh.positions[index * 3 + 2];
    if (Math.abs(y - lower(x, z)) < 1e-7 && mesh.normals[index * 3 + 1] < 0) baseVertices.push(index);
  }
  assert.equal(baseVertices.length, 4, "separate bottom seam owns the four sloping cap corners");
  assert.ok(baseVertices.every(index => mesh.normals[index * 3 + 1] < 0), "sloping cap keeps a downward LH normal");
  const points = new Set(baseVertices.map(index => mesh.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(7)).join(":")));
  for (const edge of compiled.cliffs) for (const [point, y] of [[edge.a, edge.baseA!], [edge.b, edge.baseB!]] as const) assert.ok(points.has([point[0], y, point[2]].map(value => value.toFixed(7)).join(":")), "wall and cap share exact lower positions");
  const legacy = compileMap(map({ width: 1, depth: 1, layers: [{ ...layer, baseHeights: undefined }] }));
  assert.ok(legacy.cliffs.every(edge => !("baseA" in edge) && !("baseB" in edge)), "constant-base cliff metadata remains byte-shape compatible");
});

test("authored contoured rock caps preserve holes, lower joins, and positive thickness", () => {
  const width = 3, depth = 3, lower = Array.from({ length: 16 }, (_, index) => 4 + (index % 4) * .1 + Math.floor(index / 4) * .2);
  const layer = {
    id: "capped-contour", type: "terrain" as const, baseHeight: 3, baseHeights: lower, heights: Array(16).fill(8), tiles: [2, 2, 2, 2, 0, 2, 2, 2, 2], bottomCap: true,
    profile: { kind: "rock" as const, contour: .85, roughness: 0, strata: 6, bevel: .2, wallMaterial: 1 as const, section: [{ at: 0, offset: 0 }, { at: .5, offset: .3 }, { at: 1, offset: 0 }] },
  };
  const compiled = compileMap(map({ width, depth, layers: [layer] })), cap = compiled.meshes["capped-contour-2"], wall = compiled.meshes["capped-contour-1"];
  assert.ok(cap && wall && compiled.cliffs.length > 4);
  const capPoints = new Set<string>(), baseTriangles: number[][] = [];
  for (let index = 0; index < cap.positions.length / 3; index++) if (cap.normals[index * 3 + 1] < 0) capPoints.add(cap.positions.slice(index * 3, index * 3 + 3).map(value => value.toFixed(7)).join(":"));
  for (let index = 0; index < cap.indices.length; index += 3) {
    const ids = cap.indices.slice(index, index + 3); if (ids.every(id => cap.normals[id * 3 + 1] < 0)) baseTriangles.push(ids);
  }
  assert.ok(baseTriangles.length > 0 && baseTriangles.every(ids => ids.every(id => cap.normals[id * 3 + 1] < 0)), "contour cap uses a distinct downward normal seam");
  for (const ids of baseTriangles) {
    const cx = ids.reduce((sum, id) => sum + cap.positions[id * 3], 0) / 3, cz = ids.reduce((sum, id) => sum + cap.positions[id * 3 + 2], 0) / 3;
    assert.ok(cx < 1.25 || cx > 1.75 || cz < 1.25 || cz > 1.75, "enclosed centre hole remains open in the projected cap");
  }
  for (const edge of compiled.cliffs) for (const [point, y] of [[edge.a, edge.baseA!], [edge.b, edge.baseB!]] as const) assert.ok(capPoints.has([point[0], y, point[2]].map(value => value.toFixed(7)).join(":")), "contour cap exactly meets every wall base endpoint");
  for (const mesh of Object.values(compiled.meshes)) for (const value of [...mesh.positions, ...mesh.normals]) assert.ok(Number.isFinite(value));
  assert.throws(() => validateMap(map({ width, depth, layers: [{ ...layer, profile: { ...layer.profile, section: undefined } }] })), /stable-footprint/);
  assert.throws(() => validateMap(map({ width, depth, layers: [{ ...layer, profile: { ...layer.profile, selectiveSection: { span: 1, coverage: .2, baseInset: .1 } } }] })), /stable-footprint/);
});

test("variable lower fields validate used samples and bound rounded rims locally", () => {
  const terrain = { id: "ground", type: "terrain" as const, baseHeight: -2, heights: [0, 0, 0, 0], tiles: [2] };
  assert.throws(() => validateMap(map({ width: 1, depth: 1, layers: [{ ...terrain, baseHeights: [-1, -1, null, -1] }] })), /non-finite baseHeight/);
  const sparse = Array<number | null>(4); sparse[0] = sparse[1] = sparse[3] = -1;
  assert.throws(() => validateMap(map({ width: 1, depth: 1, layers: [{ ...terrain, baseHeights: sparse }] })), /non-finite baseHeight/);
  assert.throws(() => validateMap(map({ width: 1, depth: 1, layers: [{ ...terrain, baseHeight: -2, baseHeights: [-3, -1, -1, -1] }] })), /below baseHeight/);
  assert.throws(() => validateMap(map({ width: 1, depth: 1, layers: [{ ...terrain, baseHeights: [0, -1, -1, -1] }] })), /below its used height/);
  const compiled = compileMap(map({ width: 1, depth: 1, layers: [{ id: "thin", type: "terrain", baseHeight: 0, baseHeights: [4.8, 4.8, 4.8, 4.8], heights: [5, 5, 5, 5], tiles: [2], profile: { kind: "rock", contour: .8, roughness: 0, strata: 5, bevel: .2, rim: { width: .3, drop: 2 } } }] }));
  for (const edge of compiled.cliffs) { assert.ok(edge.baseA !== undefined && edge.baseB !== undefined); assert.ok(edge.a[1] > edge.baseA! && edge.b[1] > edge.baseB!, "rim safety preserves positive local thickness"); }
});
