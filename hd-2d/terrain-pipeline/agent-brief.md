# Agent stage: layered cave authoring

You are the authoring agent. Read `map.schema.json` and `src/contracts.ts`, then create a new MapSpec JSON file under `examples/`. The compiler and renderer are rule-based; do not add scene-specific geometry code to make your map work.

## Input brief

Original user request (Japanese):
> 目標画像のこういうメッシュやテクスチャーを生成する、tiled的な、heightmapなどもあり、レイヤーもサポートする、パイプラインを作って。tiled的データを生成するところは、AI agentで、その後は可能ならルールベースで進むのがいいが、ダメなら途中にまたAI agentが挟まってもよい。まず試作してみて。

Reference: user-supplied cave image in the conversation. It depicts connected irregular cliff ledges, a raised stone landing and stairs, a dark river, a wooden bridge, warm lamps, small cool crystals, overlapping distant rock shelves, and hanging formations. Reference pixels are not included as a render or texture asset.

Working assumption: a static environment production prototype, without new gameplay rules. One map is a finite orthogonal XZ grid. Y is height. World units are consistent across terrain and objects. Use coherent near/middle/far masses; prioritize the supported route over decorative density. Explore a compact span before expanding the world.

## Output contract

- The final authoring artifact is JSON matching MapSpec v1; a small helper may encode long masks/height arrays, but it must not introduce scene-specific mesh code. Width * depth <= 16,384; <= 64 layers and <= 1,024 total objects. Keep practical first drafts below 40 * 32 cells.
- Terrain cells are row-major (`z * width + x`); material ids 0 hole, 1 rock, 2 stone, 3 dirt, 4 moss, 5 wood.
- Corner heights are row-major `(depth+1) * (width+1)` samples; each used cell needs all four finite corner heights. `baseHeight` gives the underside of that layer. Keep base below every used corner.
- Use independent terrain layers for overlapping floors. Do not collapse the stack to a single maximum elevation. A layer can be thinner than the full cliff and have a distinct underside.
- Water has independent occupancy and level. Keep it below the crossing deck.
- Object x,z is the center in world units, y is the base (for stalactite, the attachment height). Dimensions are world units; rotation is radians about Y. A bridge spans its local X axis; stairs rise along their local +Z. Height is rise for stairs, object height for ordinary props. Bridge y is deck level.
- Ensure the low/high stair endpoints match the support layers and bridge endpoints land on banks. Do not rely on the renderer to infer these semantic contacts.
- Save the authored JSON and authoring assumptions. Run the compiler. On validation failure, repair JSON using the error message. Do not relax validation.

## Rule-based continuation

1. `node hd-2d/terrain-pipeline/scripts/run.mjs hd-2d/terrain-pipeline/examples/your-map.json /tmp/your-map`
2. Import that same JSON into the standalone viewer to inspect both aspect ratios and height/wireframe/layer modes.
3. Inspect bridge contacts, stair endpoints, exposed cliff texture density, and repeated tile silhouette. Save screenshots and a candid art decision.

If the rules cannot express a feature, return a bounded capability request (e.g. overhang profile or texture family) with a failing sample. A later agent can implement that reusable rule. Do not silently fake a finished render, or treat technical validation as art acceptance.

## Shape-study options

For the current shape mission, inspect the project skill reference `references/cell-boundary-shapes.md` and the latest `iterations/state.json`. Omit `edgeScale` / `edgeStrength`: their target-02 fairing trial increased wall fluting and was rejected. Keep texture/light ownership separate. Explicit cliff section knots are a new bounded construction trial; do not call them visually accepted until their actual normal/height gate and review are recorded.

### Selective section experiment

`profile.selectiveSection` is opt-in and requires `section`. `span` is the world-unit width of one event, `coverage` limits total supported event arclength/perimeter (0..1; 0 disables events), and `maxEvents` caps event count (1..16, default1). `minRunLength` defaults to `span`; `baseInset` (0..2, default0) sets a plain nonvertical descent outside events. The compiler blends from plain descent to the authored section with a smooth 0→1→0 envelope. It reconstructs oriented boundary loops, groups neighboring physical-scale turn/slope detections, and ranks qualifying runs deterministically. It currently uses geometry and height junctions; material-transition classification remains future work. Omit the option to reproduce older section output.

Do not assume a configuration created events. Inspect actual event-plan diagnostics and normal-view PNGs. Excessively short boundary runs can erase the intended feature. Broad shelves on every perimeter also reveal a construction pattern; preserve quiet mass and judge both defects in a real scene.

User research backlog: sub-cell continuous noise with rock/soil-specific softness, and geometry/material boundary integration (soil caps, rounded exposed edges, deposits). These are hypotheses, not implemented features. A shared continuous field must keep coincident positions at region boundaries; independent per-cell random offsets can reopen seams.

### Rounded exposed rim

`profile.rim={width,drop,variation?}` is an opt-in physical edge treatment and requires `contour>0`. Width/drop are positive world units up to2; variation is0..1, default0. It rounds an inward band of the exposed outer/hole rim, lowering the top edge while preserving the XZ footprint and interior heights. Shared geometry must remain coincident across top/cliff and material boundaries. Cliff-height/first-band safety limits can reduce the requested drop locally. Omit the option to retain the older geometry exactly.

For a soil-top/rock-wall boundary, a wider rounded top band can wrap the soil over the exposed lip. This is geometry only. It does not blend colors or textures, and it does not yet blend differing coplanar top-material regions. Use compiled positions for the final surface: exported height PNGs describe the authored input corner heightfield before rim deformation. Keep rock rounding restrained so its broad cut faces remain legible; masonry without a rock profile keeps its intentional corners.

### Architectural slabs and multiple floors

A terrain layer can opt into `bottomCap:true` to close its flat base with downward-facing faces. This intentionally supports unprofiled architectural terrain only; using a rock profile together with a cap is rejected. Every used corner must be strictly above `baseHeight`. Omit/false retains legacy output. Occupancy holes stay open in the base as well as the top.

Stack separate layers with distinct `baseHeight`/height fields to create an air gap under an upper slab. Provide explicit support and stair data. Do not fill the room with a solid prism from ground to the upper floor. The [altar-side test](examples/cave-multilevel.agent.json) adds lower floor, posts, upper slab and side stair; [isolated fixture](examples/multilevel.fixture.json) makes the underside visible. `Underside` or `?view=under` changes the camera only. This test does not establish player navigation or collision support.

## 天井・遠景・カメラ

- 遠近はワールドZ軸と一致するとは限らない。カメラの向きに沿う奥行きで高さを設計する。全地形を自動で収める構図とは別に `sceneView:{target:[x,y,z],alpha,beta,height,cutaway?:{focus:[x,y,z],radius}}` を保存できる。
- `baseHeights` は上面と同じ共有頂点サイズの下面高さ場。使用する全四隅を有限値にし、`baseHeight <= lower < top` を守る。未使用部のnullは上面と同じ最近傍充填・双線形補間になる。
- 閉じた天井には `bottomCap:true`。無変形層、または明示的 `section` の両端offset0・baseInset0の岩を使う。汎用の変形輪郭の下面補完はサポートしない。
- 視界から除外してよい意味的な天井区画だけに `cameraOccluder:true` を付ける。全体を1区画にすると全天井が消えやすい。手動visible=falseは優先され、エクスポートにcamera cutawayは焼き込まない。
- 固定カメラで遠景の棚・歩行帯・天井の輪郭を評価する。能力のテスト合格を美術品質と同一視しない。

## 洞窟の制作元は空洞構造にする

洞窟の壁・床・天井を別々のタイル層で並べて不連続や反復が出る場合、`cave-volume` を使う。先に岩域、主空洞、接続空洞、縦穴／亀裂、残したい岩の支えを設計する。部屋・亀裂の重なりから空気を連結し、同じ場から全境界を生成する。材質やカメラの区画は生成後の分類であり、岩を別々のオブジェクトとして置く指定ではない。

`chambers` は `{id,center:[x,y,z],halfSize:[x,y,z],roundness,yaw?}`、`rifts` は `{id,path:[[x,y,z],...],radii:[x,y,z]}`。`domain:{min,max}` と `voxelSize` を決め、200万サンプル以内にする。空洞32・亀裂16・各経路128点が上限。`blend` は接続の丸め、`warp:{amplitude,scale}` は共有場の穏やかなXZ歪みで、歩行面のYを直接揺らさない。配列・境界・寸法はランタイムが検証する。

奥行きはカメラに沿って設計し、遠い部屋の床を下げる。単に同型の部屋を等間隔に並べない。壁・天井の支持と空隙を実画面で確認する。Tiled向けの列／TMJは後段の投影であり、元の空洞データを置き換えない。
