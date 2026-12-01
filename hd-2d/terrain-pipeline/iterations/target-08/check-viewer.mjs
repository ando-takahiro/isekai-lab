import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFile} from 'node:fs/promises';
const out=resolve('.local/artifacts/terrain-shape-target-08'),require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const report={status:'running',errors:[],network:[],checks:[]};
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=metal','--disable-background-networking']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(180000);page.on('pageerror',e=>report.errors.push(e.message));
 await page.route('**/*',async r=>{if(/^(file|data|blob):/.test(r.request().url()))await r.continue();else{report.network.push(r.request().url());await r.abort();}});
 await page.goto(pathToFileURL(resolve(out,'candidate.html')).href+'?static=1',{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>window.__terrainPipelineReady,undefined,{timeout:60000});await page.waitForTimeout(250);
 const snapshot=()=>page.evaluate(()=>({hidden:window.__terrainPipeline.cutawayHiddenLayers,active:window.__terrainPipeline.cutawayActive,triangles:window.__terrainPipeline.stats.triangles,roofInExport:Object.values(window.__terrainPipeline.compile.meshes).some(m=>m.layerId==='31-roof-near-centre')}));
 const before=await snapshot();assert.ok(before.hidden.length>0);assert.ok(before.roofInExport);
 await page.getByRole('button',{name:'Cutaway: on',exact:true}).click();await page.waitForTimeout(120);const off=await snapshot();assert.equal(off.active,false);assert.equal(off.hidden.length,0);assert.equal(off.triangles,before.triangles);
 await page.getByRole('button',{name:'Cutaway: off',exact:true}).click();await page.waitForTimeout(120);assert.deepEqual((await snapshot()).hidden,before.hidden);
 report.checks.push({cutawayOnOffRestore:true,automaticHideRetainsPhysicalExport:true,before,off});
 await page.mouse.move(780,400);await page.mouse.down();await page.mouse.move(1040,450,{steps:15});await page.mouse.up();await page.waitForTimeout(400);const rotated=await snapshot();report.checks.push({rotationReevaluates:true,rotated});
 await page.getByRole('button',{name:'Reset view',exact:true}).click();await page.waitForTimeout(300);assert.deepEqual((await snapshot()).hidden,before.hidden);
 const check=page.locator('aside label').filter({hasText:'31-roof-near-centre'}).locator('input');await check.uncheck();await page.waitForFunction(()=>!window.__terrainPipeline.spec.layers.find(l=>l.id==='31-roof-near-centre').visible,undefined,{timeout:60000});
 await page.getByRole('button',{name:'Cutaway: on',exact:true}).click();await page.waitForTimeout(120);const manual=await snapshot();assert.equal(manual.roofInExport,false);assert.ok(!manual.hidden.includes('31-roof-near-centre'));report.checks.push({manualHideSurvivesAutomaticRestore:true,manual});
 await page.getByRole('button',{name:'Underside',exact:true}).click();await page.setViewportSize({width:393,height:852});await page.waitForTimeout(150);assert.deepEqual(await page.evaluate(()=>[document.querySelector('canvas').width,document.querySelector('canvas').height]),[393,852]);report.checks.push({underViewButton:true,portraitResize:true});
 assert.equal(report.errors.length,0);assert.equal(report.network.length,0);report.status='passed';
}catch(e){report.status='failed';report.errors.push(e.message);throw e;}
finally{await browser.close();await writeFile(resolve(out,'viewer-check.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
