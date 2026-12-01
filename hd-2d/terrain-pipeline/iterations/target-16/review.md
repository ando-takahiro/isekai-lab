# 洞窟16の形状比較

洞窟15のカメラ、照明、材質、構造物、水面と歩行帯を使い、中央奥の空洞を三案で比較しました。[目標画像](../../../results/2026-11-28/cave-octopath-study/paintover-v1.png)・[調査記録](research.json)

| 案 | 実際の画面で見えたこと |
| --- | --- |
| 楔と楕円体 | 開口は上に広がった。無地表示では中央上に大きな平面と長い直線が出て、切り出した岩に見える。 |
| ずれた楕円体 | 開口の形は丸まった。大きなアーチが残り、手前から奥へ同じ面の道が続くように見える。 |
| 岩棚の間を落ちる裂け目 | 上の空洞と低い割れ目を別の楕円体で構成した。中央上の縁は不揃いになり、左の小さな棚と、右の奥まった低い棚の下に段差が見える。 |

[全案を並べた比較ページ](../../../../.local/artifacts/terrain-shape-target-16/comparison.html) · [歩行帯を維持した操作版](../../../../.local/artifacts/terrain-shape-target-16/ellipsoids-ravine/terrain-fracture.html)

### 判定

独立レビューは、三案目を上部の開口と左右の岩棚の試作として採用しました。中央の足元にはまだ緩い坂のように見える面があり、目標画像の中景の深い落ち込みは残課題です。[全景](landscape-material.png)・[無地表示](landscape-clay.png)・[縦長](portrait-material.png)

三案目は、視線4方向、歩行帯969点、外形境界との間隔、単一の閉じたメッシュの検査を通過しました。横長・縦長は同じMacのChromeで撮影しました。楔案と最初の楕円体案の棚の移動では、既存の小岩の接続が切れました。三案目では既存の岩盤を基部として残しています。[検証記録](validation.json)

## 再生成

リポジトリのルートから実行します。撮影では Chrome と `playwright-core` を使います。別途インストールした Playwright は `PLAYWRIGHT_MODULE` にその場所を指定します。

```sh
node hd-2d/terrain-pipeline/iterations/target-16/author.mjs ellipsoids-ravine
node hd-2d/terrain-pipeline/iterations/target-16/verify.mjs ellipsoids-ravine
node hd-2d/terrain-pipeline/iterations/target-16/capture.mjs ellipsoids-ravine
```

`author.mjs` と `capture.mjs` の引数に `wedge` または `ellipsoids` を指定すると、その案を再生成します。変更前の素材・無地画像は `capture.mjs baseline` で撮影します。

採用した試作の入力は [cave-fracture.agent.json](cave-fracture.agent.json) にあります。比較では大きな斜面、空隙、岩棚の配置を先に決める手順が役立ちました。スキルの手順は今回の比較を経て維持します。
