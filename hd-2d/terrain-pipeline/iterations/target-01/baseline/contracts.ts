/** Versioned, editor-friendly input for the deterministic terrain compiler. */
export const MATERIALS = ["empty", "rock", "stone", "dirt", "moss", "wood"] as const;
export type MaterialId = 0 | 1 | 2 | 3 | 4 | 5;
export type ObjectKind = "bridge" | "stairs" | "lantern" | "crystal" | "pillar" | "crate" | "stalactite";

export interface TerrainLayer {
  id: string; type: "terrain"; visible?: boolean; baseHeight: number;
  /** Row-major corner samples: `(depth + 1) * (width + 1)`. */
  heights: Array<number | null>;
  /** Row-major cells. 0 is a hole; material ids are defined by MATERIALS. */
  tiles: number[];
}
export interface WaterLayer { id: string; type: "water"; visible?: boolean; level: number; tiles: number[]; }
export interface TerrainObject {
  id: string; kind: ObjectKind; x: number; z: number; y: number;
  width: number; depth: number; height: number; rotation?: number;
}
export interface ObjectsLayer { id: string; type: "objects"; visible?: boolean; objects: TerrainObject[]; }
export type LayerSpec = TerrainLayer | WaterLayer | ObjectsLayer;
export interface MapSpec {
  version?: 1; name: string; width: number; depth: number; tileSize: number; seed: number; layers: LayerSpec[];
}

export interface CompiledMesh {
  id: string; layerId: string; material: MaterialId | "water";
  positions: number[]; normals: number[]; uvs: number[]; colors: number[]; indices: number[];
}
export interface Bounds { min: [number, number, number]; max: [number, number, number]; }
export interface CompileStats { vertices: number; triangles: number; terrainCells: number; exposedCliffs: number; waterCells: number; objects: number; }
/** Exposed-only cliff lines let renderers decorate geology without filling the map with props. */
export interface CliffEdge { layerId: string; a: [number, number, number]; b: [number, number, number]; baseHeight: number; }
export interface CompileResult { meshes: Record<string, CompiledMesh>; objects: TerrainObject[]; cliffs: CliffEdge[]; bounds: Bounds; stats: CompileStats; warnings: string[]; }
