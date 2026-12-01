import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
const [round='round-016',baseline='round-015']=process.argv.slice(2);
assert.match(round,/^round-\d{3}$/);assert.match(baseline,/^round-\d{3}$/);
const read=async name=>JSON.parse(await readFile(resolve(root,`results/${name}/evidence.json`),'utf8'));
const [before,after]=await Promise.all([read(baseline),read(round)]);
assert.deepEqual(after.errors,[]);assert.equal(after.entries.length,16);
const captures=entry=>[...entry.phases,entry.sideCapture,entry.peakSideCapture,entry.thumbnailCapture,...entry.motionSamples];
let matched=0,fireMatched=0,iceMatched=0;
for(const entry of after.entries.filter(entry=>entry.id!=='lightning-branch')){const old=before.entries.find(candidate=>candidate.id===entry.id);assert.ok(old,`${entry.id}: baseline entry`);const a=captures(old),b=captures(entry);assert.equal(b.length,a.length,`${entry.id}: capture count`);for(let i=0;i<a.length;i++){assert.equal(b[i].time,a[i].time,`${entry.id}: capture time ${i}`);assert.equal(b[i].sha256,a[i].sha256,`${entry.id}: pixels ${i}`);matched++;if(entry.id==='fire-orb')fireMatched++;if(entry.id==='ice-burst')iceMatched++;}}
const bolt=after.entries.find(entry=>entry.id==='lightning-branch');assert.ok(bolt);const state=time=>{const found=bolt.motionSamples.find(sample=>sample.time===time)?.storyState;assert.ok(found,`state ${time}`);return found;};const visible=time=>state(time).parts.filter(part=>part.isVisible&&part.visibility>0);
const target=time=>state(time).targetParts.map(part=>({name:part.name,position:part.position,rotation:part.rotation,scaling:part.scaling}));
for(const time of [0,.20,.42,.58,.68,.715,3])assert.equal(state(time).reaction,0,`no precontact reaction ${time}`);
assert.deepEqual(target(.68),target(0),'target transforms remain unchanged before contact');assert.deepEqual(target(.715),target(0),'target transforms remain unchanged immediately before contact');
assert.ok(visible(.735).some(part=>part.role==='strike-main-core'),'main channel at contact');assert.equal(visible(.82).some(part=>part.role.startsWith('strike-main')),false,'main is off in the gap');assert.ok(visible(.85).some(part=>part.role==='strike-second-core'),'distinct secondary restrike');assert.equal(visible(2.25).length,0,'finite endpoint cleanup');
const result={round,baseline,unchangedRecipes:15,imagesExactlyMatched:matched,fireCapturesExactlyMatched:fireMatched,iceCapturesExactlyMatched:iceMatched,lightning:{main:.735,gap:.82,restrike:.85,cleanup:2.25},passed:true,limit:'Structural and pixel-preservation checks do not certify art quality or GPU performance.'};
await writeFile(resolve(root,`results/${round}/other-recipes-checks.json`),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
