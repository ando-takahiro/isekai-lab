import type { CaveVolumeLayer } from './contracts.ts';
import { sampleCaveAir, validateCaveVolume } from './cave-volume.ts';

export interface AirInterval { floor: number; ceiling: number }
export interface CaveColumns {
  kind: 'cave-columns-v1'; width: number; depth: number; cellSize: number;
  origin: [number, number]; yRange: [number, number];
  columns: Array<{ x: number; z: number; air: AirInterval[] }>;
}

/** Downstream column-centre projection; the original scalar cave remains authoritative. */
export function projectCaveColumns(layer: CaveVolumeLayer, seed: number, cellSize = 1, yStep = layer.voxelSize / 2): CaveColumns {
  validateCaveVolume(layer);
  if (!Number.isFinite(cellSize) || cellSize <= 0 || !Number.isFinite(yStep) || yStep <= 0) throw Error('Cave columns require positive finite sampling sizes');
  const width = Math.ceil((layer.domain.max[0] - layer.domain.min[0]) / cellSize), depth = Math.ceil((layer.domain.max[2] - layer.domain.min[2]) / cellSize);
  const [low, high] = [layer.domain.min[1], layer.domain.max[1]], steps = Math.ceil((high - low) / yStep);
  if (width * depth * steps > 5_000_000) throw Error('Cave column projection exceeds sampling budget');
  const columns: CaveColumns['columns'] = [];
  for (let z = 0; z < depth; z++) for (let x = 0; x < width; x++) {
    const wx = Math.min(layer.domain.max[0] - 1e-6, layer.domain.min[0] + (x + .5) * cellSize), wz = Math.min(layer.domain.max[2] - 1e-6, layer.domain.min[2] + (z + .5) * cellSize);
    const sample = (y: number) => sampleCaveAir(layer, wx, y, wz, seed), air: AirInterval[] = [];
    let previousY = low, wasAir = sample(low) < 0, start = wasAir ? low : undefined;
    for (let j = 1; j <= steps; j++) {
      const y = Math.min(high, low + j * yStep), isAir = sample(y) < 0;
      if (isAir !== wasAir) {
        let a = previousY, b = y;
        for (let k = 0; k < 16; k++) { const middle = (a + b) / 2; if ((sample(middle) < 0) === wasAir) a = middle; else b = middle; }
        const crossing = (a + b) / 2;
        if (isAir) start = crossing; else { air.push({ floor: start!, ceiling: crossing }); start = undefined; }
      }
      previousY = y; wasAir = isAir;
    }
    if (start !== undefined) air.push({ floor: start, ceiling: high });
    columns.push({ x, z, air });
  }
  return { kind: 'cave-columns-v1', width, depth, cellSize, origin: [layer.domain.min[0], layer.domain.min[2]], yRange: [low, high], columns };
}

/** Valid Tiled object-layer JSON; it stores sampled vertical intervals, not the full 3D boundary. */
export function caveColumnsToTiled(columns: CaveColumns, source = 'cave-volume.agent.json') {
  const tilePixels = 32, count = Math.max(0, ...columns.columns.map(c => c.air.length));
  let objectId = 1;
  const layers = Array.from({ length: count }, (_, level) => ({ id: level + 1, name: `air-interval-${level}`, type: 'objectgroup', draworder: 'index', opacity: 1, visible: true, x: 0, y: 0,
    objects: columns.columns.filter(c => c.air[level]).map(c => ({ id: objectId++, name: `${c.x},${c.z}`, type: 'cave-air-column', x: c.x * tilePixels, y: c.z * tilePixels, width: tilePixels, height: tilePixels, rotation: 0, visible: true,
      properties: [{ name: 'floorY', type: 'float', value: c.air[level].floor }, { name: 'ceilingY', type: 'float', value: c.air[level].ceiling }] })) }));
  return { type: 'map', version: '1.10', orientation: 'orthogonal', renderorder: 'right-down', infinite: false, width: columns.width, height: columns.depth, tilewidth: tilePixels, tileheight: tilePixels, tilesets: [], layers, nextlayerid: layers.length + 1, nextobjectid: objectId,
    properties: [{ name: 'sourceCave', type: 'string', value: source }, { name: 'worldOriginX', type: 'float', value: columns.origin[0] }, { name: 'worldOriginZ', type: 'float', value: columns.origin[1] }, { name: 'worldCellSize', type: 'float', value: columns.cellSize }, { name: 'projection', type: 'string', value: 'Column-centre intervals. Original cave source required for full 3D geometry.' }] };
}
