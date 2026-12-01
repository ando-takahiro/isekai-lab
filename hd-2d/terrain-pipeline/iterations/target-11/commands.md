# Reproduce study11

Run from repository root. Node25; installed Babylon9.37.2 and esbuild0.28.2. Appearance snapshot is frozen independently of the other session's work.

```sh
node hd-2d/terrain-pipeline/iterations/target-11/author-interior.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-11/cave-interior.agent.json .local/artifacts/terrain-shape-target-11/terrain-interior.html
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-11/cave-interior.agent.json .local/artifacts/terrain-shape-target-11/generated
node hd-2d/terrain-pipeline/scripts/export-cave-columns.mjs hd-2d/terrain-pipeline/iterations/target-11/cave-interior.agent.json .local/artifacts/terrain-shape-target-11/projected
node hd-2d/terrain-pipeline/iterations/target-11/check-interior.mjs
node hd-2d/terrain-pipeline/iterations/target-09/audit-volume.mjs hd-2d/terrain-pipeline/iterations/target-11/cave-interior.agent.json .local/artifacts/terrain-shape-target-11/generated/scene.meshes.json hd-2d/terrain-pipeline/iterations/target-11/topology-check.json
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-11/cave-interior.agent.json .local/artifacts/terrain-shape-target-11/generated hd-2d/terrain-pipeline/iterations/target-11/artifacts.json
```

Browser commands require `PLAYWRIGHT_MODULE` pointing to the locally installed playwright-core module. On this Mac, Chrome uses ANGLE Metal. Captures and checks are sequential to avoid competing GPU jobs.

```sh
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-11/terrain-interior.html .local/artifacts/terrain-shape-target-11/final-captures
node hd-2d/terrain-pipeline/iterations/target-11/check-viewer.mjs
node hd-2d/terrain-pipeline/iterations/target-11/report.mjs
```

`npm run hd2d:preview` serves the generated `hd-2d/dist/terrain-interior.html` and `terrain-interior-study.html` on localhost4310. These are separate URLs; previous06/08/09/10 viewers are preserved. The report embeds its images. The archive contains a source snapshot, target copy, generated meshes/OBJ/height PNGs, multilevel column/TMJ projection, raw captures, and check logs. Original cave data remains authoritative; column projection cannot reproduce arbitrary3D surfaces exactly.
