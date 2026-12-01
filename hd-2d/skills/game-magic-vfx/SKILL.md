---
name: game-magic-vfx
description: Design, implement, and refine RPG combat magic effects, especially 3D fire, ice, lightning, and magic circles, using spell intent, material behavior, timing, reference observation, and rendered feedback. Use for producing or improving game VFX and reusable effect families, not background maps, character art, or generic web animation.
metadata:
  version: "0.1"
---

# Make the magic act on something

Create an effect whose intent, material, direction, contact, and aftermath can be read in motion at the actual game camera. A convincing spell is a sequence of causes and consequences, not a collection of glowing primitives.

Honor the requested scope: a design proposal remains a proposal; an implementation request ends in a reviewable effect. Keep the user's accepted features as constraints. Do not add a casting ritual, projectile, smoke, camera shake, or a damage system merely because another spell used one.

Read [effect design](references/effect-design.md) when choosing shapes, materials, motion, or diagnosing a weak result. For work in `isekai-lab/hd-2d/vfx-lab`, also read [lab workflow](references/lab-workflow.md); its paths, timings, and capture settings are project conventions, not requirements for other engines.

## Define the event before adding parts

Infer a short spell scenario from the user's intent: source and target, single-target or area, what the magic physically does, the instant attack, control, or restoration takes effect, and what remains. Fire can burn and spread; ice can freeze, imprison, then fracture; lightning can connect and strike almost instantly. Choose the action, not just the elemental color.

Translate that scenario into a compact time sketch. For each necessary beat, state its visible action, dominant shape/value, acceleration or hold, contact point, and disappearance. Gather, flight, impact, hold, and release are options; omit beats that weaken the intended immediacy. Exact timings and geometric counts from past accepted examples are starting points, not universal recipes.

For a complaint such as "flat," "gentle," "repetitive," or "primitive," identify one visible cause before editing: constant velocity, identical loops, a smooth enclosure, a persistent straight wire, weak contact, or uniform brightness. Change the cause rather than increasing every emitter or adding bloom.

## Observe references as moving events

When reference research is requested or needed, prefer official gameplay, developer breakdowns, and primary technical documentation. Watch the relevant motion, including before and after contact; a thumbnail or ability name cannot establish animation behavior. Record the source, observed segment, concrete observation, proposed adaptation, and what was not verified. Distinguish official text, observed footage, and inferred implementation. Existing observations may be reused honestly; a new search is not mandatory for a small edit.

Compare equivalent beats, final camera scale, target size, and viewing conditions. If two effects have different timelines, compare their flight/impact/aftermath with both times stated. Borrow hierarchy, timing, contact, and material cues; do not copy game footage into runtime assets or claim to know an unseen engine setup.

## Build a hierarchy of materials and motion

Give the principal action a dominant silhouette and a brief value peak. Make supporting branches, flecks, mist, and residue smaller, weaker, or shorter lived. Large/medium/fine variation should support the event rather than create uniform noise. Use acceleration, abrupt connection, holds, dark gaps, and fast release deliberately; avoid applying the same easing to every phase.

Use additive blending for luminous cores, flame tongues, electric channels, emissive marks, and sparks where appropriate. Keep smoke, dense ice, ash, and occluding volume on materials that can retain density and shading. Additive stacking is a useful default for light, not a rule that all magic must become transparent white. Check both dark and light backgrounds and control white clipping.

Anchor contact to the actual target and floor. Align deformation, recoil, ignition, frost, and environmental illumination with the visible hit. Test target coverage against real geometry or silhouettes; bounding-box height alone does not prove a body is engulfed. Preserve the user's chosen launch direction: an attack need not have a ballistic arc or decelerate before hitting.

Prefer deterministic time/seed animation for inspection and batching. Vary individual births, lifetimes, sizes, paths, and short event windows without adding frame-to-frame random geometry or obvious modulo loops. When a component is removed from the design, stop constructing its meshes instead of merely hiding them. Keep inactive reusable parts when deterministic seeking needs them, and dispose their resources on rebuild. Keep artful texture/glyph design separate from procedural placement and timing; use bitmap generation only when actual painted imagery is needed.

## Inspect the rendered result, then choose the next revision

Use the intended engine and camera. Watch at normal speed, then seek or slow down to inspect anticipation, contact, maximum force, and cleanup. Inspect depth from another view when the effect must work in 3D. Check the actual small display size; detail invisible there cannot justify the design.

Keep three verdicts separate: code correctness, observed rendering, and art/user acceptance. A shader can pass TypeScript and fail to compile on the GPU. A mesh can be numerically visible but hidden inside the hand or body. A geometrically closed hull can still read as a glass box. Record the visible evidence and its limits rather than promoting counters to an art verdict.

Match verification to the change. A major material or shared-renderer change needs representative captures and regression checks; a small authorized removal can use focused native inspection, source review, and relevant existing checks. Do not require full-catalog image exports for every text or emitter cleanup. Never present earlier pixel equality, performance, or user approval as a new measurement.

Freeze the renderer before building evidence. Keep the exact captured viewer and source identity; later catalog metadata can legitimately change the bundle ID while renderer code stays the same. Preserve failures and accepted baselines when they explain a real decision, without creating a new reporting framework for each tiny adjustment.

## Grow a family after one spell works

First establish one convincing representative. Then vary parameters that preserve its causal structure: target extent, branch hierarchy, flame flow, fracture density, authored timings, and color/value ranges. Change stronger tiers through designed events and reactions rather than uniformly scaling every mesh and duration. Inspect representative seeds and counts; shared material uniforms, depth sorting, overdraw, and repeated shapes can fail only in a crowd.

For agent-assisted production, separate the art brief, bounded implementation, and visual judgment using the repository's ownership and delegation rules. A successful code run is not independent visual review. Preserve the final effect, editable recipe, source/asset provenance, appropriate evidence, and the next largest visible deficit. Stop within the requested scope once the change is demonstrated; do not turn one iteration into an unlimited polish loop.
