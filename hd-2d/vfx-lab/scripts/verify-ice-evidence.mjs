import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');
const [round='round-013',baseline='round-012']=process.argv.slice(2);
assert.match(round,/^round-\d{3}$/);assert.match(baseline,/^round-\d{3}$/);
const read=async n=>JSON.parse(await readFile(resolve(root,`results/${n}/evidence.json`),'utf8'));
const [before,after]=await Promise.all([read(baseline),read(round)]);
assert.deepEqual(after.errors,[]);assert.equal(after.entries.length,16);
const shots=x=>[...x.phases,x.sideCapture,x.peakSideCapture,x.thumbnailCapture,...x.motionSamples];
let matched=0,fireMatched=0;
for(const entry of after.entries.filter(x=>x.id!=='ice-burst')){
 const old=before.entries.find(x=>x.id===entry.id);assert.ok(old);
 assert.equal(entry.peakTime,old.peakTime,`${entry.id}: keep peak time`);
 const a=shots(old),b=shots(entry);assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++){assert.equal(b[i].time,a[i].time,`${entry.id}: time ${i}`);assert.equal(b[i].sha256,a[i].sha256,`${entry.id}: image ${i}`);matched++;if(entry.id==='fire-orb')fireMatched++;}
}
assert.equal(matched,238);assert.equal(fireMatched,31);
const ice=after.entries.find(x=>x.id==='ice-burst');assert.ok(ice);assert.equal(ice.peakTime,1);
const times=[0,.02,.08,.12,.2,.32,.44,.49,.515,.52,.535,.55,.56,.58,.595,.6,.608,.625,.68,.8,1,1.25,1.65,2.25,3];
assert.deepEqual(ice.motionSamples.map(s=>s.time),times);
const state=t=>{const s=ice.motionSamples.find(s=>s.time===t)?.storyState;assert.ok(s,`ice story at ${t}`);return s;};
const parts=t=>{const p=state(t).renderContract?.parts;assert.ok(Array.isArray(p),`actual ice parts ${t}`);return p;};
const visible=t=>parts(t).filter(p=>p.isVisible&&p.visibility>0);
const speed=v=>typeof v==='number'?v:Array.isArray(v)?Math.hypot(...v):Math.hypot(v.x,v.y??0,v.z??0);
let previous;
for(const t of [.52,.535,.55,.56,.58,.595]){
 const q=state(t).trajectory;assert.ok(q.inFlight);assert.ok(speed(q.velocity)>0);
 if(previous){assert.ok(q.x>previous.x,'shot moves toward enemy');assert.ok(Math.abs(q.y-previous.y)<1e-8&&Math.abs(q.z-previous.z)<1e-8,'straight horizontal flight');assert.ok(speed(q.velocity)+1e-8>=speed(previous.velocity),'no easing out before impact');}
 previous=q;
}
assert.ok(state(.608).trajectory.impacted,'contact before storm');
assert.ok(visible(.608).some(p=>p.role==='ice-storm-shard'),'actual ice splinters coincide with contact');
assert.ok(visible(.2).some(p=>p.role==='ice-nucleus'),'actual hand nucleus');
assert.ok(visible(.49).some(p=>p.role==='ice-nucleus'),'compressed nucleus remains visible');
assert.ok(visible(.56).some(p=>p.role==='ice-flight-needle'),'actual flying needle');
const needle=visible(.56).find(p=>p.role==='ice-flight-needle'),span=axis=>needle.bounds.maximumWorld[axis]-needle.bounds.minimumWorld[axis];
assert.ok(span(0)>span(1)*2,'actual needle geometry points along the shot, not vertically');
const target=t=>{const p=state(t).targetParts;assert.ok(Array.isArray(p)&&p.length>0,'actual target transforms are recorded');return p;};
const pose=p=>p.map(x=>({name:x.name,position:x.position,rotation:x.rotation,scaling:x.scaling}));
for(const t of [.52,.56,.595])assert.deepEqual(pose(target(t)),pose(target(0)),`no pre-contact target reaction at ${t}`);
assert.notDeepEqual(pose(target(.608)),pose(target(0)),'target reacts at actual contact');
assert.notDeepEqual(pose(target(1)),pose(target(0)),'target still braces against peak gust');
assert.deepEqual(pose(target(3)),pose(target(0)),'target pose restores at the loop end');
for(const t of times.filter(t=>t<.6))assert.ok(!visible(t).some(p=>/^ice-storm-/.test(p.role)),`no storm before contact ${t}`);
const peak=visible(1),mist=peak.filter(p=>p.role==='ice-storm-mist'),shards=peak.filter(p=>p.role==='ice-storm-shard');
assert.ok(mist.length>0&&shards.length>0,'both visible mist and sharp shards at the real peak');
assert.equal(mist.length,1,'single primary 3D cold flow');
for(const p of mist){assert.equal(p.alphaMode,2,'cold mist uses normal alpha');assert.equal(p.disableDepthWrite,true);assert.equal(p.billboardMode,0,'cold flow is a 3D field, not a camera-facing card');assert.ok(p.bounds.minimumWorld[1]<=-1.4&&p.bounds.maximumWorld[1]>=1.3,'field spans boots through helmet');assert.deepEqual(p.position,state(1).flowEnvelope.center,'actual field and recorded envelope agree');assert.deepEqual(p.position,Object.values(state(1).mist[0].position),'mist telemetry describes the actual anchored field');}
for(const p of visible(.08).filter(p=>p.role==='ice-gather'))assert.equal(p.alphaMode,1,'gather glints use additive alpha');
assert.ok(state(.02).gather.some(p=>p.active),'gather starts before nucleus');
assert.ok(state(.49).gather.every(p=>!p.active),'gather finishes before release');
let forwardPairs=0;
for(let i=1;i<times.length;i++){
 const a=state(times[i-1]).shards,b=state(times[i]).shards;assert.ok(Array.isArray(a)&&Array.isArray(b));assert.equal(a.length,b.length);
 for(let j=0;j<a.length;j++)if(a[j].active&&b[j].active){assert.ok(b[j].position.x>a[j].position.x,'finite shard packet sweeps downstream');assert.ok(b[j].velocity.x>0,'shards have forward velocity');forwardPairs++;}
}
assert.ok(forwardPairs>0,'observe actual packets across time, not only a declared direction');
for(const t of [0,3]){assert.equal(visible(t).length,0,'effects absent at loop endpoints');assert.ok(state(t).shards.every(p=>!p.active));assert.ok(state(t).mist.every(p=>!p.active));}
const result={round,baseline,unchangedRecipes:15,imagesExactlyMatched:matched,fireCapturesExactlyMatched:fireMatched,iceSamples:25,icePeak:1,shot:'straight; nonzero launch speed; no pre-contact deceleration; actual needle oriented along flight',targetReaction:'actual transforms: absent before contact, present after contact and at peak, restored at3',actualPeakRoles:[...new Set(peak.map(p=>p.role))],actualMistAlphaMode:'ALPHA_COMBINE; depth write disabled',actualGatherAlphaMode:'ALPHA_ADD',observedForwardPacketPairs:forwardPairs,lifecycle:'0/3 actual parts and finite storm packets absent',passed:true,limit:'Structure, trajectories and pixel preservation do not certify coldness, fear, volume or performance. Native art review is recorded separately.'};
await writeFile(resolve(root,`results/${round}/other-recipes-checks.json`),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
