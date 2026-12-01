import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root=resolve(import.meta.dirname,'..'),args=process.argv.slice(2);
const html=resolve(args[0]??resolve(root,'generated/viewer.html'));
const expected=JSON.parse(await readFile(resolve(args[1]??resolve(root,'examples/cave.agent.json')),'utf8'));
const output=resolve(args[2]??resolve(root,'evidence/offline.json'));
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-gl=angle',...(process.env.TERRAIN_CAPTURE_RENDERER==='metal'?['--use-angle=metal']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']),'--disable-background-networking']});
const report={mode:'file URL; no server',requestedRenderer:process.env.TERRAIN_CAPTURE_RENDERER==='metal'?'native Metal':'SwiftShader',status:'running',pageErrors:[],networkRequests:[],inputMatches:false};
try{
  const context=await browser.newContext({viewport:{width:1280,height:720}});
  await context.route('**/*',async route=>{const url=route.request().url();if(/^(file|data|blob):/.test(url))await route.continue();else{report.networkRequests.push(url);await route.abort();}});
  const page=await context.newPage();page.on('pageerror',e=>report.pageErrors.push(e.message));
  await page.goto(pathToFileURL(html).href,{timeout:60000});await page.waitForFunction(()=>window.__terrainPipelineReady===true,undefined,{timeout:60000});
  const actual=await page.evaluate(()=>({spec:window.__terrainPipeline.spec,stats:window.__terrainPipeline.stats,renderedMeshes:window.__terrainPipeline.renderedMeshes,renderer:(()=>{const gl=document.querySelector('canvas').getContext('webgl2'),ext=gl?.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown';})()}));
  assert.deepEqual(actual.spec,expected);report.inputMatches=true;report.stats=actual.stats;report.renderedMeshes=actual.renderedMeshes;report.renderer=actual.renderer;
  assert.equal(report.networkRequests.length,0);assert.equal(report.pageErrors.length,0);report.status='passed';
}catch(error){report.status='failed';report.reason=error.message.split(pathToFileURL(html).href).join('<viewer>').split(html).join('<viewer>');throw error;}
finally{await browser.close();await writeFile(output,JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
