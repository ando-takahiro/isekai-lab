/** Versioned, editor-friendly input for the deterministic terrain compiler. */
export const MATERIALS = ["empty", "rock", "stone", "dirt", "moss", "wood"] as const;
export type MaterialId = 0 | 1 | 2 | 3 | 4 | 5;
export type ObjectKind = "bridge" | "stairs" | "lantern" | "crystal" | "pillar" | "crate" | "stalactite";

/** Optional reusable geological treatment for a tiled terrain mask. */
export interface RockTerrainProfile {
  kind: "rock";
  /** Connected-region contour interpolation strength. 0/omitted keeps the bevel compiler; 1 is fully cubic. */
  contour?: number;
  /** World-unit arclength window for region-level rim fairing; paired with edgeStrength. */
  /** Experimental fairing rejected in target-02 normal-view gate; omit in authored maps. */
  edgeScale?: number;
  /** Blend toward the faired rim: 0 preserves the contour and 1 applies the full bounded fairing. */
  /** Paired experimental fairing control; retained to reproduce rejected trials. */
  edgeStrength?: number;
  /** Authored cliff cross-section from rim (0) to base (1); offsets are signed world units along the exterior normal. */
  section?: Array<{ at: number; offset: number }>;
  /** Horizontal wall variation, from calm (0) to strongly faceted (1). */
  roughness: number;
  /** Number of continuous wall rings, including the rim and base: 5..10. */
  strata: number;
  /** Fraction of one tile cut from an exposed convex corner: 0..0.45. */
  bevel: number;
  /** Cliff material; the top tiles retain their own material. */
  wallMaterial?: MaterialId;
}

export interface TerrainLayer {
  id: string; type: "terrain"; visible?: boolean; baseHeight: number;
  /** Row-major corner samples: `(depth + 1) * (width + 1)`. */
  heights: Array<number | null>;
  /** Row-major cells. 0 is a hole; material ids are defined by MATERIALS. */
  tiles: number[];
  profile?: RockTerrainProfile;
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
