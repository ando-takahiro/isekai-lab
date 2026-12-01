# 帽子と靴下に色の目印を付けたLGM入力

坊主・裸足のTポーズ素体と、頭と足に薄い布地の目印を入れた4面図を同じLGMで比較する。帽子の額と後頭部、靴下のつま先と踵を別の広い色面にし、LGMの256px入力でも区別できるか確かめる。後処理へ進む前に、元の3DGSの頭頂・額とつま先・踵を同じ視点で確認する。

## 前回のB-spline変形が弱かった理由

前回の側面の断面計測は、頭と足を合わせて、前後幅に対して中央値0.665倍の変形を要求していた。恒等変形を好む項は全高に41点、各重み18で、輪郭の幅は21点、各重み6。制御点の平滑化と、固定する部位へ滑らかにつなぐ減衰も掛けていた。実際の頭部の前後方向の広がりは0.1835から0.1634へ約11%、足元は0.3315から0.2874へ約13%しか縮まなかった。

この設定では一点の飛び出しを個別に押し戻す自由度も少なかった。同じ高さの断面を前後に縮めて平行移動する変形なので、丸い後頭部を固定し、額だけを丸く削るには、頭の中を前後に分けて動かせる制御点が必要になる。今回は入力側の手がかりを試すため、曲面のパラメーターは変更しない。

## 4面図の比較条件

前試作の4面図を内蔵ImageGenで編集する。元の体型、ポーズ、カメラ、白背景を揃えるよう指定した。プロンプトは `prompt.txt`。布の装着と画像編集による形・陰影の変化が一緒に入るため、結果から模様単独の効果や、LGMが坊主・裸足を苦手とする一般性は切り出せない。LGMの論文では学習対象の選別を報告しているが、この外見の頻度は確認できない。 [LGM論文の学習データ](https://arxiv.org/html/2402.05054#S4.SS1)

切り出し位置、倍率、移動量は元の4面図の記録をそのまま使った。前後で画像の前景輪郭が重なるIoUは全4面で0.981〜0.985。LGMのチェックポイント、256pxへの前処理、Metalレンダラー、416pxの固定撮影8視点は共通。元の28,986個に対し、新しい出力は28,588個。

## 結果

帽子の額と後頭部の色、靴下のつま先と踵の色は、3DGSでもおおむね見分けられる。元の入力にはなかった部位の目印ができた。現段階の確認は目視で、部位を自動分離して編集するところまでの検証はしていない。

斜め視点と側面では、額の前方の張り出し、足裏が板状に伸びる問題とも残った。側面の足元の帯で、α0.5以上の画素の1行あたりの最大幅は+X側面で106→99px、−X側面で116→111px。幅は少し減ったが、踵側とつま先側の不自然な伸びは明瞭で、色が付いたぶん見分けやすくなった。最大幅は角度による足の重なりを含む画像上の指標。

**判定は、部位を見分ける目印として有用、形状を直す手段としては保留。** 次に4面図の条件を詰める際は、同一形状から撮った投影を用意し、LGMの視点に合わせた透視投影と、後工程で使える少数の広い色面を別々に比較する。

## 再現と出力

実験原本は `.local/artifacts/closed-body-pattern-001/`。 `views/` にLGM入力4枚、`body-lgm.ply` に元の3DGS、`renders/gs/` に固定視点、`comparison-v2/` に静止画、評価、比較ビューアーを保存した。

```sh
run=hd-2d/character-lab/work/shared-art/closed-body-pattern-001
base=.local/artifacts/closed-body-001
out=.local/artifacts/closed-body-pattern-001-replay
edited=.local/artifacts/closed-body-pattern-001/edited-sheet.png
mesh=.local/character-master/mesh-repair/bin/python
gs=.local/character-master/gs-refine/venv/bin/python
"$mesh" -B "$run/prepare.py" "$edited" "$base" "$out/views"
"$gs" -B hd-2d/character-lab/tools/lgm-mps/lgm_mps.py infer --device mps \
  --front "$out/views/front.png" --right "$out/views/right.png" \
  --back "$out/views/back.png" --left "$out/views/left.png" --output "$out/body-lgm.ply"
"$gs" -B hd-2d/character-lab/work/shared-art/closed-body-001/capture.py gs "$out/body-lgm.ply" "$out/renders/gs"
"$mesh" -B "$run/compare.py" --bare-root "$base" --pattern-root "$out" --output "$out/comparison"
```
