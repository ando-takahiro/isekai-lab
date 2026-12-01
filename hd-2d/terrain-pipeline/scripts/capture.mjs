import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const require=createRequire(import.meta.url);const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=resolve(import.meta.dirname,'..'),output=resolve(root,'evidence');await mkdir(output,{recursive:true});
const url=process.env.TERRAIN_URL||'http://127.0.0.1:4310/terrain-pipeline.html';
const manifest={htmlSha256:createHash('sha256').update(await readFile(resolve(root,'../dist/terrain-pipeline.html'))).digest('hex'),renderer:'headless Chrome / SwiftShader',captures:[],errors:[],externalRequests:[],checks:{}};
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--no-first-run']});
try{const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1,acceptDownloads:true});await context.route('**/*',async route=>{const u=route.request().url();if(u.startsWith(new URL(url).origin)||u.startsWith('data:')||u.startsWith('blob:'))await route.continue();else{manifest.externalRequests.push(u);await route.abort();}});const page=await context.newPage();page.on('pageerror',e=>manifest.errors.push(e.message));
for(const [name,width,height]of[['landscape',1280,720],['portrait',393,852]]){await page.setViewportSize({width,height});await page.goto(`${url}?clean=1&static=1`);await page.waitForFunction(()=>window.__terrainPipelineReady,{timeout:60000});await page.waitForTimeout(600);await page.locator('#terrain-view').screenshot({path:resolve(output,`${name}.png`)});manifest.captures.push({name,viewport:[width,height],stats:await page.evaluate(()=>window.__terrainPipeline.stats),png:`${name}.png`});}
await page.setViewportSize({width:1280,height:720});await page.goto(`${url}?static=1`);await page.waitForFunction(()=>window.__terrainPipelineReady);await page.screenshot({path:resolve(output,'viewer.png')});
const textureData=await page.evaluate(()=>window.__terrainPipeline.textures||{});await mkdir(resolve(root,'generated/textures'),{recursive:true});for(const[name,data]of Object.entries(textureData)){if(typeof data==='string'&&data.startsWith('data:image/png;base64,'))await writeFile(resolve(root,'generated/textures',`${name}.png`),Buffer.from(data.split(',')[1],'base64'));}manifest.checks.textureFiles=Object.keys(textureData);
const heightButton=page.getByRole('button',{name:/Height|高さ/});await heightButton.click();await page.waitForTimeout(200);await page.screenshot({path:resolve(output,'height-view.png')});
await page.getByRole('button',{name:/Material|材質/}).click();await page.getByRole('button',{name:/Wire|ワイヤ/}).click();await page.waitForTimeout(200);await page.screenshot({path:resolve(output,'wireframe.png')});await page.getByRole('button',{name:/Wire|ワイヤ/}).click();
const beforeLayers=await page.evaluate(()=>window.__terrainPipeline.stats.terrainCells);const firstToggle=page.locator('input[type=checkbox]').first();await firstToggle.uncheck();manifest.checks.layerVisibilityPersists=await page.evaluate(()=>window.__terrainPipeline.spec.layers[0].visible===false);await firstToggle.check();manifest.checks.layerReenableRestoresCells=await page.evaluate(n=>window.__terrainPipeline.stats.terrainCells===n,beforeLayers);

manifest.checks.invalidInputPreservesScene=await page.evaluate(async()=>{const before=JSON.stringify(window.__terrainPipeline.compile);try{await window.__terrainPipelineLoad({...window.__terrainPipeline.spec,width:0});return false;}catch{return JSON.stringify(window.__terrainPipeline.compile)===before;}});
manifest.checks.seededTextures=await page.evaluate(async()=>{
  const spec=JSON.parse(JSON.stringify(window.__terrainPipeline.spec)), before=JSON.stringify(window.__terrainPipeline.textures);
  await window.__terrainPipelineLoad({...spec,seed:spec.seed+1});
  const changed=before!==JSON.stringify(window.__terrainPipeline.textures);
  await window.__terrainPipelineLoad(spec);
  return {sameSeedMatches:before===JSON.stringify(window.__terrainPipeline.textures),differentSeedChanges:changed};
});
const stacked=JSON.parse(await readFile(resolve(root,'examples/stacked.agent.json'),'utf8'));await page.evaluate(spec=>window.__terrainPipelineLoad(spec),stacked);await page.waitForTimeout(300);await page.screenshot({path:resolve(output,'stacked.png')});manifest.checks.stackedLayers=await page.evaluate(()=>Object.keys(window.__terrainPipeline.compile.meshes));
await page.goto(`${url}?static=1`);await page.waitForFunction(()=>window.__terrainPipelineReady);
const buttons=await page.locator('button').allTextContents();manifest.checks.buttons=buttons;
const exportButton=page.getByRole('button',{name:/OBJ/});const [download]=await Promise.all([page.waitForEvent('download'),exportButton.click()]);await download.saveAs(resolve(output,'viewer-export.obj'));const obj=await readFile(resolve(output,'viewer-export.obj'),'utf8');manifest.checks.objHasRealNewlines=obj.split('\n').length>10;manifest.checks.objHasFaces=/^f /m.test(obj);
await context.close();}finally{await browser.close();await writeFile(resolve(output,'capture.json'),JSON.stringify(manifest,null,2)+'\n');}
if(manifest.errors.length||manifest.externalRequests.length||!manifest.checks.invalidInputPreservesScene||!manifest.checks.objHasRealNewlines||!manifest.checks.layerVisibilityPersists||!manifest.checks.layerReenableRestoresCells||!manifest.checks.seededTextures?.sameSeedMatches||!manifest.checks.seededTextures?.differentSeedChanges)throw Error(JSON.stringify(manifest));
console.log(JSON.stringify(manifest,null,2));
