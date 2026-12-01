# Spellcast3Dで勇者を立体化する試行

2026-12-01。**原画と正面Tポーズの読み込みは成功。3D生成はNVIDIA GPUの検査で停止した。** 推論は始まらず、GLBは生成されなかった。原画と3Dの外観比較、生成時間、ゲーム素材としての採否は未評価。

## 実測

Spellcast3D 1.0.3の公式ソース `164df040dddffbb0859bb9853ea4ccc1c1341b01` を使用。Apple Silicon Macで公式Linuxランチャーを実行すると、`Darwin on arm64` を検出し、終了コード1で停止した。画像取り込みと生成前の判定は、同じソースのFastAPIアプリを一時領域に作り、`TestClient` から本物のPixal3Dアダプターを使って検証した。バックグラウンドインストーラーを起動せず、画像はローカルで処理した。[公式ソース](https://github.com/IgorAherne/Spellcast3d/tree/164df040dddffbb0859bb9853ea4ccc1c1341b01)

| 入力 | Spellcast3Dでの読み込み | Pixal3D生成要求 |
| --- | --- | --- |
| 勇者の原画 `hero.png` 1024 × 1536、RGB | HTTP 200。選択された画像を取得し、元ファイルとバイト単位で一致。 | HTTP 409。NVIDIA GPUを検出できず、依頼は未登録。 |
| `master-001/hero-tpose-front-v2.png` 1024 × 1536、RGBA | HTTP 200。選択された画像を取得し、元ファイルとバイト単位で一致。 | HTTP 409。同じ理由で依頼は未登録。 |

原画を先に選んだ。斜め向きの顔、赤いマント、剣を構えた姿勢まで含めて、1枚からどこまで立体を起こせるかを見るため。既存の正面Tポーズ案は、腕を伸ばし剣を外した入力でも同じ生成前検査になるかを確認するため加えた。原画の保存先は `hd-2d/art-rsi/runs/loop-03/candidate/hero.png`、Tポーズ案は `hd-2d/character-lab/work/shared-art/master-001/hero-tpose-front-v2.png`。この報告には入力画像を添付していない。入力が必要な場合は各実験データから取得し、実行記録の SHA-256 と照合する。

再現時は `GET /api/status` で `gpu: null` と `pixal3d: unsupported` を確認し、プロジェクトと素材を作る。素材の `images/upload` にPNGを送り、`/files/` から選択画像を取得する。`POST /api/jobs` に `stage: mesh`、`tool: pixal3d`、プロジェクトと素材のIDを指定する。最後に `/api/jobs` の件数が0で、素材の `mesh.glb` が空であることを確認した。[実行結果と入力SHA-256](validation.json)

## 立体化を再開する条件

公式配布環境はWindows 10・11またはx86-64 Linuxで、NVIDIA VRAM 8 GB以上、RAM 16 GB、空きディスク約92 GBが必要。設定済みのGPUホストへの接続確認は名前解決で停止し、今回の試行で使えるGPU環境は確保できなかった。[公式の動作要件](https://spellcast3d.com/#requirements) · [公式リリース](https://github.com/IgorAherne/Spellcast3d/releases)

対応環境で再開する場合、原画1枚をPixal3Dに渡し、最初のメッシュを保存する。正面・横・背面を回して、顔と髪、剣と手の境目、肩からマントへのつながりを確認する。形状が良ければリトポロジーとテクスチャ転写を行い、GLBを高さ96 CSS pxでも比較する。公式ページではリグ機能は今後の予定とされており、歩行などは別途リグを付けて評価する。[公式の生成・出力工程](https://spellcast3d.com/)

リポジトリの `npm run build`、`npm test`（42件）、`npm run typecheck` は通過。
