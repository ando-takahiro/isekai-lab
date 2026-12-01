# Reproduce the multilayer test

Use checkpoint de0e2f4 plus this experiment's source snapshot/changes.patch in an independent checkout. Restore examples/cave-multilevel.agent.json and examples/multilevel.fixture.json from the experiment. The author script reads the immutable target06 input, preserving the approved default cave.

```sh
node hd-2d/terrain-pipeline/iterations/target-07/author-multilevel.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/examples/cave-multilevel.agent.json .local/artifacts/terrain-shape-target-07/cave-multilevel.html
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/examples/multilevel.fixture.json .local/artifacts/terrain-shape-target-07/multilevel-isolated.html
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-07/cave-multilevel.html .local/artifacts/terrain-shape-target-07/cave-full
TERRAIN_CAPTURE_RENDERER=metal TERRAIN_CAPTURE_FAST=1 TERRAIN_CAPTURE_VIEW=under node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-07/multilevel-isolated.html .local/artifacts/terrain-shape-target-07/under-fast
node hd-2d/terrain-pipeline/iterations/target-07/check-structure.mjs
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/examples/cave-multilevel.agent.json .local/artifacts/terrain-shape-target-07/generated
./node_modules/.bin/tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
```

Set PLAYWRIGHT_MODULE to an installed playwright-core when needed. New builds may use any output path. Do not overwrite queued originals. Inputs, sources, commands, measured dimensions, hashes and actual views are retained together in the experiment archive. Main cave6 remains a separate accepted input. This is a geometry test, not a walking/navmesh implementation.
