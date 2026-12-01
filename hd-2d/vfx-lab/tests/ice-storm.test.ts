import test from 'node:test';
import assert from 'node:assert/strict';
import { ICE_STORM_CELL_COUNT, ICE_STORM_CORE_COUNT, ICE_STORM_EVIDENCE_SAMPLES, ICE_STORM_FROST_COUNT, ICE_STORM_GATHER_COUNT, ICE_STORM_POWDER_COUNT, ICE_STORM_TIMES, iceStormCellSample, iceStormCoreSample, iceStormCrackSample, iceStormFrostSample, iceStormGatherSample, iceStormHullCellGeometry, iceStormPowderSample, iceStormState, iceStormTrajectory } from '../src/ice-storm.ts';

const distance=(a:{x:number;y:number;z:number},b:{x:number;y:number;z:number})=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

test('local freeze removes the travelling needle and keeps a finite caster cold cue',()=>{
 for(const time of [.30,.36,.42,.55,.88,1.12]){const a=iceStormTrajectory(time),b=iceStormTrajectory(time+.01);assert.equal(a.inFlight,false);assert.equal(a.progress,0);assert.deepEqual({x:a.x,y:a.y,z:a.z},{x:b.x,y:b.y,z:b.z});}
 assert.ok(iceStormTrajectory(.42).cue>0);assert.equal(iceStormTrajectory(.54).cue,0);
});
test('R15 evidence stays below importer limit and samples each local-freeze beat',()=>{
 assert.ok(ICE_STORM_EVIDENCE_SAMPLES.length<=32);for(const required of [.42,.55,.70,.88,1.03,1.10,1.12,1.16,1.20,1.24,1.32])assert.ok((ICE_STORM_EVIDENCE_SAMPLES as readonly number[]).includes(required));
 for(let i=0;i<ICE_STORM_GATHER_COUNT;i++){const s=iceStormGatherSample(.08,31415,i);assert.deepEqual(s,iceStormGatherSample(.08,31415,i));assert.equal(iceStormGatherSample(s.start-1e-5,31415,i).active,false);}
});
test('closed outer hull remains grounded, shared and manifold',()=>{
 assert.equal(ICE_STORM_CELL_COUNT,10);for(let i=0;i<ICE_STORM_CELL_COUNT;i++){const g=iceStormHullCellGeometry(31415,i),edges=new Map<string,number>();let volume=0;for(let j=0;j<g.indices.length;j+=3){const ia=g.indices[j]!,ib=g.indices[j+1]!,ic=g.indices[j+2]!,a=g.positions.slice(ia*3,ia*3+3),b=g.positions.slice(ib*3,ib*3+3),c=g.positions.slice(ic*3,ic*3+3);volume+=(a[0]!*(b[1]!*c[2]!-b[2]!*c[1]!)-a[1]!*(b[0]!*c[2]!-b[2]!*c[0]!)+a[2]!*(b[0]!*c[1]!-b[1]!*c[0]!))/6;for(const [u,v] of [[ia,ib],[ib,ic],[ic,ia]]){const key=u<v?`${u}:${v}`:`${v}:${u}`;edges.set(key,(edges.get(key)||0)+1);}}assert.ok(Math.abs(volume)>.001);assert.ok([...edges.values()].every(n=>n===2));}
 const upper=iceStormHullCellGeometry(31415,5);assert.ok(upper.outerPolygon[3]!.y>1.75);assert.ok(iceStormHullCellGeometry(31415,0).outerCorners.some(p=>p.y<=-1.55));
});
test('outer and inner ice identities persist through hold then fracture irregularly',()=>{
 assert.equal(ICE_STORM_CORE_COUNT,24);const held=iceStormState(.98),cracked=iceStormState(1.07),broken=iceStormState(1.20);assert.equal(held.hull.closed,true);assert.ok(held.cells.every(x=>x.active&&distance(x.position,x.closedCenter)<1e-10));assert.ok(held.cores.every(x=>x.active&&x.life>0));assert.deepEqual(new Set(held.cores.map(x=>x.layer)),new Set([0,1,2,3]));assert.ok(Math.min(...held.cores.map(x=>x.center.y))<-1&&Math.max(...held.cores.map(x=>x.center.y))>.8);assert.ok(cracked.cracks.some(x=>x.active));assert.ok(broken.cells.some(x=>distance(x.position,x.closedCenter)>.02));assert.ok(broken.cores.some(x=>distance(x.position,x.center)>.02));assert.deepEqual(held.cells.map(x=>x.sourceHullId),broken.cells.map(x=>x.sourceHullId));assert.deepEqual(held.cores.map(x=>x.sourceCoreId),broken.cores.map(x=>x.sourceCoreId));assert.ok(new Set(broken.cells.map(x=>x.fracture)).size>1);assert.ok(new Set(broken.cores.map(x=>x.fracture)).size>1);
});
test('outer prison crystallizes in place only after attached frost is established',()=>{
 for(const time of [.55,.70,.88])for(let i=0;i<ICE_STORM_CELL_COUNT;i++){const cell=iceStormCellSample(time,31415,i);assert.deepEqual(cell.position,cell.closedCenter);assert.equal(Math.hypot(cell.velocity.x,cell.velocity.y,cell.velocity.z),0);assert.equal(Math.hypot(cell.rotation.x,cell.rotation.y,cell.rotation.z),0);}
 assert.ok(iceStormState(.55).cells.every(x=>!x.active));assert.ok(iceStormState(ICE_STORM_TIMES.outerStart-.001).cells.every(x=>!x.active));assert.ok(iceStormState(.70).cells.some(x=>x.active));assert.ok(iceStormState(.88).cells.every(x=>x.active&&x.assemble===1));
 const first=iceStormCellSample(0,31415,0),atBreak=iceStormCellSample(first.fracture,31415,0),after=iceStormCellSample(first.fracture+.01,31415,0);assert.equal(Math.hypot(atBreak.rotation.x,atBreak.rotation.y,atBreak.rotation.z),0);assert.ok(Math.max(Math.abs(after.rotation.x),Math.abs(after.rotation.y),Math.abs(after.rotation.z))<.07);
});
test('body freeze moves bottom-up before enclosure and endpoints are empty',()=>{
 const feet=iceStormState(.42),lower=iceStormState(.55),body=iceStormState(.70),complete=iceStormState(.80),closed=iceStormState(.88);assert.ok(feet.frostFront<lower.frostFront&&lower.frostFront<body.frostFront);assert.ok(complete.frostFront>=1);assert.ok(lower.cells.reduce((sum,x)=>sum+x.life,0)<closed.cells.reduce((sum,x)=>sum+x.life,0));for(const time of [0,3]){const state=iceStormState(time);assert.equal(state.cells.some(x=>x.active),false);assert.equal(state.cores.some(x=>x.active),false);assert.equal(state.frost.some(x=>x.active),false);}
});
test('finite chips and core packets are deterministic',()=>{
 assert.equal(ICE_STORM_FROST_COUNT,36);assert.equal(ICE_STORM_POWDER_COUNT,10);for(let i=0;i<ICE_STORM_FROST_COUNT;i++)assert.deepEqual(iceStormFrostSample(1.2,31415,i),iceStormFrostSample(1.2,31415,i));for(let i=0;i<ICE_STORM_POWDER_COUNT;i++)assert.deepEqual(iceStormPowderSample(1.2,31415,i),iceStormPowderSample(1.2,31415,i));for(let i=0;i<ICE_STORM_CORE_COUNT;i++)assert.deepEqual(iceStormCoreSample(1.16,31415,i),iceStormCoreSample(1.16,31415,i));assert.equal(iceStormCrackSample(1.0,31415,0).active,false);assert.ok(iceStormCrackSample(1.08,31415,0).active);assert.ok(iceStormState(1.20).reaction>0);assert.equal(iceStormState(1.58).powder.some(x=>x.active),false);assert.equal(iceStormState(2.3).frost.some(x=>x.active),false);
});
