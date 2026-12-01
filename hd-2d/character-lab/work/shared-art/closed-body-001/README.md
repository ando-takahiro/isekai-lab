# Tポーズ素体を一体の閉曲面にする試作

パンツだけを着用した坊主の成人男性を4方向から描き、LGMの3DGSを経由して頭、胴、腕、脚がつながった閉曲面を作った。GSから直接ボクセル面を取る方式、二値のボクセル閉包、輪郭で制約した滑らかな閉曲面を同じカメラで比較した。

## 4方向図と3DGS

内蔵ImageGenで1枚の4方向図を生成した。プロンプトは `prompt.txt`。各方向を512pxの正方形として切り出し、同じ高さ・中心に整えた。正面、+X、背面、−Xの順でLGMへ渡した。各画像に全身が収まり、指定した色とポーズを確認した。4方向図は生成画像なので、既知の3Dから投影した厳密な校正データではない。

既存の固定チェックポイントで、MacのMPS上で4枚から28,986個のGaussianを書き出した。LGMの元PLYのSHA-256は `d934b53326b7f419424c8a3557d69ff158c179328a86675022e3747bf238a7dc`。脇の大きな欠損は元の勇者ほど目立たない。低い斜め視点では足先が平たく広がり、横から見ると手や足が重なって輪郭に乱れが出る。

## 結果

最大軸128ボクセルの異方性GS占有場から1つ目のメッシュを作った。2つ目では、半径2ボクセルのクロージングで小さな隙間を詰めた。3つ目では、GSの各方向のα輪郭と、元図の正面と背面から、許容幅を持った形状の範囲を作り、符号付き距離場を平滑化して表面を抽出した。正面・背面の形状は生成画像の輪郭に、側面はGSの輪郭にもとづく。脇の接写2方向は輪郭の制約に使わず、確認用に撮影した。

| 方式 | 三角形数 | 接続成分 | 境界辺 | 自己交差 | 輪郭IoU 正面 / 背面 / +X / −X |
| --- | ---: | ---: | ---: | --- | --- |
| LGMのGS | — | — | — | — | .968 / .932 / .786 / .771 |
| 占有場から直接抽出 | 26,000 | 1 | 0 | なし | .796 / .820 / .703 / .694 |
| ボクセル閉包 | 26,000 | 1 | 0 | あり | .790 / .809 / .697 / .690 |
| 輪郭で制約した閉曲面 | 25,188 | 1 | 0 | なし | .943 / .922 / .792 / .777 |

輪郭IoUは416pxで同じカメラから描いた輪郭と入力画像の重なり。撮影条件が近似なので、精密な3D形状誤差としては使わない。元絵で背景だった空間のうち、輪郭制約案は正面・背面の脇の評価枠で97.4〜97.8%、股下の枠で93.6〜94.0%を残した。直接抽出の股下は77.1〜78.2%、ボクセル閉包では74.7〜76.2%。輪郭制約案は、脇を塞がずに腕と胴の表面をつなげ、単純な閉包のざらつきも減らした。

輪郭制約案は、PLYを読み直した独立検査で、単一の接続成分、境界辺なし、非多様体辺なし、自己交差なしを確認した。単純なボクセル閉包には、抽出後のメッシュに自己交差があった。元の実行記録にある `watertight` は辺の接続だけを見ており、自己交差を含む検査の値は `verification.json` を参照する。現在のスクリプトは両方を記録する。

**形状の土台としては輪郭制約案を保持する。** 指・足先・顔の細部は鈍り、GSに見えている色と細部をメッシュへそのまま移せていない。今回は単純な一例で、元の勇者で見えた規模の欠損や、AIによる穴の判別は評価していない。

## 保存先と再現

このディレクトリに4方向図と代表比較を保存した。原本は `.local/artifacts/closed-body-001/` にあり、`views/` に4枚の入力、`body-lgm.ply` にGS、`outline-surface/outline.ply` に輪郭制約案、`final-comparison/` に色・形状の比較と評価値、`renders/` に固定8視点の原寸画像がある。

```sh
run=hd-2d/character-lab/work/shared-art/closed-body-001
out=.local/artifacts/closed-body-001-replay
gs=.local/character-master/gs-refine/venv/bin/python
mesh=.local/character-master/mesh-repair/bin/python
original=.local/artifacts/closed-body-001/generated-sheet.png

"$mesh" -B "$run/prepare.py" "$original" "$out/views"
"$gs" -B hd-2d/character-lab/tools/lgm-mps/lgm_mps.py infer --device mps \
  --front "$out/views/front.png" --right "$out/views/right.png" \
  --back "$out/views/back.png" --left "$out/views/left.png" --output "$out/body-lgm.ply"
"$gs" -B "$run/capture.py" gs "$out/body-lgm.ply" "$out/renders/gs"
"$mesh" -B "$run/reconstruct.py" --ply "$out/body-lgm.ply" --output "$out/surfaces" \
  --views "$out/views" --resolution 128 --target-faces 26000
"$mesh" -B "$run/fit_outline.py" --ply "$out/body-lgm.ply" --views "$out/views" \
  --gs "$out/renders/gs" --output "$out/outline-surface"
"$mesh" -B "$run/capture.py" mesh "$out/surfaces/occupancy.npz" "$out/renders/occupancy"
"$mesh" -B "$run/capture.py" mesh "$out/surfaces/closed.npz" "$out/renders/closed"
"$mesh" -B "$run/capture.py" mesh "$out/outline-surface/outline.npz" "$out/renders/outline"
"$mesh" -B "$run/capture.py" compare "$out/renders" "$out/final-comparison" --views "$out/views"
```

ビルド、型検査2件、基本テスト42件、キャラクターテスト13件に通過した。
