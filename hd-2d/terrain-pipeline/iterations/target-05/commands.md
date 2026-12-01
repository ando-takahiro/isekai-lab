# 再生成

リポジトリのルートで実行。Node24以上と既存のnpm依存を使う。Playwrightのモジュール解決には環境にインストール済みの `playwright-core` を `PLAYWRIGHT_MODULE` で指定できる。

```sh
node hd-2d/terrain-pipeline/iterations/target-05/author-masses.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-05/cave-masses.agent.json .local/artifacts/terrain-shape-target-05/candidate-masses.html
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-05/candidate-masses.html .local/artifacts/terrain-shape-target-05/masses-full
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-05/cave-masses.agent.json .local/artifacts/terrain-shape-target-05/generated
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-05/cave-masses.agent.json .local/artifacts/terrain-shape-target-05/generated /tmp/terrain-shape05-artifacts.json
npx tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
```

バックアップ済みの原本は上書きせず、再生成時には新しい実験ディレクトリを使う。復元用ソースは `.local/artifacts/terrain-shape-target-05/source-snapshot/` に保存する。独立したcheckoutの `hd-2d/terrain-pipeline/` へ戻し、入力JSONを本ディレクトリから復元して上記コマンドを実行する。テクスチャは `identity.json` の凍結ソースハッシュと照合する。スキルの変更前後も同実験に保存する。
