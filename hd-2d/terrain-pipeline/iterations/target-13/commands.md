# Reproduce study13

Run from repository root. Approved12 was committed first as `ef264d0`. All13 files are separate; old12 data/archives are immutable. Shape/camera only; same appearance snapshot and lighting.

```sh
node hd-2d/terrain-pipeline/iterations/target-13/author-freed-shapes.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-13/cave-free-shapes.agent.json .local/artifacts/terrain-shape-target-13/terrain-free-shapes.html
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-13/cave-free-shapes.agent.json .local/artifacts/terrain-shape-target-13/generated
node hd-2d/terrain-pipeline/iterations/target-13/check-walk-network.mjs
node hd-2d/terrain-pipeline/iterations/target-13/check-interior.mjs
node hd-2d/terrain-pipeline/iterations/target-09/audit-volume.mjs hd-2d/terrain-pipeline/iterations/target-13/cave-free-shapes.agent.json .local/artifacts/terrain-shape-target-13/generated/scene.meshes.json hd-2d/terrain-pipeline/iterations/target-13/topology-check.json
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-13/cave-free-shapes.agent.json .local/artifacts/terrain-shape-target-13/generated hd-2d/terrain-pipeline/iterations/target-13/artifacts.json
node hd-2d/terrain-pipeline/scripts/export-cave-columns.mjs hd-2d/terrain-pipeline/iterations/target-13/cave-free-shapes.agent.json .local/artifacts/terrain-shape-target-13/projected 2
```

For browser commands, set `PLAYWRIGHT_MODULE` to the installed playwright-core module. Native Chrome uses ANGLE Metal on this Mac. GPU jobs run sequentially. The larger field takes longer on the shared workstation; the capture tool allows an explicit bounded timeout. Page reuse resizes the same static scene rather than recompiling it; wireframe is reset before portrait material capture.

```sh
TERRAIN_CAPTURE_RENDERER=metal TERRAIN_CAPTURE_TIMEOUT_MS=300000 TERRAIN_CAPTURE_REUSE_PAGE=1 node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-13/terrain-free-shapes.html .local/artifacts/terrain-shape-target-13/final-captures
node hd-2d/terrain-pipeline/iterations/target-13/check-camera.mjs
node hd-2d/terrain-pipeline/iterations/target-13/report.mjs
```

The camera check uses `clean=1&routes=1`, saves route-overlay PC/portrait images, and verifies free orbit/pan/zoom/reset plus stable resize. Standard captures have route overlay off.

`first/`, `first-spec.json`, and `first-walk-network.json` preserve the original design. The first support audit found a real sideways stair step; the finite repair routes the approach in front of the stair. Its headroom test also initially sampled the scalar field below the authored floor when coarse mesh interpolation put a foot slightly lower. The final check separately measures actual mesh ceiling clearance and source headroom above the authored floor, retaining sampled support/step checks. No continuous capsule-sweep or gameplay navigation proof is claimed.

The local server serves `terrain-free-shapes.html?clean=1`, `terrain-free-shapes.html?clean=1&routes=1`, and `terrain-free-shapes-study.html` on localhost4310. The report embeds all images. Original cave/route data remains authoritative over the sampled Tiled projection.

Final projection uses cellSize2 to keep this structural preview bounded; vertical sampling remains0.5. It retains multiple air intervals but is coarser than the source mesh, and is not the authoritative navigation graph. The stale pre-guard projection was cancelled before regeneration. Exact topology audit localized a real bottom tangency at foreground-left y=-5; the data repair extends that mass to-10 into solid riverbed. The mesher was unchanged.
