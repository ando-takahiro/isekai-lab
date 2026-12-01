# Reproduction

Use an independent checkout restored from the frozen source snapshot. Do not overwrite a queued experiment. Run from the repository root with Node24+ and the repository dependencies. Set PLAYWRIGHT_MODULE to an installed playwright-core location when needed.

```sh
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-06/cave-rim.agent.json .local/artifacts/terrain-shape-target-06/candidate-rim.html
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-06/candidate-rim.html .local/artifacts/terrain-shape-target-06/rim-full
node hd-2d/terrain-pipeline/iterations/target-06/make-comparison.mjs
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-06/cave-rim.agent.json .local/artifacts/terrain-shape-target-06/generated
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-06/cave-rim.agent.json .local/artifacts/terrain-shape-target-06/generated /tmp/terrain06-exports.json
npx tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
```

The comparison generator reads baseline-capture/ in this experiment, copied without edits from immutable target05/masses-full images. Its single HTML embeds the actual before/after pixels and offers normal/material modes. Source snapshot, selected JSON, reference hash, package lock, commands and review are preserved in `.local/artifacts/terrain-shape-target-06/` after validation. Heightmap PNGs describe the authored input height field; compiled mesh positions include the derived rim geometry.
