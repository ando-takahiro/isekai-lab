import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const modes = ["current", "local", "ramp", "fog", "finish"];
const viewports = [["landscape", 1280, 720], ["portrait", 393, 852]];
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

export async function captureReplay(root, output) {
  const require = createRequire(import.meta.url);
  const installed = resolve(root, ".local/tools/hd2d-playwright/node_modules/playwright-core");
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? (existsSync(installed) ? installed : "playwright-core"));
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=metal", "--disable-background-networking"] });
  const errors = [], blockedNetwork = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (/^(file|blob|data):/.test(url)) return route.continue();
      blockedNetwork.push(url);
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" || /^WebGL: INVALID_/.test(message.text())) errors.push(message.text());
    });
    const ready = async () => {
      await page.waitForFunction(() => window.__terrainPipelineReady && window.__terrainPipeline.appearance.ready && window.__terrainPipeline.renderReady, undefined, { timeout: 120000 });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    };
    const open = async (file, query) => {
      await page.goto(pathToFileURL(resolve(output, file)).href + `?static=1&clean=1${query}`, { waitUntil: "domcontentloaded", timeout: 300000 });
      await ready();
    };
    const shot = async (file) => ({ file, sha256: sha256(await page.locator("canvas").screenshot({ path: resolve(output, file), timeout: 45000 })) });
    const start = performance.now();
    await open("cave/cave-lighting.html", "&lightingStudy=contrast&lighting=current");
    const cave = await page.evaluate(async () => {
      const current = window.__terrainPipeline;
      const encoded = new TextEncoder().encode(JSON.stringify(current.compile));
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoded));
      const gl = document.querySelector("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return { compiledSha256: Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(""), stats: current.stats,
        renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unreported" };
    });
    console.log(`Chrome compiled existing cave in ${((performance.now() - start) / 1000).toFixed(1)} s`);
    cave.shots = [];
    for (const [view, width, height] of viewports) {
      await page.setViewportSize({ width, height });
      for (const mode of modes) {
        const nav = page.locator("#terrain-lighting");
        const button = nav.locator(`[data-lighting="${mode}"]`);
        await button.click();
        await ready();
        if (await button.getAttribute("aria-pressed") !== "true") throw new Error(`Lighting mode failed: ${mode}`);
        await nav.evaluate((element) => { element.style.visibility = "hidden"; });
        cave.shots.push(await shot(`cave/${view}-${mode}.png`));
        await nav.evaluate((element) => { element.style.visibility = ""; });
      }
    }
    const bank = [];
    for (const [view, width, height] of viewports) {
      await page.setViewportSize({ width, height });
      for (const variant of ["original", "edited"]) {
        await open(`bank/${variant}.html`, "");
        const camera = await page.evaluate(() => window.__terrainPipeline.cameraPose);
        bank.push({ ...(await shot(`bank/${view}-${variant}.png`)), camera });
        await open(`bank/${variant}.html`, "&diagnostic=clay");
        bank.push({ ...(await shot(`bank/${view}-${variant}-clay.png`)), camera: await page.evaluate(() => window.__terrainPipeline.cameraPose) });
      }
    }
    return { chromeVersion: browser.version(), errors, blockedNetwork, cave, bank };
  } finally {
    await browser.close();
  }
}
