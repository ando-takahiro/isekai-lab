# 魔法 VFX 試作標本

Babylon.js で8系統×2方式、合計16件のRPG魔法VFXを比較するオフライン研究カタログです。`index.html` はスクリプト、スタイル、テクスチャ、サムネイル、ライセンスを埋め込んだ単体ファイルで、`file://` から外部通信なしで開けます。

制作時は [game-magic-vfx スキル](../skills/game-magic-vfx/SKILL.md) を参照してください。属性・命中・緩急・合成と実画面での改善を本体に、火・氷・雷の採用例とラボ固有の検証手順を別資料に整理しています。研究の経緯は [調査記録](../../docs/3d-magic-vfx-agent-survey-2026-11.md) に残しています。

## ビルドと検査

リポジトリルートで実行します。

```sh
npm run vfx:build
npm run vfx:typecheck
npm run vfx:test
npm run vfx:check
```

`vfx:check` は単体HTMLの構文、16標本、素材の出自と埋め込み、個人端末の絶対パスが混入していないことを検査します。描画の見た目やGPU性能はブラウザで別途確認します。

現在のカタログは `npm run vfx:build` で `index.html` に生成します。代表サムネイル、最新の計画・採否と前版の照合結果はこのリポジトリで確認できます。以下に記録する過去版のページ、全撮影フレーム、ビューアを使う場合は、対応する `hd-2d/vfx-lab/results/<round>` のアーカイブを元の相対パスへ復元してください。[バックアップと復元](../../docs/experiment-backups.md)

## ブラウザでの研究手順

1. `hd-2d/vfx-lab/index.html` をChromeまたはBraveで開きます。
2. 時刻スライダー、Seed、同時表示数、視点、明暗背景、Bloomを変えて比較します。スライダー操作時は再生を一時停止します。
3. `研究チェックを書き出す` を一度押します。撮影中はこのタブを表示したままにします。固定Seedで各標本の0.65 / 1.25 / 2.25秒と側面を撮影し、任意シーク後・別標本を経由した再構築後の再現性、1→8→16→1件と再選択後の資源数を検査します。
4. ダウンロードされたJSONを次のコマンドで取り込みます。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <evidence.json> round-003
node hd-2d/vfx-lab/scripts/build-research.mjs round-003
npm run vfx:build
```

`results/review.json` があれば、次のビルドで要約、`findings`（`id`, `status`, `observation`, `next`）、`checks` を研究パネルへ埋め込みます。生成済みの `results/round-003/index.html` から過去の版も比較できます。証拠の撮影前に、そのビルドの `index.html` を対象roundの `viewer.html` へ保存してください。

## 記録する値

- Recipe JSON: 時刻、Seed、表示数、視点、カメラ、canvasとブラウザ寸法、シーン資源数、`renderSourceHash`
- Evidence JSON: 16件の固定時刻PNG、側面PNG、シークと再構築の再現性、表示数ごとの資源数、ブラウザ情報
- Benchmark: 同期的な `scene.render()` のCPU wall time。GPU時間ではありません

`renderSourceHash` は `src/` と採用テクスチャの内容から計算し、サムネイルやレビュー更新では変わりません。

## 素材と制限

- `arcane-ink.png` と `brush-slash.png`: この研究用に生成したオリジナルAI素材。プロンプトと制限は同名の `.provenance.json` に記録しています。
- `fire-sheet.png`: Para「Animated particle effects #2」、CC0-1.0、8×8 / 64コマ / 30fps。原典URLと変換内容は `fire-sheet.provenance.json` に記録しています。
- Babylon.js: Apache License 2.0。ビルドしたHTMLに `node_modules/@babylonjs/core/license.md` の全文を埋め込みます。

これは方式比較用の試作です。実機スマートフォンでの性能・操作、実ゲーム内での被写界深度や半透明ソートは未検証です。物理流体、画面空間屈折、破片衝突も実装していません。視覚品質の採否は固定画像と実ブラウザ再生を観察して判断します。

## 初回の結果

第1版（保存先 `results/round-001/index.html`）では16案を撮影し、画像が見えない、粒が塊になる、方式の違いが出ない問題を記録しました。第2版（保存先 `results/round-002/index.html`）では形・配置・絶対時刻の扱いを作り直し、16案すべてで再シーク・再構築後の画像一致と資源数の復元を確認しました。各版の48枚の時刻別画像、16枚の側面画像、再生できるスナップショットを保存しています。

「継続候補」は次の改善に使う原型の候補です。本番アセットとしての採用や、量産速度を実証したという意味ではありません。

## 自然系の改善

第3版の比較（保存先 `results/round-003/index.html`）は、利用者から好評だった魔法陣を保ち、炎・雷・氷の6案を改善した記録です。途中の2候補を実画面で棄却し、火球の輪郭・尾・3Dでの方向、連番の炎の上下・UV・透明境界、雷の主幹と枝、氷の面と成長を修正しました。

火球は固定した交差面と小さいメッシュ核、地面の炎は大小3面の連番、雷はtube、氷は陰影のある多面体です。自然現象を物理的にシミュレーションしてはいません。煙の厚み、側面での交差面感、氷破砕の予備動作には追加改善が必要です。全16案の再現性・資源復元と、未変更10案の40枚の画像一致を記録しています。

## 質感と緩急の改善

第4版（保存先 `results/round-004/index.html`）は、全16案の時間設計と、火・氷の質感を作り込んだ記録です。炎は流れる密度と温度色、曲面の頭部、連番の舌、遅れて上がる煙へ分け、床・人物にも暖色を当てます。氷は深い内部と明るい縁・ひび、不均等な結晶、前景での破砕、地表の冷気を組み合わせます。魔法陣の図像は保ち、回復・門・盾・斬撃にもそれぞれの時間の緩急を設けています。

固定3時刻に加え、各レシピに `timingProfile` と見せ場の時刻を持ち、8〜9枚の記録列、見せ場の正面・側面、0秒と3秒の画像を保存します。比較ページの記録列は静止画の切り替えで、連続描画は保存した3Dビューアから確認できます。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-004
node hd-2d/vfx-lab/scripts/build-art-research.mjs round-004
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-004
npm run vfx:build
npm run vfx:check
```

`verify-art-evidence` は見せ場での再現性、資源数の復元、側面の誤撮影、0秒・3秒の背景一致、画像ハッシュと研究ページの参照先を確認します。煙の細かな渦、物理的な屈折・衝突、門や花弁の造形、実機スマホ性能は継続課題です。

## 戦闘シナリオからの改善

第5版（保存先 `results/round-005/index.html`）では「何が起きて相手へどう作用するか」を全16種に設定しました。`src/scenarios.ts` の目的・形・速度・時刻別の出来事をカタログとRecipe JSONで読めます。造形の重点は火球の加速・直撃・延焼・大きく膨らむ煙、炎の壁、氷と雷の攻撃と被弾です。回復・門・盾・斬撃の全面的な造形改修が完了したという意味ではありません。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-005
node hd-2d/vfx-lab/scripts/build-combat-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-005
npm run vfx:build
npm run vfx:check
```

火球と照明は同じ軌道関数を使います。命中直前の減速を防ぐ検査と、実際の時刻別画像による観察を併用します。物理的な流体や可燃物をシミュレーションしたものではありません。

## 火球の合成と流れの比較（第6版）

第5版を `224aaeb` に保存し、火球へ絞って軌道・反復・緩急を調べています。通常／加算 × Bloomの16条件（保存先 `results/round-006/blend-only/index.html`）は、形・時刻・Seedを固定した比較です。発光部は `ALPHA_ADD`、煙は `ALPHA_COMBINE` を使い、実際のmaterial設定も保存します。Bloomの光と炎同士の加算は別の処理です。

最終候補の記録は次の手順で作ります。撮影前にそのビルドを `results/round-006/viewer.html` へ保存し、描画ソースを固定します。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-006
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs
node hd-2d/vfx-lab/scripts/build-fireball-research.mjs
node hd-2d/vfx-lab/scripts/archive-source.mjs round-006
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-006
```

他15件の同じ時刻・視点の画像一致と、火球の実際の合成設定を専用スクリプトで照合します。元の画像付きJSONは `.local/artifacts/` に保存し、公開する証拠は個別PNGと整理したJSONにします。

## 球面で包む引火の比較（第7版）

第7版では、引火の一枚の面を球面へ置き換え、一重／二重の違いを比較します。火球の「炎の層」で切り替え、「引火の立体比較を書き出す」から同じSeed・時刻・視点の18画像を保存できます。Game／Front／Side、0.58／0.90／1.15秒を比べます。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-007
node hd-2d/vfx-lab/scripts/import-shell-study.mjs <shell-study.json> round-007
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs round-007 round-006
node hd-2d/vfx-lab/scripts/archive-source.mjs round-007
node hd-2d/vfx-lab/scripts/build-shell-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-007
```

撮影したビルドを `results/round-007/viewer.html` へ保存し、ソースを固定してから実行します。比較ページの生成には、実画面で判定した `review.json` と `decision.json` も必要です。発射・直撃の9時刻と他15種の221画像を前回と照合し、二重化が単なる明度増加や滑らかな球の輪郭に見えないかは実画面で判断します。

## 炎と煙の旋回を比較する（第8版）

命中後の二重の炎から、旋回しながら広がる煙へつなぎます。「嵐の回転 ON/OFF」で角運動とねじれの有無を比較できます。OFFでも、新しい煙の形状・上昇・減衰は共通です。「炎嵐の比較を書き出す」は Game／Side、0.72／0.90／1.15／1.55／2.25秒、回転の有無の計20画像と、実際の材質・変形設定を保存します。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-008
node hd-2d/vfx-lab/scripts/import-storm-study.mjs <storm-study.json> round-008
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs round-008 round-007
node hd-2d/vfx-lab/scripts/archive-source.mjs round-008
node hd-2d/vfx-lab/scripts/build-storm-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-008
```

撮影条件はデスクトップ種別、1262×645 CSS px、DPR2、描画canvas 1416×884に固定し、端末種別を変えた後はページを読み込み直します。途中の候補も保存し、テスト合格と煙・炎の見た目の採否を分けて記録します。見せ場は1.15秒で、炎と煙が同時に存在する状態の1→8→16→1件の資源復元も検査します。

## 飛翔中の二重炎と弾着の吹き返し（第9版）

飛翔中の火球を包む曲面の炎と、着弾点から飛来方向へ弾ける細い火炎を比較します。直線の加速軌道と下級魔法としての大きさは保ちます。「飛翔と弾着の比較を書き出す」は一重・吹き返しなし／二重・吹き返しあり、Game／Side、0.34／0.475／0.52／0.58秒の計16画像を保存します。比較対象の一重も新しい曲面方式です。前回の描画とは研究ページの別の比較で照合します。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-009
node hd-2d/vfx-lab/scripts/import-flight-impact-study.mjs <flight-impact-study.json> round-009
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs round-009 round-008
node hd-2d/vfx-lab/scripts/archive-source.mjs round-009
node hd-2d/vfx-lab/scripts/build-flight-impact-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-009
```

今回は利用者の指定で飛翔・直撃を改修するため、その画像を前回と一致させる条件は使いません。他15種の221画像と、0.72秒以降の燃焼・煙の6時刻を前回と照合します。飛散の初速と減速、発生前・終了後の不在は数値でも検査し、見た目は実ブラウザで別に判断します。

`archive-source.mjs` と `verify-art-evidence.mjs` の第3引数には、`src/` を持つ凍結済みのラボ複製を指定できます。次の版の開発中に過去版を記録する場合に使います。元の採用素材はラボの `assets/` と照合し、指定した描画ソースの内容ハッシュが撮影記録と一致しなければ失敗します。

## 種火・凝縮・高速射出・直撃・上方爆発（第10版）

手元の上向きの種火を凝縮し、前版の32%の直径の火球を0.52〜0.60秒の80ミリ秒で直線射出します。直撃の短い白熱光から、頭上へ広がる炎へつなぎます。「種火」「凝縮」「高速射出」「直撃」「上方爆発」で各段階へ停止できます。術者は発生位置を示す簡易リファレンスです。

通常の「研究チェックを書き出す」に、火球の23時刻と、その時刻の実際のメッシュ変形・可視性・合成設定・ワールド境界を含めました。全16種で250画像です。前版との比較は、発射時刻が変わったため飛翔中・直撃・爆発という段階を合わせて行います。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-010
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs round-010 round-009
node hd-2d/vfx-lab/scripts/archive-source.mjs round-010
node hd-2d/vfx-lab/scripts/build-ignition-strike-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-010
```

描画ソースと撮影した単体HTMLを固定してから実行します。ページ生成には実画面の判定を記した `review.json`、`decision.json`、`native-controls.json` も用意します。検証用の撮影条件は前版と同じ Desktop 1262×645 CSS px、DPR2、canvas 1416×884です。他15種の221画像は一致させ、火球の燃焼・煙は今回の演出に合わせて変更できます。境界の数値は透明な炎の輪郭を保証しないため、実画像の判定を別に残します。

## 小さな種火と、集まる火花（第11版）

種火を短く丸みのある橙色へ寄せ、凝縮した核も小さな琥珀色へ変更しました。周囲から18個の火花が手元へ集まり、種火の出現前から発生して凝縮前に消えます。一つのメッシュへまとめ、Seedと絶対時刻から位置を求めます。「集束」で0.08秒へ停止できます。「研究チェックを書き出す」にはアクセスキー E も付けています。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-011
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs round-011 round-010
node hd-2d/vfx-lab/scripts/archive-source.mjs round-011
node hd-2d/vfx-lab/scripts/build-seed-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-011
```

火球に0.02秒・0.12秒の観測を追加し、25時刻・全16種252画像にしました。各火花の実際の位置・半径も記録し、内側へ進むことを検査します。他15種の221画像に加え、火球の0.52秒以降と既存の代表画像・側面画像の計22画像を前版と照合します。比較ページの手元拡大は、保存した同じPNGをSVGで切り出した表示です。元画像へのリンクも残します。

## 集束から火球へ、足元から二球の全身炎へ（第12版）

上向きの種火を外し、集まる火花から小さな暖色の火球を直接生成します。着弾後の描画は内外二つの球面だけです。着弾光・炎の板・吹き返し・火の粉・煙はこの版の火球には生成しません。床に固定した包囲範囲の中を着火位置が上昇し、敵の足元から全身へ広がります。「火球生成」「足元着火」「全身炎上」で停止でき、「全身炎の層」で内球のみと二球を比較できます。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-012
node hd-2d/vfx-lab/scripts/import-shell-study.mjs <shell-study.json> round-012
node hd-2d/vfx-lab/scripts/verify-fireball-evidence.mjs round-012 round-011
node hd-2d/vfx-lab/scripts/archive-source.mjs round-012
node hd-2d/vfx-lab/scripts/build-ground-fire-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-012
```

撮影した単体HTMLを `results/round-012/viewer.html` へ保存し、実画像の判定を `review.json`、`decision.json`、`native-controls.json` に残してからページを生成します。全16種252画像・火球25時刻を維持し、見せ場は0.94秒です。他15種221画像と飛翔中の6時刻だけを前版と完全照合し、変更対象の着弾後は照合条件から外します。構造検査では補助メッシュの不在、二球の可視性、床固定、高さ方向の着火を検査します。数値の合格とは別に、実画像で足元の火と球面の輪郭を確認します。二球比較は1／2層×Game／Front／Side×0.68／0.80／1.25秒の18画像です。

## 集束した氷核から、敵へ吹き付ける嵐へ（第13版）

`ice-burst` を地面から生える槍から、手元へ魔力を集めて撃ち込む氷嵐へ変更します。小さな氷核の生成・凝縮、80ミリ秒の高速直線射出、直撃、方向のある氷片と冷気を別々の時間の拍として作ります。加算の光と、通常アルファの冷気を分けて、敵の形と氷の暗い内部を残します。火球を含む他15種の描画は保ちます。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-013
node hd-2d/vfx-lab/scripts/verify-ice-evidence.mjs round-013 round-012
node hd-2d/vfx-lab/scripts/archive-source.mjs round-013
node hd-2d/vfx-lab/scripts/build-ice-storm-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-013
```

撮影した単体HTMLを `results/round-013/viewer.html` へ固定します。氷は25時刻、見せ場は1.00秒、全16種で269画像・173時刻です。他15種238画像（火球31画像を含む）は第12版と完全照合します。氷の実際のメッシュ可視性・材質設定と、有限な氷片の発生時刻・位置・速度を記録し、命中前の嵐の不在、命中直前の減速防止、敵の奥へ抜ける流れ、0秒と3秒の復元を検査します。見た目の冷たさ・怖さ・面の境界は、実ブラウザの画像を別に評価します。

利用者から発射〜衝突は了承され、着弾後は氷塊へ封じて砕く方向へ変更します。実動画を確認した参考例と次の演出案（保存先 `results/round-013/freeze-shatter-references.html`）へ、FF10のシヴァとFF7リメイクのブリザラを記録しました。第13版では氷嵐の候補4を残し、新しい包囲・破砕は次の第14版へ進めました。候補1〜3は実画面で棄却しており、その画像照合結果を候補4へ引き継ぎません。制作の経過（保存先 `results/round-013/index.html`）も保存しています。


## 氷塊で封じて、同じ氷片を砕く（第14版）

`ice-burst` の発射〜直撃を維持し、着弾後を全身包囲・静止・亀裂・破砕へ変更しました。共通外形から分割した十個の厚い閉多面体を使用し、上段の五個は上面の氷も一体化しています。0.60〜0.78秒で閉じ、0.94秒まで止まり、1.00秒の破砕へ大きな被弾反応を合わせます。閉じていた実メッシュがそのまま外へ飛び、1.9秒までに消えます。細かな36片も有限で、再発生しません。

3Dと30時刻の比較記録（保存先 `results/round-014/index.html`）に、狭い三角断面で肩がはみ出した候補、開いた上面が容器に見えた候補と、その修正を保存します。前者は外接寸法だけの検査では見つからず、後者は閉多面体の部品を並べるだけでは氷塊として読めない例でした。接続した境界・上面・不揃いな継ぎ目を形で確認しています。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-014
node hd-2d/vfx-lab/scripts/verify-freeze-shatter-evidence.mjs round-014 <frozen-R13-native-export-or-accepted-launch.json>
node hd-2d/vfx-lab/scripts/archive-source.mjs round-014
node hd-2d/vfx-lab/scripts/build-freeze-shatter-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-014
```

全16種274画像・178時刻、氷30時刻、見せ場1.04秒です。他15種238画像（火球31画像を含む）を第12版と、氷の0.60秒以前16画像を実撮影した第13版候補4と完全照合します。実メッシュの識別子・頂点数・位置・境界を記録し、収束、静止、同じ部品の飛散、亀裂、破砕時の敵の反応、終端の消去を検査します。部品形状は閉じた面・体積・隣接境界・上面の共有頂点も単体検査します。画像一致や構造の合格と、美術としての採用は分けて記録しています。

屈折、背景の歪み、破片の二次衝突、音は未実装です。スマホ幅のレイアウト確認は、実機スマートフォンのGPU性能の測定を意味しません。

## 足元からの局所凍結と、内部の氷の破砕（第15版）

`ice-burst` を、術者の冷気を合図に敵の足元から凍る演出へ変更しました。敵の実形状に沿う霜を先に見せ、外殻はその場に固定したまま下から結晶化させます。白濁した十個の外側の部品と、脚から頭まで四層に置いた二十四個の内部片が、保持時から同じ識別子のまま砕けます。短い氷粉と細片も有限で、繰り返し発生しません。

第15版の3D・時刻別画像・前版比較（保存先 `results/round-015/index.html`）に、身体の霜、白濁した包囲、内部の破片を記録しました。外側の大きな面には板状の印象が残ります。現在のダミーに合わせた試作で、任意の人物や体型へ自動適合する仕組みではありません。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-015
node hd-2d/vfx-lab/scripts/verify-local-freeze-evidence.mjs round-015
node hd-2d/vfx-lab/scripts/archive-source.mjs round-015
node hd-2d/vfx-lab/scripts/build-local-freeze-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-015
```

撮影した単体HTMLを `results/round-015/viewer.html` に固定し、実画面の判断を `review.json`、`decision.json`、`native-controls.json` に残します。全16種267画像・171時刻、氷23時刻、見せ場は1.20秒です。他15種238画像（火球31画像を含む）は第14版と完全照合します。描画の静止・上昇・保持中からの内部片・破砕後の同一性・終端消去と、各部品の材質分離を検査し、美術の判断は実画像と再生を別に確認します。撮影条件は Desktop1262×645 CSS px、DPR2、canvas1416×884です。


## 狙撃落雷のたたき台と3案の比較（第16版）

`lightning-branch` を、術者の短い帯電、敵の接点の予兆、頭上からの主落雷、暗い間、弱い追撃へ変更しました。案2の連鎖雷、案3の感電拘束は提案のみです。参考映像の観察と転用した判断を 研究記録（保存先 `results/round-016-references.json`）、実装範囲を 仕様（保存先 `results/round-016-plan.json`） に分けて残します。

FF7リメイクのサンダーと、Riot公式のVolibear E映像を実ブラウザで確認しました。Kennenは公式の能力説明、Diablo IVは2021年の公式VFX制作記事、雷の接続・再放電はNOAA/NWSの説明を参照しています。ゲーム映像・テクスチャを実装へ複製せず、形状とアニメーションは独自のプロシージャル表現です。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-016
node hd-2d/vfx-lab/scripts/verify-lightning-evidence.mjs round-016
node hd-2d/vfx-lab/scripts/archive-source.mjs round-016
node hd-2d/vfx-lab/scripts/build-lightning-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-016
```

主幹と小枝、白い芯と青紫の外光、接点の火花は加算合成です。枝の形はSeedで決まる固定経路で、流体・電場の物理シミュレーションではありません。音、ゲームのダメージ処理、任意の敵形状への追従、実機スマートフォンのGPU計測は対象外です。

第16版の3D・3案の提案・参考調査・新旧比較（保存先 `results/round-016/index.html`）を参照してください。全16種278画像・182時刻、雷20時刻を実ブラウザで保存しました。他15種252画像（火球31画像・氷29画像）は第15版と完全一致します。主幹の均一な太さと、固定配線のように見える残留は次の美術課題です。


## 雷の直線的な残留を消す（第17版）

利用者の指示から、`lightning-branch` の長い身体の残留線と床の線、細長い箱の火花を外しました。主役の枝分かれした主落雷と追撃は保ち、接点の近くへ短命な小さい折れ線と点状の火花を出します。

```sh
node hd-2d/vfx-lab/scripts/import-evidence.mjs <browser-export.json> round-017
node hd-2d/vfx-lab/scripts/verify-lightning-scatter-evidence.mjs round-017
node hd-2d/vfx-lab/scripts/archive-source.mjs round-017
node hd-2d/vfx-lab/scripts/build-lightning-scatter-research.mjs
node hd-2d/vfx-lab/scripts/verify-art-evidence.mjs round-017
```

制作仕様（保存先 `results/round-017-plan.json`）に、主役の雷路を保つ条件と、長い線を生成しない条件を記録します。FF7の参考観察は第16版の記録を継承し、今回は新しい素材を追加しません。

第17版の比較・3D再生（保存先 `results/round-017/index.html`）で、0.98秒の長い配線の削除と0.76〜0.88秒の局所放電を確認できます。雷20時刻、全16種278画像。他15種252画像は第16版と完全一致しました。


## 手元を省き、頭上から落雷（第18版）

`lightning-branch` の手元の帯電と接点の事前帯電を生成対象から外し、雷標本では術者を表示しません。0.02秒から頭上の予兆、0.16秒に直撃、0.28秒に短い追撃、0.42秒に消失します。主役の雷路と、第17版の短い局所折れ線・点状火花の形は保ちます。

第18版の3D再生と変更記録（保存先 `results/round-018/index.html`）。小さい演出整理としてPC・375px幅とコード差分、既存検査を確認します。全16種のPNGは今回再撮影せず、第17版の画像一致を第18版の実測値として扱いません。
