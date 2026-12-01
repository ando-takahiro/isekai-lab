# 洞窟テライン実験の終了レポート

対象は洞窟17〜21を起点とする再生、照明、川岸・床、石段の実験。2026-12-01に既存の制作記録、画像、検証結果を照合して区切った。統合時は、本書の採否と再現に必要なファイルを先に確認する。

## 結論と採否

平面の水域や岸、歩行帯などを入力に使い、既存の MapSpec と表示パイプラインで、連続する岩の岸と材質・照明を再生成できた。保存した洞窟には天井、複数の高さ、歩行空間、視線の制約があり、これらは制作側のルールと MapSpec が担う。Tiled の `.tmj` は平面投影として扱う。再生合格を Tiled 標準形式だけで全形状が往復可能という判断に広げない。

| 対象 | 終了時の判断 | 記録・理由 |
| --- | --- | --- |
| 再生実験 `cave-replay-01` | **検証合格。利用者確認済み** | 洞窟17の生成入力、照明付き単体HTML、NodeとChromeの804,470三角形の結果をSHA-256で照合。2画角×5照明のPNGも一致。岸の小地形では一枚編集が局所に効き、水面・歩行帯・区画端を維持した。 |
| 局所照明・連続する川岸 `cave-lighting-01/02`、`cave-bank-01/02` | **採用済みの実験チェックポイント** | コミット依頼を受けた `1f04d36`。美術上の採用範囲は川岸中央の連続性と、その形を比べる照明。別メッシュを付けたように見えた初期案は比較用。通常表示への昇格や他マップへの展開は保留。 |
| 川岸の縦割れ、床の凹凸、反復を隠す広域版 `cave-bank-03/04/05` | **縦割れと広域化は合意した制作方向。広域仕上げは候補** | 利用者は局所の縦割れを残して広げるよう依頼し、見える反復を減らすよう修正した。広域版と水際仕上げは独立レビューで選ばれた。仕上げ一式の一般採用は未承認。 |
| 石段の形 `cave-stairs-01/02`、`cave-stair-masonry-01`、`cave-stair-hewn-01` | **作業見本の形として合意。既定採用は保留** | 利用者は最終の石積み・石の形を明示的に評価し、以降の指示を陰影に絞った。欠けた縁、幅が揃いすぎない石、側面の石積みを次の比較の基準にする。8段と引き直した配置はこの見本の条件。 |
| 石段の配色、光源、石の陰影 `cave-point-glare-01`、`cave-stair-values-01`、`cave-stair-palette-01`、`cave-stair-diffuse-01`、`cave-stair-shadow-01`、`cave-stair-surface-01`、`cave-stone-mass/soft-01` | **比較プレビューの作業基準。実装の候補** | 利用者は色味、反射の柔らかさ、形の改善を確認した。淡いクリームの光、黄土と灰褐色の石、高く近い灯り、マットな広い踏面、柔らかい接触影を比較で組み合わせた。採用との記載がある個別実験はその時点のプレビューの選定を指す。 |
| 角のHDRハイライト `cave-stone-lip-01`、`cave-stone-lip-falloff-01` | **最新版は保留中の候補** | 利用者は控えめな角の光とカメラに依存しない配置を指定。前回版に対し、最新版はランプに近い下段に白い芯を増やした。下3段でRGB各成分が250以上の画素は1→19。描画・独立レビューは合格し、最新版に対する利用者の採否は未確認。 |
| 画面全体のピクセル化 `cave-screen-pixels-01`、強い光・湿りの中間案 | **比較用に保存** | 全画面ピクセル化は岩や水、グレアも粗く見える。湿りの差は利用者に知覚されにくかった。どちらも通常表示への採用合意はない。キャラクター側のNNシェーダーは別系統。 |

## 代表比較

以下はリポジトリ相対パス。単体HTML、画像、検証JSONは `.local/artifacts/` に保管し、各行のHTMLを起点に比較・操作できる。

| 確認する点 | 比較・操作の入口 | 検証記録または画像 |
| --- | --- | --- |
| 再生合格と岸の一枚編集 | `.local/artifacts/terrain-cave-replay-01/index.html` | `hd-2d/terrain-pipeline/iterations/cave-replay-01/validation.json`、同じ実験の `bank/landscape-original-clay.png` と `bank/landscape-edited-clay.png` |
| 採用済みの連続岸 | `.local/artifacts/terrain-cave-bank-02/index.html` | `hd-2d/terrain-pipeline/iterations/cave-bank-02/landscape-clay.png` と `landscape-finish.png` |
| 広域版と水際仕上げ | `.local/artifacts/terrain-cave-bank-05/finish/index.html` | 同じフォルダの `before-landscape-finish.png`、`after-landscape-finish.png`、`validation.json` |
| 石段が床・踊り場に接する配置 | `.local/artifacts/terrain-cave-stairs-02/landing-join/index.html` | 同じフォルダの `seam-detail.png` と `validation.json` |
| 手彫りの石段と灰色表示 | `.local/artifacts/terrain-cave-stair-hewn-01/finished/comparison.html` | 同じフォルダの `hewn-clay.png`、`hewn-finish.png`、`validation.json` |
| 強い陰影から柔らかい陰影への比較 | `.local/artifacts/terrain-cave-stone-soft-01/finished/comparison.html` | 同じフォルダの `mass.png`、`softest.png`、`validation.json` |
| 最新の白い角と前回との差 | `.local/artifacts/terrain-cave-stone-lip-falloff-01/comparison.html` | 操作版 `preview-lip-near.html`、同じフォルダの `lip.png`、`lip-near.png`、`validation.json` |

最新版の記録で、前回画像との一致、モード切り替え後の復帰、画角・階段・照明の照合、HDR入力の差、390×844での操作、外部通信と描画エラー0件を確認した。直前の作業でルート42件、HD-2D 65件、テライン66件のテスト、両ビルドと型検査が通過した。本終了処理では保存済みの検証を読み直した。

## 残課題

- 岸の大きな岩塊、床の起伏と密度、踊り場と石段のつながりには目標との差が残る。最新の角の光でも、石割りと段鼻が等間隔に見える箇所がある。
- 広域仕上げは主岸周辺の試作。Apple M1、Chrome Metalの横長では GPU 中央値が6.85→8.44 ms、p90が8.33→23.12 msだった。縦長の中央値はほぼ同等。端末全般の性能は未確認。
- 一枚の岸編集は小地形で検証した。複数の高さ、天井、視線と歩行空間を含む制約の Tiled 往復や、他の洞窟への適用は未検証。位置を変えた階段の通行は実験の検査記録があり、統合先のゲームでの実機操作は別途確認が必要。
- `lip-near`、`shore`、`hewn` などの依存する試験フラグを、統合先でどこまで残すかは採否に合わせて決める。最新の候補を既定値にする承認は得ていない。

## PR候補と差分一覧

作業ツリーの HEAD は `1f04d36950b1d703b6cbe7c24ba11ffd859625f1`。統合先 `main` は照合時点で `7ba42be628da3559e42de7e7260860719e0c8631`。共通基点は `598f3f0e7b69fff53ca7889c0ab9e9b0e3cd2864`。基点からこの `main` までのテラインパイプライン内にパス変更はなかった。統合前には改めて確認する。

**先に統合を検討する単位**は、コミット済みの `1f04d36` とこの終了レポート。コミットには、照明と連続岸の実装、再生の手順・検証、当時の小さい代表PNGが入る。既に合意した制作の到達点を伝えられる。

**別のPR候補**は、条件付きの川岸・床と石段の試作コード。次の表は HEAD 後の差分。採用範囲のレビューを経て取り込む。共有ファイルには候補と対照実験が同居する。

| HEAD 後のパス（`hd-2d/terrain-pipeline/` 配下） | 状態と役割 |
| --- | --- |
| `src/entry.ts`、`src/cave-lighting.ts` | 変更。試験切り替え、照明・階段シェーダー、HDR／階調／段鼻の候補。統合対象のフラグに関係する差分を同時に扱う。 |
| `src/cave-bank-continuous.ts`、`src/cave-vegetation-surface.ts` | 変更。岸の広域形状と床・水際向けのマスク。 |
| `src/appearance.ts`、`src/appearance-materials.ts` | 変更。階段の表示と素材の分岐、既存外観との接続。 |
| `src/cave-dressed-stairs.ts`、`tests/cave-dressed-stairs.test.ts` | 新規。石段メッシュ・面取り・陰影用の頂点属性と検証。 |
| `src/cave-hdr-glare.ts`、`src/cave-relief-tiles.ts` | 新規。HDRブルームと水際の小規模な凹凸素材。前者は `entry.ts`、後者は `cave-lighting.ts` に静的依存がある。 |
| `src/cave-pixel-pass.ts` | 新規。全画面ピクセル化の比較用。現状の `entry.ts` を丸ごと取り込むなら必要。比較を移さないPRではインポート・フラグ・呼び出しを一緒に外す。 |
| `iterations/cave-bank-01/capture.mjs` | 変更。各キャプチャを呼ぶ入口。配布用ランタイムからは独立。 |
| `iterations/cave-bank-03/04/05` と `cave-stairs-01` | 新規。plan、研究、review、検証JSON、代表PNG。 |
| `iterations/cave-stairs-02`、`cave-point-glare-01`、`cave-screen-pixels-01`、`cave-stair-*`、`cave-stone-*` | 新規。配置入力の変換、実験計画、記録、撮影・比較スクリプト。最新の石段は `cave-stairs-02/layout.mjs`、`cave-stair-diffuse-01/layout.mjs`、`cave-stone-mass-01/capture.mjs` と `compare.py` を共用。 |
| `evidence/cave-painted-stone-research-2026-11-30.md`、`evidence/cave-toon-shading-research-2026-11-30.md`、本書 | 新規。参考と統合の判断。 |

生成済みHTML、利用者添付の参照画像、全連続試写、GPU計測、バックアップのキューとパッチはローカル保管。小さい代表PNGは上記の比較に必要なものを選べる。HEAD後の全ファイルと種別は、保全用成果物の `worktree-files.tsv` に記載した。

## 再現と保全

コードでの再撮影には Node 25系、リポジトリの依存パッケージ、Chrome、`playwright-core`、比較HTMLの生成には Python と Pillow を使う。`PLAYWRIGHT_MODULE` でローカルの Playwright を指定できる。比較のPNG完全一致は保存時のMac／Chrome Metal条件に基づく。後半の比較は以前の固定PNGや MapSpec のハッシュも検査するため、保全した過去の実験フォルダを元の相対パスへ戻すか、同じ条件で先に再現する。次のコマンドは再現手順で、終了時には新しい撮影を実行していない。

```sh
node hd-2d/terrain-pipeline/iterations/cave-replay-01/replay.mjs .local/artifacts/terrain-cave-replay-recheck
node hd-2d/terrain-pipeline/iterations/cave-bank-01/capture.mjs --shore .local/artifacts/terrain-cave-bank-05-recheck
node hd-2d/terrain-pipeline/iterations/cave-bank-01/capture.mjs --stone-lip-falloff .local/artifacts/terrain-cave-stone-lip-falloff-01/review.png .local/artifacts/terrain-cave-stone-lip-falloff-recheck
python3 -B hd-2d/terrain-pipeline/iterations/cave-stone-mass-01/compare.py .local/artifacts/terrain-cave-stone-lip-falloff-recheck --lip-falloff
```

終了時の引き継ぎデータは `.local/artifacts/terrain-cave-3b34-closeout/`。Git基点からHEADまでの `checkpoint-1f04d36-source.patch` と `checkpoint-1f04d36-evidence.patch`、HEAD後の `after-1f04d36-text.patch`、差分一覧、未追跡の代表PNGを分けた。パッチの対象には未承認の候補も含まれるので、PRへ適用する範囲は上の採否表で選ぶ。生成済みビューアは各実験の保管先から開く。

既存の23実験と終了データ1件をバックアップのキューに登録した。最新実験に対する `verify` は初期化済みの保存先が見つからず、外部コピーと復元は未確認。ローカルの原本と差分は保管した。
