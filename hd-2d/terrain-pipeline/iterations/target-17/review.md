# 洞窟17の断層

[目標画像](../../../results/2026-11-28/cave-octopath-study/paintover-v1.png) · [変更前後の比較](../../../../.local/artifacts/terrain-shape-target-17/comparison.html) · [操作版](../../../../.local/artifacts/terrain-shape-target-17/fault-clean/terrain-fracture.html)

洞窟16の開口左側に見えた平らな縁を、画面からの光線と地形データの照合で特定しました。大きな `left-far-step` の近い面が左枠に見え、向かい側の `right-inner-shelf` が対になって入口の形を強めていました。奥の箱状空洞を向きが異なる裂け目に換え、左の岩棚の内縁を奥へ斜めに後退させ、向かいの張り出しを短くしています。手前の岩棚と奥の岩棚にも高さの差をつけました。

初回の画面では縦に裂けた形が出て、下の空洞の床は明るい丸い面に見えました。修正版は深い自然岩でだけ材質色を高さに沿って減衰させます。光源、カメラ、祭壇・橋・歩行帯・水面を固定しています。無地表示は材質の減衰を外して岩の形を比較できます。[初代ゲーム画面の参照と判断](research.json)

## 判定

独立レビューでは、中央の縦枠と水平な上枠が崩れ、左上から右下へ落ちる岩壁と、その奥へ続く暗い落ち込みに見えるようになったと判定しました。暗部の下の丸みと、右端に残る縦の継ぎ目は引き続き見えます。断層と奥行きの改善をこの試作の採用範囲とします。[材質表示](landscape-material.png)・[無地表示](landscape-clay.png)・[縦長](portrait-material.png)

修正で岩の根元がなくなった天井の小片を除き、視線4方向と歩行帯969点の検査を通過しました。洞窟メッシュは外形境界から離れた単一の閉じた面で、孤立片や開いた辺は0件です。横長・縦長は同じMacのChromeで撮影しました。[検証記録](validation.json)

## 再生成

リポジトリのルートから実行します。撮影では Chrome と `playwright-core` を使います。別に導入した Playwright は `PLAYWRIGHT_MODULE` に場所を指定します。

```sh
node hd-2d/terrain-pipeline/iterations/target-17/author.mjs
node hd-2d/terrain-pipeline/iterations/target-16/verify.mjs fault-clean .local/artifacts/terrain-shape-target-17 hd-2d/terrain-pipeline/iterations/target-16/cave-fracture.agent.json
node hd-2d/terrain-pipeline/iterations/target-16/capture.mjs fault-clean .local/artifacts/terrain-shape-target-17
```

`author.mjs`、`verify.mjs`、`capture.mjs` の候補名に `fault` を指定すると初回の造形案を生成できます。

採用した試作の入力は [cave-fault.agent.json](cave-fault.agent.json) にあります。要素ごとの光線照合は扉に見える原因の絞り込みに役立ちました。背景制作スキルの改訂は行いません。
