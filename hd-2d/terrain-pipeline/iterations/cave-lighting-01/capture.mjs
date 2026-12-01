import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../../../..");
const contrast = process.argv[2] === "--contrast";
const previous = resolve(root, ".local/artifacts/terrain-cave-lighting-01");
const defaultOutput = contrast ? ".local/artifacts/terrain-cave-lighting-02" : previous;
const output = resolve(root, process.argv[contrast ? 3 : 2] ?? defaultOutput);
if (contrast && output === previous) throw new Error("Keep the previous capture directory intact");
const path = (file) => resolve(output, file);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const plan = JSON.parse(await readFile(resolve(import.meta.dirname, contrast ? "../cave-lighting-02/plan.json" : "plan.json")));
const choices = contrast
  ? [["current", "現行"], ["local", "照明"], ["ramp", "岩肌"], ["fog", "薄い霞"], ["finish", "発光あり"]]
  : [["current", "現行"], ["local", "局所光"], ["ramp", "階調"], ["fog", "霞あり"]];
const [finalMode, finalLabel] = choices.at(-1);
const baselineMode = contrast ? "previous" : "current";
const baselineLabel = contrast ? "前回・霞あり" : "現行";
const viewerFile = "cave-lighting.html";
const viewerQuery = `?clean=1${contrast ? "&lightingStudy=contrast" : ""}&lighting=`;
const viewerUrl = viewerFile + viewerQuery;
const source = await readFile(resolve(import.meta.dirname, "../target-17/cave-fault.agent.json"));
if (sha256(source) !== plan.baselineSpecSha256) throw new Error("The frozen target-17 input changed");
const spec = JSON.parse(source);
spec.appearance.vegetation = "cave-understory-v4";
await mkdir(output, { recursive: true });
if (contrast) for (const [view, expected] of Object.entries(plan.previous)) {
  const image = await readFile(resolve(previous, `${view}-fog.png`));
  if (sha256(image) !== expected) throw new Error(`The previous ${view} capture changed`);
  await writeFile(path(`${view}-previous.png`), image);
}
await writeFile(path("cave.agent.json"), JSON.stringify(spec) + "\n");
execFileSync(process.execPath, [resolve(import.meta.dirname, "../../scripts/build.mjs"), path("cave.agent.json"), path(viewerFile)], { cwd: root, stdio: "inherit" });

const viewports = [["landscape", 1280, 720, plan.baselineLandscapeSha256], ["portrait", 393, 852, plan.baselinePortraitSha256]];
const require = createRequire(import.meta.url);
const localPlaywright = resolve(root, ".local/tools/hd2d-playwright/node_modules/playwright-core");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? (existsSync(localPlaywright) ? localPlaywright : "playwright-core"));
const html = await readFile(path(viewerFile));
const report = { status: "running", ...(contrast ? { revision: "contrast", previous: plan.previous } : {}), htmlBytes: html.length, htmlSha256: sha256(html), errors: [], blockedNetwork: [], views: [] };
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=metal", "--disable-background-networking"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (/^(file|data|blob):/.test(url)) return route.continue();
    report.blockedNetwork.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /^WebGL: INVALID_/.test(message.text())) {
      report.errors.push(message.text());
      console.error(message.text().slice(0, 1000));
    }
  });
  const start = performance.now();
  await page.goto(pathToFileURL(path(viewerFile)).href + viewerQuery + "current&static=1", { waitUntil: "domcontentloaded", timeout: 240000 });
  const ready = async () => {
    await page.waitForFunction(() => window.__terrainPipelineReady && window.__terrainPipeline.appearance.ready && window.__terrainPipeline.renderReady, undefined, { timeout: 90000 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  await ready();
  report.readySeconds = (performance.now() - start) / 1000;
  console.log(`Cave loaded in ${report.readySeconds.toFixed(1)} s`);
  report.scene = await page.evaluate(() => {
    const { compile, stats, appearance } = window.__terrainPipeline;
    window.__sameLightingCompile = () => window.__terrainPipeline.compile === compile;
    const gl = document.querySelector("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return { stats, invariants: appearance.invariants, renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unreported" };
  });
  const canvas = page.locator("canvas");
  const panel = page.locator("#terrain-lighting");
  const select = async (mode, label) => {
    const control = panel.getByRole("button", { name: label, exact: true });
    await control.click();
    if (await control.getAttribute("aria-pressed") !== "true") throw new Error(`Lighting control failed: ${mode}`);
    await ready();
  };
  const screenshot = async (file) => {
    // Keep the historical reset control visible for exact baseline comparison.
    await panel.evaluate((node) => { node.style.visibility = "hidden"; });
    try {
      return sha256(await canvas.screenshot({ ...(file ? { path: path(file) } : {}), timeout: 45000 }));
    } finally {
      await panel.evaluate((node) => { node.style.visibility = ""; });
    }
  };
  for (const [view, width, height, expected] of viewports) {
    await page.setViewportSize({ width, height });
    const shots = [];
    for (const [mode, label] of choices) {
      await select(mode, label);
      const file = `${view}-${mode}.png`;
      const digest = await screenshot(file);
      const state = await page.evaluate(() => {
        const { lightingMode, cameraPose, vegetation, appearance } = window.__terrainPipeline;
        return { lightingMode, cameraPose, vegetation, resources: appearance.resources.live, sameCompile: window.__sameLightingCompile() };
      });
      shots.push({ file, sha256: digest, ...state });
      if (state.lightingMode !== mode) throw new Error(`Lighting state did not switch to ${mode}`);
    }
    if (contrast && view === "landscape") {
      await page.evaluate(() => window.__terrainPipeline.setVegetationMode("surface"));
      await ready();
      report.withoutPlantGeometry = {
        file: "landscape-finish-no-plant-meshes.png",
        sha256: await screenshot("landscape-finish-no-plant-meshes.png"),
        diagnostics: await page.evaluate(() => window.__terrainPipeline.vegetation),
      };
      await page.evaluate(() => window.__terrainPipeline.setVegetationMode("full"));
    }
    await select(...choices[0]);
    const restored = await screenshot();
    const checks = {
      distinctImages: new Set(shots.map(({ sha256 }) => sha256)).size === choices.length,
      matchesTarget21: shots[0].sha256 === expected,
      restoresCurrent: shots[0].sha256 === restored,
      sameCamera: new Set(shots.map(({ cameraPose }) => JSON.stringify(cameraPose))).size === 1,
      sameVegetation: new Set(shots.map(({ vegetation }) => JSON.stringify(vegetation))).size === 1,
      sameCompile: shots.every(({ sameCompile }) => sameCompile),
    };
    report.views.push({ view, viewport: [width, height], shots, checks });
    console.log(view, checks);
  }

  await select(...choices.at(-1));
  const initialCamera = await page.evaluate(() => window.__terrainPipeline.cameraPose);
  await page.mouse.move(196, 405);
  await page.mouse.down();
  await page.mouse.move(202, 408, { steps: 4 });
  await page.mouse.up();
  await ready();
  const movedCamera = await page.evaluate(() => window.__terrainPipeline.cameraPose);
  await screenshot(`portrait-${finalMode}-camera-move.png`);
  await page.getByRole("button", { name: "視点を戻す" }).click();
  await ready();
  const resetCamera = await page.evaluate(() => window.__terrainPipeline.cameraPose);
  report.cameraMove = { moved: movedCamera.alpha !== initialCamera.alpha, reset: JSON.stringify(resetCamera) === JSON.stringify(initialCamera) };

  await writeComparison();
  const comparisonPage = await context.newPage();
  await comparisonPage.goto(pathToFileURL(path("comparison.html")).href);
  await comparisonPage.getByRole("button", { name: "縦長" }).click();
  await comparisonPage.getByRole("button", { name: choices[1][1], exact: true }).click();
  await comparisonPage.waitForFunction(() => document.querySelector("#candidate").naturalWidth === 393);
  report.comparisonControls = await comparisonPage.evaluate(({ baselineMode, viewerUrl }) =>
    document.querySelector("#baseline").getAttribute("src") === `portrait-${baselineMode}.png` &&
    document.querySelector("#candidate").getAttribute("src") === "portrait-local.png" &&
    document.querySelector("#viewer").getAttribute("href") === viewerUrl + "local", { baselineMode, viewerUrl });
  if (contrast) report.landscapeLuma = await measureLuma(comparisonPage, plan.landscapeRegions);

  if (report.errors.length || report.blockedNetwork.length || !report.comparisonControls || !Object.values(report.cameraMove).every(Boolean) ||
      report.views.some(({ checks }) => !Object.values(checks).every(Boolean))) throw new Error("Lighting comparison validation failed");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.errors.push(error.message);
  throw error;
} finally {
  if (browser) await browser.close();
  await writeFile(path("capture.json"), JSON.stringify(report, null, 2) + "\n");
}

async function measureLuma(page, regions) {
  const measurements = {};
  for (const mode of [baselineMode, ...choices.slice(1).map(([mode]) => mode)]) {
    const dataUrl = "data:image/png;base64," + (await readFile(path(`landscape-${mode}.png`))).toString("base64");
    measurements[mode] = await page.evaluate(async ({ dataUrl, regions }) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      return Object.fromEntries(Object.entries(regions).map(([name, [left, top, right, bottom]]) => {
        const { data } = context.getImageData(left, top, right - left, bottom - top);
        const values = [];
        for (let i = 0; i < data.length; i += 4) {
          values.push(Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]));
        }
        values.sort((a, b) => a - b);
        const percentile = (fraction) => values[Math.floor((values.length - 1) * fraction)];
        return [name, { p10: percentile(.10), p50: percentile(.50), p90: percentile(.90), p95: percentile(.95) }];
      }));
    }, { dataUrl, regions });
  }
  return measurements;
}

async function writeComparison() {
  const comparison = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>洞窟21の照明比較</title><style>
body{margin:28px auto;padding:0 16px;max-width:1280px;background:#151410;color:#eee6d7;font:16px/1.5 system-ui,sans-serif}
h1{margin:0 0 14px;font-size:1.4rem}nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
button,a{font:inherit;color:inherit}button{min-height:44px;padding:5px 10px;border:1px solid #726a52;border-radius:4px;background:#26241d;cursor:pointer}button[aria-pressed=true]{background:#514a36;border-color:#e8b16e}a{padding:9px}
.views{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.views figure{margin:0}.views figcaption{margin-bottom:4px}img{display:block;max-width:100%;height:auto}
@media(max-width:640px){.views{grid-template-columns:1fr}}
</style><h1>洞窟21の照明比較</h1><nav aria-label="比較の切り替え">
${choices.map(([mode, label]) => `<button data-mode="${mode}" aria-pressed="${mode === finalMode}">${label}</button>`).join("")}
<button id="aspect" aria-pressed="false">縦長</button><a id="viewer" href="${viewerUrl.replaceAll("&", "&amp;")}${finalMode}">3D操作版</a></nav>
<div class="views"><figure><figcaption>${baselineLabel}</figcaption><img id="baseline" src="landscape-${baselineMode}.png" alt="比較基準の洞窟"></figure>
<figure><figcaption id="selected">${finalLabel}</figcaption><img id="candidate" src="landscape-${finalMode}.png" alt="照明を切り替えた洞窟"></figure></div>
<script>
let mode=${JSON.stringify(finalMode)}, portrait=false;
const buttons=[...document.querySelectorAll('[data-mode]')];
const aspect=document.querySelector('#aspect');
function update(){
  const view=portrait?'portrait':'landscape';
  document.querySelector('#baseline').src=view+'-'+${JSON.stringify(baselineMode)}+'.png';
  document.querySelector('#candidate').src=view+'-'+mode+'.png';
  document.querySelector('#selected').textContent=buttons.find(button=>button.dataset.mode===mode).textContent;
  document.querySelector('#viewer').href=${JSON.stringify(viewerUrl)}+mode;
  buttons.forEach(button=>button.setAttribute('aria-pressed',button.dataset.mode===mode));
  aspect.setAttribute('aria-pressed',portrait);
}
buttons.forEach(button=>button.onclick=()=>{mode=button.dataset.mode;update();});
aspect.onclick=()=>{portrait=!portrait;update();};
</script></html>`;
  await writeFile(path("comparison.html"), comparison + "\n");
}
