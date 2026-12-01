# レイヤー付き地形パイプライン試作

[洞窟再生・照明・川岸・石段の終了レポート](evidence/cave-closeout-2026-12-01.md)に採否と再現手順を記録しました。

AI agentが保存可能なマップJSONを作り、以後をルールで生成する試作です。洞窟の足場・川・橋・石段を題材にしています。

採用済みの最新は [形状研究06](iterations/target-06/index.html) です。研究05の大きな岩塊・尾根・棚を保ち、上面から崖へ折れる縁を局所的に丸めました。土の縁は岩より広く柔らかくし、岩壁へ回り込む形状として独立レビューで局所採用しています。拡大した前後比較（生成先 `hd-2d/dist/terrain-rim-compare.html`） も用意しました。質感・照明は固定で、色のブレンドは未実装です。

```text
参考画像・制作指示
  → AI agent：材質マスク／各層の頂点heightmap／構造物の配置をJSON化
  → 検証：寸法・配列長・高さ・材質ID・オブジェクト範囲
  → 決定的コンパイル：地表・露出した崖・水面・UV・法線
  → 材質生成／橋・階段などの部品展開
  → オフライン3D表示・メッシュ／高さ画像の書き出し
```

[奥へ下がる遠景と天井の実験08](iterations/target-08/index.html) も追加しました。遠景の抜けは改善しましたが、板状の反復が残るため既定採用は保留しています。プレビューの比較は `http://127.0.0.1:4310/terrain-cavern-study.html` です。

## 開く

リポジトリルートから実行します。Node.js 24以上、依存は既存のものを使います。

```sh
node hd-2d/terrain-pipeline/scripts/build.mjs
npm run hd2d:preview
```

`http://127.0.0.1:4310/terrain-pipeline.html` を開きます。生成された `hd-2d/dist/terrain-pipeline.html` は直接開くこともできます。外部API・CDN・画像取得は不要です。

画面でレイヤー表示、視点、ワイヤーフレーム、高さ表示を確認し、別のJSONを読み込めます。元データは [洞窟の作例](examples/cave.agent.json) と [上下に重なる足場](examples/stacked.agent.json)。今回のAI段階はこの会話のCodexが担当しました。アプリ内からLLMへ自動接続する機能は今回の範囲に含みません。

## データと生成物

```sh
# JSON → メッシュ・高さPNG・単体HTMLをまとめて生成
node hd-2d/terrain-pipeline/scripts/run.mjs
# コンパイルだけ行う場合
node hd-2d/terrain-pipeline/scripts/compile.mjs
# 任意の入力と出力先
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/examples/stacked.agent.json /tmp/stacked-terrain
```

`run.mjs` は任意のJSONパスと出力ディレクトリを引数に取れます。`generated/viewer.html` を直接開くと、そのJSONを内包した3D画面が動きます。材質は画面起動時にルールで生成し、「Export textures (6 PNG)」で保存できます。`build.mjs [map.json] [output.html]` で任意のJSONだけを単体HTML化することもできます。

`generated/` に地形メッシュJSON、地形OBJ、各層の16bit高さPNG・8bit占有マスク、復号スケールを記録したmanifestを出します。JSONの浮動小数点高さが正本です。16bit画像はmanifestのmin/rangeで復元できる量子化出力です。空セルと高さ0は占有マスクで区別します。

`scene.meshes.json` の構造物はパラメータのまま保持します。橋の板や階段の段などはビューアの共通ルールで展開します。OBJは地形と水面のみです。

| レイヤー | 入力 | 役割 |
| --- | --- | --- |
| terrain | セルごとの材質ID＋共有頂点の高さ＋下面の高さ | 地表、穴、露出した崖、独立した上下の面 |
| water | 占有セル＋水位 | 地形から独立した水面 |
| objects | 種類、中心、基準高さ、寸法、回転 | 橋、階段、灯、結晶、柱、箱、鍾乳石 |

材質IDは0=空、1=岩、2=石、3=土、4=苔、5=木です。セルは `z*width+x`、高さ頂点は `z*(width+1)+x` の順です。高さ配列の長さは `(width+1)*(depth+1)`。セル幅と構造物の寸法は同じワールド単位です。橋はローカルX方向、階段はローカル+Zへ登ります。回転はY軸のラジアンです。

これはTiledを参考にした独自形式です。TMX/TMJの直接読み込み、無限マップ、反転GID、Tiledの全機能互換は未実装です。[型定義](src/contracts.ts)と[JSON Schema](map.schema.json)を参照してください。配列間の整合や総数の上限はコンパイラが追加検証します。

## AI agentで次のマップを作る

[agent向け入力仕様](agent-brief.md)、型定義、Schemaをagentに渡し、別のJSONを作らせます。JSONが検証を通らなければ、エラーメッセージを返してデータを修正させます。その後は同じコンパイラ・材質生成・部品ルールで進みます。

形の表現力が足りない場合は、途中のagentへ「不足する共通ルール」と失敗サンプルを渡す設計です。今回の試作に自律的な追加agent呼び出し・自動修正ループはありません。

## 検証

```sh
npx tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
# Playwrightのインストール済みモジュールを指定できる環境で実行
PLAYWRIGHT_MODULE=/path/to/playwright-core node hd-2d/terrain-pipeline/scripts/capture.mjs
PLAYWRIGHT_MODULE=/path/to/playwright-core node hd-2d/terrain-pipeline/scripts/verify-offline.mjs
```

横1280×720・縦393×852の実レンダー、読込と書出しの確認結果は [試作レポート](evidence/index.html) に保存しています。[独立レビュー](evidence/review.json)は機能試作として採用、美術目標への到達は保留です。ファイルURLによるオフライン起動と、別入力JSONを内包したHTMLも確認しています。ヘッドレスChromeによる描画で、スマホ実機の性能検証ではありません。

## 現段階の制約

- 参考画像の美術水準には未到達です。格子由来の岸の輪郭、大きな平面、岩の造形・材質の反復が残ります。
- 各地形層は高さ場＋周囲の断面です。`bottomCap` と上下の高さ場で閉じたスラブ・起伏した天井を作れます。任意の横穴や分岐した空洞を自由に彫るボリューム地形ではありません。
- 高さPNGの外部読込、法線／roughnessテクスチャ、PBR、地形LOD、衝突／ナビゲーション出力は未実装です。
- 経路接続はagentが配置します。橋・階段の端点を地形に自動適合させる仕組みや意味的な経路検証は次段階です。

生成素材は今回のコードによるオリジナルの手続き的テクスチャです。参考画像のピクセル、既存ゲームのアセット、既存洞窟の素材は使っていません。Babylon.jsはApache-2.0で、単体HTMLにライセンスを内包しています。既存の洞窟背景、自動改善ランナー、キャラクター作業には統合していません。

## 形状の規則と担当の境界

`terrain.profile` の `contour` はセル中心の内外情報から輪郭を再構成します。`section` は `[{at:0,offset:0}, ... , {at:1,offset:0}]` という降下割合・実寸オフセットの列で、崖の断面を指定します。正が外への張り出し、負が内へのえぐれです。穴や薄い足場を壊さないよう、同じ領域の境界から許容幅を計算します。断面の折れ目は法線を分け、隣接する面の位置は一致させます。値は [型定義](src/contracts.ts) と [Schema](map.schema.json) を参照してください。

`edgeScale` / `edgeStrength` による境界調整は、法線表示で細かな縦筋が増えたため不採用です。再現用に任意の実験パラメータとして残していますが、現在の作例では使用しません。

今回の採用メッシュは 形状研究06の保存出力 `.local/artifacts/terrain-shape-target-06/generated/manifest.json` です。質感担当は同ディレクトリの `scene.meshes.json` の `positions` / `normals` / `uvs` / `indices` と材質IDを利用できます。形状の不具合は [形状の引継ぎ](iterations/state.json) に分けて記録し、任意の3Dオブジェクト追加で埋め合わせない方針です。


`selectiveSection` は任意の実験機能です。`span`（実寸幅）、`coverage`（外周に占める範囲上限）、`maxEvents`、`minRunLength`、`baseInset` で広い境界断面を限定します。ただし [研究04](iterations/target-04/review.json) では、棚を消して単純な押出しへ戻る結果になり、美術上は不採用です。現在の既定作例では使いません。機能・テストの合格を、そのまま自然な岩の証拠にはしません。

細かな連続ノイズの材質別の効かせ方と、同じ上面内の異材質の馴染ませは [将来の形状案](iterations/target-04/user-shape-ideas.json) に記録しています。外周の土→岩の縁の形状は研究06で試作しましたが、一般的な材質ブレンドは未実装です。


`profile.rim` は露出した上端の実寸の丸めです。`width` が内側へ影響する幅、`drop` が縁を下げる量、`variation` が連続した強弱です。岩の大きな切断面や石造物の角を保ちつつ、土の上面が岩壁へ接する縁を丸くできます。元の高さ場とマスクは保持し、実際の丸め後の高さは生成メッシュに入ります。同じ上面内の異材質を色で混ぜる機能ではありません。詳細は [agent仕様](agent-brief.md) と [06の引継ぎ](iterations/target-06/geometry-handoff.json) を参照してください。

## 祭壇横の二層テスト

チェックポイント `de0e2f4` の洞窟を保ち、別作例として下の床・四本柱・上の床・横階段を追加しました。上下で35セルの範囲が重なり、床間の最小空間は約2.21、上階の厚みは0.25です。[記録](iterations/target-07/index.html)。これは多層形状の機能試験で、歩行・衝突判定の実装ではありません。

```sh
node hd-2d/terrain-pipeline/iterations/target-07/author-multilevel.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/examples/cave-multilevel.agent.json hd-2d/dist/terrain-multilevel.html
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/examples/multilevel.fixture.json hd-2d/dist/terrain-multilevel-isolated.html
```

プレビュー起動後のURL：`http://127.0.0.1:4310/terrain-multilevel.html`。単体の下面は `http://127.0.0.1:4310/terrain-multilevel-isolated.html?view=under`。`Underside` ボタンでも下から確認でき、`test-upper-floor` のチェックを外すと下層を見られます。

床の下面は `terrain.bottomCap:true` で生成します。石造などの無変形層に加え、端点オフセットが0の明示的な `section` を持ち、`baseInset` を使わない岩の輪郭でも下面を閉じられます。フラグ省略時の形は変わりません。

## 奥へ下がる洞窟と天井の実験08

旧来の全体自動フレームとは別に、`sceneView` で通路を基準としたカメラを保存します。`target`・`alpha`・`beta`・画面の実寸高さ `height` を指定します。遠景を追加したため比較の構図を新しく固定し、旧地形／奥下がり／天井付きの3作例を別データにしています。既定の洞窟06は保持します。

`terrain.baseHeights` は上面と同じ配列長の下面高さ場です。使用するセルの四隅は有限値で、上面より低く、`baseHeight` 以上である必要があります。`bottomCap:true` の下面と外周壁は同じ下面サンプルを使います。入力高さPNGには `*-lower.png` と復号情報も出力します。

`cameraOccluder:true` の地形層だけが、`sceneView.cutaway.focus` と `radius` の手前で重なると一時非表示になります。レイヤーの手動非表示を優先し、カメラが動くと再判定します。全区画のメッシュは書き出しに残ります。`?cutaway=off` または `Cutaway` ボタンで比較できます。判定は区画の投影AABBを用いるため、実際の面より広く隠すことがあります。

```sh
node hd-2d/terrain-pipeline/iterations/target-08/author-vista.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-08/cave-enclosed.agent.json hd-2d/dist/terrain-cavern.html
```

形状・カメラのみの研究で、質感・照明は変更していません。研究の採否と画像は [研究08](iterations/target-08/index.html) を参照してください。

## 空洞・亀裂から生成する洞窟09

研究08の独立した棚の反復を受け、AIが最初に設計する対象を「岩体から掘る空洞・亀裂」に変えた実験です。入力の `cave-volume` 層は、岩域 `domain`、部屋 `chambers`、接続する掘り込み `rifts` を持ちます。同じ岩／空気の連続場をボクセルでサンプルし、その境界から床・壁・天井をまとめて生成します。面の向きによる材質分類とカメラ用の区画分割は、形状の生成後に行います。既存のheightmap層は建築物などに併用できます。

- 制作データ：`iterations/target-09/cave-volume.agent.json` の `cave-volume` 層。`cave-design.json` はその読みやすい抜粋です。
- `center`・`halfSize`・`roundness`・`yaw` で空洞を定義し、`path`・`radii` で亀裂や川床を掘ります。空間的に重なった空洞を合成し、面ごとの配置はしません。
- `voxelSize` は生成精度、`chunkSize` はカメラ用の区画サイズです。制作意図をボクセル単位で記述する必要はありません。
- 天井・壁の一時非表示は区画ごとに判定します。新しい洞窟面だけ両面表示し、通常の地形の描画は維持しています。

```sh
node hd-2d/terrain-pipeline/iterations/target-09/author-cavity.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-09/cave-volume.agent.json hd-2d/dist/terrain-cavity.html
node hd-2d/terrain-pipeline/scripts/export-cave-columns.mjs hd-2d/terrain-pipeline/iterations/target-09/cave-volume.agent.json .local/artifacts/terrain-shape-target-09/projected
```

後段の `cave.columns.json` は平面セルごとに複数の空気区間（床高・天井高）を保持します。`cave.tmj` はそれらをTiledのobjectgroup層へ出力したものです。空洞は最初からTiledで設計せず、必要な出力形式へ変換します。この投影には平面のサンプリング損失があるため、元の空洞データを必ず保持します。TMJだけから完全な3D形状を戻す機能や、Tiled上の編集を空洞設計へ反映する機能はありません。TMJのエディタ実機読込は未確認です。

[方式比較と採否](iterations/target-09/index.html)。巨大な岩体をくり抜く構造の試作で、自然な岩の美術品質への到達を保証するものではありません。

## 固定視点と断面の比較10

09の自由回転＋区画ごとの非表示が川岸まで消して分かりにくかったため、同じ岩体で表示方式を比較しました。10は `sceneView.locked:true` でカメラの回転・移動・ホイール操作を止め、`section:{normal:[nx,ny,nz],offset,cap:false}` で `dot(normal,worldPosition)+offset <= 0` を残します。洞窟の各面の向きや区画は消去判定に使いません。建築物と水面はこの断面では切りません。

`Section` ボタンは断面／完全な物理形状を切り替えます。断面と固定視点は描画だけに作用し、OBJとCompileResultは完全な洞窟を保持します。`cap:true` は岩の切断面を近似表示する検証機能ですが、この作例では大きな板に見えるため既定にしません。

川床の空洞は旧水面の矩形より広く、端に水面のない空気領域がありました。10では同じ場の水位断面から川につながる範囲を取り出し、不透明な岸の下へ1セル余分に伸ばします。洞窟本体のメッシュは09と同一です。

```sh
node hd-2d/terrain-pipeline/iterations/target-10/author-section.mjs
node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-10/cave-section.agent.json hd-2d/dist/terrain-section.html
```

[比較と採否](iterations/target-10/index.html)。`http://127.0.0.1:4310/terrain-section-study.html` と固定観察版 `http://127.0.0.1:4310/terrain-section.html`。固定表示と水面修正は採用しましたが、洞窟の美術形状の採用は引き続き保留です。

## 洞窟の内部から撮影する実験11

手前下に模型の外側が見える問題を受け、カメラを包む位置まで主空洞を拡大しました。11では断面と区画の自動非表示を使わず、内部の地面・壁・天井そのものが画面を埋めます。カメラの高さは約19.7から8、俯角は約28度から18度へ変更。透視投影なので前景と遠景の見え方も旧版とは異なります。

`sceneView.perspective:{position:[x,y,z],fov,near?,far?}` で視点位置と縦画角（ラジアン）を指定します。注視点は既存の `target` を共有し、`fov` は0〜πの間、`0 < near < far <= 100000` が必要です。省略時の正投影、Top/Undersideは従来どおりです。この作例は `locked:true` の横画面構図で、縦画面は中央の切り取りになります。

```sh
node hd-2d/terrain-pipeline/iterations/target-11/author-interior.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-11/cave-interior.agent.json hd-2d/dist/terrain-interior.html
```

試作：`http://127.0.0.1:4310/terrain-interior.html`、[比較・評価](iterations/target-11/index.html)。材質と照明は固定。内部カメラの成立と、自然な洞窟・遠景の造形が目標に近いかは分けて評価しています。

## 開発用の自由カメラと岩棚の実験12

`sceneView.locked:false` のビューは回転・パン・ズームを使えます。左ドラッグで回転、右ドラッグで移動、ホイールでズーム。右下の「視点を戻す」は、初期の注視点・位置・投影・画角へ戻し、回転・パン・ズームの慣性と補間も止めます。`?clean=1` で確認パネルを隠しても、このボタンは残ります。自由な透視カメラは画面サイズ変更時も移動した視点を保ちます。11の固定観察版と従来の正投影ビューは残しています。

`cave-volume.rockMasses` は、空洞の中に残す岩体の設計データです。`{id,footprint:[[x,z],...],bottom,top,bevel?,baseExpand?}` で単純多角形の輪郭と高さを指定し、共通の岩／空気の場に合成します。別々のオブジェクトは置きません。`baseExpand` は底へ向かって岩体を広げ、`bevel` は上端・下端の角を丸めます。省略時の既存の形状は変わりません。

12では側壁と底につながる5つの岩棚を奥へ低くし、中央の空洞を延ばしました。川の奥へ水面が広がりすぎないよう、右岸の岩体を残しています。構造の連続性と、遠方の棚が絵として読めることは別です。遠景の大きな壁・開口は引き続き造形課題です。

```sh
node hd-2d/terrain-pipeline/iterations/target-12/author-ledges.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-12/cave-ledges.agent.json hd-2d/dist/terrain-ledges.html
```

自由カメラの試作：`http://127.0.0.1:4310/terrain-ledges.html?clean=1`、[比較・評価](iterations/target-12/index.html)。初期構図で外側の露出を確認しています。開発用カメラを洞窟の外まで移動した場合の表示を制限する機能はありません。縦画面は中央の切り取りで、横に広い経路全体を収める構図ではありません。

## 道を保護し、その外側を変形する実験13

`cave-volume.walkways` に `{id,points:[[x,y,z],...],width,headroom,surface}` を保存します。`width` は保護帯の全幅、各点のyは床高です。任意の `laneWidth` は歩く幅で、保護帯以下にします。表示にはこの幅を使い、メッシュのサンプリング余裕を保護帯へ持たせられます。`surface:'terrain'` は床の支えを確保し、上に歩行空間を掘ります。`'clearance'` は空間だけを確保し、橋・階段・石の足場の下を土で埋めません。道の制約は岩の変形後に適用します。省略時の既存形状は変わりません。

`rockMass.section:[{at,offset},...]` は岩体の高さ別の張り出しです。`at:0` が底、`1` が上端、正のoffsetで輪郭を広げ、負で絞ります。節の間を滑らかにつなぎ、既存の `baseExpand` に加算します。上部を広げれば反り返りや天井へ続く湾曲面を作れます。歩行外の多層岩棚、壁、低い前景にも同じ共通境界を使います。

13の [walk-network.json](iterations/target-13/walk-network.json) は祭壇・階段・両岸・橋を結ぶ6本の経路です。歩行レーンの足元を生成メッシュと橋・階段の支持面で、頭上を生成メッシュと空気領域でサンプルします。これは設計・支持の検証で、キャラクター操作や連続的な当たり判定を新しく実装したものではありません。

確認用の `?routes=1` は水色の保護帯を表示します。通常は非表示。確認パネルの「歩行エリア」でも切り替えられ、表示だけが変わります。OBJ・形状統計・材質表示には含みません。

```sh
node hd-2d/terrain-pipeline/iterations/target-13/author-freed-shapes.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-13/cave-free-shapes.agent.json hd-2d/dist/terrain-free-shapes.html
```

`http://127.0.0.1:4310/terrain-free-shapes.html?clean=1`、経路確認は `?clean=1&routes=1`。[比較・評価](iterations/target-13/index.html)。初期カメラと自由カメラ・リセットは維持し、質感と照明は固定しています。

## 素材統合14：囲い・経路を保った外観の接続

素材レポートと引継ぎで選定した床・石積み・木橋の素材を、13の地形へ接続する別候補です。[入力](iterations/target-14/cave-integrated.agent.json) の `appearance: {preset:"cave-materials-v1", scope:"cave"}` で有効になります。省略した入力の表示は従来どおりです。このpresetは現行の祭壇・橋・階段を対象とする接続試作です。

```sh
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-14/cave-integrated.agent.json hd-2d/dist/terrain-integrated.html
```

`http://127.0.0.1:4310/terrain-integrated.html?clean=1`、比較レポートは `http://127.0.0.1:4310/terrain-integrated-study.html`。自由カメラと右下のリセットは維持しています。確認パネルと `?look=baseline|surface|crafted` で、従来素材、表面素材、加工済み部品を切り替えられます。三つとも引継ぎの固定照明です。13の無照明表示との差を、そのまま素材変更の効果とは扱いません。

自然な床・壁・天井は、プロジェクト製のタイル用岩・地面画像をワールド座標から三方向に投影し、上向き法線に応じて土と岩を馴染ませます。元の頂点・法線・UV・色・indexは変えません。これは自然面の役割に沿うブレンドで、任意の材質ID間の一般的なブレンド機能ではありません。RockFace/Boulderの配色atlasは専用UVのため流用せず、[使用画像と出自](iterations/target-14/assets.json) を分けて記録しています。

祭壇の混在メッシュは上面を床石、側面を石組みとして描き分けます。terrain UVのworld/1.25には床の変換0.44921875を使い、人工物のワールド投影と、素材側の石材patch UVに必要な1.35の変換を分離します。橋・階段・柱の加工は元のobject寸法・位置を持つproxyから作り、支持・段の高さ・橋の固定端を維持します。新しい橋脚や任意の岩オブジェクトは追加しません。

最初の接続確認は [proof入力](iterations/target-14/integration-proof.agent.json) の床一面と橋一基に限定しました。全景へ広げた後の初回の欠点と一度の石材修正は [初回記録](iterations/target-14/initial-review.json)、採否は [最終評価](iterations/target-14/review.json) に残します。撮影はtexture読込だけでなく `renderReady` と描画フレームの完了も待ちます。地形・経路は13と同一なので、13のメッシュ・列投影・969点の支持検査を継承します。最終照明、奥壁と棚の構成、スマホ実機性能は別の課題です。

## 洞窟15：眺望コア、岩の細部と祭壇

[入力](iterations/target-15/cave-detail.agent.json) は、カメラから奥、祭壇、橋へ伸びる眺望と、奥の開口を三次元の空洞として確保します。歩行帯の支持と頭上の空間は別に指定します。その外側では天井のくぼみと垂れた岩、壁の突起、棚の縁の欠けを一つの岩の境界として生成します。祭壇の上面と側面は、同じワールド座標から石の割り付け、色、目地の位置を求めます。[制作記録と比較画像](iterations/target-15/review.md)

リポジトリのルートから再生成できます。ビューアの初期表示ではブラウザが地形を生成するため、端末によって待ち時間があります。

```sh
node hd-2d/terrain-pipeline/iterations/target-15/author.mjs
node hd-2d/terrain-pipeline/iterations/target-15/compile-data.mjs
node hd-2d/terrain-pipeline/iterations/target-15/build-viewer.mjs
```

生成先は `.local/artifacts/terrain-shape-target-15/terrain-detail.html` です。Chrome で直接開けます。マウスやタッチで動かし、右下の「視点を戻す」で比較位置へ戻せます。歩行、眺望、メッシュの検査コマンドは [検証手順](iterations/target-15/commands.md) にあります。

## 洞窟16：斜めの裂け目と段違いの岩棚

洞窟15を基準に、中央奥の開口を三つの案で比較しました。`cave-volume.scenicCuts` は楔と楕円体の空洞を合成し、`ceilingY` より上の掘削を抑えます。`viewCores` の視線保護と `walkways` の支持・頭上空間は、造形用の掘削を適用した後に評価します。[比較と再生成の手順](iterations/target-16/review.md)

## 洞窟17：奥の通路を斜めの断層へ

洞窟16の奥に見えていた箱状の空洞と大きな岩棚を、向きが異なる裂け目と段違いの岩縁に組み直しました。画面中央奥の奥行きは `Clay mode` でも確認できます。材質表示では `appearance.depthShade` で深い自然岩の明るさを落とします。[比較と再生成の手順](iterations/target-17/review.md)
