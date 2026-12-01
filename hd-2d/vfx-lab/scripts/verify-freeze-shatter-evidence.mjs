import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');
const [round='round-014',launchPath]=process.argv.slice(2);
assert.match(round,/^round-\d{3}$/);
assert.ok(launchPath,'provide the frozen native R13 candidate04 evidence path');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const [before,after,launch]=await Promise.all([json(resolve(root,'results/round-012/evidence.json')),json(resolve(root,`results/${round}/evidence.json`)),json(resolve(launchPath))]);
assert.deepEqual(after.errors,[]);assert.deepEqual(launch.errors,[]);assert.equal(after.entries.length,16);
const shots=x=>[...x.phases,x.sideCapture,x.peakSideCapture,x.thumbnailCapture,...x.motionSamples];
let matched=0,fireMatched=0;
for(const entry of after.entries.filter(x=>x.id!=='ice-burst')){
 const old=before.entries.find(x=>x.id===entry.id);assert.ok(old);
 assert.equal(entry.peakTime,old.peakTime,`${entry.id}: keep peak time`);
 const a=shots(old),b=shots(entry);assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++){assert.equal(b[i].time,a[i].time,`${entry.id}: time ${i}`);assert.equal(b[i].sha256,a[i].sha256,`${entry.id}: image ${i}`);matched++;if(entry.id==='fire-orb')fireMatched++;}
}
assert.equal(matched,238);assert.equal(fireMatched,31);
const ice=after.entries.find(x=>x.id==='ice-burst'),oldIce=launch.entries.find(x=>x.id==='ice-burst');assert.ok(ice&&oldIce);
const times=[0,.02,.08,.12,.20,.32,.44,.49,.515,.52,.535,.55,.56,.58,.595,.60,.608,.625,.68,.78,.86,.94,.98,1.0,1.04,1.08,1.16,1.65,2.25,3];
assert.deepEqual(ice.motionSamples.map(x=>x.time),times);
const sha=x=>x.sha256??createHash('sha256').update(Buffer.from(x.png.split(',')[1],'base64')).digest('hex');
let launchMatched=0;
for(const t of times.filter(t=>t<=.6)){
 const a=oldIce.motionSamples.find(x=>x.time===t),b=ice.motionSamples.find(x=>x.time===t);assert.ok(a&&b);assert.equal(b.sha256,sha(a),`accepted ice launch/contact preserved at${t}`);launchMatched++;
}
assert.equal(launchMatched,16);
const state=t=>{const x=ice.motionSamples.find(x=>x.time===t)?.storyState;assert.ok(x,`ice story${t}`);return x;};
const parts=t=>{const x=state(t).renderContract?.parts;assert.ok(Array.isArray(x),'actual ice mesh transforms');return x;};
const visible=t=>parts(t).filter(x=>x.isVisible&&x.visibility>0);
const pose=t=>state(t).targetParts.map(x=>({name:x.name,position:x.position,rotation:x.rotation,scaling:x.scaling}));
for(const t of [.52,.56,.595])assert.deepEqual(pose(t),pose(0),'target remains still before impact');
assert.deepEqual(pose(0),pose(3),'target restores');
for(const t of [0,3])assert.equal(visible(t).length,0,'effect absent at loop endpoints');
for(const t of times.filter(t=>t<.6))assert.ok(!visible(t).some(p=>/cell|crack|frost|shell/.test(p.role)),'no enclosing ice before impact');
const needle=visible(.56).find(x=>x.role==='ice-flight-needle');assert.ok(needle);assert.ok(needle.bounds.maximumWorld[0]-needle.bounds.minimumWorld[0]>(needle.bounds.maximumWorld[1]-needle.bounds.minimumWorld[1])*2,'needle geometry follows flight axis');
assert.equal(ice.peakTime,1.04);
const cells=t=>visible(t).filter(x=>x.role==='ice-hull-cell');
const frozen=cells(.86),cellCount=state(.86).cells.length;assert.ok(cellCount>=8&&cellCount<=12,'bounded set of thick ice cells');assert.equal(frozen.length,cellCount,'actual closed hull cells');
const transform=p=>p.map(x=>({partId:x.partId,cellId:x.cellId,position:x.position,rotation:x.rotation,scaling:x.scaling}));
assert.ok(frozen.some(x=>x.vertices>=10&&x.indices>36),'actual existing cell meshes include angular roof geometry');
assert.deepEqual(transform(cells(.78)),transform(frozen),'closed ice stays still from assembly end');
assert.deepEqual(transform(cells(.94)),transform(frozen),'closed ice stays still until cracks');
assert.deepEqual(pose(.78),pose(.86),'target frozen pose stays still');
assert.deepEqual(pose(.86),pose(.94),'target frozen pose stays still until fracture');
assert.deepEqual(pose(.94),pose(.98),'target stays frozen during cracks');
assert.equal(state(.94).reaction,0,'main damage waits for shatter');
assert.ok(state(1.04).reaction>.9,'main damage reaction at rupture');
assert.notDeepEqual(pose(1.04),pose(.94),'actual target recoil at rupture');
const vectors=x=>Array.isArray(x)?x:[x.x,x.y,x.z];
let assemblePairs=0,outwardPairs=0;
for(let i=0;i<cellCount;i++){
 const a=state(.608).cells[i],b=state(.68).cells[i],c=state(.86).cells[i],d=state(1.08).cells[i];
 const distance=q=>Math.hypot(...vectors(q.position).map((v,j)=>v-vectors(q.closedCenter)[j]));
 assert.ok(distance(b)<distance(a),'cells close inward');assemblePairs++;
 assert.deepEqual(vectors(c.velocity),[0,0,0],'analytic cell stays still');
 assert.equal(c.sourceHullId,d.sourceHullId,'same hull identity survives rupture');assert.equal(c.partId,d.partId);
 assert.ok(distance(d)>.01,'same cell leaves the closed center at rupture');outwardPairs++;
 const start=state(1).cells[i],early=state(1.04).cells[i];
 assert.ok(Math.hypot(early.velocity.x,early.velocity.z)<=Math.hypot(start.velocity.x,start.velocity.z)+1e-8,'fast initial outward speed then drag');
 assert.ok(state(.98).cells[i].crack>state(.94).cells[i].crack,'cracks spread before rupture');
 assert.ok(state(1).cells[i].crack>state(.98).cells[i].crack,'cracks peak at rupture');
 const p=frozen[i],q=cells(1.08)[i];assert.ok(q,'actual same cell visible after rupture');
 assert.equal(p.partId,q.partId,'same actual part identity');assert.equal(p.cellId,q.cellId,'same actual source hull identity');assert.equal(p.cellId,c.sourceHullId,'actual and analytic hull IDs agree');
 assert.equal(p.vertices,q.vertices,'same vertex geometry');assert.equal(p.indices,q.indices,'same face geometry');assert.ok(p.indices>=12&&p.vertices>=8,'thick polygonal solid');
 assert.equal(p.alphaMode,2,'solid surfaces use normal alpha');assert.equal(p.billboardMode,0,'actual three-dimensional ice');
 assert.deepEqual(p.position,vectors(c.position),'recorded cell position matches actual rendered mesh');
 assert.deepEqual(q.position,vectors(d.position),'recorded shattered position matches actual rendered mesh');
 assert.notDeepEqual(p.position,q.position,'actual same geometry moves outward');
}
const low=Math.min(...frozen.map(x=>x.bounds.minimumWorld[1])),high=Math.max(...frozen.map(x=>x.bounds.maximumWorld[1]));
const hullMin=[0,1,2].map(axis=>Math.min(...frozen.map(x=>x.bounds.minimumWorld[axis]))),hullMax=[0,1,2].map(axis=>Math.max(...frozen.map(x=>x.bounds.maximumWorld[axis])));
for(const target of state(.86).targetParts){assert.ok(target.bounds,'actual target bounds exported');for(let axis=0;axis<3;axis++){assert.ok(target.bounds.minimumWorld[axis]>=hullMin[axis]-1e-6,'target fits hull outer bounds');assert.ok(target.bounds.maximumWorld[axis]<=hullMax[axis]+1e-6,'target fits hull outer bounds');}}
assert.ok(low<=-1.3&&high>=1.15,'actual hull spans feet through head');
assert.ok(visible(.98).some(x=>x.role==='ice-hull-crack'&&x.alphaMode===1),'actual additive cracks before rupture');
assert.ok(!visible(.94).some(x=>x.role==='ice-hull-crack'),'no premature cracks');
assert.ok(visible(1.08).some(x=>x.role==='ice-frost-fine'),'finite fine debris after rupture');
for(const t of times)assert.ok(!visible(t).some(x=>/^ice-storm-(mist|shard)$/.test(x.role)),'old gale removed');
for(const t of [0,2.25,3])assert.ok([...state(t).cells,...state(t).cracks,...state(t).frost].every(x=>!x.active),'finite ice lifecycle clears without floating plates');
assert.equal(visible(2.25).length,0,'actual late stage clear');
const result={round,baseline:'round-012 and native R13 candidate04',unchangedRecipes:15,imagesExactlyMatched:matched,fireCapturesExactlyMatched:fireMatched,acceptedIceLaunchFramesExactlyMatched:launchMatched,iceSamples:ice.motionSamples.length,icePeak:ice.peakTime,assemblyPairs:assemblePairs,outwardPairs,actualHullBounds:{minimumWorld:hullMin,maximumWorld:hullMax},sameClosedCellMeshesThroughRupture:cellCount,mainDamageAt:1.04,passed:true,limit:'Image preservation and state checks do not certify art quality or GPU performance. See native review separately.'};
await writeFile(resolve(root,`results/${round}/other-recipes-checks.json`),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
