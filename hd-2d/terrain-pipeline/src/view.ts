import type { Bounds, SceneView } from "./contracts.ts";

export type Vec3 = [number, number, number];

const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalized = (value: Vec3): Vec3 => { const length = Math.hypot(...value) || 1; return [value[0] / length, value[1] / length, value[2] / length]; };

/** Babylon ArcRotateCamera-compatible position, useful before an engine camera exists. */
export function cameraPositionForArcView(view: Pick<SceneView, "target" | "alpha" | "beta">, radius: number): Vec3 {
  const sinBeta = Math.sin(view.beta);
  return [view.target[0] + radius * Math.cos(view.alpha) * sinBeta, view.target[1] + radius * Math.cos(view.beta), view.target[2] + radius * Math.sin(view.alpha) * sinBeta];
}

/** Inverse of cameraPositionForArcView for an authored ArcRotate eye/target pair. */
export function arcViewForCameraPosition(position: Vec3, target: Vec3): { alpha: number; beta: number; radius: number } {
  const dx = position[0] - target[0], dy = position[1] - target[1], dz = position[2] - target[2], radius = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(radius) || radius < 1e-8) throw new Error("Camera view: position must be finite and distinct from target");
  return { alpha: Math.atan2(dz, dx), beta: Math.acos(Math.max(-1, Math.min(1, dy / radius))), radius };
}

/** Pure view-space test: projected overlap plus a centre strictly nearer than the focus. */
export function shouldHideCameraOccluder(bounds: Bounds, cameraPosition: Vec3, cameraTarget: Vec3, focus: Vec3, radius: number): boolean {
  const forward = normalized(subtract(cameraTarget, cameraPosition));
  let right = cross([0, 1, 0], forward); if (Math.hypot(...right) < 1e-8) right = [1, 0, 0]; right = normalized(right);
  const up = normalized(cross(forward, right)), relativeFocus = subtract(focus, cameraPosition), focusDepth = dot(relativeFocus, forward);
  if (!(focusDepth > 0)) return false;
  const focusU = dot(relativeFocus, right), focusV = dot(relativeFocus, up), centre: Vec3 = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
  const centreDepth = dot(subtract(centre, cameraPosition), forward); if (!(centreDepth > 0 && centreDepth < focusDepth)) return false;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]]) {
    const relative = subtract([x, y, z], cameraPosition), u = dot(relative, right), v = dot(relative, up);
    minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  const nearestU = Math.max(minU, Math.min(maxU, focusU)), nearestV = Math.max(minV, Math.min(maxV, focusV));
  return (nearestU - focusU) ** 2 + (nearestV - focusV) ** 2 <= radius ** 2;
}
