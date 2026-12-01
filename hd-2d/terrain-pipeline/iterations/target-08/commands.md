# Shape08 reproduction (repository root)
node hd-2d/terrain-pipeline/iterations/target-08/author-vista.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-08/cave-enclosed.agent.json hd-2d/dist/terrain-cavern.html
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-08/cave-enclosed.agent.json .local/artifacts/terrain-shape-target-08/generated
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-08/cave-enclosed.agent.json .local/artifacts/terrain-shape-target-08/generated hd-2d/terrain-pipeline/iterations/target-08/artifacts.json
# Browser checks use existing Playwright installation. Set PLAYWRIGHT_MODULE if needed.
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-08/candidate.html .local/artifacts/terrain-shape-target-08/candidate-captures
node hd-2d/terrain-pipeline/iterations/target-08/check-viewer.mjs
npm run hd2d:preview

# Large standalone HTML/mesh/OBJ and all rejected raw captures are ignored by Git;
# source JSON, review, research and representative PNGs remain in Git.
# Backups are enqueued only after artifact writes stop. No commit/push in this interval.
