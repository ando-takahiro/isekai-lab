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
  /** Opt-in sparse application of an authored section along broad semantic boundary runs. */
  selectiveSection?: { span: number; coverage: number; maxEvents?: number; baseInset?: number; minRunLength?: number };
  /** Rounded top lip measured in world units. Requires a connected contour. */
  rim?: { width: number; drop: number; variation?: number };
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
  /** Optional lower corner field. `baseHeight` remains its fallback and lower bound. */
  baseHeights?: Array<number | null>;
  /** Row-major corner samples: `(depth + 1) * (width + 1)`. */
  heights: Array<number | null>;
  /** Row-major cells. 0 is a hole; material ids are defined by MATERIALS. */
  tiles: number[];
  /** Close an unprofiled grid slab with flat, downward-facing cell bottoms. */
  bottomCap?: boolean;
  /** May be hidden by the authored scene cutaway while still manually visible. */
  cameraOccluder?: boolean;
  profile?: RockTerrainProfile;
}
export interface WaterLayer { id: string; type: "water"; visible?: boolean; level: number; tiles: number[]; }
export interface TerrainObject {
  id: string; kind: ObjectKind; x: number; z: number; y: number;
  width: number; depth: number; height: number; rotation?: number;
}
export interface ObjectsLayer { id: string; type: "objects"; visible?: boolean; objects: TerrainObject[]; }
export type CaveSurfaceRole = "floor" | "wall" | "ceiling";
export interface CaveChamber { id: string; center: [number, number, number]; halfSize: [number, number, number]; roundness: number; yaw?: number; }
export interface CaveRift { id: string; path: Array<[number, number, number]>; radii: [number, number, number]; }
export interface CaveRockVolume { id: string; center: [number, number, number]; halfSize: [number, number, number]; roundness: number; yaw?: number; }
export interface CaveSurfaceRelief {
  /** World-space wavelength for deterministic multi-band relief. */
  scale: number;
  floorAmplitude: number;
  wallAmplitude: number;
  ceilingAmplitude: number;
  /** Blend from smooth signed noise (0) toward angular ridged relief (1). */
  ridged?: number;
  /** Additional world-space margin kept still around view cores and walkways. */
  protection?: number;
}
export interface CaveRockMass { id: string; footprint: Array<[number, number]>; bottom: number; top: number; bevel?: number; baseExpand?: number; section?: Array<{ at: number; offset: number }>; }
export interface CaveWalkway { id: string; points: Array<[number, number, number]>; width: number; laneWidth?: number; headroom: number; surface: "terrain" | "clearance"; }
export type CaveScenicCutPrimitive =
  /** A convex XZ rectangular frustum from bottom to top. `roundness` is its world-unit edge/cap radius. */
  | { id: string; kind: "wedge"; bottom: [number, number, number]; top: [number, number, number]; bottomHalfSize: [number, number]; topHalfSize: [number, number]; yaw?: number; roundness?: number; }
  | { id: string; kind: "ellipsoid"; center: [number, number, number]; radii: [number, number, number]; yaw?: number; };
/** Optional scenic air, bounded above so it can broaden a vault without opening the map exterior. */
export interface CaveScenicCuts { ceilingY: number; primitives: CaveScenicCutPrimitive[]; }
export interface CaveVolumeLayer {
  id: string; type: "cave-volume"; visible?: boolean; domain: Bounds; voxelSize: number; chunkSize: number;
  chambers: CaveChamber[]; rifts: CaveRift[]; blend?: number; warp?: { amplitude: number; scale: number };
  /** Final authored air union, applied after solid features and before walk constraints. */
  viewCores?: CaveRift[];
  /** Bounded naturalistic air cuts applied before protected view and walking cores. */
  scenicCuts?: CaveScenicCuts;
  /** Attached rounded solid volumes evaluated in the common scalar field. */
  rockVolumes?: CaveRockVolume[];
  rockMasses?: CaveRockMass[];
  walkways?: CaveWalkway[];
  /** Crack-free post-extraction 1-to-4 refinement and bounded geometric relief. */
  surfaceRelief?: CaveSurfaceRelief;
  materials?: Partial<Record<CaveSurfaceRole, MaterialId>>;
}
export type LayerSpec = TerrainLayer | WaterLayer | ObjectsLayer | CaveVolumeLayer;
export interface SceneView {
  target: [number, number, number]; alpha: number; beta: number;
  /** Full orthographic viewport height in world units. */
  height: number;
  cutaway?: { focus: [number, number, number]; radius: number };
  locked?: boolean;
  perspective?: { position: [number, number, number]; fov: number; near?: number; far?: number };
  /** Retain points where dot(normal, point) + offset <= 0. */
  section?: { normal: [number, number, number]; offset: number; cap?: boolean };
}
export interface CaveDepthShade { startY: number; fullY: number; intensity: number; }
export interface CaveAppearance {
  preset: "cave-materials-v1";
  scope: "proof" | "cave";
  stoneStyle?: "bonded";
  vegetation?: "cave-understory-v1" | "cave-understory-v2" | "cave-understory-v3" | "cave-understory-v4";
  /** Darkens only the natural cave-rock material below startY, reaching full strength at fullY. */
  depthShade?: CaveDepthShade;
}
export interface MapSpec {
  version?: 1; name: string; width: number; depth: number; tileSize: number; seed: number; layers: LayerSpec[]; sceneView?: SceneView; appearance?: CaveAppearance;
}

export interface CompiledMesh {
  id: string; layerId: string; material: MaterialId | "water";
  positions: number[]; normals: number[]; uvs: number[]; colors: number[]; indices: number[];
  surfaceRole?: CaveSurfaceRole; cameraOccluder?: boolean;
}
export interface Bounds { min: [number, number, number]; max: [number, number, number]; }
export interface CompileStats { vertices: number; triangles: number; terrainCells: number; exposedCliffs: number; waterCells: number; objects: number; }
/** Exposed-only cliff lines let renderers decorate geology without filling the map with props. */
export interface CliffEdge { layerId: string; a: [number, number, number]; b: [number, number, number]; baseHeight: number; baseA?: number; baseB?: number; }
export interface CompileResult { meshes: Record<string, CompiledMesh>; objects: TerrainObject[]; cliffs: CliffEdge[]; bounds: Bounds; stats: CompileStats; warnings: string[]; }
