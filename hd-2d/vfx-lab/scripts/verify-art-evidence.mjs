import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { entries } from '../src/catalog.ts';
const round=process.argv[2] ?? 'round-004';
assert.match(round,/^round-\d{3}$/);
const root=resolve(import.meta.dirname,'..'),dir=resolve(root,'results',round);
const evidence=JSON.parse(await readFile(resolve(dir,'evidence.json'),'utf8'));
assert.deepEqual(evidence.errors,[],'no export errors');
assert.deepEqual(evidence.entries.map(x=>x.id).sort(),entries.map(x=>x.id).sort(),'all 16 IDs');
let images=0,samples=0;
const sha=b=>createHash('sha256').update(b).digest('hex');
for(const entry of evidence.entries){
 assert.ok(entry.deterministic && entry.determinism.afterArbitrarySeek && entry.determinism.afterRebuild,`${entry.id}: peak determinism`);
 assert.equal(entry.determinism.time,entry.peakTime,`${entry.id}: test the actual peak`);
 assert.ok(entry.resources.restoredExactly,`${entry.id}: resource restoration`);
 assert.deepEqual(entry.resources.one,entry.resources.backToOne);
 assert.deepEqual(entry.resources.one,entry.resources.repeated);
 assert.notEqual(entry.sideCapture.sha256,entry.phases[1].sha256,`${entry.id}: side must not duplicate Game`);
 assert.ok(entry.motionSamples.some(x=>Math.abs(x.time-entry.peakTime)<.001),`${entry.id}: peak in motion samples`);
 assert.ok(entry.motionSamples.every((x,i,a)=>x.time>=0 && x.time<=3 && (!i || a[i-1].time<x.time)),`${entry.id}: ordered times`);
 const start=entry.motionSamples.find(x=>x.time===0),end=entry.motionSamples.find(x=>x.time===3);
 assert.ok(start && end,`${entry.id}: rendered lifecycle endpoints`);
 assert.equal(start.sha256,end.sha256,`${entry.id}: restore the empty stage at 3s`);
 assert.notEqual(start.sha256,entry.thumbnailCapture.sha256,`${entry.id}: peak differs from the empty stage`);
 const records=[...entry.phases,entry.sideCapture,entry.peakSideCapture,entry.thumbnailCapture,...entry.motionSamples];
 for(const record of records){assert.ok(record?.file,`${entry.id}: missing image record`);assert.equal(sha(await readFile(resolve(dir,record.file))),record.sha256,record.file);images++;}
 samples+=entry.motionSamples.length;
}
const viewer=await readFile(resolve(dir,'viewer.html'),'utf8');assert.ok(viewer.includes(evidence.build) && viewer.includes(evidence.renderSourceHash),'archived viewer matches capture');
async function sourceFiles(dir,prefix=''){const list=[];for(const x of await readdir(dir,{withFileTypes:true})){if(x.isDirectory())list.push(...await sourceFiles(resolve(dir,x.name),prefix+x.name+'/'));else if(x.isFile())list.push(prefix+x.name);}return list.sort();}
const sourceRoot=process.argv[3]?resolve(process.argv[3]):root;
const hash=createHash('sha256');for(const file of [...(await sourceFiles(resolve(sourceRoot,'src'))).map(x=>'src/'+x),'assets/arcane-ink.png','assets/fire-sheet.png','assets/brush-slash.png']){hash.update(file);hash.update(await readFile(resolve(file.startsWith('src/')?sourceRoot:root,file)));}assert.equal(hash.digest('hex'),evidence.renderSourceHash,'selected render source matches capture');
const html=await readFile(resolve(dir,'index.html'),'utf8');let links=0;for(const m of html.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)){const path=m[1].split('#')[0];if(/^(?:https?:|data:)/.test(path))continue;if(path!=='archive-checks.json')await stat(resolve(dir,path));links++;}
const result={round,build:evidence.build,renderSourceHash:evidence.renderSourceHash,entries:16,images,motionSamples:samples,relativeLinks:links,peakDeterminism:'16/16',resourcesRestored:'16/16',sideCaptureCheck:'16/16 distinct from Game',lifecycleEndpoints:'16/16 empty stages restored; peaks differ',passed:true,limit:'Integrity and reproducibility checks do not certify art quality or GPU performance.'};
await writeFile(resolve(dir,'archive-checks.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
