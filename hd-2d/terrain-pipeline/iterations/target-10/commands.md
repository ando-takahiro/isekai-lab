# Study10 reproduction (repository root)
node hd-2d/terrain-pipeline/iterations/target-10/author-section.mjs
node hd-2d/terrain-pipeline/iterations/target-10/check-water.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-10/cave-section.agent.json .local/artifacts/terrain-shape-target-10/section-final.html
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-10/cave-section.agent.json .local/artifacts/terrain-shape-target-10/generated
# Set PLAYWRIGHT_MODULE to installed playwright-core if needed.
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-10/section-final.html .local/artifacts/terrain-shape-target-10/final-captures
node hd-2d/terrain-pipeline/iterations/target-10/check-viewer.mjs
node hd-2d/terrain-pipeline/iterations/target-10/report.mjs
npm run hd2d:preview

# Water covers connected air slice plus1cellunderbankpadding.
# Physical cave digest remains exactly09; render section/cap excludedfromOBJ.
# Fixed diagnostic view/water accepted; cap/overallcaveart not accepted.
# No commit/push or main-map integration in this interval.
