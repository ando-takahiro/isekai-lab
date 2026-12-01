import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [raw,round='round-007']=process.argv.slice(2);
assert.ok(raw,'usage: node import-shell-study.mjs RAW.json [round-007]');assert.match(round,/^round-\d{3}$/);
const dir=resolve(import.meta.dirname,'../results',round,'shell-study');
const input=await readFile(raw),study=JSON.parse(input);
assert.equal(study.schema,'vfx-lab-fire-shell-study/v1');assert.equal(study.captures.length,18);
const grounded=/^vfx-lab-r12-/.test(study.renderSourceVersion??'');
const times=/^vfx-lab-r(?:10|11|12)-/.test(study.renderSourceVersion??'')?[.68,.8,1.25]:[.58,.9,1.15];
assert.deepEqual(study.conditions.times,times,'capture times must match the renderer version');
await mkdir(dir,{recursive:true});const seen=new Set();
for(const [i,c]of study.captures.entries()){
 assert.ok([1,2].includes(c.layers));assert.ok(['game','front','side'].includes(c.view));assert.ok(times.includes(c.time));
 const key=[c.layers,c.view,c.time].join(':');assert.ok(!seen.has(key),key);seen.add(key);
 assert.equal(c.shells.length,c.layers,'record the actual number of spherical meshes');
 for(const shell of c.shells){
  assert.ok(/^orb-fire-shell-(inner|outer)$/.test(shell.role));
  assert.ok(shell.vertices>100&&shell.indices>300,'spherical surface geometry');
  assert.equal(shell.billboardMode,0,'shells must not face the camera');
  assert.equal(shell.alphaMode,1);assert.equal(shell.disableDepthWrite,true);
  assert.ok(shell.position.every(Number.isFinite)&&shell.scaling.every(x=>Number.isFinite(x)&&x>0));
 }
 // The second layer starts later and expands through the first. Check the
 // intended outside separation once the two-layer burn has fully developed.
 if(c.layers===2&&c.time>=.9){const inner=c.shells.find(x=>x.role.endsWith('inner')),outer=c.shells.find(x=>x.role.endsWith('outer'));assert.ok(inner&&outer);for(let axis=0;axis<3;axis++)assert.ok(outer.scaling[axis]>inner.scaling[axis]*(grounded&&axis===1?1:1.1),'spatially separated outer surface at developed burn');}
 assert.ok(c.png?.startsWith('data:image/png;base64,'));
 const bytes=Buffer.from(c.png.split(',')[1],'base64');assert.ok(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 delete c.png;c.file=`capture-${String(i).padStart(2,'0')}.png`;c.sha256=createHash('sha256').update(bytes).digest('hex');c.bytes=bytes.length;
 await writeFile(resolve(dir,c.file),bytes);
}
study.rawSha256=createHash('sha256').update(input).digest('hex');
const clean=JSON.parse(JSON.stringify(study,(_k,v)=>typeof v==='string'&&/(?:file:\/\/\/|\/Users\/)/.test(v)?'local standalone HTML':v));
await writeFile(resolve(dir,'study.json'),JSON.stringify(clean,null,2)+'\n');
console.log(JSON.stringify({round,conditions:seen.size,build:study.build}));
