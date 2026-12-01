import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [raw,round='round-008']=process.argv.slice(2);
assert.ok(raw,'usage: node import-storm-study.mjs RAW.json [round-008]');assert.match(round,/^round-\d{3}$/);
const dir=resolve(import.meta.dirname,'../results',round,'storm-study'),input=await readFile(raw),study=JSON.parse(input);
assert.equal(study.schema,'vfx-lab-fire-storm-study/v1');assert.equal(study.captures.length,20);
const times=/^vfx-lab-r(?:10|11)-/.test(study.renderSourceVersion??'')?[.68,.8,.94,1.55,2.25]:[.72,.9,1.15,1.55,2.25];
assert.deepEqual(study.conditions.times,times,'capture times must match the renderer version');
assert.equal(study.conditions.fireBlend,'additive');assert.equal(study.conditions.fireShellLayers,2);
assert.equal(study.conditions.seed,31415);assert.equal(study.conditions.count,1);
assert.equal(study.conditions.browser.innerWidth,1262);assert.equal(study.conditions.browser.innerHeight,645);
assert.equal(study.conditions.browser.devicePixelRatio,2);assert.ok(!/Mobile/.test(study.conditions.browser.userAgent));
assert.equal(study.conditions.canvas.width,1416);assert.equal(study.conditions.canvas.height,884);
await mkdir(dir,{recursive:true});const seen=new Set();
for(const [i,c]of study.captures.entries()){
 assert.equal(typeof c.storm,'boolean');assert.ok(['game','side'].includes(c.view));assert.ok(times.includes(c.time));
 const key=[c.storm,c.view,c.time].join(':');assert.ok(!seen.has(key),key);seen.add(key);
 assert.ok(c.motion&&Array.isArray(c.parts)&&c.parts.length,'record actual motion and material settings');
 assert.ok(c.parts.some(p=>/smoke/.test(p.role)),'record the smoke density renderer');
 assert.ok(c.storm?c.motion.angle>0:c.motion.angle===0,'actual angular field follows ON/OFF');
 for(const part of c.parts){assert.equal(part.alphaMode,/smoke/.test(part.role)?2:1,`${key} ${part.role}`);assert.equal(part.disableDepthWrite,true,`${part.role}: transparent layer depth writes disabled`);}
 assert.ok(c.png?.startsWith('data:image/png;base64,'));const bytes=Buffer.from(c.png.split(',')[1],'base64');assert.ok(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 delete c.png;c.file=`capture-${String(i).padStart(2,'0')}.png`;c.sha256=createHash('sha256').update(bytes).digest('hex');c.bytes=bytes.length;await writeFile(resolve(dir,c.file),bytes);
}
study.rawSha256=createHash('sha256').update(input).digest('hex');
const clean=JSON.parse(JSON.stringify(study,(_k,v)=>typeof v==='string'&&/(?:file:\/\/\/|\/Users\/)/.test(v)?'local standalone HTML':v));
await writeFile(resolve(dir,'study.json'),JSON.stringify(clean,null,2)+'\n');console.log(JSON.stringify({round,conditions:seen.size,build:study.build}));
