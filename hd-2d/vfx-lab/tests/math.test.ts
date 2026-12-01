import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { effectLife, FIRE_ORB_BURN_ANCHOR_Y, FIRE_ORB_BURN_FLOOR_Y, FIRE_ORB_GATHER_COUNT, FIRE_ORB_IMPACT_TIME, FIRE_ORB_START, FIRE_ORB_TARGET, FIRE_ORB_TIMES, fireOrbBeat, fireOrbBurnEnvelope, fireOrbGatherSample, fireOrbGatherSpec, fireOrbStoryState, fireOrbTrajectory, hash, particleSample, pulse } from '../src/math.ts';
import { topLeftFrameBounds } from '../src/sprite-sheet.ts';
test('seeded sample is reproducible and stateless', () => assert.deepEqual(particleSample(1.2, 44, 7), particleSample(1.2, 44, 7)));
test('seed changes deterministic stream', () => assert.notEqual(hash(1, 3), hash(2, 3)));
test('timing envelope begins and ends at zero', () => { assert.equal(pulse(0), 0); assert.equal(pulse(3), 0); assert.ok(pulse(1.5) > .99); });
test('rendered effect lifetime is finite and visible at all evidence phases', () => {
  assert.equal(effectLife(0), 0);
  assert.equal(effectLife(3), 0);
  assert.equal(effectLife(-1), 0);
  assert.equal(effectLife(4), 0);
  for (const time of [.65, 1.25, 2.25]) assert.ok(effectLife(time) > .99);
});
test('8x8 sprite bounds use top-left row-major cells with an inset', () => {
  const first=topLeftFrameBounds(0,8,8,512,512,1);
  assert.deepEqual({index:first.index,column:first.column,row:first.row},{index:0,column:0,row:0});
  assert.ok(first.u0>0 && first.u1<.125);
  assert.ok(first.v0>.875 && first.v1<1);
  const ninth=topLeftFrameBounds(8,8,8,512,512,1);
  assert.deepEqual({column:ninth.column,row:ninth.row},{column:0,row:1});
  assert.ok(ninth.v0>.75 && ninth.v1<.875);
  const last=topLeftFrameBounds(63,8,8,512,512,1);
  assert.deepEqual({column:last.column,row:last.row},{column:7,row:7});
  assert.ok(last.u0>.875 && last.u1<1 && last.v0>0 && last.v1<.125);
});
test('sprite frame indices wrap deterministically', () => {
  assert.equal(topLeftFrameBounds(64,8,8,512,512).index,0);
  assert.equal(topLeftFrameBounds(-1,8,8,512,512).index,63);
});
test('fire orb reaches the actual dummy front at impact', () => {
  const atImpact=fireOrbTrajectory(FIRE_ORB_IMPACT_TIME);
  assert.deepEqual({x:atImpact.x,y:atImpact.y,z:atImpact.z},FIRE_ORB_TARGET);
  assert.equal(atImpact.impacted,true);
  assert.equal(atImpact.inFlight,false);
});
test('fire orb flight is collinear with its horizontal start-target segment', () => {
  for (const time of [FIRE_ORB_TIMES.launch, .535, .56, FIRE_ORB_TIMES.lastFlight, FIRE_ORB_TIMES.impact]) {
    const p=fireOrbTrajectory(time);
    assert.equal(p.y,FIRE_ORB_START.y);
    assert.equal(p.z,FIRE_ORB_START.z);
    assert.ok(p.x>=FIRE_ORB_START.x && p.x<=FIRE_ORB_TARGET.x);
  }
});
test('laser-fast fire orb has nonzero launch speed and never decelerates through contact', () => {
  const dt=.002,speeds:number[]=[];
  assert.ok(FIRE_ORB_TIMES.impact-FIRE_ORB_TIMES.launch<=.1);
  for(let t=FIRE_ORB_TIMES.launch;t<FIRE_ORB_IMPACT_TIME-.0001;t+=dt){
    const a=fireOrbTrajectory(t),b=fireOrbTrajectory(Math.min(FIRE_ORB_IMPACT_TIME,t+dt));
    speeds.push(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/dt);
  }
  for(let i=1;i<speeds.length;i++) assert.ok(speeds[i]>=speeds[i-1]-1e-9,`${speeds[i]} fell below ${speeds[i-1]}`);
  assert.ok(speeds[0]!>0);
  const average=(FIRE_ORB_TARGET.x-FIRE_ORB_START.x)/(FIRE_ORB_TIMES.impact-FIRE_ORB_TIMES.launch);
  const r9Average=(FIRE_ORB_TARGET.x-FIRE_ORB_START.x)/.24;
  assert.ok(average>=r9Average*3-1e-12);
});
test('fire orb beat contract separates flight from grounded two-shell burn', () => {
  const before=fireOrbBeat(FIRE_ORB_TIMES.lastFlight),contact=fireOrbBeat(FIRE_ORB_TIMES.impact),spread=fireOrbBeat(FIRE_ORB_TIMES.burnPeak),fade=fireOrbBeat(1.9);
  assert.equal(before.inFlight,true);
  assert.equal(before.impacted,false);
  assert.equal(contact.burn,0);
  assert.equal(contact.flash,0);
  assert.ok(spread.burn>.9);
  assert.equal(spread.smoke,0);
  assert.ok(fade.burn<spread.burn);
});
test('fire-orb builder has no upright seed or post-impact auxiliary mesh roles',()=>{
 const source=readFileSync(new URL('../src/natural.ts',import.meta.url),'utf8');
 const build=source.slice(source.indexOf("if(id==='fire-orb')"),source.indexOf("if(id==='fire-flipbook')"));
 for(const stale of ['orb-seed-flame','orb-compression-core','orb-hit-flash','orb-ember','orb-impact-flame','orb-impact-backwash','orb-storm-smoke-volume'])assert.equal(build.includes(`'${stale}'`),false,stale);
 assert.equal(build.includes("'orb-seed-sphere'"),true);
 assert.equal(build.includes('fireShellLayout(ctx.fireShellLayers)'),true);
});
test('hand gather is seeded, inward-only, and absent before and after its short pre-seed window',()=>{
 for(let index=0;index<FIRE_ORB_GATHER_COUNT;index++){
  const spec=fireOrbGatherSpec(31415,index),before=fireOrbGatherSample(spec.start-1e-6,31415,index),first=fireOrbGatherSample(spec.start,31415,index),after=fireOrbGatherSample(spec.start+spec.duration+1e-6,31415,index);
  assert.deepEqual(spec,fireOrbGatherSpec(31415,index));assert.equal(before.active,false);assert.equal(after.active,false);assert.equal(before.life,0);assert.equal(after.life,0);assert.ok(spec.start>=.006&&spec.start<=.058);assert.ok(spec.start+spec.duration<=.27);assert.ok(first.active&&first.radius>=.22-1e-12&&first.radius<=.65+1e-12);
  let previous=first.radius;for(let step=1;step<=10;step++){const sample=fireOrbGatherSample(spec.start+spec.duration*step/10,31415,index);assert.ok(sample.active);assert.ok(sample.radius<=previous+1e-12,'gather radius must never reverse');previous=sample.radius;}
  assert.deepEqual(fireOrbGatherSample(spec.start+spec.duration*.5,31415,index),fireOrbGatherSample(spec.start+spec.duration*.5,31415,index));
 }
});
test('warm seed sphere forms before compression and post impact exposes only two shell roles',()=>{
 const emerging=fireOrbStoryState(.12),seed=fireOrbStoryState(.2),compressed=fireOrbStoryState(.49),flight=fireOrbStoryState(.56),beforeHit=fireOrbStoryState(.595),ignition=fireOrbStoryState(.625),burn=fireOrbStoryState(.94);
 assert.ok(emerging.envelopes.seed>0&&emerging.renderContract.seed.visible);
 assert.ok(seed.envelopes.seed>0&&seed.renderContract.seed.visible);
 assert.equal(seed.renderContract.seed.shape,'sphere');assert.equal(seed.renderContract.seed.upright,false);assert.ok(seed.renderContract.seed.diameter<=.1);
 assert.ok(compressed.renderContract.seed.diameter>=.035&&compressed.renderContract.seed.diameter<=.045);
 assert.ok(flight.renderContract.flight.visible&&flight.renderContract.flight.straight);
 assert.ok(flight.renderContract.flight.headOuterDiameters.every((diameter,axis)=>diameter<=[1.15,.72,.72][axis]!*.5));
 assert.equal(beforeHit.renderContract.postImpact.meshCount,0);
 for(const state of [ignition,burn]){assert.deepEqual(state.renderContract.postImpact.visibleRoles,['orb-fire-shell-inner','orb-fire-shell-outer']);assert.equal(state.renderContract.postImpact.meshCount,2);assert.equal(state.renderContract.postImpact.smoke,false);}
 for(const time of [0,3]){const idle=fireOrbStoryState(time);assert.equal(idle.phase,'idle');assert.equal(idle.renderContract.seed.visible,false);assert.equal(idle.renderContract.flight.visible,false);assert.equal(idle.renderContract.postImpact.meshCount,0);}
});
test('world-space ignition front rises monotonically from the fixed floor without following sag',()=>{
 const times=[.60,.602,.625,.68,.80,.94,1.25],samples=times.map(fireOrbBurnEnvelope);
 assert.equal(samples[0]!.floorY,FIRE_ORB_BURN_FLOOR_Y);assert.equal(samples[0]!.anchorY,FIRE_ORB_BURN_ANCHOR_Y);
 assert.equal(samples[1]!.frontY,FIRE_ORB_BURN_FLOOR_Y);
 for(let i=1;i<samples.length;i++){assert.ok(samples[i]!.frontY>=samples[i-1]!.frontY);assert.equal(samples[i]!.floorY,FIRE_ORB_BURN_FLOOR_Y);assert.equal(samples[i]!.anchorY,FIRE_ORB_BURN_ANCHOR_Y);}
 assert.ok(samples[3]!.frontY>-.75&&samples[3]!.frontY<.4);
 assert.ok(samples[4]!.frontY>1.3);
 assert.deepEqual(fireOrbBurnEnvelope(.94),fireOrbBurnEnvelope(.94));
});
