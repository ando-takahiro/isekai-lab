# Effect Design

Use this reference when deciding what the spell must communicate on screen.
## Start from combat meaning

Write a one-sentence combat claim before choosing meshes or shaders.

Name the element's material behavior, threat, target relationship, and scope.

Examples: a fireball accelerates into one target and escalates into body fire.

A freeze attack first claims the target's feet, then encloses, holds, and breaks it.

A lightning strike arrives from above, creates an instant of danger, then clears.

Do not use an element's palette as its entire identity.

Decide whether the action is single-target, a line, a cone, an area, or a persistent zone.

That choice determines anchor points, target reaction, and the useful camera evidence.

Do not let a convenient primitive decide the combat scope.

## Make a time storyboard

Separate anticipation, commitment, impact, consequence, and cleanup.

Assign each visible component to one of those beats.

Use a different envelope for travel, contact, damage consequence, and atmosphere when their motion needs differ.

For a projectile, test speed near contact explicitly.

The adopted fireball does not ease out before impact; its straight attack does not soften into a slow arrival.

For an enclosure, give formation, hold, fracture, and debris distinct windows.

For a strike, reserve a true dark gap if a restrike is supposed to read as separate.

Do not make every layer pulse or fade on the same curve.

Keep all sampling as functions of absolute time and seed so seeking and rebuilding reproduce a frame.

Choose evidence times around onset, peak, release, and an actually empty endpoint.

The durations in an adopted recipe are examples, not defaults for another spell.

## Anchor cause and reaction

Place visual contact at an actual target surface or a named world anchor.

If the target recoils, the reaction must begin at contact, not during anticipation.

Keep target transforms unchanged before the hit when that is part of the claim.

Use the same target anchor for the contact flash, the local light, and reaction where appropriate.

Do not claim a hand-cast, a casting pose, or a target attachment unless meshes actually show it.

Originate finite debris and short residual arcs from a readable impact region; debris may then leave that region.

Avoid a decorative halo of particles that does not explain where the hit occurred.

## Build a hierarchy, not a uniform field

Give the effect one dominant silhouette before adding detail.

For lightning, a dominant irregular trunk can carry the action while smaller branches die in air.

Short local zigzags and point sparks should support contact without becoming long body wires.

For ice, retain visible internal volume behind the first outer break rather than exposing an empty shell. If the complaint is "blue glass," prioritize cloudy internal mass, uneven thickness, and fresh rough fracture faces; prescribing a clear glossy glass look repeats the reported defect. Clear ice may suit another brief.

For fire, distinguish a compact moving head, a tail, impact, and a later area of burning.

Vary branch length, radius, and termination by role rather than applying equal zigzags everywhere.

Finite particles should have individually seeded start and lifetime values, not a looping orbit. Test birth/death against the unclamped age: checking a clamped 0–1 progress value cannot hide unborn particles.

Use a small number of roles with clear names so a reviewer can relate a bad frame to a source component.

## Material and light decisions

Use additive blending for constrained luminous cores, flashes, small sparks, and selected electric sheaths.

Use normal alpha for density, smoke, cloudy ice, and other surfaces that need depth and darkness.

Bloom is not a substitute for choosing an alpha mode.

Additive layers can erase hierarchy by turning broad overlaps white.

Normal-alpha layers can make a luminous effect look opaque or muddy when used for the core.

Treat a local scene light as a reaction to an event, with a finite intensity window.

Reset that light to zero outside its owning recipe so unrelated recipes preserve their pixels.

Do not alter a shared material or shared shader for one spell unless every dependent recipe is reviewed.

Prefer per-part visibility or per-part materials when independent temporal opacity is required.

## Diagnose primitive-shaped failures

A rectangle usually means a billboard edge, UV boundary, or mask coverage is visible.

A smooth glowing ball usually means the silhouette lacks directional flow, interruption, or layered structure.

A straight rod usually means a tube, box, or trail is being read as geometry rather than a transient event.

Repeated equal branches, equal sparks, or equal spacing usually mean seeded variation is too weak or too synchronized.

Fix the observed silhouette or timing cause before adding more particles.

Do not hide a rectangular artifact merely by increasing bloom.

Check game and side views before declaring a volume, branch tree, or enclosing shape successful.

## Use art and procedural structure for different jobs

Use procedural geometry for anchors, paths, symmetry, timing, target correspondence, and deterministic variation.

Use authored or generated art for brush texture, edge breakup, painted flame character, and symbolic marks.

For magic circles, keep the circle, radial placement, and timing as structural data.

Layer ink, wear, texture, or noise over that structure instead of asking a bitmap to preserve exact symmetry.

For sprite sheets, validate frame orientation, UV order, and alpha boundaries independently of the spell choreography.

Do not treat a generated image as proof of depth, hit direction, or lifecycle correctness.

## Adopted examples and their limits

The adopted fire effect uses two nested post-impact shells to distinguish body-burning structure from a single smooth globe.

That does not make two shells mandatory for all fire, explosions, or a future target rig.

The adopted ice effect uses retained outer pieces and internal ice volume to make fracture read as thickness.

That construction is tied to the training dummy and is not automatic character fitting.

The adopted lightning effect uses a branched overhead trunk plus brief local zigzags and point sparks.

Its overhead start and lack of a hand cue express one approved strike, not a universal rule for lightning.

Do not convert any approved count, exact time, camera, or target offset into a generic recipe.

Use the example to identify the decision: hierarchy, contact, finite cleanup, or material separation.

## Before calling a design ready for review

State the intended silhouette and the one or two frames that prove it.

State what is intentionally absent before the hit and after cleanup.

State which components are luminous and which retain density.

State the target or world anchors and the consequence they support.

Record limitations separately from the desired visual claim.

Do not label a structural or determinism pass as an art acceptance decision.
