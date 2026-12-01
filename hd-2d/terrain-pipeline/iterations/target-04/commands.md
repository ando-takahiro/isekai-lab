# 再生成

リポジトリのルートで実行。Node、npm依存はこのリポジトリのものを使う。`PLAYWRIGHT_MODULE` は実行環境にインストールされた playwright-core のパスを指定する。

```sh
node hd-2d/terrain-pipeline/iterations/target-04/author-mass.mjs
TERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-04/cave-mass.agent.json .local/artifacts/terrain-shape-target-04/candidate-mass.html
TERRAIN_CAPTURE_RENDERER=metal node hd-2d/terrain-pipeline/scripts/capture-shape.mjs .local/artifacts/terrain-shape-target-04/candidate-mass.html .local/artifacts/terrain-shape-target-04/mass-full
node hd-2d/terrain-pipeline/scripts/compile.mjs hd-2d/terrain-pipeline/iterations/target-04/cave-mass.agent.json .local/artifacts/terrain-shape-target-04/generated
node hd-2d/terrain-pipeline/scripts/verify-artifacts.mjs hd-2d/terrain-pipeline/iterations/target-04/cave-mass.agent.json .local/artifacts/terrain-shape-target-04/generated .local/artifacts/terrain-shape-target-04/artifacts.json
npx tsc -p hd-2d/terrain-pipeline/tsconfig.json
node --disable-warning=ExperimentalWarning --test hd-2d/terrain-pipeline/tests/*.test.ts
```

`candidate-selective.html` は修復前の不採用候補。`candidate-selective-repaired.html` は同じ高さで境界規則を修復した比較用。`candidate-mass-control.html` は大面の高さだけを変え全周断面を残した対照。最終採否と実際のcaptured HTML hashは review/identity/capture manifestを参照。初候補と修復候補は同じファイルへ上書きしない。

ソースの復元: `.local/artifacts/terrain-shape-target-04/source-snapshot/` を独立checkoutの `hd-2d/terrain-pipeline/` に戻し、入力JSONを本記録から復元する。`identity.json` でソース、対象画像、凍結材質のハッシュを照合する。大きい成果物のバックアップ登録は書き込み完了後に行う。
