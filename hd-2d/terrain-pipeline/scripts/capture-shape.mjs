import { createRequire } from 'node:module';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const args=process.argv.slice(2);if(args.length!==2)throw Error('usage: capture-shape.mjs viewer.html output-directory');
const html=resolve(args[0]),output=resolve(args[1]);await mkdir(output,{recursive:true});
const captureTimeout=Number(process.env.TERRAIN_CAPTURE_TIMEOUT_MS??60000);if(!Number.isFinite(captureTimeout)||captureTimeout<1000||captureTimeout>600000)throw Error('TERRAIN_CAPTURE_TIMEOUT_MS must be 1000..600000');
const reusePage=process.env.TERRAIN_CAPTURE_REUSE_PAGE==='1';let visited=false;
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const manifest={basis:'geometry-only; frozen texture source; existing unlit/height/wire modes',htmlSha256:createHash('sha256').update(await readFile(html)).digest('hex'),requestedCutaway:process.env.TERRAIN_CAPTURE_CUTAWAY==='off'?'off':'on',requestedView:process.env.TERRAIN_CAPTURE_VIEW==='under'?'under':'oblique',requestedRenderer:process.env.TERRAIN_CAPTURE_RENDERER==='metal'?'native Metal':'SwiftShader',timeoutMs:captureTimeout,reusePage,status:'running',captures:[],errors:[],networkRequests:[]};
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle',...(process.env.TERRAIN_CAPTURE_RENDERER==='metal'?['--use-angle=metal']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']),'--disable-background-networking']});
try{
 const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
 await context.route('**/*',async route=>{const url=route.request().url();if(/^(file|data|blob):/.test(url))await route.continue();else{manifest.networkRequests.push(url);await route.abort();}});
 const page=await context.newPage();page.on('pageerror',e=>manifest.errors.push(e.message));
 for(const[name,width,height]of(process.env.TERRAIN_CAPTURE_FAST?[['landscape',1280,720]]:[['landscape',1280,720],['portrait',393,852]])){
  await page.setViewportSize({width,height});if(!reusePage||!visited){await page.goto(pathToFileURL(html).href+'?static=1'+(process.env.TERRAIN_CAPTURE_VIEW==='under'?'&view=under':'')+(process.env.TERRAIN_CAPTURE_CUTAWAY==='off'?'&cutaway=off':''),{waitUntil:'domcontentloaded',timeout:captureTimeout});await page.waitForFunction(()=>window.__terrainPipelineReady===true,undefined,{timeout:captureTimeout});visited=true;}else if(!process.env.TERRAIN_CAPTURE_FAST){await page.getByRole('button',{name:'Wireframe',exact:true}).click();}await page.waitForTimeout(250);
  const metadata=await page.evaluate(()=>({stats:window.__terrainPipeline.stats,cutawayHiddenLayers:window.__terrainPipeline.cutawayHiddenLayers,cutawayHiddenMeshes:window.__terrainPipeline.cutawayHiddenMeshes,cutawayActive:window.__terrainPipeline.cutawayActive,sectionActive:window.__terrainPipeline.sectionActive,sectionPlane:window.__terrainPipeline.sectionPlane,sectionCapTriangles:window.__terrainPipeline.sectionCapTriangles,cameraLocked:window.__terrainPipeline.cameraLocked,cameraPose:window.__terrainPipeline.cameraPose,renderedMeshes:window.__terrainPipeline.renderedMeshes,bounds:window.__terrainPipeline.compile.bounds,canvas:[document.querySelector('canvas').width,document.querySelector('canvas').height],renderer:(()=>{const gl=document.querySelector('canvas').getContext('webgl2');const ext=gl?.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown';})()}));
  for(const mode of(process.env.TERRAIN_CAPTURE_FAST?['height','normal']:['material','height','normal','wire'])){
   await page.evaluate(mode=>{const buttons=Array.from(document.querySelectorAll('button'));const target=buttons.find(b=>(mode==='height'?/Height/:mode==='wire'?/Wireframe/:mode==='normal'?/Geometry normals/:/Material/).test(b.textContent));target.click();const aside=document.querySelector('aside');if(aside)aside.style.visibility='hidden';},mode);
   await page.waitForTimeout(120);const file=`${name}-${mode}.png`;await page.locator('#terrain-view').screenshot({path:resolve(output,file)});manifest.captures.push({name,mode,viewport:[width,height],file,...metadata});
   await page.evaluate(()=>{const aside=document.querySelector('aside');if(aside)aside.style.visibility='';});
  }
 }
 if(manifest.errors.length||manifest.networkRequests.length)throw Error('Render errors or unexpected network requests');manifest.status='passed';
}catch(e){manifest.status='failed';manifest.errors.push(e.message.split(pathToFileURL(html).href).join('<viewer>').split(html).join('<viewer>'));throw e;}
finally{await browser.close();await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');}
console.log(JSON.stringify({status:manifest.status,captures:manifest.captures.length,stats:manifest.captures[0]?.stats}));
