# Geometry from semantic cells — candidate method

User clarification: grid data supplies design order, not a requirement that output silhouettes follow squares. This session owns shape only; a separate session owns texture and material appearance.

1. Group connected occupied cells and read their shared corner heights. Preserve holes and the supported route.
2. Classify boundaries: same support region joins continuously; water/bank boundaries become a coherent shoreline; high exposed edges become rock cliffs; stone construction preserves deliberately straight edges.
3. Reconstruct the boundary as connected contours. Smooth/chamfer with regard to ledge width and neighboring support, rather than applying independent random vertex offsets per cell.
4. Generate the cliff cross-section from ordered strata along the contour. Adjacent segments share displaced endpoint rings, top/rim remain identical, and material masks do not create geometry cracks.
5. Establish near/middle/far geological masses and a supported stair/bridge route in authored map data. Do not fill empty areas with arbitrary rocks or props.

## Evidence required

- Actual unlit and height/wireframe views, landscape and portrait, with frozen texture source.
- A natural ledge plus a second differently shaped masked fixture: tests on one silhouette are insufficient to claim a reusable skill.
- Upward top faces/outward cliff faces, finite unit normals, deterministic regeneration, holes and layer stacks preserved, no gaps at joined contour vertices.
- Visual review against the fixed project paintover. Reduced square stepping is an intermediate improvement, not target art acceptance.

This document records a candidate method. Promote instructions into the shared background skill only when supported by actual shape evidence; no generalization claim yet.
