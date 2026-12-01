# Tポーズ素体のブラウザー比較

既存のキャラクター用ビューアーに `closed-body-001` のLGM出力と輪郭で制約した閉曲面を埋め込む。出力の `viewer/index.html` はブラウザーで直接開ける。上部の2ボタンで、同じカメラ位置を保ったまま切り替えられる。

既存のビューアーは非常に小さい三角形を受け付けない。表示用コピーで距離9×10⁻⁶以内の頂点を統合し、元の25,188面から6面減らした。表示用メッシュも単一の閉曲面であることを確認した。元の3DGSと検証済みメッシュのファイルは `.local/artifacts/closed-body-001/` にある。

リポジトリのルートから再生成する。出力には新しいディレクトリを指定する。

```sh
.local/character-master/mesh-repair/bin/python -B \
  hd-2d/character-lab/work/shared-art/closed-body-viewer-001/build.py \
  .local/artifacts/closed-body-viewer-001
```

Chromeでデスクトップ幅と390px幅の描画、注目視点、形状モード、切り替え時のカメラ維持、外部通信ゼロを確認した。検証記録と描画結果は `.local/artifacts/closed-body-viewer-001/qa/`。
