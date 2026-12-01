# Cave09 reproduction (repository root)
node hd-2d/terrain-pipeline/iterations/target-09/author-cavity.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-09/cave-volume.agent.json .local/artifacts/terrain-shape-target-09/candidate.html
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-09/cave-volume.agent.json .local/artifacts/terrain-shape-target-09/generated
node hd-2d/terrain-pipeline/scripts/export-cave-columns.mjs hd-2d/terrain-pipeline/iterations/target-09/cave-volume.agent.json .local/artifacts/terrain-shape-target-09/projected
node hd-2d/terrain-pipeline/iterations/target-09/audit-volume.mjs hd-2d/terrain-pipeline/iterations/target-09/cave-volume.agent.json .local/artifacts/terrain-shape-target-09/generated/scene.meshes.json hd-2d/terrain-pipeline/iterations/target-09/volume-audit.json
# Set PLAYWRIGHT_MODULE to installed playwright-core if necessary.
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-09/candidate.html .local/artifacts/terrain-shape-target-09/final-captures
node hd-2d/terrain-pipeline/iterations/target-09/check-viewer.mjs
node hd-2d/terrain-pipeline/iterations/target-09/report.mjs
npm run hd2d:preview

# Initial positive-blend NaN failed before art rendering; repaired and tested.
# First hero-centred cutaway blocked distant vista; retained in first-captures.
# Final cutaway targets the vista12units away; voxel.65 brings137648triangles.
# No commit/push or main-map integration in this interval.
