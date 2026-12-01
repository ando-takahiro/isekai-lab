# Gaussian による勇者の形状・色フィット実験の終了報告

2026-12-01。対象は `gaussian-fit-001`〜`004`。元の塗装済みメッシュから薄い Gaussian 円盤の表面表現に変換し、円盤の位置・法線・色を調整した。後傾の修正はユーザーが画像で確認した。**静止画の比較基準は `003/pose-and-paint-03`、斜めから耳が二重に見える問題は未達のまま保留**とし、今回の制作を終了する。リグ、動作、ゲームでの描画と採用の判断は実験の対象外。

## 試行ごとの判定

| 試行 | 結果と採否 | 代表図・記録 |
| --- | --- | --- |
| 001 · 初回 `fit-v1` | 元メッシュの54,014頂点・108,024三角形を256,194枚の円盤に変換した。正面と右側面で頭部の輪郭と色を合わせると、右の双方向輪郭距離は10.69→6.16px。斜めで頬が平たくなり、再投影した線が目元で重なったため不採用。 | [5方向比較](../gaussian-fit-001/comparison-v1.png) · [数値](../gaussian-fit-001/metrics-v1.json) |
| 001 · 顔保護 `fit-v2` | 頭頂と後頭部に変位を寄せ、顔を固定。右の輪郭距離は7.88px、左は9.97→7.98px。頬と目の悪化は抑えたが、高さ96pxでは元のメッシュに対する見た目の優位を確認できず、毛先と描線も甘かった。002の入力として使用。 | [5方向比較](../gaussian-fit-001/comparison.png) · [数値](../gaussian-fit-001/metrics-v2.json) |
| 002 · `attempt-01`〜`04` | 01は全身輪郭と目の奥行きを補正し、右横顔の帯状の目を短くしたが、左の瞳が隠れて塗りに継ぎ目が出た。02は眉と頬の間をつなぎ、瞳を内側に寄せ、既存アトラスで衣装を補って両側面の目を回復。03は小さな髪束と視点間で共有する瞳の位置を試したが、右側面の瞳が斜めに伸びた。04は03の形状と02の目元を組み合わせ、側面が安定した一方、斜め40°で瞳の縦伸びと頬の灰色が残った。 | 原寸は保存領域の `gaussian-fit-002/attempt-01`〜`04` |
| 002 · `attempt-05`〜`07` | 05は元絵のまぶたと瞳を顔表面に固定し、前髪と鼻で隠れる部分を深度で判定。斜めの瞳がまとまったが灰色の帯は残った。06は瞳を保護して帯を補正し、07はその範囲と色のしきい値を調整。担当者の比較では07の目元が最良。高さ96pxで差は小さく、後傾と斜めの耳周辺の継ぎ目も残った。07を003の入力に使用。 | [目元](../gaussian-fit-002/eyes.png) · [中間角度](../gaussian-fit-002/orbit-eyes.png) · [高さ96px](../gaussian-fit-002/size-96.png) · [数値](../gaussian-fit-002/metrics.json) |
| 003 · `neutral-01` と `pose-and-paint-01`〜`03` | 単色で足裏と体の前後位置を組み直し、01で変位を強めて再着彩。02で胴と靴の断面を整え、既存の塗りを移送。03で丸い靴底を接地面に揃えた。627pxの水平側面図で、足裏中央に対する胸は後方26.0px→前方0.9px、首は後方33.8→5.9px、頭は後方46.0→13.0px。表面分布の断面中心による比較。髪束と袖口の丸み、顔の塗りの継ぎ目は残った。ユーザーが立ち姿の修正を確認し、03を004の固定入力にした。 | [水平側面と中心線](../gaussian-fit-003/balance-axis.png) · [着彩側面](../gaussian-fit-003/painted-profile.png) · [高さ96px](../gaussian-fit-003/size-96.png) · [姿勢の数値](../gaussian-fit-003/posture.json) · [入力記録](../gaussian-fit-003/posture-receipt.json) |
| 004 · `novel-fit` | 既存のマントなし4方向に、003の単色レンダーをガイドにした斜め45・135・225・315°と仰角±90°のImageGen出力を追加。追加6枚の全身シルエットの重なりは .883〜.933。真下図のベルトは実際には隠れるため、形状への入力を外し、実モデルで見える革色の靴底にだけ色を使った。9方向から頭部を合わせて斜め4方向の輪郭の重なりが上がったが、正面は .903→.897、頭部の変位は最大6.8px。左斜め65°では耳がむしろ二重に見えたため切り替え保留。今回の入力は003の固定モデルで、4方向からの種の新規生成は未検証。 | [10方向](ten-views.png) · [位置合わせ](registration-comparison.png) · [フィット前後](novel-fit-comparison.png) · [位置合わせ記録](alignment.json) |
| 004 · `single-ear`、`sculpt*`、`temple-cleanup` | 単独デカールは顔や髪の上で浮いた。立体を作った `sculpt` は耳と周囲の肌が広く見え、`sculpt-compact` で塗りを絞り、`sculpt-cheek` で古い耳色を局所補正しても、角度によって古い輪郭か平らな肌色が残った。古い色だけを補正した `temple-cleanup` では40°で暗い輪郭が一部弱まったが、65°で目元と頬に影響した。フィットに使わなかった40°・65°での見た目を優先し、全案を保留。姿勢の維持は別途確認し、`novel-fit` と `sculpt-cheek` では世界座標Zが0.20未満の172,731点が固定入力と一致した。 | [単独デカール](single-ear-comparison.png) · [局所立体](ear-comparison.png) · [古い耳色の補正](temple-comparison.png) |

生成時にはマント、影、背景、外周の描線、追加小物を省き、見える側の顔や耳だけを描くよう指定した。隠れる部位の描き込みと耳の位置ずれは残ったため、出力を保存した上で、位置合わせ、局所調整、遮蔽に基づく入力の選別を行った。輪郭の数値は登録した参照画像との一致を測っている。耳の採否は撮影画像で判断した。生成時の指示は [6方向のプロンプト](generation-prompts.json) を参照。

## 入力原本と生成出力

- **先行工程の入力原本**。キャラクター原画 `master-001/candidate-002/hero-tpose-views-v2.png` と既存のAI生成4面図 `avatar-001/inputs/capeless-body-views-v1.png` は、先行チェックアウトの `hd-2d/character-lab/work/shared-art/` 配下にある。塗装済みメッシュ `semantic-mesh-004/final/character-projected-texture.blend`、同じ `final/` のアトラスと方向別PNG、`guides/registration.json` は先行チェックアウトの `.local/artifacts/` 配下。連携元の原本の保存は連携元で管理する。001の再計算には、受領済みの原画と4面図の複製、メッシュ配列、カメラ、比較画像を揃えた `gaussian-fit-001/inputs/` を使用できる。来歴とハッシュは同ディレクトリの `receipt.json` にある。
- **今回の生成で得た保存原本**。`gaussian-fit-004/generated/{front-right,back-right,back-left,front-left,above,below}.png` の6枚は未調整のImageGen出力であり、004の数値処理の入力原本でもある。同一バイト列での再生成を前提にせず、出力そのものを保全する。
- **再計算できる派生出力**。メッシュの書き出し、ガイド、位置合わせ済みPNG、各試行の円盤配列・深度・レンダーと比較図、レンダラーのコンパイル出力。試行間の再計算を独立して行えるよう、`001/fit-v1` と `fit-v2`、`002/attempt-07`、`003/pose-and-paint-03` の入力に使った版も保存した。ここでの番号は `.local/artifacts/gaussian-fit-00N/` を指す。

| 照合対象 | SHA-256 |
| --- | --- |
| 先行の `character-projected-texture.blend` | `dd0e8dfcfeaeb498d46997264ece189cee4a3feb01d34aaae00eb224a49c1613` |
| `001/inputs/original.png` | `ef2d05ed37361f8a245cc317530aea23fb954848a2a9fd9f1904357cb792b336` |
| `001/inputs/capeless.png` | `cd53b696ea5c317e8f16e9bda411cda05b4a5ab7e09dc9957ad95e01e0f3bac1` |
| `002/attempt-07/surface.npz` | `ec97f4065d88387857e9b7cff4d81b2bbfd4fa9050eaf432c849beb0eebd554b` |
| `003/pose-and-paint-03/surface.npz` | `f182e4ab3cf001aa220c8465372e2b8d77327ecad31788e1eabe6ecb660aeeea` |

## 保存済み入力からの再現

リポジトリルートで実行する。記録上の環境は Python 3.11、NumPy 2.4、SciPy 1.17、Pillow 13、002以降は Clang C++17 も使用。出力には新しいディレクトリを指定し、各実験に保存済みの前段を入力とする。終了整理では保存画像、入力の来歴、ハッシュ、以下のコマンドを照合した。数値処理とImageGenの新規実行は行っていない。

```sh
lab=hd-2d/character-lab/work/shared-art
art=.local/artifacts
base="$art/gaussian-fit-001"
out="$art/gaussian-closeout-replay"
mkdir "$out"
```

001は保存済みの `$base/inputs` から始める。

```sh
python -B "$lab/gaussian-fit-001/run.py" --inputs "$base/inputs" --output "$out/001/fit-v1"
python -B "$lab/gaussian-fit-001/guard_face.py" --inputs "$base/inputs" \
  --previous "$out/001/fit-v1" --output "$out/001/fit-v2"
```

先行工程の原本から001の入力を再書き出しする場合は、Blender 5.3 で以下を実行し、上の2コマンドの `--inputs` を `"$out/001/inputs"` に差し替える。

```sh
source_checkout=/path/to/source-checkout
source_art="$source_checkout/.local/artifacts/semantic-mesh-004"
source_work="$source_checkout/hd-2d/character-lab/work/shared-art"
blender --background "$source_art/final/character-projected-texture.blend" \
  --python-exit-code 1 --python "$lab/gaussian-fit-001/export_inputs.py" -- \
  --source-root "$source_art" \
  --original "$source_work/master-001/candidate-002/hero-tpose-views-v2.png" \
  --capeless "$source_work/avatar-001/inputs/capeless-body-views-v1.png" \
  --output "$out/001/inputs"
```

002の01〜04は順に形を引き継ぎ、05〜07は共通の04から塗りを変える。

```sh
restore="$lab/gaussian-fit-002/run_restore.py"
python -B "$restore" --base "$base" --output "$out/002/attempt-01" --orbit
python -B "$restore" --base "$base" --output "$out/002/attempt-02" \
  --refine "$out/002/attempt-01" --orbit
python -B "$restore" --base "$base" --output "$out/002/attempt-03" \
  --refine "$out/002/attempt-02" --finish --orbit
python -B "$restore" --base "$base" --output "$out/002/attempt-04" \
  --refine "$out/002/attempt-03" --paint-only --orbit
python -B "$restore" --base "$base" --output "$out/002/attempt-05" \
  --refine "$out/002/attempt-04" --paint-only --eye-decals --orbit
python -B "$restore" --base "$base" --output "$out/002/attempt-06" \
  --refine "$out/002/attempt-04" --paint-only --eye-decals --clean-eye-fringe --orbit
python -B "$restore" --base "$base" --output "$out/002/attempt-07" \
  --refine "$out/002/attempt-04" --paint-only --eye-decals --clean-eye-fringe \
  --fringe-strength 1.0 --orbit
python -B "$lab/gaussian-fit-002/build_review.py" --base "$base" \
  --candidate "$out/002/attempt-07" --output "$out/002/review"
```

003は固定した002の07から、各案を個別に計算する。

```sh
previous="$art/gaussian-fit-002/attempt-07"
posture="$lab/gaussian-fit-003/run_posture.py"
python -B "$posture" --base "$base" --previous "$previous" \
  --output "$out/003/neutral-01" --neutral-only
python -B "$posture" --base "$base" --previous "$previous" \
  --output "$out/003/pose-and-paint-01" --strength 1.18
python -B "$posture" --base "$base" --previous "$previous" \
  --output "$out/003/pose-and-paint-02" --strength 1.18 --sections --carry-paint
python -B "$posture" --base "$base" --previous "$previous" \
  --output "$out/003/pose-and-paint-03" --strength 1.18 --sections --level-outsoles --carry-paint
```

004は保存済みの追加6枚を使う。生成をやり直す場合の参照は既存4面図と各視点の単色ガイドで、指示は `generation-prompts.json`。

```sh
seed="$art/gaussian-fit-003/pose-and-paint-03"
code="$lab/gaussian-fit-004"
replay="$out/004"
python -B "$code/guide_views.py" --camera-file "$base/inputs/cameras.json" \
  --seed "$seed/surface.npz" --output "$replay/guides"
python -B "$code/audit_views.py" --guides "$replay/guides" \
  --generated "$art/gaussian-fit-004/generated" --original-sheet "$base/inputs/capeless.png" \
  --output "$replay/aligned"
python -B "$code/fit_extra_views.py" --base "$base" --seed "$seed" \
  --guides "$replay/guides" --aligned "$replay/aligned" --output "$replay/novel-fit"
python -B "$code/ear_surface.py" --base "$base" --frozen "$seed" --output "$replay/single-ear"
python -B "$code/sculpt_ears.py" --base "$base" --seed "$seed" \
  --novel "$replay/novel-fit" --aligned "$replay/aligned" --output "$replay/sculpt"
python -B "$code/sculpt_ears.py" --base "$base" --seed "$seed" \
  --novel "$replay/novel-fit" --aligned "$replay/aligned" --output "$replay/sculpt-compact" --compact
python -B "$code/sculpt_ears.py" --base "$base" --seed "$seed" \
  --novel "$replay/novel-fit" --aligned "$replay/aligned" --output "$replay/sculpt-cheek" \
  --compact --blend-cheek
python -B "$code/clear_false_ear.py" --base "$base" --seed "$seed" \
  --novel "$replay/novel-fit" --output "$replay/temple-cleanup"
```

## バックアップとPR範囲

`npm run backup:experiments -- enqueue .local/artifacts/gaussian-fit-00N` を001〜004それぞれで実行し、4件とも登録済みと表示された。再登録時の終了コードは1だったが、独立に実行した `npm run backup:experiments -- status` に同じ4件が `pending` で残っている。外部保存先は未接続で、外部コピーは待機中。ローカルの各 `SHA256SUMS` は001が68件、002が211件、003が86件、004が123件、計488件すべて一致した。

PRでは、終了報告、本文から参照する画像と記録、再現に必要なコードを下記の46ファイルに絞れる。パスは `hd-2d/character-lab/work/shared-art/` からの相対。個別の作業記録、原寸素材、生の中間データは保存領域で保全する。

```text
gaussian-fit-001/{export_inputs,fit,guard_face,references,run,surfels}.py
gaussian-fit-001/{comparison,comparison-v1}.png
gaussian-fit-001/{metrics-v1,metrics-v2}.json
gaussian-fit-002/{atlas,build_review,compose,edit_shape,eye_decal,paint_reference,run_restore,surface}.py
gaussian-fit-002/disk_renderer.cpp
gaussian-fit-002/{eyes,orbit-eyes,size-96}.png
gaussian-fit-002/metrics.json
gaussian-fit-003/{pose,refine_sections,run_posture}.py
gaussian-fit-003/{posture,posture-receipt}.json
gaussian-fit-003/{balance-axis,painted-profile,size-96}.png
gaussian-fit-004/{audit_views,clear_false_ear,ear_surface,fit_extra_views,guide_views,sculpt_ears}.py
gaussian-fit-004/{alignment,generation-prompts}.json
gaussian-fit-004/{ten-views,registration-comparison,novel-fit-comparison,ear-comparison,temple-comparison,single-ear-comparison}.png
gaussian-fit-004/closure-report.md
```

ルートビルドは `3min-rpg/scripts/build.mjs`、character-labは `hd-2d/character-lab/scripts/build.mjs` から `src/entry-shared.ts` と各 `src/tracks/*/adapter.ts` を参照する。character-labの参照画像は `src/reference-view.ts` が読み込む `hd-2d/art-rsi/runs/loop-03/candidate/hero.png`。Gaussian試行へのビルド参照はなく、PR範囲にランタイム素材やビルド設定の追加は必要ない。

終了整理では、追跡済みソースを展開した一時ディレクトリで `npm run build`、`npm test`（42件）、`npm run typecheck`、`npm run character:build -- --track all`（4ルート）、`npm run character:typecheck` の成功を確認した。報告内の相対参照と再現コマンドのシェル構文も確認した。
