// Finite, Tiled-shaped replay input: orthogonal occupancy, shared corners, and water mask.
// It deliberately does not depend on cave-volume rules or a TMJ importer.

export const BANK_LAYER_ID = "replay-riverbank";
export const WATER_LAYER_ID = "replay-river";
export const BANK_EDIT = Object.freeze({ x: 14, z: 5 });
export const FIXED_WALK_LANE = Object.freeze({
  // Inclusive cell bounds. This rectangular lane must remain flat and occupied.
  minX: 3, maxX: 16, minZ: 8, maxZ: 10, height: 0.32,
});

const WIDTH = 20;
const DEPTH = 16;
const TILE_SIZE = 0.5;
const WATER_LEVEL = -0.62;

const cellIndex = (x, z) => z * WIDTH + x;
const cornerIndex = (x, z) => z * (WIDTH + 1) + x;
const clone = value => structuredClone(value);

function createTiles() {
  const tiles = Array(WIDTH * DEPTH).fill(0);
  // A deliberately angular shoreline: it is authored occupancy, not generated geometry.
  const shoreStart = [6, 5, 5, 4, 4, 5, 5, 6, 6, 5, 5, 4, 4, 5, 5, 6, 6, 7, 7, 8];
  for (let x = 0; x < WIDTH; x++) {
    for (let z = shoreStart[x]; z < DEPTH; z++) {
      const inLane = x >= FIXED_WALK_LANE.minX && x <= FIXED_WALK_LANE.maxX
        && z >= FIXED_WALK_LANE.minZ && z <= FIXED_WALK_LANE.maxZ;
      // Moist moss belongs at the water side, dirt carries the route, stone makes shoulders legible.
      tiles[cellIndex(x, z)] = inLane ? 3 : (z <= shoreStart[x] + 1 ? 4 : (z >= 13 ? 2 : 3));
    }
  }
  return tiles;
}

function createHeights() {
  const heights = Array((WIDTH + 1) * (DEPTH + 1)).fill(0.18);
  for (let z = 0; z <= DEPTH; z++) for (let x = 0; x <= WIDTH; x++) {
    // Broad shoulder slopes, with authored angular changes rather than per-cell random noise.
    let height = 0.16 + (z >= 12 ? (z - 11) * 0.075 : 0) + ((x === 2 || x === 17) ? 0.045 : 0);
    if (x >= FIXED_WALK_LANE.minX && x <= FIXED_WALK_LANE.maxX + 1
      && z >= FIXED_WALK_LANE.minZ && z <= FIXED_WALK_LANE.maxZ + 1) height = FIXED_WALK_LANE.height;
    // Two intentionally faceted shoulder crests to exercise shared-corner replay.
    if ((x === 2 || x === 18) && z >= 6 && z <= 12) height += 0.12;
    heights[cornerIndex(x, z)] = Number(height.toFixed(3));
  }
  return heights;
}

function createWaterMask() {
  const tiles = Array(WIDTH * DEPTH).fill(0);
  // Water occupies every empty cell below the jagged bank; the edited tile remains water-backed.
  const shoreStart = [6, 5, 5, 4, 4, 5, 5, 6, 6, 5, 5, 4, 4, 5, 5, 6, 6, 7, 7, 8];
  for (let x = 0; x < WIDTH; x++) for (let z = 0; z < shoreStart[x]; z++) tiles[cellIndex(x, z)] = 1;
  // The single replay edit removes this top bank tile and reveals an already authored water cell.
  tiles[cellIndex(BANK_EDIT.x, BANK_EDIT.z)] = 1;
  return tiles;
}

/** Returns a compact MapSpec that can be sent directly to compileMap(). */
export function createBankFixture() {
  return {
    version: 1,
    name: "cave-replay-01-bank-baseline",
    width: WIDTH,
    depth: DEPTH,
    tileSize: TILE_SIZE,
    seed: 20261129,
    sceneView: {
      target: [5, -0.2, 4.1], alpha: -0.72, beta: 1.06, height: 8.4, locked: true,
    },
    layers: [
      {
        id: BANK_LAYER_ID, type: "terrain", baseHeight: -1.18,
        heights: createHeights(), tiles: createTiles(),
        profile: {
          kind: "rock", contour: 0, roughness: 0.42, strata: 6, bevel: 0.22, wallMaterial: 1,
          section: [{ at: 0, offset: 0 }, { at: 0.28, offset: -0.18 }, { at: 0.7, offset: 0.12 }, { at: 1, offset: 0 }],
        },
      },
      { id: WATER_LAYER_ID, type: "water", level: WATER_LEVEL, tiles: createWaterMask() },
    ],
  };
}

/**
 * Removes exactly one shoreline occupancy cell. Water, shared corner heights, and the lane stay byte-identical.
 * The caller owns both returned specs; neither input is mutated.
 */
export function editBankTile(spec) {
  const edited = clone(spec);
  const bank = edited.layers.find(layer => layer.id === BANK_LAYER_ID && layer.type === "terrain");
  const water = edited.layers.find(layer => layer.id === WATER_LAYER_ID && layer.type === "water");
  if (!bank || !water) throw new Error("bank fixture requires named terrain and water layers");
  const index = BANK_EDIT.z * edited.width + BANK_EDIT.x;
  if (!bank.tiles[index]) throw new Error(`bank edit ${BANK_EDIT.x},${BANK_EDIT.z} is not occupied`);
  if (!water.tiles[index]) throw new Error(`bank edit ${BANK_EDIT.x},${BANK_EDIT.z} must remain water-backed`);
  bank.tiles[index] = 0;
  edited.name = "cave-replay-01-bank-edited";
  return edited;
}

const q = value => Number(value.toFixed(5));
function terrainLayer(spec) {
  const layer = spec.layers.find(candidate => candidate.id === BANK_LAYER_ID && candidate.type === "terrain");
  if (!layer) throw new Error("missing replay riverbank terrain layer");
  return layer;
}
function laneSnapshot(spec) {
  const layer = terrainLayer(spec), rows = [];
  for (let z = FIXED_WALK_LANE.minZ; z <= FIXED_WALK_LANE.maxZ; z++) for (let x = FIXED_WALK_LANE.minX; x <= FIXED_WALK_LANE.maxX; x++) {
    const corners = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]].map(([cx, cz]) => layer.heights[cz * (spec.width + 1) + cx]);
    rows.push({ x, z, tile: layer.tiles[z * spec.width + x], corners });
  }
  return rows;
}
function equalJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function triangleSignature(mesh, region) {
  const values = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const points = mesh.indices.slice(i, i + 3).map(index => [mesh.positions[index * 3], mesh.positions[index * 3 + 1], mesh.positions[index * 3 + 2]]);
    const center = points.reduce((sum, point) => [sum[0] + point[0] / 3, sum[1] + point[1] / 3, sum[2] + point[2] / 3], [0, 0, 0]);
    if (!region(center)) continue;
    values.push(points.map(point => point.map(q).join(",")).sort().join("/"));
  }
  return values.sort();
}
function meshSet(result) {
  return Object.values(result.meshes).filter(mesh => mesh.layerId === BANK_LAYER_ID);
}
function signature(result, region) {
  return meshSet(result).flatMap(mesh => triangleSignature(mesh, region).map(value => `${mesh.material}:${value}`)).sort();
}

/**
 * Throws on a non-local change; otherwise returns human-readable evidence for the replay receipt.
 * `beforeCompile` and `afterCompile` are the respective compileMap() results.
 */
export function verifyBankLocality(baseline, edited, beforeCompile, afterCompile) {
  if (!baseline || !edited || !beforeCompile || !afterCompile) throw new Error("baseline, edited, and both compile results are required");
  const beforeLane = laneSnapshot(baseline), afterLane = laneSnapshot(edited);
  if (!equalJson(beforeLane, afterLane)) throw new Error("bank edit changed fixed walk lane occupancy or shared corner heights");
  if (!beforeLane.every(cell => cell.tile && cell.corners.every(height => height === FIXED_WALK_LANE.height))) throw new Error("baseline fixed walk lane is not flat supported terrain");
  const beforeBank = terrainLayer(baseline), afterBank = terrainLayer(edited);
  const changedCells = [];
  for (let z = 0; z < baseline.depth; z++) for (let x = 0; x < baseline.width; x++) if (beforeBank.tiles[z * baseline.width + x] !== afterBank.tiles[z * edited.width + x]) changedCells.push({ x, z });
  if (!equalJson(changedCells, [BANK_EDIT])) throw new Error("edited fixture must differ by exactly the requested bank occupancy cell");
  const west = point => point[0] < 1.25;
  const east = point => point[0] > 8.75;
  const desired = point => point[0] >= 6.45 && point[0] <= 8.05 && point[2] >= 2.0 && point[2] <= 3.65;
  const fixedLane = point => point[0] >= FIXED_WALK_LANE.minX * TILE_SIZE && point[0] <= (FIXED_WALK_LANE.maxX + 1) * TILE_SIZE && point[2] >= FIXED_WALK_LANE.minZ * TILE_SIZE && point[2] <= (FIXED_WALK_LANE.maxZ + 1) * TILE_SIZE;
  const unchanged = (label, region) => {
    if (!equalJson(signature(beforeCompile, region), signature(afterCompile, region))) throw new Error(`bank edit changed unrelated ${label} compiled triangles`);
  };
  unchanged("west boundary", west); unchanged("east boundary", east); unchanged("fixed walk lane", fixedLane);
  const beforeDesired = signature(beforeCompile, desired), afterDesired = signature(afterCompile, desired);
  if (equalJson(beforeDesired, afterDesired)) throw new Error("bank edit produced no compiled shoreline change near the requested cell");
  return {
    fixedLane: { ...FIXED_WALK_LANE }, changedCell: { ...BANK_EDIT }, waterLevel: WATER_LEVEL,
    changedCells, unchanged: ["west-boundary", "east-boundary", "fixed-walk-lane"],
    desiredTriangleCounts: { before: beforeDesired.length, after: afterDesired.length },
  };
}
