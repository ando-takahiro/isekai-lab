import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const out=resolve('.local/artifacts/terrain-shape-target-10'),here=import.meta.dirname,require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),report={status:'running',errors:[],network:[],checks:[]};
const expected=JSON.parse(await readFile(resolve(here,'cave-section.agent.json'))),hash=b=>createHash('sha256').update(b).digest('hex');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=metal','--disable-background-networking']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(120000);page.on('pageerror',e=>report.errors.push(e.message));
 await page.route('**/*',async r=>{if(/^(file|data|blob):/.test(r.request().url()))await r.continue();else{report.network.push(r.request().url());await r.abort();}});
 await page.goto(pathToFileURL(resolve(out,'section-final.html')).href+'?static=1',{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>window.__terrainPipelineReady,undefined,{timeout:60000});await page.waitForTimeout(250);
 assert.deepEqual(await page.evaluate(()=>window.__terrainPipeline.spec),expected);
 const snapshot=()=>page.evaluate(()=>({section:window.__terrainPipeline.sectionActive,plane:window.__terrainPipeline.sectionPlane,locked:window.__terrainPipeline.cameraLocked,hidden:window.__terrainPipeline.cutawayHiddenMeshes,triangles:window.__terrainPipeline.stats.triangles,meshes:Object.keys(window.__terrainPipeline.compile.meshes).length,pose:window.__terrainPipeline.cameraPose}));
 const before=await snapshot();assert.equal(before.locked,true);assert.equal(before.section,true);assert.equal(before.hidden.length,0);assert.equal(await page.getByRole('button',{name:/Cutaway/}).count(),0);assert.equal(await page.getByRole('button',{name:'Oblique',exact:true}).count(),0);
 await page.locator('aside').evaluate(a=>a.style.visibility='hidden');const imageBefore=hash(await page.locator('#terrain-view').screenshot());
 await page.mouse.move(650,400);await page.mouse.down();await page.mouse.move(1000,500,{steps:12});await page.mouse.up();await page.mouse.wheel(0,400);await page.waitForTimeout(400);const imageAfter=hash(await page.locator('#terrain-view').screenshot());assert.ok(Number.isFinite(before.pose?.alpha));assert.deepEqual((await snapshot()).pose,before.pose,'drag and wheel cannot change live camera pose');report.checks.push({pngBytesIdentical:imageAfter===imageBefore,liveCameraPoseIdentical:true});await page.locator('aside').evaluate(a=>a.style.visibility='');
 report.checks.push({standaloneInputExact:true,fixedCameraPoseIgnoresDragAndWheel:true,noChunkDeletion:true,before});
 await page.getByRole('button',{name:'Section: on',exact:true}).click();const off=await snapshot();assert.equal(off.section,false);assert.equal(off.triangles,before.triangles);assert.equal(off.meshes,before.meshes);assert.equal(off.hidden.length,0);
 await page.getByRole('button',{name:'Section: off',exact:true}).click();assert.deepEqual(await snapshot(),before);report.checks.push({sectionToggleKeepsPhysicalGeometry:true});
 const check=page.locator('aside label').filter({hasText:'cave-rock'}).locator('input');await check.uncheck();await page.getByRole('button',{name:'Section: on',exact:true}).click();assert.ok(!(await page.evaluate(()=>Object.values(window.__terrainPipeline.compile.meshes).some(m=>m.layerId==='cave-rock'))));await check.check();await page.getByRole('button',{name:'Section: off',exact:true}).click();assert.equal((await snapshot()).triangles,before.triangles);report.checks.push({manualLayerHideAuthoritative:true});
 await page.setViewportSize({width:393,height:852});await page.waitForTimeout(150);assert.deepEqual(await page.evaluate(()=>[document.querySelector('canvas').width,document.querySelector('canvas').height]),[393,852]);assert.equal((await snapshot()).locked,true);report.checks.push({portraitResize:true});
 assert.equal(report.errors.length,0);assert.equal(report.network.length,0);report.status='passed';
}catch(e){report.status='failed';report.errors.push(e.message);throw e;}
finally{await browser.close();await writeFile(resolve(here,'viewer-check.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
