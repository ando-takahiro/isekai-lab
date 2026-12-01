# 洞窟15の再生成と検証

リポジトリのルートで、Node.js とインストール済みの依存を使います。撮影には Chrome と、解決可能な `playwright-core` が必要です。別の場所にインストールした場合は `PLAYWRIGHT_MODULE` にそのモジュールの絶対パスを指定します。

```sh
node hd-2d/terrain-pipeline/iterations/target-15/author.mjs
node hd-2d/terrain-pipeline/iterations/target-15/compile-data.mjs
node hd-2d/terrain-pipeline/iterations/target-15/build-viewer.mjs
node hd-2d/terrain-pipeline/iterations/target-15/check-cores.mjs
node hd-2d/terrain-pipeline/iterations/target-15/check-walk-network.mjs
node hd-2d/terrain-pipeline/iterations/target-09/audit-volume.mjs \
  hd-2d/terrain-pipeline/iterations/target-15/cave-detail.agent.json \
  .local/artifacts/terrain-shape-target-15/generated/scene.meshes.json \
  hd-2d/terrain-pipeline/iterations/target-15/topology-check.json
node hd-2d/terrain-pipeline/iterations/target-15/capture.mjs
```

ビルドは入力 JSON の SHA-256 とコンパイル記録を照合します。撮影はブラウザで生成したメッシュと Node.js のメッシュを照合します。丸めを適用した SHA-256 に加え、生の SHA-256 の一致状況も記録します。基準画像と候補画像は同じ固定カメラ、照明、DPR 1 です。

```sh
npm run build
npm test
npm run typecheck
npm run hd2d:build
npm run hd2d:test
npm run hd2d:typecheck
./node_modules/.bin/tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
```
