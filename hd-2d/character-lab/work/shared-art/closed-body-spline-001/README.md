# 元絵の輪郭を使った頭と足のB-spline変形

前試作をビューアーで回すと、頭が前方に尖り、足の前後に板状の出っ張りが見えた。LGM直後の画像にもあり、閉曲面はその形を引き継いでいる。416px側面画像の下端20%では、横幅が入力図の57〜58pxからLGM直後の107〜116px、閉曲面の102〜108pxへ広がった。この値は画像上の比較で、実寸やカメラ補正済みの形状誤差ではない。前試作は閉曲面の成立を示したが、この状態の形状は素体として採用しない。

今回は既存の閉曲面に高さ方向のB-spline変形をかけ、頭と足を入力図の輪郭へ寄せる。三角形の接続と元の頂点色を使い、変形の見え方を同じ透視カメラで確認する。B-splineは有理重みを1としたNURBSの特別な場合で、ここではメッシュに適用する変形を表す。

## 結果

正面の輪郭で左右方向、+X側面で前後方向の幅と位置を求め、高さに沿う3次B-splineで平滑化した。足は全身高さの下11.5%、頭は上12%の中央に絞った。体幹の中心と全高から正投影の近似を固定し、変形前後に同じ投影を使った。初回は腕にかかる範囲と水平方向の縮尺に問題があったため、その出力を `models/` に保全し、以下は修正版の `models-v2/` の結果。

| 入力図 | 使用条件 | 頭を含む上部の輪郭IoU | 足を含む下部の輪郭IoU |
| --- | --- | ---: | ---: |
| 正面 | 合わせ込み | .625 → .627 | .746 → .748 |
| +X側面 | 合わせ込み | .765 → .783 | .694 → .725 |
| 背面 | 評価のみ | .634 → .636 | .778 → .782 |
| −X側面 | 評価のみ | .770 → .791 | .694 → .720 |

IoUは輪郭の重なりで、同一の生成4面図の中での比較。上部は画像内の人物の高さの上26%、下部は下27%。元絵のカメラは近似であり、未知の斜め視点の形状の正しさを測る値ではない。

変形した頂点は2,555。胴と腕、三角形の接続、頂点色を保持し、25,188面の単一閉曲面、境界辺なし、自己交差なしを確認した。斜めの比較では額と足の前後の張り出しが少し減った。頭頂の左右に分かれた丸みと顔の凹凸不足、足の薄さと踵後ろの突起は残る。既存の面を動かす試みとして輪郭改善は成立し、素体候補としては保留とした。

## 比較と再現

実験原本は `.local/artifacts/closed-body-spline-001/`。 `models-v2/receipt.json` に制御点と計測値、`preview/viewer/index.html` に変形前後を切り替える単体ビューアーを保存した。2つの表示用コピーには、共有ビューアーが要求する最小面積を満たす微小三角形の整理を適用した。

```sh
run=hd-2d/character-lab/work/shared-art/closed-body-spline-001
out=.local/artifacts/closed-body-spline-001-replay
mesh=.local/character-master/mesh-repair/bin/python
"$mesh" -B "$run/deform.py" --output "$out/models"
"$mesh" -B "$run/preview.py" "$out/models/deformed.npz" "$out/preview"
```

## 関連する既存手法

- Free-form deformationは埋め込んだ形状を少数の制御点から変形する。 [Sederberg & Parry](https://people.eecs.berkeley.edu/~sequin/CS285/PAPERS/Sederberg_Parry.pdf)
- PyTorch3Dには、複数画像の輪郭をレンダリングしてメッシュをフィットする公式例がある。 [Fit a Mesh with Texture via Rendering](https://pytorch3d.org/tutorials/fit_textured_mesh)
- 人体テンプレートに複数視点の輪郭やランドマークを合わせる先行研究がある。 [Alldieck et al.](https://openaccess.thecvf.com/content_cvpr_2018/papers/Alldieck_Video_Based_Reconstruction_CVPR_2018_paper.pdf)
