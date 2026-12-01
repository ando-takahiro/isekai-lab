# GSキャラクターのメッシュ化と穴埋めの検証結果

2026-11-29

**結論：本実験は運用上クローズする。局所クロージングは小さい首・脇の隙間を狭めたが、解剖学的な復元や美術採用を示すものではない。** 採用済みのAI投影ペイントは維持し、ここで得た頂点RGBメッシュをキャラクター美術へ昇格しない。次の実装ループは自動開始しない。

実験IDは `material-gs-mesh-001`。実験時の凍結した状態・引き継ぎは、[status.json](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-001/status.json) と [handoff.json](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-001/handoff.json) にある。今回の区切りは [closure.json](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-closure-001/closure.json) に記録する。

## この記録で確定したこと

- 新しいフラット入力由来の LGM GS（33,511点）は、初期状態から首・脇に空洞／隙間を含んでいた。
- 旧来のイラスト入力由来の 34,366 点GSは、見える穴は少ない一方で、ゴーストなど別の破綻を持つ。今回の改善対象や正解形状として置き換えてはいない。
- 現時点の最良候補は、GS占有場から Marching Cubes（MC）へ変換した後、明示した首・肩の指定領域（ROI）だけに半径3ボクセル（モデル座標で約0.021）のクロージングを掛けて再びMC化したもの。
- 観察した半分表示では小さい首・脇の隙間が狭くなった。しかし薄い層、残る空洞、首・肩・髪の凹凸や首などの細さは解決していない。
- `boundaryEdges=0` は修復前後とも満たすが、これは境界エッジがないという位相値であり、首や脇の形が人体として正しいという証拠ではない。

## 入力と方針

凍結した入力は `hd-2d/character-lab/work/shared-art/master-013/implementation/official-run-001/branch-a-infer/branch-a-flat-inferred.ply` で、SHA-256 は `400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a`、33,511点である。元GSは変更していない。

ここでいう「クロージング」は、**占有ボクセルを一度膨張させてから収縮させ、細い切れ目や小穴を局所的に埋め、そのスカラー場をMCで面に戻す**処理である。既存三角形の境界を検出して蓋を張る「triangle boundary capping」ではない。修復前のMCも既に水密だったため、対象は境界穴ではなく、GS占有から生じる局所的な空洞・トンネルである。

マント所有権は監査済みの近似マスクを使用した。マントメッシュを身体再構成へ統合していない。最大連結成分だけを残す方針は前後で同じである。

## 方法と数値結果

| 比較 | 修復前 | 局所クロージング後 |
| --- | ---: | ---: |
| 手法 | GS異方性占有場、平滑化、MC | 首・肩ROIだけを半径3 voxelでクロージング、局所平滑化、MC |
| 頂点数 | 22,603 | 22,594 |
| 面数 | 45,270 | 45,212 |
| 境界エッジ／非多様体エッジ | 0 / 0 | 0 / 0 |
| 連結成分／水密 | 1 / true | 1 / true |
| 破棄した非連結面 | 2,730 | 2,788 |

局所処理で**新たに占有された**ボクセルは2,838。これは局所平滑化前の追加占有数であり、スカラー値が変更された総ボクセル数ではない。保存した占有場キャッシュとの比較でROI外のスカラー値変更は0だった。一方、最終デシメーションは全体に掛かるため、出力メッシュのROI外頂点が不変であるとは主張しない。

修復後NPZとPLYのSHA-256、ROI範囲、面数・位相・fit距離は `.local/artifacts/material-gs-mesh-001/final-local-close-r3/receipt.json` に固定した。大容量アーティファクトはGit外の `.local/artifacts/material-gs-mesh-001/` および `.local/artifacts/material-gs-mesh-review-001/` から取得・復元する。

Git内の持ち運べる検証証跡は [gs-mesh-closure-001](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-closure-001/) に集約する。そこには `catalog.json`、`evidence/checks.json`、`evidence/final-parent-review.json`、`evidence/local-repair-receipt.json`、`evidence/mesh-finalization-receipt.json`、および失敗／修復前の代表画像がある。現在のviewerとportable JSONは同梱証跡を再表示・監査できるが、完全な再実行にはGit外アーカイブの元GS、cape mask、NPZ、占有場を復元する必要がある。再表示にはブラウザーだけでよいが、入力からの再計算には実験環境と原本が必要になる。

## 観察と表示確認

表示器は [paint-viewer](../hd-2d/character-lab/paint-viewer/index.html)。3つのプリセットは「元の新GS」「メッシュ化直後」「首・肩を局所補修」。メッシュは単色の形状表示と仮の頂点色を切り替えられる。

- Safariの実画面で、首カメラ（`315,-30,.55`）と肩側カメラ（`115.6,-32,.62`）の左右半分比較を行った。
- 候補切替時にカメラ、半身、表示モードが維持されることを確認した。
- 実行時readbackは `glError=0`、framebuffer complete、投影は `perspective-w=z` だった。
- 半身表示はワールドX による人工的で蓋なしの診断断面であり、任意角度の完全検査やアニメ検証ではない。
- 髪の大きなシルエットと跳ね毛は、失敗したPoisson候補より保たれた。

表示確認は親セッションの自己レビュー。ユーザーの「形は汚いけど、穴は埋まるか」という反応も踏まえ、穴埋めの可能性と美術としての未完成を分けて記録した。

## 不採用候補と学び

| 候補 | 観察された失敗 | 判断 |
| --- | --- | --- |
| Poisson（PCA/MST法線） | 大きな包絡シート・ボウルが生じ、顔と胴体が崩れた | 不採用 |
| Poisson（共分散／骨格法線） | シートは減ったが、顔・髪・胴体が凹凸の多い塊状になった | 不採用 |
| 全体バイナリクロージング | 成分数は減ったが、再抽出面がより粗く見えた | 不採用 |

以下は抽出段階の代表画像。最終の局所補修後は共通ビュアーで比較する。

![Poisson抽出の失敗例 余計な面が髪を囲んだ](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-closure-001/images/poisson-failure.png)

![MC抽出の補修前 大きな形は残るが凹凸と隙間がある](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-closure-001/images/mc-before.png)

最大連結成分の選別はノイズ除去に有効な反面、細い髪や装飾など有効な小片も捨てうる。従って、破棄面数を「不要物だけ」とは解釈しない。

## 美術採用しない理由と既知の限界

1. 首・肩・脇の正しい隠れ形状を観測・復元したのではなく、局所的な占有の隙間を形態学的に狭めただけである。
2. 細い首、残存する空洞、凹凸の多い肩と髪、薄くぼけた顔が残る。
3. 修復後は保存したfloat16スカラー場キャッシュから始めており、修復前のfloat32占有場を再ラスタライズした比較ではない。ROI外0変更はこのキャッシュを基準にした値である。
4. 色は近傍から転送した暫定vertexRGBで、隣接材質間でにじみ得る。承認済みのAI投影ペイントはこのメッシュへ未転送である。
5. 水密・面数・source-fit・テスト通過は、美術採用や解剖の正しさを保証しない。

## 検証

実験時のチェックは `.local/artifacts/material-gs-mesh-review-001/checks.json` と、Git内の [checks.json](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-closure-001/evidence/checks.json) に記録した。

| 範囲 | 結果 |
| --- | --- |
| ルート `npm run build` | passed |
| ルート `npm test` | 42 / 42 passed |
| ルート `npm run typecheck` | passed |
| GSメッシュ修復ユニットテスト | 4 / 4 passed |
| 入力SHA・行数、NPZ dtype/shape/finiteness、色・法線・位相、ROI限定 | passed |
| viewerの契約、mesh renderer、repair controls、投影回帰 | passed（記録参照） |

テストは入力の不変性、データ契約、ROI境界、表示・再構成の技術契約を確認する。美術品質、任意角度、アニメ時の破綻、正確な人体形状までは確認していない。

区切り時にも build・42件のテスト・型検査・ビュアー6件・メッシュ4件・メッシュ書き出しを再確認した。[区切り時の検証記録](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-closure-001/closure-validation.json)に結果を残す。

## 再開する場合の入口

実装は[メッシュ化と局所補修](../hd-2d/character-lab/tools/material-nn-shader/gs_mesh_repair/)と[共通ビュアー](../hd-2d/character-lab/tools/material-nn-shader/paint_viewer/)にある。

自動反復はしない。再開を明示的に判断する場合は、まず [handoff.json](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-001/handoff.json) と [status.json](../hd-2d/character-lab/work/material-nn-shader/gs-mesh-001/status.json) を読み、元GS・カメラ・既存レビューを凍結したまま、以下を別の有界な実験として定義する。

1. 元絵と投影の合う基準ビューで、首・脇の目標形状を定め、局所隙間の縮小と解剖形状の復元を分離する。
2. 最大連結成分の除外対象と保持したい細部を事前に監査する。
3. 再構成を続けるなら、任意角度・顔／手の拡大・動作時を含む独立評価を用意する。
4. ペイントを扱うなら、採用済みAI投影ペイントを変えず、頂点色への転送品質を別実験として検証する。

左右対称のTポーズ素体を作って半身をミラーする案は、将来案として保持した。今回の実験では開始していない。

## 保存と復元

共通ビュアーの単体HTML、現在の3つの持ち運び用JSON、共通描画・メッシュ化の実装、実験の状態と代表画像をGitに残す。全中間出力と実行環境は同梱しない。キャッシュやNPZから再実行する場合は、[バックアップ手順](experiment-backups.md)で同じ相対パスへ原本を復元する。

- メッシュと占有場：`.local/artifacts/material-gs-mesh-001`。
- 過去のビュアーとレビュー：`.local/artifacts/material-gs-mesh-review-001`。
- 元GSの同一コピー：`hd-2d/character-lab/work/material-nn-shader/all-view-paint-001/material-runtime/source-geometry.ply`。上記入力SHAと一致し、この実験ディレクトリはバックアップ登録で `complete` を確認した。
- マント分離マスク：`.local/artifacts/material-anatomy-gs-001/candidates/profile-v4-strong/cape_mask.npy`。実験ディレクトリの登録状態は `complete`、マスクSHAは `4e4fd21c55aa5db69b72f1091f34eb3258ee9bcd0318c63087c4cca39fab3495`。

今回のメッシュ実験とレビューの保存先は登録済みで、区切り時点の状態は `pending`。外部コピー完了を意味しない。元データの削除や整理は行っていない。
