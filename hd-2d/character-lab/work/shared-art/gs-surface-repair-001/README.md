# LGMの欠損を局所曲面で補う実験

Gaussianのスケール拡大、Open3D Screened Poisson、3次のBézier曲面、3次のB-spline曲面を、同じ欠損入りのGSで比較する。修復結果はLGMの14フィールド形式のPLYに書き出す。曲面を使う3方式は元の行をそのまま保持し、補修範囲にだけ新しいGaussianを追加する。

## 入力と比較条件

- 合成データには、滑らかな曲面から除いた領域、もともとの円形開口、細い隆起がある。欠損を作る前の曲面を正解とし、開口には正解もGaussianを置かない。欠損の位置を各曲面方式に共通で与える。
- 実データは `master-013/implementation/official-run-001/branch-a-infer/branch-a-flat-inferred.ply`。33,511行、SHA-256は `400642e53662f8e99082d21cb04c6e9a0a189ae8ec58d62bbc082e2c8ab7de1a`。首の前側と左右の袖の下面に局所座標を設定した。色、不透明度、尺度、マントの既存マスクで参照点を選び、局所座標で参照点に囲まれた疎な部位を補修点の候補とした。
- 3方式の曲面は同じ局所座標と補修候補を使う。色と不透明度は周囲の点から補間し、Gaussianの薄い軸を曲面の法線に合わせる。スケール拡大は1.35倍。合成データでは全点、勇者では局所曲面の参照点を対象とした。
- 描画には既存のMetalレンダラーを使い、カメラ・解像度・背景を固定した。合成データは正解画像に対する被覆、RGB誤差、元からの開口へのはみ出し、細い隆起を評価する。勇者の正解3D形状は未知なので、接写で被覆と色の変化を測り、髪やマントの形と開口は別の視点で点検する。

## 合成データ

欠損を作った入力は2,356個、正解は2,462個。曲面方式ごとに同じ106か所を評価した。512pxの3視点で、正解のαが0.75以上かつ入力のαが0.35未満だった画素は順に4,717、4,157、1,604個。表の回復率はそのうち処理後のαが0.5以上になった割合。距離は補修点から対応する正解集合への最近傍距離で、曲面の横幅は2。処理時間は単発実測で、ファイル入出力とレンダリングを除いた。

| 手法 | 最終Gaussian数 | 欠損回復率（3視点） | 距離の平均 / 95パーセンタイル | 処理時間 |
| --- | ---: | --- | --- | ---: |
| スケール1.35倍 | 2,356 | 10.1 / 10.8 / 22.3% | — | 0.00022秒 |
| Screened Poisson | 2,462 | 100 / 100 / 100% | 0.00195 / 0.00415 | 29.0秒 |
| Bézier | 2,462 | 100 / 100 / 100% | 0.00298 / 0.00704 | 0.10秒 |
| B-spline | 2,462 | 100 / 100 / 100% | 0.00238 / 0.00315 | 0.67秒 |

3つの曲面方式では意図的な開口に半透明以上の埋まりが発生せず、既存の隆起のRGB誤差も入力と同値だった。開口はあらかじめ補修対象から外した。スケール拡大では、低い斜め視点で開口内に投影された背景97画素のうち80画素がα0.5以上になり、隆起周辺のRGB誤差も増えた。曲面方式の欠損内のRGB平均絶対誤差は0–1スケールで約0.038〜0.056。被覆が回復した箇所にも、点の密度と色の補間による補修跡が見える。

## 勇者のLGM出力

首31点、X負側の袖58点、X正側の袖41点で曲面を評価した。表の各部位の値は、共通の深さ制限内に収まった追加点数。スケール拡大の対象は元の223点。

| 手法 | 最終Gaussian数 | 追加点（首 / X負側 / X正側） | 処理時間 |
| --- | ---: | --- | ---: |
| スケール1.35倍 | 33,511 | 0 / 0 / 0 | 0.009秒 |
| Screened Poisson | 33,633 | 23 / 58 / 41 | 60.7秒 |
| Bézier | 33,617 | 9 / 58 / 39 | 0.42秒 |
| B-spline | 33,596 | 5 / 39 / 41 | 1.90秒 |

左右の脇は、反対側の遮蔽を除いた半身表示で測った。首はマントを非表示にした接写で測った。表は固定した画像範囲の平均αの増分をパーセントポイントで示す。正解形状がないため、数値は元の描画からどれだけ不透明になったかを示す。

| 手法 | 首 | X負側の脇 | X正側の脇 |
| --- | ---: | ---: | ---: |
| スケール1.35倍 | +3.47 | +2.93 | +5.09 |
| Screened Poisson | +6.38 | +5.63 | +0.09 |
| Bézier | +4.43 | +9.57 | +1.32 |
| B-spline | +4.10 | +8.92 | +1.28 |

- X負側の袖下ではBézierとB-splineで透けが減ったが、広い暗部と横筋が残った。X正側ではスケール拡大の被覆が最も増えた。BézierとB-splineには、袖下に細い白いはみ出しが見える視点があった。
- 首ではPoissonで被覆が最も増えた。襟付近の点状の乱れは残り、B-splineでは顎下の輪郭に薄い肌色の突起が見えた。範囲外として除いた首の予測はPoissonで8点、Bézierで22点、B-splineで26点。現状の参照点と局所座標では、特に首のパラメトリック曲面が安定しなかった。
- 髪とマント裾の指定範囲で、8ビットRGBが1階調を超えて変化した画素は全方式で0。比較画像で確認した範囲では、腕と胴・マントと胴の間に新しい大きな接続は見えなかった。

**判定は、局所補間の成立を確認、勇者への採用は保留。** 合成データでは形状と開口を保ちながら欠損を覆えた。勇者では部位ごとに効果の高い方式が異なり、どの案にも目立つ欠損か補修跡が残る。勇者には手動で部位の窓を置き、窓内の候補点は参照点の間隔から選んだ。任意のLGM出力で補修対象の穴を自動判別できるかは未評価。

## 出力

実験原本は `.local/artifacts/gs-surface-repair-001/`。各 `*-models/` に元入力と候補PLY、追加点だけのPLY、点数と処理時間がある。各 `*-renders/` に画像原本とカメラ行列を保存した。比較画像は `synthetic-review/synthetic.png`、`avatar-review/avatar-focus.png`、`avatar-review/avatar-preservation.png`。勇者の画像統計は `avatar-review/avatar-image-metrics.json`。

PLYの有限値・正の尺度・追加行のクォータニオン、元行のバイト一致、レンダリングしたPLYのハッシュ、方式間のカメラ行列・マスク条件の一致を検証した。合成54枚と勇者225枚のPNGを読み取って解像度を確認した。 `npm run build`、`npm test`（42件）、`npm run character:test`（13件）、両方の型検査も通過した。

## 再現

リポジトリのルートから実行する。出力ディレクトリは新規パスを指定する。PLY生成は既存のOpen3D環境、固定視点の撮影は既存のMetal環境を使用する。

```sh
run=hd-2d/character-lab/work/shared-art/gs-surface-repair-001
out=.local/artifacts/gs-surface-repair-001
geometry=.local/character-master/mesh-repair/bin/python
capture=.local/character-master/gs-refine/venv/bin/python
cape=.local/artifacts/material-anatomy-gs-001/candidates/profile-v4-strong/cape_mask.npy

"$geometry" -B "$run/experiment.py" synthetic --output "$out/synthetic-models"
"$capture" -B "$run/render.py" synthetic --models "$out/synthetic-models" --output "$out/synthetic-renders"
"$geometry" -B "$run/review.py" synthetic --renders "$out/synthetic-renders" --output "$out/synthetic-review"

"$geometry" -B "$run/avatar.py" --output "$out/avatar-models"
"$capture" -B "$run/render.py" avatar --models "$out/avatar-models" --output "$out/avatar-renders" --cape-mask "$cape"
"$geometry" -B "$run/review.py" avatar --renders "$out/avatar-renders" --output "$out/avatar-review"
```

## 参照資料

- Nowak et al. の人体スキャン点群のBézier補間とScreened Poisson比較。 [論文](https://doi.org/10.1007/s11042-020-10120-3)
- Tekumalla & Cohen の点群に対する局所B-splineフィッティング。 [論文](https://arxiv.org/abs/1411.5993)
- Kazhdan & Hoppe のScreened Poisson。 [論文](https://hhoppe.com/screenedpoisson.pdf) · [Open3D実装](https://www.open3d.org/docs/release/tutorial/geometry/surface_reconstruction.html)
- 曲面基底の計算。 [SciPyのBSpline.design_matrix](https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.BSpline.design_matrix.html)
