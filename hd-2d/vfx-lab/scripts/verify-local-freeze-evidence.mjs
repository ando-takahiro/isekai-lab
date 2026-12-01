import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
const [round='round-015',baseline='round-014']=process.argv.slice(2);
assert.match(round,/^round-\d{3}$/);assert.match(baseline,/^round-\d{3}$/);
const read=async name=>JSON.parse(await readFile(resolve(root,`results/${name}/evidence.json`),'utf8'));
const [before,after]=await Promise.all([read(baseline),read(round)]);
assert.deepEqual(after.errors,[]);assert.equal(after.entries.length,16);

const captures=entry=>[...entry.phases,entry.sideCapture,entry.peakSideCapture,entry.thumbnailCapture,...entry.motionSamples];
let matched=0,fireMatched=0;
for(const entry of after.entries.filter(entry=>entry.id!=='ice-burst')){
 const old=before.entries.find(candidate=>candidate.id===entry.id);assert.ok(old,`${entry.id}: baseline entry`);
 assert.equal(entry.peakTime,old.peakTime,`${entry.id}: peak preserved`);
 const a=captures(old),b=captures(entry);assert.equal(b.length,a.length,`${entry.id}: capture count`);
 for(let i=0;i<a.length;i++){assert.equal(b[i].time,a[i].time,`${entry.id}: capture time ${i}`);assert.equal(b[i].sha256,a[i].sha256,`${entry.id}: pixels ${i}`);matched++;if(entry.id==='fire-orb')fireMatched++;}
}
assert.equal(matched,238,'all other 15 captured images');assert.equal(fireMatched,31,'R12 fire captures');

const ice=after.entries.find(entry=>entry.id==='ice-burst');assert.ok(ice);assert.equal(ice.peakTime,1.2);
const times=[0,.08,.20,.30,.36,.42,.46,.55,.70,.80,.88,.96,1.03,1.07,1.10,1.12,1.16,1.20,1.24,1.32,1.65,2.3,3];
assert.deepEqual(ice.motionSamples.map(sample=>sample.time),times);
const state=time=>{const value=ice.motionSamples.find(sample=>sample.time===time)?.storyState;assert.ok(value,`story state ${time}`);return value;};
const parts=time=>{const value=state(time).renderContract?.parts;assert.ok(Array.isArray(value),`rendered parts ${time}`);return value;};
const role=(time,name)=>parts(time).filter(part=>part.role===name);
const visible=time=>parts(time).filter(part=>part.isVisible&&part.visibility>0);
const target=time=>{const value=state(time).targetParts;assert.ok(Array.isArray(value)&&value.length>0,`target parts ${time}`);return value;};
const targetNamed=(time,pattern)=>target(time).filter(part=>pattern.test(part.name));
const transform=part=>({partId:part.partId,position:part.position,rotation:part.rotation,scaling:part.scaling});

for(const time of times){const trajectory=state(time).trajectory;assert.equal(trajectory.inFlight,false,`no ice projectile ${time}`);assert.equal(trajectory.progress,0);assert.ok(!parts(time).some(part=>/needle|flight|mist|wall/i.test(part.role)),`no projectile/wall/fog role ${time}`);}
for(const time of [0,3]){assert.equal(visible(time).length,0,`effect meshes clear ${time}`);assert.ok(target(time).every(part=>!part.frostOverlay.isVisible&&part.frostOverlay.visibility===0),`target overlays clear ${time}`);}
assert.equal(visible(2.3).length,0,'all fragments clear at 2.3');assert.ok(target(2.3).every(part=>!part.frostOverlay.isVisible&&part.frostOverlay.visibility===0),'target overlays clear at 2.3');

const feet55=targetNamed(.55,/foot|leg/),upper55=targetNamed(.55,/head|visor|chest/);assert.ok(feet55.length&&upper55.length);assert.ok(feet55.every(part=>part.frostProgress>.45),'lower target is actually frosted at .55');assert.ok(upper55.every(part=>part.frostProgress===0),'upper target remains unfrozen at .55');
assert.ok(targetNamed(.70,/torso|chest/).every(part=>part.frostProgress>.5),'frost reaches torso by .70');assert.ok(targetNamed(.70,/head|visor/).every(part=>part.frostProgress===0),'head remains dark at .70');assert.ok(targetNamed(.80,/head|visor/).some(part=>part.frostProgress>.4),'frost reaches head near .80');
for(const time of [.55,.70,.80])for(const part of target(time)){assert.ok(part.frostOverlay.exactSourceGeometry,'overlay uses exact dummy geometry');assert.equal(part.frostOverlay.sourceName,part.name);assert.equal(part.frostOverlay.alphaMode,2,'body frost uses normal alpha');assert.equal(part.frostOverlay.disableDepthWrite,true);assert.equal(part.frostOverlay.materialUnique,true,'per-target-part material instance');assert.equal(part.frostOverlay.mask,'world-space branching frost');}
const baseColors=target(0).map(part=>part.baseDiffuse);for(const time of [.55,.70,.88])assert.deepEqual(target(time).map(part=>part.baseDiffuse),baseColors,`dummy base material is not globally ice-tinted at ${time}`);

for(const time of [.55,.70,.88]){const analytic=state(time).cells,actual=role(time,'ice-hull-cell');assert.equal(actual.length,analytic.length);for(let i=0;i<analytic.length;i++){assert.deepEqual(analytic[i].position,analytic[i].closedCenter,`analytic cell ${i} forms in place at ${time}`);assert.deepEqual(actual[i].position,Object.values(analytic[i].closedCenter),`actual cell ${i} stays target-local at ${time}`);assert.equal(Math.hypot(...Object.values(analytic[i].velocity)),0);}}
assert.ok(role(.55,'ice-hull-cell').every(part=>!part.isVisible||part.visibility===0),'outer mass waits while body frost reads');assert.ok(role(.70,'ice-hull-cell').some(part=>part.isVisible&&part.visibility>0),'outer mass begins after body frost');assert.ok(role(.88,'ice-hull-cell').every(part=>part.isVisible&&part.visibility>0),'outer mass closes by .88');
assert.ok(state(.88).hull.closed);assert.ok(state(.88).renderContract.cells.stationaryFormation);assert.ok(state(.88).renderContract.cells.worldYReveal);

const heldCores=role(.88,'ice-inner-core'),brokenCores=role(1.20,'ice-inner-core');assert.equal(heldCores.length,24);assert.equal(brokenCores.length,24);assert.ok(heldCores.every(part=>part.isVisible&&part.visibility>0));assert.ok(heldCores.every(part=>part.alphaMode===2&&part.billboardMode===0&&part.materialUniqueWithinRole),'dense core pieces use distinct normal-alpha 3D materials');assert.deepEqual(heldCores.map(part=>part.coreId),brokenCores.map(part=>part.coreId),'same core IDs survive rupture');assert.ok(brokenCores.some((part,index)=>JSON.stringify(part.position)!==JSON.stringify(heldCores[index].position)),'held core pieces move only after rupture');
const heldCells=role(.88,'ice-hull-cell'),brokenCells=role(1.20,'ice-hull-cell');assert.deepEqual(heldCells.map(part=>part.cellId),brokenCells.map(part=>part.cellId),'same hull IDs survive rupture');assert.ok(heldCells.every(part=>part.alphaMode===2&&part.materialUniqueWithinRole),'outer cells use distinct normal-alpha materials');assert.ok(brokenCells.some((part,index)=>JSON.stringify(part.position)!==JSON.stringify(heldCells[index].position)),'outer cells rupture outward');
assert.ok(state(.88).cores.every(core=>core.active)&&new Set(state(.88).cores.map(core=>core.layer)).size===4,'substantial core spans four body levels during hold');
assert.ok(role(1.07,'ice-hull-crack').some(part=>part.isVisible&&part.visibility>0&&part.alphaMode===1),'surface cracks are actual additive geometry');
assert.ok(role(1.20,'ice-frost-fine').some(part=>part.isVisible&&part.visibility>0&&part.alphaMode===1),'finite fine chips appear at rupture');
assert.ok(role(1.20,'ice-powder').some(part=>part.isVisible&&part.visibility>0&&part.alphaMode===2),'short powder uses normal alpha');assert.ok(role(1.65,'ice-powder').every(part=>!part.isVisible||part.visibility===0),'powder is short-lived');

const result={round,baseline,unchangedRecipes:15,imagesExactlyMatched:matched,fireCapturesExactlyMatched:fireMatched,iceSamples:times.length,icePeak:ice.peakTime,targetFrost:'exact target meshes; branching world-space mask; bottom-up; no global body tint',outerFormation:'ten closed cells stationary at target; delayed world-y reveal; same IDs fracture',innerIce:'24 distinct normal-alpha pieces across four held layers; same IDs rupture',debris:'finite additive fines plus short normal-alpha pale powder',lifecycle:'actual effect and target overlays absent at 0/2.3/3',passed:true,limit:'Structural, pixel-preservation and browser-export checks do not certify art quality or GPU performance. Native visual review remains separate.'};
await writeFile(resolve(root,`results/${round}/other-recipes-checks.json`),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
