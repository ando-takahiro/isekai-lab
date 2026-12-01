# VFX Lab Workflow

Use this reference for implementation, evidence, and release work in the local VFX lab.

## Work at the actual entry points

The lab source is under `hd-2d/vfx-lab/src/`.

The catalog, scenarios, natural effects, and runtime viewer are `src/catalog.ts`, `src/scenarios.ts`, `src/natural.ts`, and `src/main.ts`.

Use focused helper modules such as `src/ice-storm.ts` or `src/lightning-strike.ts` for deterministic effect contracts.

Put pure timing and seeded-sample tests in `hd-2d/vfx-lab/tests/`.

Use `hd-2d/vfx-lab/scripts/` for evidence import, verification, source archive, and research-page generation.

Read the relevant round plan, references, review, and validation before revising an adopted effect.

The original tool survey is `docs/3d-magic-vfx-agent-survey-2026-11.md`.

Treat it as research context, not a substitute for the current source and captured evidence.

## Freeze source before an evidence build

Finish the intended renderer edit before running the build used for capture.

Record the built `renderSourceHash` and build identifier with the evidence.

Do not keep editing source while a browser capture or report is tied to that build.

If source changes after capture, rebuild and distinguish the old viewer from the new source.

Use an archived viewer for pixel comparisons against that exact build.

Do not compare an old screenshot to a newly rebuilt viewer and call it an exact match.

## Diagnose with actual rendered state

Export or inspect actual mesh roles, transforms, bounds, material alpha modes, and visibility at the claimed time.

For target-bound effects, also inspect target transforms and material state.

Use a fixed seed and exact time values for every diagnosis.

Check direct render, seek-after-an-arbitrary-time, rebuild-after-another-recipe, and resource restoration when the scope warrants it.

An analytic helper is useful only if it matches the meshes actually rendered.

Do not infer a visible shape from a recipe description when its mesh bounds can be inspected.

Name roles so exported state can distinguish trunk, branch, contact, retained ice, powder, or smoke. When the user removes a prelude or emitter, remove its construction path and obsolete controls/state; zero visibility or light intensity alone is not evidence that its geometry is absent. This differs from temporarily hiding live components for deterministic seeking.

Use role-specific material instances when their alpha or lifecycle must differ.

## Shader and material safety

Validate a changed GLSL path in the native renderer; TypeScript success does not compile a shader.

Use unique shader-store keys and include every required uniform in material construction.

Avoid GLSL reserved names and verify the actual shader compiler error before redesigning an effect.

Track effect-owned materials and textures so rebuilding disposes them. The runtime resets mesh transforms on every sample; applying a launch rotation only during construction can be undone before rendering.

Keep world-owned lights explicit and return them to zero outside their owning recipe.

Shared shader or light edits require regression evidence for every recipe they can affect.

Do not use a one-recipe material mutation as a shortcut when that material is shared.

## Native visual checks

Use the actual browser viewer for final visual judgments.

Check the game view and a side or front diagnostic view when depth is part of the claim.

Check desktop and the 375px control layout for a user-facing change.

Record the capture environment: browser, CSS viewport, DPR, and canvas dimensions.

The historical standard evidence environment was Desktop 1262×645 CSS px, DPR 2, canvas 1416×884; verify rather than assume it for a new round.

Native control success is not a physical-phone GPU measurement.

Separate a browser compile/control finding from an art acceptance finding.

## Preserve unrelated recipes deliberately

When a change is scoped to one recipe, keep the other fifteen's source paths and shared runtime behavior intact.

Compare the captured image set and resource restoration against the accepted baseline when the changed scope and baseline support it.

Fire and ice have adopted evidence histories; do not casually alter their timing, materials, or exported contracts during a lightning change.

If a permanent world light, common shader, catalog-wide timing, or export format changes, widen the regression analysis accordingly.

Do not claim pixel preservation without comparing against a viewer and capture set from the stated baseline.

## Commands and evidence scope

Use the repository scripts rather than inventing build procedures.

The usual VFX checks are `npm run vfx:typecheck`, `npm run vfx:test`, `npm run vfx:build`, and `npm run vfx:check`.

Implementation and browser-preview requests normally include the local build and inspection needed to demonstrate the result. Use the current session and project rules for authorization; local verification does not authorize unrelated deployment or publication.

Use `npm run vfx:build` only after the renderer is frozen for the capture being evaluated.

The viewer's research export captures all sixteen recipes and includes deterministic and resource checks.

The following commands document historical R17 and must not be run against a different renderer. When reproducing it, use the frozen R17 source as the optional source-root argument to `archive-source.mjs` and `verify-art-evidence.mjs`. For a new round, use its own specification, records, generator, and appropriate verifier. For a full R17-style capture, save the exact built HTML as `results/round-017/viewer.html`, then use these actual commands, substituting a new round and its appropriate verifier rather than inventing a filename:

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <private-browser-export.json> round-017
node hd-2d/vfx-lab/scripts/verify-lightning-scatter-evidence.mjs round-017 round-016
node hd-2d/vfx-lab/scripts/archive-source.mjs round-017
node hd-2d/vfx-lab/scripts/build-lightning-scatter-research.mjs
node --disable-warning=ExperimentalWarning hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-017
```

The report generator also needs its round review/decision/control records. Read the actual script inputs before running; the example is not a new-round initializer.

Do not require a full 278-image recapture for every small, isolated correction.

R18 is the concrete exception: a narrowly scoped timing/prelude correction received native PC and 375px review without a new full PNG set.

Document the reduced evidence scope and its limit instead of implying full recapture happened.

## Keep release artifacts legible

Store adopted plans, references, review, decision, validation, and release metadata under `hd-2d/vfx-lab/results/round-XXX/`.

Keep source archives and viewer files tied to the build they describe.

Distinguish an exact frozen viewer from a metadata page regenerated later with another build identifier.

Do not overwrite an accepted prior round merely to make a newer report easier to read.

Use `results/review.json` only as the current catalog summary, not as a replacement for round evidence.

## Artifact size, privacy, and backup

Keep public deliverables free of personal absolute paths and private machine details.

For each new file at least 10 MiB, confirm its build necessity and regeneration route before staging; the repository rules govern its destination.

Keep raw browser exports, large base64 payloads, and other private working evidence under `.local/artifacts/` when appropriate.

Publish compact derived evidence and the provenance needed to interpret it, not a raw private capture bundle.

When a finished experiment stops receiving writes, register it with the repository backup workflow if the project instructions require that step.

Verify recoverability before removing any original experiment artifact.

## Stop conditions

Do not add approval gates, autonomous infinite loops, or mandatory full-capture requirements to this workflow.

Stop after the authorized implementation, proportional static checks, and the designated native or evidence review.

Ask only when a consequential unresolved choice or an actual permission boundary prevents progress. A need for broader local regression checks is ordinarily work to do, not a new approval gate.

Report what was checked, what was not checked, and the build/viewer identity used for each conclusion.
