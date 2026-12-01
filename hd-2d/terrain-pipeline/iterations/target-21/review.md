# 洞窟21の薄い植生

洞窟20の踏み跡マスクを使い、広い床の苔を薄くする。水際や段差で局所的に残し、他の床は岩や土の色を広く見せる。立体の草は小さな房とその間の空きに減らし、少数の花だけ葉先より淡い色を見せる。光源とカメラを固定し、苔と植生だけの調整を比較する。

道脇の小草・小花は237株から64株、手置きの大きな草は13株から5株に減った。横長では階段の下から橋まで褐色の踏み跡が読める。縦長では苔の面が水際に寄り、画面下の岩肌が褐色へ戻る。マスクの展開容量は112,944バイト。MacのChromeで横長・縦長とも植生なしの画像が洞窟17と一致した。比較ページの前案には洞窟20の撮影画像を使った。

独立レビューでは、緑の面が退いて洞窟らしさが増したと判定した。歩行帯の色差は洞窟20より弱く、遠くの淡い花先は小石にも見える。水際の主株は固定画角でも葉の形が読める。

- [横長・縦長の比較](../../../../.local/artifacts/terrain-shape-target-21/comparison.html)
- [操作版](../../../../.local/artifacts/terrain-shape-target-21/cave-vegetation.html)
- [横長の代表画像](landscape-full.png)
- [撮影と検証の記録](validation.json)

リポジトリルートで再生成する。Chrome と `playwright-core` が必要。Playwright の導入先を変える場合は `PLAYWRIGHT_MODULE` を指定する。

```sh
node hd-2d/terrain-pipeline/iterations/target-18/capture.mjs .local/artifacts/terrain-shape-target-21 v4
```
