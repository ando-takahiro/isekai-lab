---
name: hd2d-background-map
description: Create or improve original HD-2D game background maps from place and mood keywords such as 街, 村, 森, or 洞窟, using art direction, navigable layout, rendered scenes, and visual feedback. Use for background-map production in isekai-lab, not character art or a standalone illustration.
metadata:
  version: "0.13"
---

# Make a background map from keywords

Produce a place the player can read and enter, rather than a collection of objects matching a noun. The normal input can be as short as `村、川沿い、夕暮れ`. Carry the work through a rendered original map, inspection, and an evidence-backed next revision. Existing-map improvements are a narrower mode of the same production process.

Preserve the user's original description and modifiers; keywords are the initial trial input, not a closed vocabulary or a future prompt syntax. For an explicitly bounded request such as a brief or blockout only, deliver that scope and label rendering/evaluation still pending instead of forcing the full production workflow.

Read [project integration](references/project.md) before changing this repository. Read [artist methods](references/artist-methods.md) when choosing an artistic intervention, and [keyword examples](references/keyword-examples.md) for a new place. These examples are starting points, not a fixed list of supported maps.

## Current priority: raise the art level

Until the user changes this priority, improve the existing town/forest/cave toward the fixed Octopath visual benchmark before expanding the place vocabulary. Read [Japanese art direction and character-work transfers](references/japanese-art-direction.md) during ideation. Favor the largest visible deficit: coherent enclosing masses, composed layers, intentional silhouettes, connected architecture, material clusters, and light that reveals form. A tiny technical repair, more objects, or a completed interval is not sufficient evidence of an artistic advance. Large coherent form/material changes are allowed when they answer one clear art hypothesis; the hypothesis need not be a one-line parameter edit.

Every skill-improvement/idea-generation phase must perform a fresh Japanese-centered search. Start with Japanese creators' own making-of articles, studio/developer interviews, and official Japanese tutorials; Japanese localization alone does not establish the author's background. Search for the current observed defect, read relevant pages, and retain query text, access date, source URLs, extracted technique, project adaptation, and why it is selected or rejected. Keep negative findings. Saved references are a starting point, not a claim that a fresh search ran. If search is unavailable, record the blocker and wait rather than inventing research. Do not change the frozen benchmark or repeatedly judge an unchanged image to obtain a higher score.

Consult the current character-art skill and selected-image evidence read-only when seeking transfers. Translate its structure→large value/color masses→selective detail→finished expression process into background composition. Transfer contour/shadow/highlight vocabulary and small-view checks, not human proportions, generated-image counts, or a claim that its image-generation route proves the procedural map renderer. Record the transfer as a hypothesis to test on actual map PNGs.

## Turn the words into a place

Infer a compact brief and state assumptions: place and purpose, mood/time, who uses it, one focal landmark, approach→threshold→destination, scale relative to the actor, and a material/palette family. Keep specified modifiers. For a bare keyword, choose reasonable fantasy defaults and proceed; ask only about a consequential ambiguity the project cannot resolve.

Translate the keyword into spatial relationships. A village needs shared space and paths between homes and work; a town needs street fronts and connected public space; a cave needs enclosing rock, a legible opening, and continuous ledges. Changing a label or scattering the same props is not a new design. Let one small trace of use explain the place: a worn landing beside a loading crane, or stacked baskets beside a communal well.

Separate visible place design from new game mechanics. A ferry, gate, or mill can be a grounded background landmark without adding transport, unlocking, or simulation rules. State that assumption when it affects the route; implement new interaction only within the user's requested gameplay scope.

## Compose before detailing

For a new composition, explore small, cheap alternatives as sketches, simple SVGs, or gray scene blockouts. Compare the focal destination, the walking band, and foreground/middle/background overlap at both intended aspect ratios. Select a layout for a visible reason before investing in fine meshes. A local material repair need not rebuild the composition.

Keep the route recognizable in large shapes and value groups. Use local contrast at the destination; avoid making every window, ripple, and floor motif compete for attention. Frame with foreground forms where useful, while checking the actual actor and entrance remain visible. Evaluate silhouette and contact before adding decorative density. A plan-view path alone cannot prove an oblique-view staircase connects.

## Build compatible forms and materials

Use a few authored families of big/medium/small forms. Cluster related foliage or masonry around meaningful structures; reserve quieter space for travel. Let architecture face its street and ground objects on the actual supporting terrain. Shape cave walls as connected rock masses before adding mineral accents.

Choose texture detail at the final camera scale. Compare stones, planks, dirt marks, walls, and the actor together. In stretched or subdivided geometry, derive UVs from physical dimensions or world position and account for existing texture transforms; a constant 0–1 range per arbitrary strip can compress detail. The cycle-02 choice of 1.25 world units per tile is one experimental candidate, not an artistic standard. Inspect bends, landings, and raised surfaces after any mapping change. Use light to describe forms and contact; bloom and noise cannot repair missing structure.

Keep macro form and texture scale separate. A cave trial with fewer texture repeats turned a large floor into giant repeating rectangular slabs; this did not create authored geological masses. Establish the broad form/value arrangement through geometry and deliberate regions, then map quiet irregular material marks at compatible physical scale. Check a large floor and a vertical wall together: UVs normalized per arbitrary face can turn the same painter into oversized floor blocks or fine vertical grain. Inspect rendered pixels before spending the full independent-review pass.

## Choose the source representation before output cells

For enclosed caves with shafts or overhangs, consider connected air chambers and fractures inside rock as the upstream data, then derive the common boundary and only later project to tiled columns. Keep that source: a planar export loses spatial information. A manifold boundary proves continuity, while rounded-box masses and coarse camera cuts can still fail the art target. Define a fixed game view or free inspection view before judging that source. When the intended shot is inside the cave, first extend the cavity around and behind the actual camera eye. Check eye/near-plane clearance and the foreground through the complete viewport: a cut-open exterior view can expose the river's underside and the model's outside. Interior perspective corrected that exposure in target11, but the broad rear wall still flattened the distant vista; require visible successive gaps and descending ledges before adopting the cave art. Visible samples on several shelf tops do not by themselves prove readable depth groups: target12 retained five visible caps while the image still read as a broad back wall with attached protrusions. Judge projected silhouette separation and the gaps between major masses at native image size. Whole mixed-height chunks selected by normals and projected bounds can remove route banks; compare visibility policies under the same physical geometry. Derive water coverage from the connected carved channel rather than a separate finite rectangle. For a tiled/heightfield geometry pipeline, read [cell-boundary shape decisions](references/cell-boundary-shapes.md). Use cell connectivity, height differences and region boundaries to derive continuous surfaces and cliff sections. Preserve deliberate architectural edges; do not use arbitrary object scatter to conceal the grid. For a receding cave vista, measure depth along the authored camera and inspect the projected gaps: lower numeric heights can still create broad occluding upper faces, while repeated thin shelves can read as stacked plates. Require visible depth groups and convincing lateral support in actual oblique views before adoption. When geometry and material work have different owners, keep texture/light changes outside the geometry comparison.

For path-constrained experiments, author a connected pedestrian lane and its supports/headroom before changing the surrounding rock. Keep terrain-support constraints separate from clearance-only bridge/stair constraints. Validate the generated mesh and supporting props as well as the scalar field: coarse cells can miss lane edges, so distinguish pedestrian width from meshing allowance and inspect the allowance's visible cost on banks and open space. Use overlapping rock volume at intended joins; merely tangent solid features can create a nonmanifold zero set even when coordinate welding is exact. Off-route layers need convincing support and silhouettes, but do not need a traversable connection.

## Render, decide, and teach the next attempt

Save the brief, skill snapshot/hash, fixed evaluation basis, and baseline before the candidate. Implement the authorized scope, render the required views, inspect them, and use the project's independent reviewer. Keep reference art separate from generated assets. Record failures and omitted measurements honestly.

Compare visual evidence and route/grounding defects alongside per-criterion scores and rendering cost. Make an explicit adopt/reject/defer/unknown decision. Record what the skill actually helped with, what failed, and one next bounded task. Revise the skill only for an observed decision error or reusable successful technique; keep evaluation rules fixed during a comparison. A better map score is not proof of a better skill. Test skill changes with a different keyword or layout before claiming generalization.

Return the playable/renderable scene and data, clean screenshots, evidence-backed decision, and next action. Text advice, a palette, or an unrendered map definition alone is incomplete production work.
