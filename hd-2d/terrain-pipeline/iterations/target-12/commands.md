# Reproduce study12

Run from repository root. Approved11 source/evidence is checkpointed in `da2e24b`; workflow checkpoint is `d7efb1d`. New12 work is separate. Same fixed target and appearance source.

```sh
node hd-2d/terrain-pipeline/iterations/target-12/author-ledges.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-12/cave-ledges.agent.json .local/artifacts/terrain-shape-target-12/terrain-ledges.html
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-12/cave-ledges.agent.json .local/artifacts/terrain-shape-target-12/generated
node hd-2d/terrain-pipeline/scripts/export-cave-columns.mjs hd-2d/terrain-pipeline/iterations/target-12/cave-ledges.agent.json .local/artifacts/terrain-shape-target-12/projected
node hd-2d/terrain-pipeline/iterations/target-12/check-interior.mjs
node hd-2d/terrain-pipeline/iterations/target-12/check-ledges.mjs
node hd-2d/terrain-pipeline/iterations/target-09/audit-volume.mjs hd-2d/terrain-pipeline/iterations/target-12/cave-ledges.agent.json .local/artifacts/terrain-shape-target-12/generated/scene.meshes.json hd-2d/terrain-pipeline/iterations/target-12/topology-check.json
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-12/cave-ledges.agent.json .local/artifacts/terrain-shape-target-12/generated hd-2d/terrain-pipeline/iterations/target-12/artifacts.json
```

For Chrome commands, set `PLAYWRIGHT_MODULE` to the installed playwright-core module path. Use native ANGLE Metal on this Mac; browser jobs are sequential. Both ratios are software checks, not real-phone benchmarks.

```sh
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-12/terrain-ledges.html .local/artifacts/terrain-shape-target-12/final-captures
node hd-2d/terrain-pipeline/iterations/target-12/check-camera.mjs
node hd-2d/terrain-pipeline/iterations/target-12/report.mjs
```

The first camera check found residual pan velocity after reset: Babylon9's movement system retained pan velocity despite the legacy inertialPanning fields being zero. Reset now uses public `movement.resetPanVelocity()` and `stopInterpolation()` as well. Failure reports remain alongside the final browser check. Final visuals are recaptured after this control-only repair; rock geometry/default view remain unchanged.

`npm run hd2d:preview` serves `terrain-ledges.html?clean=1` and `terrain-ledges-study.html` on localhost4310. The report embeds PNGs. Previous11 stays preserved and fixed. Original cave source remains authoritative; four-interval Tiled column export has sampling loss.

The `first/` PNGs and manifest are original pre-repair evidence. `first-spec-reconstructed.json` reconstructs that design from the recorded parameter changes; it is not claimed to be the exact original byte stream. The resize QA was also corrected to wait for a stable pose, since legacy inertia getters round small deltas to zero before the actual camera stops.
