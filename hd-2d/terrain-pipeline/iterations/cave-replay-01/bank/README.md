# cave-replay-01: local riverbank fixture

`fixture.mjs` is a finite replay input for the existing terrain compiler.  It uses only an orthogonal occupancy grid, one shared-corner height field, a water mask, and an authored camera.  It deliberately has no TMJ importer, cave-volume source, or procedural placement dependency.

The fixed flat walking lane is cells `x=3..16, z=8..10` at top height `0.32`.  The only edit is removal of the water-backed bank cell `x=14, z=5`; the water level remains `-0.62` and neither lane tiles nor its corner samples may change.  `verifyBankLocality` checks those input invariants and compares compiled triangle signatures at the west boundary, east boundary, fixed lane, and the edited shoreline region.

This proves a bounded terrain-and-water replay/edit contract only.  Ceiling/overhang volume, prop scattering, material rendering, lighting, and a native TMJ round trip remain outside this fixture.
