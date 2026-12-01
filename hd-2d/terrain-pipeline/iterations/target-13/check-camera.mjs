import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {sampleCaveAir} from '../../src/cave-volume.ts';
const here=import.meta.dirname,out=resolve('.local/artifacts/terrain-shape-target-13'),require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core'),expected=JSON.parse(await readFile(resolve(here,'cave-free-shapes.agent.json'))),report={status:'running',errors:[],network:[],checks:[]};
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=metal','--disable-background-networking']});
const closePose=(a,b)=>{for(const k of ['position','target'])for(let i=0;i<3;i++)assert.ok(Math.abs(a[k][i]-b[k][i])<1e-5,`${k}[${i}]: ${a[k][i]} vs ${b[k][i]}`);for(const k of ['alpha','beta','radius','fov','near','far'])assert.ok(Math.abs(a[k]-b[k])<1e-7,k);assert.equal(a.projection,b.projection);};
try{
 const page=await browser.newPage({viewport:{width:1280,height:720}});page.on('pageerror',e=>report.errors.push(e.message));
 await page.route('**/*',async r=>{if(/^(file|data|blob):/.test(r.request().url()))await r.continue();else{report.network.push(r.request().url());await r.abort();}});
 await page.goto(pathToFileURL(resolve(out,'terrain-free-shapes.html')).href+'?clean=1&static=1&routes=1',{waitUntil:'domcontentloaded',timeout:300000});await page.waitForFunction(()=>window.__terrainPipelineReady,undefined,{timeout:300000});await page.waitForTimeout(200);
 assert.deepEqual(await page.evaluate(()=>window.__terrainPipeline.spec),expected);
 const snap=()=>page.evaluate(()=>({pose:window.__terrainPipeline.cameraPose,locked:window.__terrainPipeline.cameraLocked,hidden:window.__terrainPipeline.cutawayHiddenMeshes,cutaway:window.__terrainPipeline.cutawayActive,section:window.__terrainPipeline.sectionActive})).then(s=>{report.lastSnapshot=s;return s;}),before=await snap();report.initial=before;
 assert.equal(await page.evaluate(()=>window.__terrainPipeline.walkwaysVisible),true);assert.equal(before.locked,false);assert.equal(before.hidden.length,0);assert.equal(before.cutaway,false);assert.equal(before.section,false);assert.equal(before.pose.projection,'perspective');assert.equal(await page.locator('aside').count(),0);
 assert.ok(sampleCaveAir(expected.layers.find(l=>l.type==='cave-volume'),...before.pose.position,expected.seed)<-2);
 const button=page.getByRole('button',{name:'視点を戻す',exact:true}),box=await button.boundingBox();assert.ok(box&&box.height>=44&&box.x+box.width<=1280&&box.y+box.height<=720);
 await page.mouse.move(650,400);await page.mouse.down();await page.mouse.move(790,425,{steps:10});await page.mouse.up();await page.waitForTimeout(120);const orbited=await snap();assert.ok(Math.abs(orbited.pose.alpha-before.pose.alpha)>.01);
 await button.click();await page.waitForTimeout(180);closePose((await snap()).pose,before.pose);
 await page.mouse.move(650,400);await page.mouse.down({button:'right'});await page.mouse.move(700,420,{steps:7});await page.mouse.up({button:'right'});await page.waitForTimeout(100);const panned=await snap();assert.ok(panned.pose.target.some((n,i)=>Math.abs(n-before.pose.target[i])>.001));
 await page.mouse.wheel(0,-280);await page.waitForTimeout(80);assert.ok(Math.abs((await snap()).pose.radius-before.pose.radius)>.001);await button.click();await page.waitForTimeout(250);const reset=await snap();closePose(reset.pose,before.pose);assert.ok(Object.values(reset.pose.inertia).every(v=>v===0));
 await page.mouse.move(600,350);await page.mouse.down();await page.mouse.move(640,360,{steps:5});await page.mouse.up();await page.waitForFunction(()=>{const p=window.__terrainPipeline.cameraPose,v=[p.alpha,p.beta,p.radius,...p.target],previous=window.__cameraSettle,stable=previous&&v.every((n,i)=>Math.abs(n-previous.v[i])<1e-10)?previous.stable+1:0;window.__cameraSettle={v,stable};return stable>=5;},undefined,{timeout:12000,polling:100});const moved=await snap();
 await page.setViewportSize({width:393,height:852});await page.waitForTimeout(200);closePose((await snap()).pose,moved.pose);const portraitBox=await button.boundingBox();assert.ok(portraitBox&&portraitBox.x>=0&&portraitBox.x+portraitBox.width<=393&&portraitBox.y+portraitBox.height<=852);await button.click();await page.waitForTimeout(200);closePose((await snap()).pose,before.pose);
 await page.screenshot({path:resolve(out,'developer-portrait.png')});await page.setViewportSize({width:1280,height:720});await page.waitForTimeout(150);await page.screenshot({path:resolve(out,'developer-landscape.png')});
 assert.equal(report.errors.length,0);assert.equal(report.network.length,0);report.status='passed';report.checks.push({exactInput:true,initialInterior:true,noCutawayOrSection:true,orbitPanZoom:true,resetFullPoseAndInertia:true,perspectiveResizePreservesMovedPose:true,cornerButtonCleanAndPortrait:true,routeOverlayInCleanView:true,before,orbited,panned,reset});
}catch(error){report.status='failed';report.errors.push(error.message);throw error;}
finally{await browser.close();await writeFile(resolve(here,'camera-check.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({status:report.status,errors:report.errors,checks:report.checks.length}));
