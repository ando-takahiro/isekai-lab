import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname, root = resolve(here, "../../../..");
const args = process.argv.slice(2), continuous = args.includes("--continuous");
const output = resolve(root, args.find(arg => arg !== "--continuous") ?? `.local/artifacts/terrain-cave-bank-${continuous ? "02" : "01"}`);
const file = name => resolve(output, name);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const json = async path => JSON.parse(await readFile(path, "utf8"));
const plan = await json(resolve(here, "plan.json"));
const shape = await readFile(resolve(here, "../target-17/cave-fault.agent.json"));
if (sha256(shape) !== plan.shapeSourceSha256) throw new Error("The target-17 input changed");
const spec = JSON.parse(shape);
spec.appearance.vegetation = "cave-understory-v4";
await mkdir(dirname(output), { recursive: true });
await mkdir(output);
const shapeReference = await json(resolve(here, "../target-17/validation.json"));
const lightingReference = await json(resolve(here, plan.reference));
const commonGit = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
const previousRoots = [root, dirname(commonGit)];
const viewports = [["landscape", 1280, 720], ["portrait", 393, 852]];
const baselines = {};
const shelfReference = continuous ? await json(resolve(here, "validation.json")) : undefined;
for (const [view] of viewports) {
  for (const mode of ["clay", "finish"]) {
    const name = `${view}-${mode}.png`;
    const entry = shelfReference ? shelfReference.shots.find(shot => shot.name === name)
      : (mode === "clay" ? shapeReference.capture.views : lightingReference.views.flatMap(v => v.shots)).find(shot => shot.file === name);
    const paths = continuous ? [resolve(here, name), ...previousRoots.map(r => resolve(r, ".local/artifacts/terrain-cave-bank-01/shelves", `after-${name}`))] : mode === "clay"
      ? [resolve(here, "../target-17", name), ...previousRoots.map(r => resolve(r, ".local/artifacts/terrain-shape-target-17/fault-clean", name))]
      : [resolve(here, "../cave-lighting-02", name), ...previousRoots.map(r => resolve(r, ".local/artifacts/terrain-cave-lighting-02", name))];
    const candidates = await Promise.all(paths.map(path => readFile(path).catch(error => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    })));
    const png = candidates.find(bytes => bytes && sha256(bytes) === entry.sha256);
    if (!png) throw new Error(`Saved baseline missing or changed: ${name}`);
    await writeFile(file(`before-${name}`), png);
    baselines[name] = entry.sha256;
  }
}

const input = file("cave.agent.json"), html = file("cave-bank.html");
await writeFile(input, JSON.stringify(spec) + "\n");
execFileSync(process.execPath, [resolve(here, "../../scripts/build.mjs"), input, html], { cwd: root, stdio: "inherit" });
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? resolve(root, ".local/tools/hd2d-playwright/node_modules/playwright-core"));
const report = { status: "running", baselines, errors: [], blockedNetwork: [], shots: [], htmlSha256: sha256(await readFile(html)) };
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=metal", "--disable-background-networking"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.route("**/*", route => {
    const url = route.request().url();
    if (/^(file|data|blob):/.test(url)) return route.continue();
    report.blockedNetwork.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", error => report.errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" || /^WebGL: INVALID_/.test(message.text())) report.errors.push(message.text());
  });
  const ready = async () => {
    await page.waitForFunction(() => window.__terrainPipelineReady && window.__terrainPipeline.appearance.ready && window.__terrainPipeline.renderReady, undefined, { timeout: 120000 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const start = performance.now();
  const query = `bankStudy=${continuous ? "continuous" : "1"}&lightingStudy=contrast&lighting=finish`;
  await page.goto(pathToFileURL(html).href + `?static=1&${query}&diagnostic=clay`, { waitUntil: "domcontentloaded", timeout: 300000 });
  await ready();
  report.readySeconds = (performance.now() - start) / 1000;
  report.scene = await page.evaluate(async continuous => {
    const d = window.__terrainPipeline;
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(d.compile))));
    return { compiledSha256: Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join(""), camera: d.cameraPose, renderedMeshes: d.renderedMeshes, bank: continuous ? d.continuousBank : d.bankStudy };
  }, continuous);
  if (!report.scene.bank) throw new Error("The bank study produced no scene diagnostics");
  console.log(`Cave and bank loaded in ${report.readySeconds.toFixed(1)} s`);
  const snapshot = async (view, mode) => {
    const name = `${view}-${mode}.png`;
    const camera = await page.evaluate(() => window.__terrainPipeline.cameraPose);
    await page.evaluate(() => {
      for (const node of document.querySelectorAll("aside,#terrain-lighting")) node.style.visibility = "hidden";
    });
    const pixels = await page.locator("canvas").screenshot({ path: file(`after-${name}`), timeout: 45000 });
    await page.evaluate(() => {
      for (const node of document.querySelectorAll("aside,#terrain-lighting")) node.style.visibility = "";
    });
    report.shots.push({ name, camera, sha256: sha256(pixels), changed: sha256(pixels) !== baselines[name] });
  };
  for (const [mode, buttonName] of [["clay", "Clay mode"], ["finish", "Material mode"]]) {
    await page.getByRole("button", { name: buttonName, exact: true }).click();
    await ready();
    for (const [view, width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await ready();
      await snapshot(view, mode);
    }
  }
  report.checks = {
    baseMeshUnchanged: report.scene.compiledSha256 === plan.baseCompiledSha256,
    ...(continuous ? {
      changedOriginalShore: report.scene.bank.changedMeshes > 0 && report.scene.bank.movedVertices > 0 && report.scene.bank.maxDisplacement > 0,
      matchedSharedPositions: report.scene.bank.sharedPositionPairs > 0 && report.scene.bank.sharedPositionMismatches === 0,
      clearWalkLane: report.scene.bank.protectedLaneMovedVertices === 0,
    } : {
      bankAndShoulders: report.scene.bank.shoreFaces >= 3 && report.scene.bank.shoulderSlabs >= 2,
      clearWalkLane: report.scene.bank.minRockToLane >= (spec.layers.find(layer => layer.type === "cave-volume")?.walkways?.find(route => route.id === report.scene.bank.routeId)?.laneWidth ?? 1) * .5,
    }),
    samePreviousCamera: viewports.every(([view]) => {
      const expected = lightingReference.views.find(v => v.view === view).shots[0].cameraPose;
      return report.shots.filter(s => s.name.startsWith(view)).every(s => JSON.stringify(s.camera) === JSON.stringify(expected));
    }),
    changedImages: report.shots.length === 4 && report.shots.every(s => s.changed),
    offline: report.errors.length === 0 && report.blockedNetwork.length === 0,
  };
  if (!Object.values(report.checks).every(Boolean)) throw new Error("A bank comparison check failed");
  report.status = "passed";
  await writeFile(file("index.html"), `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>洞窟21の川岸</title><style>body{max-width:1300px;margin:25px auto;padding:0 15px;background:#161715;color:#ebe2d2;font:16px/1.5 system-ui}h1{font-size:1.4rem}nav{display:flex;gap:8px;flex-wrap:wrap}button,a{font:inherit;color:inherit;padding:8px}button{background:#2e2b22;border:1px solid #9b825a;border-radius:4px}button[aria-pressed=true]{background:#58452d}.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}figure{margin:15px 0}img{width:100%;height:auto}@media(max-width:640px){.pair{grid-template-columns:1fr}}</style>
<h1>洞窟21の川岸</h1><nav><button id="mode" aria-pressed="false">材質と照明</button><button id="view" aria-pressed="false">縦長</button><a href="cave-bank.html?clean=1&amp;${query.replaceAll("&", "&amp;")}">3D操作版</a></nav>
<div class="pair"><figure><figcaption>前回${continuous ? "の棚状の岸" : ""}</figcaption><img id="before" src="before-landscape-clay.png" alt="前回の川岸"></figure><figure><figcaption>${continuous ? "地面と一続きの岸" : "川岸を変更"}</figcaption><img id="after" src="after-landscape-clay.png" alt="変更後の川岸"></figure></div>
<script>const mode=document.querySelector('#mode'),view=document.querySelector('#view');function change(e){const b=e.currentTarget;b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');const suffix=(view.getAttribute('aria-pressed')==='true'?'portrait':'landscape')+'-'+(mode.getAttribute('aria-pressed')==='true'?'finish':'clay')+'.png';document.querySelector('#before').src='before-'+suffix;document.querySelector('#after').src='after-'+suffix;}mode.onclick=change;view.onclick=change;</script></html>\n`);
  console.log(JSON.stringify({ status: report.status, checks: report.checks, bank: report.scene.bank }));
} catch (error) {
  report.status = "failed";
  report.errors.push(error.message);
  throw error;
} finally {
  if (browser) await browser.close();
  await writeFile(file("validation.json"), JSON.stringify(report, null, 2) + "\n");
}
