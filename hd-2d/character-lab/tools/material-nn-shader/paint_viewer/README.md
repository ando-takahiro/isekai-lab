# Reusable local paint viewer

For each new experiment, export a runtime package to a portable, local-only `.paint.json` and select it with **データを開く** in the existing common viewer. No HTML rebuild is needed. Build the common viewer only when updating its code or bundled default:

```sh
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/material-nn-shader/paint_viewer/build_paint_viewer.py export \
  --package hd-2d/character-lab/work/material-nn-shader/hole-repair-001/back-reprojection-pure/material-runtime \
  --output /tmp/current.paint.json --name '片側の欠損診断' \
  --initial-half screen-left --initial-mode paint --initial-camera 315,-45,1.5
.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/material-nn-shader/paint_viewer/build_paint_viewer.py build \
  --package hd-2d/character-lab/work/material-nn-shader/hole-repair-001/back-reprojection-pure/material-runtime \
  --output hd-2d/character-lab/paint-viewer --name '片側の欠損診断' --replace \
  --initial-half screen-left --initial-mode paint --initial-camera 315,-45,1.5
```

Open the generated `index.html` directly. It is standalone and under 10 MiB. Its visible picker accepts local structured `.paint.json` and `.mesh.json` files; it never evaluates imported JavaScript, fetches a URL, or accepts non-PNG image URLs. Failed imports do not replace the current renderer.

Each load is one latest-request-wins transaction. The parent validates every point row and decodes all four PNGs before creating a hidden candidate iframe. The candidate becomes active only after its first sized render and the retained camera's next render have completed. The old renderer is then stopped and its WebGL context released. A newer request disposes any older candidate; even a failed newer request cannot allow that stale candidate to appear. `--replace` overwrites only the three generated files (`index.html`, `default.paint.json`, and `build-receipt.json`); it never deletes the output directory or unrelated files.

Schema `isekai.paint-viewer` version `1` contains `name`, point count/stride, base64 little-endian Float32 point rows (18 values each), `fovDegrees`, `charts`, PNG data URLs, and SHA-256 provenance hashes. The exporter binds `point_id` and XYZ to the package PLY and validates finite points/materials. It deliberately has no fixed geometry hash, so future packages can use their own geometry while still proving PLY/attribute binding.

The current bundled datasets and exact source hashes are recorded in `hd-2d/character-lab/paint-viewer/build-receipt.json` and the embedded payloads. A bundled dataset is an inspection candidate; its presence does not establish that its geometry or artwork is accepted.

The viewer can display all centres, `world X <= 0` (labelled **正面で画面左だけ**), or `world X >= 0` (labelled **正面で画面右だけ**) without changing the payload. Exact X=0 centres belong to both halves. Selection happens in the source-index list before depth sorting and draw count; projection, covariance, opacity, and normal paint math remain unchanged. The split is an artificial, uncapped cut and Gaussian footprints may cross its plane. Neutral shape mode uses the same accumulated scene alpha over a checker background; it does not fill or alter holes. Camera, half, mode, and coverage state persist when another dataset is loaded.

The common renderer remains the validated aspect-fixed diagnostic renderer; its shaders and atlas-coordinate math are not duplicated per experiment. `描画検査` exposes CSS size, framebuffer size, aspect stretch, and GL error beside the float readback. `build-receipt.json` hashes the generated HTML, bundled default, generator, loader, renderer, and outer template. The viewer generator bundles no third-party runtime code; material provenance remains in the package manifest and the hashes embedded in `.paint.json`.

Run `.local/character-master/gs-refine/venv/bin/python hd-2d/character-lab/tools/material-nn-shader/paint_viewer/test_paint_viewer.py` and `node hd-2d/character-lab/tools/material-nn-shader/paint_viewer/paint-viewer-contract.test.mjs`. The Python test covers alternate geometry hashes, PLY/sidecar binding rejection, generated hashes, and non-destructive replacement. The Node test executes validation, decoded-PNG failure retention, Safari's blank-first iframe load, staged readiness, camera restoration, racing requests, renderer snapshot/aspect data, and disposal.

Optional `all-view-paint.json` metadata `point_count_comparison` declares a strict unchanged baseline prefix (`baseline_count`, `baseline_label`, `expanded_label`). The exporter carries this into `pointCountComparison` in portable data. The viewer switches prefix/all point selection before depth sort and both MRT draw passes, without changing opacity, covariance, atlas, or camera. Half and point-count selection are intersected. The renderer preserves this selection across data imports; unrelated datasets without comparison metadata continue to display all of their points. The prefix claim must be proven by the experiment receipt; the viewer does not establish provenance by itself. Run `node .../paint_viewer/point-count-selection.test.mjs` for execution checks of exact membership and draw count.

For a raw GS repair comparison, build one payload from the repaired candidate (whose prefix must be byte-identical to the source), while the `補修前` button selects that prefix and `追加点` selects only appended rows:

```sh
python3 hd-2d/character-lab/tools/material-nn-shader/paint_viewer/build_paint_viewer.py build-raw-comparison \
  --source-ply BASELINE.ply --candidate-ply REPAIRED.ply --cape-mask CAPE.npy \
  --focus-views focus-views.json --old-ply OLD.ply --name '補修後' --output OUTPUT --replace
```

`CAPE.npy` is a one-dimensional `bool` NumPy array with either source-row or candidate-row length; source-length masks gain false values for appended rows. Optional portable metadata is validated on every load: `capeMaskBase64` has exactly one byte (`0` or `1`) per point, `rawNote` is at most 600 characters, and `focusViews` has at most 12 labelled finite cameras. Cape hiding, point set, half, camera, mode, and coverage are restored when switching datasets where supported. The receipt records source/candidate hashes and a byte-level exact-prefix proof. The default preset is selected by the caller, so raw Stage-1 keeps its existing `new-stage1` default while repair comparisons use stable `anatomy-repair` without duplicating the payload in HTML.


Triangle meshes use schema `isekai.mesh-viewer` version 1: indexed Float32 positions, normals and vertex RGB, Uint32 triangle indices, FOV and NPZ/source-array SHA-256 hashes. Export using `export-mesh --mesh-npz FILE.npz --output FILE.mesh.json --name NAME`. The NPZ contains `vertices`, `faces`, `normals`, `colors`; invalid geometry and triangles collapsing during Float32 conversion are rejected. Mesh rendering uses perspective depth-tested triangles. Raw mode displays transferred vertex color, not a completed UV texture; shape mode exposes geometry with neutral lighting. Half cuts are uncapped and cannot prove an original hole by themselves.

`build-catalog --catalog FILE.json --output hd-2d/character-lab/paint-viewer --replace` bundles mixed GS/mesh datasets in the same offline viewer. The catalog has `default` (dataset id), `datasets` (unique id, kind `gs`/`mesh`, name, source, optional expectedSha256/note/capeMask), optional `viewConfig` and `focusViews`. Source paths resolve from the working directory. The build receipt records each source and exported payload hash and both renderers. New experiments change data, not the shared viewer implementation. Preserved unrelated data files are never deleted.
