import test from 'node:test';
import assert from 'node:assert/strict';
import { fireStormMotion } from '../src/fire-storm.ts';

test('fire storm angle is bounded, deterministic, and never reverses while fading',()=>{
 const times=Array.from({length:301},(_,i)=>i/100),samples=times.map(time=>fireStormMotion(time,true));
 for(let i=0;i<samples.length;i++){
  const sample=samples[i]!;
  assert.ok(Object.values(sample).every(Number.isFinite));
  assert.ok(sample.angularVelocity>=0&&sample.angularVelocity<=12);
  assert.ok(sample.angle>=0&&sample.angle<30);
  if(i)assert.ok(sample.angle>=samples[i-1]!.angle-1e-12,`angle reversed at ${times[i]}`);
 }
 assert.equal(fireStormMotion(.608,true).angle,0);
 assert.ok(fireStormMotion(.9,true).angularVelocity>fireStormMotion(2.25,true).angularVelocity);
 assert.ok(fireStormMotion(2.72,true).angle>fireStormMotion(2.25,true).angle);
 assert.deepEqual(fireStormMotion(1.15,true),fireStormMotion(1.15,true));
});

test('storm off removes angular motion but preserves rise and spreading geometry',()=>{
 for(const time of [.608,.68,.8,.94,1.25,1.55,2.25,2.72]){
  const on=fireStormMotion(time,true),off=fireStormMotion(time,false);
  assert.equal(off.angle,0);assert.equal(off.angularVelocity,0);assert.equal(off.twist,0);
  assert.equal(off.rise,on.rise);assert.equal(off.spread,on.spread);assert.equal(off.dispersal,on.dispersal);
 }
});

