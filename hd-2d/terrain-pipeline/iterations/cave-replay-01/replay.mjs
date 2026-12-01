import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { compileMap } from "../../src/compile.ts";
import { createBankFixture, editBankTile, verifyBankLocality } from "./bank/fixture.mjs";
import { captureReplay } from "./capture.mjs";

const here = import.meta.dirname;
const root = resolve(here, "../../../..");
const output = resolve(process.argv[2] ?? resolve(root, ".local/artifacts/terrain-cave-replay-01"));
if (process.argv.length > 3) throw new Error("Usage: replay.mjs [new-output-directory]");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const shaFile = async (path) => sha256(await readFile(path));
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + "\n");
const exec = async (script, ...args) => {
  const result = await promisify(execFile)(process.execPath, [resolve(here, script), ...args], { cwd: root });
  if (result.stdout.trim()) console.log(result.stdout.trim());
};
const plan = await json(resolve(here, "plan.json"));
const parentPath = resolve(here, "../target-16/cave-fracture.agent.json");
const archivedMapPath = resolve(here, "../target-17/cave-fault.agent.json");
const referencePath = resolve(here, plan.lightingReference);
const reference = await json(referencePath);
const referenceFiles = [parentPath, archivedMapPath, referencePath, resolve(here, "../target-21/landscape-full.png"), resolve(here, "../cave-lighting-02/landscape-finish.png")];

async function includeTree(path) {
  const children = await readdir(path, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const files = [];
  for (const child of children) {
    const file = resolve(path, child.name);
    if (child.isDirectory()) files.push(...await includeTree(file));
    else if (child.isFile()) files.push(file);
  }
  return files;
}

async function retainedInventory() {
  const paths = referenceFiles.slice();
  for (const id of ["terrain-cave-lighting-01", "terrain-cave-lighting-02"]) paths.push(...await includeTree(resolve(root, ".local/artifacts", id)));
  const pairs = [];
  for (const path of paths.sort()) pairs.push([relative(root, path), await shaFile(path)]);
  return Object.fromEntries(pairs);
}

assert.equal(await shaFile(parentPath), plan.shapeParentSha256, "The target-16 input changed");
assert.equal(await shaFile(archivedMapPath), plan.shapeSha256, "The archived target-17 input changed");
await mkdir(dirname(output), { recursive: true });
await mkdir(output);
const before = await retainedInventory();
const report = { status: "running", nodeVersion: process.version, checks: {} };
try {
  const cave = resolve(output, "cave"), bank = resolve(output, "bank");
  await mkdir(cave);
  await mkdir(bank);
  await exec("../target-17/author.mjs", "fault-clean", cave);
  const authored = await readFile(resolve(cave, "cave.agent.json"));
  report.author = { sha256: sha256(authored), retainedSha256: plan.shapeSha256 };
  assert.equal(report.author.sha256, report.author.retainedSha256, "Regenerated shape input differs from target-17");
  const contrast = JSON.parse(authored);
  contrast.appearance.vegetation = plan.vegetation;
  const caveInput = resolve(cave, "lighting.agent.json");
  await writeFile(caveInput, JSON.stringify(contrast) + "\n");
  console.log("Regenerated the retained target-17 source exactly");

  const original = createBankFixture();
  const repeated = createBankFixture();
  const edited = editBankTile(original);
  const originalCompile = compileMap(original);
  const repeatedCompile = compileMap(repeated);
  const editedCompile = compileMap(edited);
  const digest = (object) => sha256(JSON.stringify(object));
  report.bank = {
    inputSha256: digest(original), repeatedInputSha256: digest(repeated),
    compiledSha256: digest(originalCompile), repeatedCompiledSha256: digest(repeatedCompile), editedCompiledSha256: digest(editedCompile),
    locality: verifyBankLocality(original, edited, originalCompile, editedCompile),
  };
  assert.equal(report.bank.inputSha256, report.bank.repeatedInputSha256, "Bank input differed across two authoring calls");
  assert.equal(report.bank.compiledSha256, report.bank.repeatedCompiledSha256, "Bank compile differed across repeats");
  assert.notEqual(report.bank.compiledSha256, report.bank.editedCompiledSha256, "The bank edit did not change the output");
  for (const [name, spec] of [["original", original], ["edited", edited]]) await writeJson(resolve(bank, `${name}.agent.json`), spec);
  console.log("Bank fixture reproduced; its one-tile edit passed locality checks");

  const nodeReceipt = resolve(cave, "node-compile.json");
  const nodeTask = exec("mesh-receipt.mjs", caveInput, nodeReceipt);
  const browserTask = (async () => {
    for (const [input, page] of [[caveInput, resolve(cave, "cave-lighting.html")],
      [resolve(bank, "original.agent.json"), resolve(bank, "original.html")], [resolve(bank, "edited.agent.json"), resolve(bank, "edited.html")]]) {
      await exec("../../scripts/build.mjs", input, page);
    }
    return captureReplay(root, output);
  })();
  const [nodeWork, browserWork] = await Promise.allSettled([nodeTask, browserTask]);
  if (nodeWork.status === "rejected") throw nodeWork.reason;
  report.node = await json(nodeReceipt);
  if (browserWork.status === "rejected") throw browserWork.reason;
  report.browser = browserWork.value;
  const expected = new Map(reference.views.flatMap(({ shots }) => shots.map(({ file, sha256 }) => [file, sha256])));
  report.caveShots = report.browser.cave.shots.map(({ file, sha256 }) => ({ file, sha256, matches: sha256 === expected.get(file.split("/").at(-1)) }));
  report.viewer = { sha256: await shaFile(resolve(cave, "cave-lighting.html")), retainedSha256: reference.htmlSha256 };
  const getBank = (file) => report.browser.bank.find((shot) => shot.file === `bank/${file}`);
  report.checks = {
    authoredInput: report.author.sha256 === report.author.retainedSha256,
    browserMeshMatchesNode: report.browser.cave.compiledSha256 === report.node.compiledSha256,
    viewerMatches: report.viewer.sha256 === report.viewer.retainedSha256,
    savedCaveShotsMatch: report.caveShots.length === expected.size && report.caveShots.every((shot) => shot.matches),
    bankClayChangesAtSameCamera: ["landscape", "portrait"].every((view) => {
      const a = getBank(`${view}-original-clay.png`), b = getBank(`${view}-edited-clay.png`);
      return JSON.stringify(a.camera) === JSON.stringify(b.camera) && a.sha256 !== b.sha256;
    }),
    offline: report.browser.errors.length === 0 && report.browser.blockedNetwork.length === 0,
  };
} catch (error) {
  report.error = error.message;
} finally {
  const after = await retainedInventory();
  report.retained = { files: Object.keys(before).length, sha256: sha256(JSON.stringify(before)), unchanged: JSON.stringify(before) === JSON.stringify(after) };
  report.checks.retainedFiles = report.retained.unchanged;
  report.status = !report.error && Object.values(report.checks).every(Boolean) ? "passed" : "failed";
  await writeJson(resolve(output, "validation.json"), report);
  if (report.browser) await writeFile(resolve(output, "index.html"), `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>洞窟の再生実験</title>
<style>body{max-width:1140px;margin:28px auto;padding:0 16px;background:#161816;color:#eee8da;font:16px/1.55 system-ui}h1{font-size:1.45rem}h2{font-size:1.15rem}a{color:#e7bd8a}img{display:block;width:100%;height:auto}figure{margin:0}figcaption{margin:0 0 5px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}@media(max-width:680px){.pair{grid-template-columns:1fr}}</style></head><body>
<h1>洞窟の再生実験</h1>
<p>既存の洞窟と、岸のタイルを一枚変えた小さな地形を比較できます。 <a href="validation.json">検証記録</a></p>
<h2>既存の洞窟</h2><p><a href="cave/cave-lighting.html?clean=1&amp;lightingStudy=contrast&amp;lighting=finish">照明の操作版</a></p>
<img src="cave/landscape-finish.png" alt="固定カメラから再生成した洞窟の照明画面">
<h2>岸の一枚編集</h2>
<div class="pair"><figure><figcaption>編集前・無地</figcaption><img src="bank/landscape-original-clay.png" alt="編集前の岸の無地表示"></figure>
<figure><figcaption>編集後・無地</figcaption><img src="bank/landscape-edited-clay.png" alt="岸の一枚を削った後の無地表示"></figure></div>
<div class="pair"><figure><figcaption>編集前・材質</figcaption><img src="bank/landscape-original.png" alt="編集前の岸の材質表示"></figure>
<figure><figcaption>編集後・材質</figcaption><img src="bank/landscape-edited.png" alt="岸の一枚を削った後の材質表示"></figure></div>
</body></html>\n`);
  console.log(JSON.stringify({ status: report.status, checks: report.checks, error: report.error }));
}
if (report.status !== "passed") process.exitCode = 1;
