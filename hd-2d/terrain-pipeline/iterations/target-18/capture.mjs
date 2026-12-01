import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const root = resolve(import.meta.dirname, "../../../..");
const version = process.argv[3] ?? "v1";
const iterations = { v1: 18, v2: 19, v3: 20, v4: 21 };
const iteration = iterations[version];
if (!Number.isInteger(iteration)) throw new Error(`Unknown vegetation version: ${version}`);
const revision = iteration > 18;
const trailVersion = iteration >= 20;
const out = resolve(root, process.argv[2] ?? `.local/artifacts/terrain-shape-target-${iteration}`);
const priorFolder = resolve(root, ".local/artifacts/terrain-shape-target-17/fault-clean");
const priorVegetationFolder = resolve(root, `.local/artifacts/terrain-shape-target-${iteration - 1}`);
if (Object.values(iterations).some(other => other !== iteration && out === resolve(root, `.local/artifacts/terrain-shape-target-${other}`))) throw new Error("Use a different output folder for this revision");
const baselinePath = resolve(import.meta.dirname, "../target-17/cave-fault.agent.json");
const baselineSha256 = "f6148fa9a13df373333ae301684fcb647cf1c82db7cd14bcebfa8240e24e83ef";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const source = await readFile(baselinePath);
if (sha(source) !== baselineSha256) throw new Error("The frozen target-17 input changed");
const spec = JSON.parse(source);
spec.appearance.vegetation = `cave-understory-${version}`;
const input = resolve(out, "cave.agent.json");
const html = resolve(out, "cave-vegetation.html");
await mkdir(out, { recursive: true });
await writeFile(input, JSON.stringify(spec) + "\n");
const build = await promisify(execFile)(process.execPath, [resolve(import.meta.dirname, "../../scripts/build.mjs"), input, html], { cwd: root });
console.log(build.stdout.trim());

const modes = trailVersion ? [["off", "植生なし"], ["surface", "獣道の材質"], ["full", "獣道＋立体植物"]]
  : [["off", "現状"], ["surface", "岩肌の植生"], ["full", "岩肌＋立体植物"]];
const views = [["landscape", 1280, 720], ["portrait", 393, 852]];
const require = createRequire(import.meta.url);
const localPlaywright = resolve(root, ".local/tools/hd2d-playwright/node_modules/playwright-core");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? (existsSync(localPlaywright) ? localPlaywright : "playwright-core"));
const priorHtml = resolve(priorFolder, "terrain-fracture.html");
const priorVegetationHtml = resolve(priorVegetationFolder, "cave-vegetation.html");
const report = {
  status: "running",
  version,
  baselineInputSha256: baselineSha256,
  baselineHtmlBytes: existsSync(priorHtml) ? (await stat(priorHtml)).size : null,
  ...(revision && existsSync(priorVegetationHtml) ? { priorPrototypeHtmlBytes: (await stat(priorVegetationHtml)).size } : {}),
  htmlBytes: (await stat(html)).size,
  htmlSha256: sha(await readFile(html)),
  errors: [], blockedNetwork: [], views: [], checks: {},
};
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=metal", "--disable-background-networking"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.route("**/*", async route => {
    const url = route.request().url();
    if (/^(file|data|blob):/.test(url)) return route.continue();
    report.blockedNetwork.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", error => { report.errors.push(error.message); console.error(error.message); });
  page.on("console", message => {
    if (message.type() === "warning" && /^WebGL: INVALID_/.test(message.text())) report.errors.push(message.text());
    if (message.type() !== "error") return;
    report.errors.push(message.text());
    if (message.text().includes("SHADER ERROR")) console.error(message.text().split("\n").slice(0, 3).join("\n"));
  });
  const start = performance.now();
  await page.goto(pathToFileURL(html).href + "?static=1", { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.waitForFunction(() => window.__terrainPipelineReady && window.__terrainPipeline.appearance.ready, undefined, { timeout: 240000 });
  const ready = async () => {
    await page.waitForFunction(() => window.__terrainPipeline.renderReady, undefined, { timeout: 90000 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  await ready();
  report.readySeconds = (performance.now() - start) / 1000;
  report.scene = await page.evaluate(() => {
    const diagnostic = window.__terrainPipeline;
    const gl = document.querySelector("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const compile = diagnostic.compile;
    window.__compareCompile = () => window.__terrainPipeline.compile === compile;
    return { stats: diagnostic.stats, appearanceErrors: diagnostic.appearance.errors,
      invariants: diagnostic.appearance.invariants, resources: diagnostic.appearance.resources.live,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unreported" };
  });
  console.log(`Native preview ready in ${report.readySeconds.toFixed(1)} s`);
  await page.addStyleTag({ content: "aside { visibility: hidden !important; }" });
  for (const [view, width, height] of views) {
    await page.setViewportSize({ width, height });
    for (const [mode] of modes) {
      await page.evaluate(value => window.__terrainPipeline.setVegetationMode(value), mode);
      await ready();
      const file = `${view}-${mode}.png`;
      const pixels = await page.locator("canvas").screenshot({ path: resolve(out, file), timeout: 45000 });
      const state = await page.evaluate(() => ({ vegetation: window.__terrainPipeline.vegetation,
        camera: window.__terrainPipeline.cameraPose, sameCompile: window.__compareCompile() }));
      report.views.push({ file, viewport: [width, height], sha256: sha(pixels), ...state });
    }
  }
  const [landscape, portrait] = views.map(([name]) => report.views.filter(view => view.file.startsWith(name)));
  const validModes = group => new Set(group.map(view => view.sha256)).size === 3
    && group[0].vegetation.visibleBatches === 0 && group[1].vegetation.visibleBatches === 0
    && group[2].vegetation.visibleBatches > 0;
  const sameCamera = group => new Set(group.map(view => JSON.stringify(view.camera))).size === 1;
  const baselineImage = resolve(priorFolder, "landscape-material.png");
  const previousGeometry = revision ? resolve(priorVegetationFolder, "landscape-full.png") : null;
  report.checks = {
    rendersAllModes: validModes(landscape) && validModes(portrait),
    noRecompile: report.views.every(view => view.sameCompile),
    sameCamera: sameCamera(landscape) && sameCamera(portrait),
    acceptedBaselinePngMatches: existsSync(baselineImage) ? landscape[0].sha256 === sha(await readFile(baselineImage)) : null,
    ...(previousGeometry && existsSync(previousGeometry) ? { changedFromPriorPrototype: landscape[2].sha256 !== sha(await readFile(previousGeometry)) } : {}),
    ...(trailVersion ? { hasTrailMask: Boolean(landscape[2].vegetation.trailMask?.bytes) } : {}),
  };
  if (report.errors.length || report.blockedNetwork.length || report.scene.appearanceErrors.length ||
      !report.checks.rendersAllModes || !report.checks.noRecompile || !report.checks.sameCamera ||
      (trailVersion && !report.checks.hasTrailMask)) {
    throw new Error("A browser, image comparison, or scene diagnostic failed");
  }
  report.status = "passed";
  console.log(JSON.stringify({ status: report.status, checks: report.checks,
    vegetation: landscape[2].vegetation, htmlBytes: report.htmlBytes, baselineHtmlBytes: report.baselineHtmlBytes }));
} catch (error) {
  report.status = "failed";
  report.errors.push(error.message);
  throw error;
} finally {
  if (browser) await browser.close();
  await writeFile(resolve(out, "capture.json"), JSON.stringify(report, null, 2) + "\n");
}

const comparisonModes = modes.slice();
if (revision && views.every(([view]) => existsSync(resolve(priorVegetationFolder, `${view}-full.png`)))) {
  for (const [view] of views) await copyFile(resolve(priorVegetationFolder, `${view}-full.png`), resolve(out, `${view}-previous.png`));
  comparisonModes.unshift(["previous", "植生の前案"]);
}
const comparison = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>洞窟${iteration} 植生の比較</title><style>
body{background:#151410;color:#eee6d7;font:16px/1.5 system-ui,sans-serif;max-width:1280px;margin:24px auto;padding:0 16px}
h1{font-size:1.3rem}nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}button,a{font:inherit;padding:5px 10px;color:inherit}
button{background:#26241d;border:1px solid #726a52;border-radius:4px;cursor:pointer}button[aria-pressed=true]{background:#514a36}
img{display:block;width:auto;max-width:100%;height:auto;margin:auto}a{display:inline-block}
</style><h1>洞窟${iteration} 植生の比較</h1><nav aria-label="植生の表示">${comparisonModes.map(([mode, label]) => `<button data-mode="${mode}" aria-pressed="${mode === "full"}">${label}</button>`).join("")}
<button id="aspect" aria-pressed="false">縦長</button><a href="cave-vegetation.html">操作版を開く</a></nav>
<img id="picture" width="1280" height="720" src="landscape-full.png" alt="洞窟${iteration}の植生試作">
<script>
let mode = 'full', portrait = false;
const image = document.getElementById('picture');
const buttons = [...document.querySelectorAll('[data-mode]')];
const aspect = document.getElementById('aspect');
function change() {
  image.src = (portrait ? 'portrait-' : 'landscape-') + mode + '.png';
  image.width = portrait ? 393 : 1280;
  image.height = portrait ? 852 : 720;
  buttons.forEach(button => button.setAttribute('aria-pressed', button.dataset.mode === mode));
  aspect.setAttribute('aria-pressed', portrait);
}
buttons.forEach(button => button.onclick = () => {mode = button.dataset.mode; change();});
aspect.onclick = () => {portrait = !portrait; change();};
</script></html>`;
await writeFile(resolve(out, "comparison.html"), comparison + "\n");
