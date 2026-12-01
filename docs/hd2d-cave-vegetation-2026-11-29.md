# HD-2D 洞窟の植生と獣道

洞窟17で確認した斜めの断層を形状の基準とし、洞窟18〜21で植生の密度、岩肌の材質、歩行帯の見え方を比較しました。現在の試作は洞窟21です。床は岩と土を主体にし、水際や段差に苔を残しています。祭壇の階段下から橋へ続く踏み跡は材質で読み取れます。目標のペイントオーバー（比較資料の保存先 `../hd-2d/results/2026-11-28/cave-octopath-study/paintover-v1.png`） · [洞窟21の横長画像](../hd-2d/terrain-pipeline/iterations/target-21/landscape-full.png)

## 形状の基準

`1441512` から続く形状試作では、足元の支持と頭上の空間を確保する歩行帯に加え、眺望を広げる空洞のプリミティブを設けました。洞窟16では、楔と楕円体、ずれた楕円体、岩棚の間の裂け目を比較し、左右の岩棚に高さの差が出る裂け目を選びました。洞窟17では奥の空洞を向きの異なる割れ目にし、向かい合う棚の縁をずらして、四角い入口に見えていた輪郭を崩しました。深い岩の材質色も高さに応じて落としています。形状のチェックポイントは `5634dca` です。[洞窟16の比較](../hd-2d/terrain-pipeline/iterations/target-16/review.md) · [洞窟17の形状と検証](../hd-2d/terrain-pipeline/iterations/target-17/review.md)

洞窟17の形状は視線4方向と歩行帯969点の検査を通過し、洞窟メッシュは単一の閉じた面です。以後の植生比較ではこの地形、橋、階段、水面、カメラ、照明を基準にしています。[洞窟17の検証記録](../hd-2d/terrain-pipeline/iterations/target-17/validation.json)

## 試作ごとの判断

| 試作 | 変えた点と画面で見えたこと |
| --- | --- |
| [洞窟18](../hd-2d/terrain-pipeline/iterations/target-18/review.md) | 苔と白い粒を岩の共有材質で描き、ツタ、枯れ穂、祭壇脇の肋骨と花を立体にしました。白い粒は水際で揃いすぎて汚れのように見え、草やツタは引きの画面で読みづらい状態でした。 |
| [洞窟19](../hd-2d/terrain-pipeline/iterations/target-19/review.md) | 白い粒を低コントラストのシミに抑え、ツタは葉が重なる房、枯れ草は幅のある根元の葉と細い穂にしました。祭壇のツタと手前の草が読みやすくなりました。 |
| [洞窟20](../hd-2d/terrain-pipeline/iterations/target-20/review.md) | 歩行帯から作った濃淡マスクで岩の下地と苔を混ぜ、同じマスクで道脇の小草と小花を配置しました。岩肌だけでも獣道が読めるようになりました。緑が広い面で続いて草原に近づき、草が道の縁取りに見える区間もありました。 |
| [洞窟21](../hd-2d/terrain-pipeline/iterations/target-21/review.md) | 苔を水際や段差へ寄せ、道脇の小草・小花を237株から64株、大きな草を13株から5株へ減らしました。地下の岩と土の面が広く戻りました。洞窟20より道の色差は弱まり、遠くの淡い花先は小石にも見えます。 |

## 実装の要点

1. 自然床を支える `terrain` の歩行帯から踏み跡を作ります。中心線の高さと `laneWidth` を使い、道の中心を強い踏み跡、肩を濃淡の境目にします。`clearance` の橋・階段・祭壇区間はマスクの生成対象から外します。[踏み跡マスクの生成](../hd-2d/terrain-pipeline/src/cave-trail-mask.ts)
2. マスクの強さは `0` が植生を許す側、`1` が裸地です。高さごとの水平断面を1枚の `R8` テクスチャに格納し、水平と高さの両方で補間します。洞窟20・21では7断面を `362 × 312` に格納し、展開時に112,944バイト（約110 KiB）です。別の高さの床へ踏み跡が投影される問題を避けています。[高さの検証](../hd-2d/terrain-pipeline/tests/cave-trail-mask.test.ts)
3. 自然岩の材質で、繰り返し使う下地と苔を踏み跡の強さでブレンドします。水際への近さ、面の傾斜、岩肌の細かな濃淡を苔の分布や境目に使います。小草と小花は同じ踏み跡をCPU側でも読み、固定シードで配置します。候補を近傍の床三角形へ接地させ、ひとつの追加バッチにまとめます。[岩肌の材質](../hd-2d/terrain-pipeline/src/cave-vegetation-surface.ts) · [小草とツタの配置](../hd-2d/terrain-pipeline/src/cave-vegetation-geometry.ts)

実装の参考は、繰り返し素材と濃淡マスクを分けるテクスチャスプラッティング、Unrealのレイヤーブレンド、高さが重なる面で足跡を分離した『Rise of the Tomb Raider』の雪です。[調査記録](../hd-2d/terrain-pipeline/iterations/target-20/research.json)

## 比較と再生成

実験出力は `.local/artifacts/terrain-shape-target-21/` にあります。`comparison.html` で「植生の前案」「獣道の材質」「獣道＋立体植物」を横長と縦長で切り替えられます。`cave-vegetation.html` は視点を操作できるオフライン版です。大きなHTMLと一式の撮影画像は実験バックアップで管理します。[実験データの保存と復元](experiment-backups.md)

リポジトリルートで実行します。撮影にはローカルの Chrome と `playwright-core` を使います。既定の場所と異なる場合は `PLAYWRIGHT_MODULE` に `playwright-core` のパスを指定します。洞窟20を先に生成すると、洞窟21の比較ページにも前案が入ります。

```sh
node hd-2d/terrain-pipeline/iterations/target-18/capture.mjs .local/artifacts/terrain-shape-target-20 v3
node hd-2d/terrain-pipeline/iterations/target-18/capture.mjs .local/artifacts/terrain-shape-target-21 v4
```

MacのChromeで `1280 × 720` と `393 × 852` を撮影し、植生を切った画像は両方で洞窟17と一致しました。表示の切り替えは同じ地形のコンパイル結果を共有します。洞窟21の植生全体は5バッチ・1,298三角形、操作版HTMLは洞窟20から744バイト増です。ルート42件、HD-2D 65件、terrain 62件のテストと各型検査を通過しました。実機スマホとフレーム時間は今後の検証項目です。[洞窟21の撮影記録](../hd-2d/terrain-pipeline/iterations/target-21/validation.json)
