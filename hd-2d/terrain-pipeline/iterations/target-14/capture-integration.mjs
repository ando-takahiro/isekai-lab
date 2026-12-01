import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [htmlArg,outArg]=process.argv.slice(2);if(!htmlArg||!outArg)throw Error('usage capture-integration.mjs html out');
const html=resolve(htmlArg),out=resolve(outArg);await mkdir(out,{recursive:true});
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const report={basis:'Same target13 physical geometry + fixed handoff light. Native Chrome ANGLE Metal; no atmosphere/post.',htmlSha256:createHash('sha256').update(await readFile(html)).digest('hex'),errors:[],network:[],captures:[],switches:[],status:'running'};
const physical13=JSON.parse(await readFile(resolve(import.meta.dirname,'expected-geometry.json'),'utf8'));
report.expectedGeometrySha256=physical13.geometrySha256;
report.expectedObjectsSha256=physical13.objectsSha256;
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=metal','--disable-background-networking']});
try{
 const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
 await context.route('**/*',async r=>{if(/^(file|data|blob):/.test(r.request().url()))await r.continue();else{report.network.push(r.request().url());await r.abort();}});
 const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,500));});
 await page.goto(pathToFileURL(html).href+'?static=1&look=baseline',{waitUntil:'domcontentloaded',timeout:300000});
 await page.waitForFunction(()=>window.__terrainPipelineReady===true,undefined,{timeout:300000});
 await page.waitForFunction(()=>window.__terrainPipeline.appearance?.ready===true||window.__terrainPipeline.appearance?.errors?.length>0,undefined,{timeout:120000});
 await page.evaluate(()=>{const style=document.createElement('style');style.textContent='aside{visibility:hidden!important}';document.head.append(style);});
 async function readyFrame(){
  await page.waitForFunction(()=>window.__terrainPipeline.renderReady===true,undefined,{timeout:120000});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 }
 await readyFrame();
 async function snapshot(){return page.evaluate(async()=>{
  const d=window.__terrainPipeline,c=d.compile;
  const encode=new TextEncoder(),hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(JSON.stringify(v))))).map(n=>n.toString(16).padStart(2,'0')).join('');
  const meshInputs=Object.values(c.meshes).map(m=>({id:m.id,positions:m.positions,normals:m.normals,uvs:m.uvs,colors:m.colors,indices:m.indices}));
  const spec=JSON.parse(JSON.stringify(d.spec));delete spec.appearance;delete spec.name;
  const gl=document.querySelector('canvas').getContext('webgl2'),ext=gl?.getExtension('WEBGL_debug_renderer_info');
  return {geometrySha256:await hash(meshInputs),objectsSha256:await hash(c.objects),physicalSpecSha256:await hash(spec),stats:d.stats,appearance:d.appearance,cameraPose:d.cameraPose,cutaway:d.cutawayActive,section:d.sectionActive,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'};
 });}
 async function look(mode){await page.evaluate(mode=>window.__terrainPipeline.setLook(mode),mode);await page.waitForFunction(()=>window.__terrainPipeline.appearance.ready===true||window.__terrainPipeline.appearance.errors?.length>0,undefined,{timeout:60000});await readyFrame();}
 report.initial=await snapshot();
 if(report.initial.appearance.errors?.length)throw Error('texture failed '+report.initial.appearance.errors.join(','));
 if(report.initial.geometrySha256!==report.expectedGeometrySha256||report.initial.objectsSha256!==report.expectedObjectsSha256)throw Error('geometry or object descriptors differ from frozen13');
 for(const [name,width,height] of [['landscape',1280,720],['portrait',393,852]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(120);
  for(const mode of ['baseline','surface','crafted']){
   await look(mode);const state=await snapshot(),file=`${name}-${mode}.png`;await page.locator('canvas').screenshot({path:resolve(out,file)});report.captures.push({file,viewport:[width,height],look:mode,...state});
   if(name==='landscape'){
    await page.screenshot({path:resolve(out,`bridge-${mode}.png`),clip:{x:740,y:325,width:500,height:260}});
    await page.screenshot({path:resolve(out,`altar-${mode}.png`),clip:{x:180,y:210,width:480,height:340}});
   }
   if(state.geometrySha256!==report.initial.geometrySha256||state.objectsSha256!==report.initial.objectsSha256||state.physicalSpecSha256!==report.initial.physicalSpecSha256)throw Error('physical input mutation');
   const inv=state.appearance.invariants;
   if(!inv.compileArraysUnchanged||!inv.sourceTransformsUnchanged||!inv.supportDescriptorUnchanged||Math.max(inv.fixedEndRingMaxDelta,inv.stairTopHeightMaxDelta??0,inv.pillarBoundsMaxDelta??0)>1e-5)throw Error('appearance support/geometry invariant failed');
  }
 }
 // Warm every binding before measuring repeated switches at the same state.
 await page.setViewportSize({width:1280,height:720});await look('crafted');report.warmed=await snapshot();
 for(let i=0;i<6;i++){for(const mode of ['baseline','surface','crafted'])await look(mode);report.switches.push(await snapshot());}
 const resourceKey=x=>JSON.stringify(x.appearance.resources.live);
 if(report.switches.some(x=>resourceKey(x)!==resourceKey(report.warmed)))throw Error('live resources grew during look switching');
 // Diagnostic modes must restore base binding and then recover adopted appearance.
 for(const label of ['Height mode','Geometry normals','Material mode']){
  await page.evaluate(label=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent===label);if(!b)throw Error('missing mode '+label);b.click();},label);await readyFrame();report[label]=await snapshot();
 }
 // Native free-camera motion and authored reset.
 await page.mouse.move(700,400);await page.mouse.down();await page.mouse.move(790,430,{steps:6});await page.mouse.up();await page.waitForTimeout(400);report.freePose=(await snapshot()).cameraPose;
 await page.getByRole('button',{name:'視点を戻す',exact:true}).click();await page.waitForTimeout(180);report.resetPose=(await snapshot()).cameraPose;
 const a=report.initial.cameraPose,b=report.resetPose;
 if(Math.max(...a.position.map((v,i)=>Math.abs(v-b.position[i])),...a.target.map((v,i)=>Math.abs(v-b.target[i])))>1e-6)throw Error('reset drift');
 // Exercise the actual entry teardown/rebuild on a cheap semantic fixture.
 const fixture={version:1,name:'GPU lifecycle fixture',width:8,depth:8,tileSize:1,seed:7,appearance:{preset:'cave-materials-v1',scope:'cave'},layers:[
  {id:'ground',type:'terrain',baseHeight:-1,heights:Array(81).fill(0),tiles:Array(64).fill(3)},
  {id:'props',type:'objects',objects:[
   {id:'river-crossing',kind:'bridge',x:4,z:4,y:.68,width:4.8,depth:1.2,height:.8,rotation:.4},
   {id:'landing-stairs',kind:'stairs',x:2,z:5,y:0,width:1.8,depth:2.2,height:1.4},
   {id:'left-ruin-pier',kind:'pillar',x:1,z:6,y:0,width:.7,depth:.7,height:1.9}]}]};
 report.entryRebuilds=[];
 for(let i=0;i<4;i++){
  await page.evaluate(spec=>window.__terrainPipelineLoad(spec),fixture);await look('crafted');
  const state=await snapshot();report.entryRebuilds.push({appearance:state.appearance,stats:state.stats});
  if(state.appearance.errors.length)throw Error('rebuild texture failure');
 }
 if(report.entryRebuilds.some(x=>JSON.stringify(x.appearance.resources.live)!==JSON.stringify(report.entryRebuilds[0].appearance.resources.live)))throw Error('entry rebuild resource growth');
 if(report.errors.length||report.network.length)throw Error('browser errors or network');
 report.status='passed';const d=report.captures.at(-1).appearance;console.log(JSON.stringify({status:report.status,captures:report.captures.length,geometry:report.initial.geometrySha256,look:d.look,resources:d.resources,invariants:d.invariants,coverage:{natural:d.coverage.naturalMeshIds?.length,floor:d.coverage.floorMeshIds?.length,masonry:d.coverage.masonryMeshIds?.length,craft:d.coverage.craftedMeshCount},entryRebuilds:report.entryRebuilds.length}));
}catch(e){report.status='failed';report.errors.push(e.message);throw e;}finally{await browser.close();await writeFile(resolve(out,'manifest.json'),JSON.stringify(report,null,2)+'\n');}
