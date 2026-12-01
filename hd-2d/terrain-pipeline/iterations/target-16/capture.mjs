import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const root = resolve(import.meta.dirname, "../../../..");
const artifact = resolve(root, process.argv[3] ?? ".local/artifacts/terrain-shape-target-16");
const localPlaywright = resolve(root, ".local/tools/hd2d-playwright/node_modules/playwright-core");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? (existsSync(localPlaywright) ? localPlaywright : "playwright-core"));
const exec = promisify(execFile);
const variant = process.argv[2] ?? "ellipsoids-ravine";
if (!/^(baseline|wedge|ellipsoids|fault)(?:-[a-z0-9]+)?$/.test(variant)) throw new Error(`Unknown variant: ${variant}`);
const folder = resolve(artifact, variant);
const variantInput = resolve(folder, "cave.agent.json");
const specPath = variant === "baseline" && !existsSync(variantInput)
  ? resolve(import.meta.dirname, "../target-15/cave-detail.agent.json")
  : variantInput;
await mkdir(folder, { recursive: true });
const html = resolve(folder, "terrain-fracture.html");
const builder = resolve(import.meta.dirname, "../../scripts/build.mjs");
await exec(process.execPath, [builder, specPath, html], { cwd: root });

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const source = await readFile(specPath);
const report = {
  status: "running", variant, inputSha256: sha256(source), htmlSha256: sha256(await readFile(html)),
  errors: [], blockedNetwork: [], views: [],
};
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=metal", "--disable-background-networking"],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (/^(file|data|blob):/.test(url)) return route.continue();
    report.blockedNetwork.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") report.errors.push(message.text()); });
  const start = performance.now();
  await page.goto(pathToFileURL(html).href + "?static=1", { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.waitForFunction(() => window.__terrainPipelineReady && window.__terrainPipeline.appearance.ready, undefined, { timeout: 240000 });
  const ready = async () => {
    await page.waitForFunction(() => window.__terrainPipeline.renderReady, undefined, { timeout: 60000 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  await ready();
  report.readySeconds = (performance.now() - start) / 1000;
  report.scene = await page.evaluate(() => {
    const d = window.__terrainPipeline;
    const gl = document.querySelector("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return {
      stats: d.stats, camera: d.cameraPose, appearanceErrors: d.appearance.errors,
      cutaway: d.cutawayActive, section: d.sectionActive, resources: d.appearance.resources.live,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unreported",
    };
  });
  await page.addStyleTag({ content: "aside { visibility: hidden !important; }" });
  for (const [name, width, height] of [["landscape", 1280, 720], ["portrait", 393, 852]]) {
    await page.setViewportSize({ width, height });
    for (const [mode, label] of [["material", "Material mode"], ["clay", "Clay mode"]]) {
      await page.evaluate((text) => [...document.querySelectorAll("button")].find((button) => button.textContent === text).click(), label);
      await ready();
      const file = `${name}-${mode}.png`;
      const pixels = await page.locator("canvas").screenshot({ path: resolve(folder, file), timeout: 45000 });
      report.views.push({ file, viewport: [width, height], sha256: sha256(pixels) });
    }
  }
  if (report.errors.length || report.blockedNetwork.length || report.scene.appearanceErrors.length ||
      report.scene.cutaway || report.scene.section) throw new Error("Unexpected browser, asset, or section diagnostics");
  report.status = "passed";
  console.log(JSON.stringify({ variant, status: report.status, readySeconds: report.readySeconds, views: report.views.length }));
} catch (error) {
  report.status = "failed";
  report.errors.push(error.message);
  throw error;
} finally {
  if (browser) await browser.close();
  await writeFile(resolve(folder, "capture.json"), JSON.stringify(report, null, 2) + "\n");
}
