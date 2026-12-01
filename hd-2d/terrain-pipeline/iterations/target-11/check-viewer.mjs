import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {sampleCaveAir} from '../../src/cave-volume.ts';
const out=resolve('.local/artifacts/terrain-shape-target-11'),here=import.meta.dirname,require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),report={status:'running',errors:[],network:[],checks:[]};
const expected=JSON.parse(await readFile(resolve(here,'cave-interior.agent.json'))),cave=expected.layers.find(l=>l.type==='cave-volume');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=metal','--disable-background-networking']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}});page.setDefaultTimeout(120000);page.on('pageerror',e=>report.errors.push(e.message));
 await page.route('**/*',async r=>{if(/^(file|data|blob):/.test(r.request().url()))await r.continue();else{report.network.push(r.request().url());await r.abort();}});
 await page.goto(pathToFileURL(resolve(out,'terrain-interior.html')).href+'?static=1',{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>window.__terrainPipelineReady,undefined,{timeout:60000});await page.waitForTimeout(250);
 assert.deepEqual(await page.evaluate(()=>window.__terrainPipeline.spec),expected);
 const snapshot=()=>page.evaluate(()=>({section:window.__terrainPipeline.sectionActive,locked:window.__terrainPipeline.cameraLocked,cutaway:window.__terrainPipeline.cutawayActive,hidden:window.__terrainPipeline.cutawayHiddenMeshes,pose:window.__terrainPipeline.cameraPose}));
 const before=await snapshot();assert.equal(before.locked,true);assert.equal(before.section,false);assert.equal(before.cutaway,false);assert.equal(before.hidden.length,0);assert.equal(before.pose.projection,'perspective');
 for(let i=0;i<3;i++)assert.ok(Math.abs(before.pose.position[i]-expected.sceneView.perspective.position[i])<1e-5);
 assert.ok(sampleCaveAir(cave,...before.pose.position,expected.seed)<-2);
 assert.equal(await page.getByRole('button',{name:/Cutaway|Section/}).count(),0);assert.equal(await page.getByRole('button',{name:'Oblique',exact:true}).count(),0);
 await page.mouse.move(650,400);await page.mouse.down();await page.mouse.move(1000,500,{steps:12});await page.mouse.up();await page.mouse.wheel(0,400);await page.waitForTimeout(300);assert.deepEqual((await snapshot()).pose,before.pose);
 report.checks.push({inputExact:true,insideAir:true,noSectionOrDeletion:true,lockedPoseStable:true,before});
 await page.setViewportSize({width:393,height:852});await page.waitForTimeout(150);assert.deepEqual(await page.evaluate(()=>[document.querySelector('canvas').width,document.querySelector('canvas').height]),[393,852]);assert.deepEqual((await snapshot()).pose.position,before.pose.position);report.checks.push({portraitResize:true});
 assert.equal(report.errors.length,0);assert.equal(report.network.length,0);report.status='passed';
}catch(e){report.status='failed';report.errors.push(e.message);throw e;}
finally{await browser.close();await writeFile(resolve(here,'viewer-check.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
