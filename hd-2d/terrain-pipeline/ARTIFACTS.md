# Experiment artifacts and recovery

Git keeps the compiler/viewer source, schema, authored map JSON, tests, research/decisions and representative images. Large generated meshes, OBJ files, standalone HTML and raw captures are retained locally and registered with the experiment backup workflow. No generated original is deleted by this cleanup.

| Study | Artifact directory (repository relative) |
| --- | --- |
| Bootstrap evidence/exports | `.local/artifacts/terrain-shape-history-01-02/evidence` |
| target01/02 | `.local/artifacts/terrain-shape-history-01-02/target-01` and `target-02` |
| target03 | `.local/artifacts/terrain-shape-target-03-preserved` |
| target04 | `.local/artifacts/terrain-shape-target-04` |
| target05 | `.local/artifacts/terrain-shape-target-05` |
| target07 multilayer functional test (after commit de0e2f4) | `.local/artifacts/terrain-shape-target-07` |
| target10 fixed section / river repair | `.local/artifacts/terrain-shape-target-10` |
| target11 enclosing cavern / interior perspective | `.local/artifacts/terrain-shape-target-11` |
| target12 free camera / unified rock ledges | `.local/artifacts/terrain-shape-target-12` |
| target13 protected routes / curved overhangs / low foreground | `.local/artifacts/terrain-shape-target-13` |
| target14 accepted material/craft integration, fixed geometry | `.local/artifacts/terrain-material-integration-14` |
| target15 protected sightlines, repeated small rock forms, continuous altar stonework | `.local/artifacts/terrain-shape-target-15` |
| target16 comparison of sloped cave openings and staggered rock shelves | `.local/artifacts/terrain-shape-target-16` |
| target17 rear fault, overlapping rock lips and shaded deep floor | `.local/artifacts/terrain-shape-target-17` |
| target18 shared surface detail and plant geometry | `.local/artifacts/terrain-shape-target-18` |
| target19 reduced flecks and clearer plant silhouettes | `.local/artifacts/terrain-shape-target-19` |
| target20 height-aware footpath mask and ground cover | `.local/artifacts/terrain-shape-target-20` |
| target21 sparse cave understory | `.local/artifacts/terrain-shape-target-21` |
| target09 rock-minus-voids prototype (art deferred) | `.local/artifacts/terrain-shape-target-09` |
| target08 descending vista / ceiling experiment (deferred) | `.local/artifacts/terrain-shape-target-08` |
| target06 accepted checkpoint | `.local/artifacts/terrain-shape-target-06` |

Each later archive contains an executable standalone viewer, input JSON, source snapshot, source/input hashes, commands, validation and decisions. The early archive keeps the original directories. Legacy study reports may link to ignored derived files: restore their study directory from these archives to follow those links. The current target06 report uses committed representative PNGs.

Check availability with `npm run backup:experiments -- status`. Use the repository [backup workflow](../../docs/experiment-backups.md) for verification and restore. A queued entry is not proof that the external copy has completed. Current source and JSON rebuild the latest scene using the commands in [README](README.md); historical artifacts are evidence, not build inputs. The frozen reference image is available in later archives as `reference.png` with its hash in each identity record.

For target18–21, see the [vegetation and footpath report](../../docs/hd2d-cave-vegetation-2026-11-29.md) for the capture commands and the committed representative image.
