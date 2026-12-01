import test from 'node:test';
import assert from 'node:assert/strict';
import { entries } from '../src/catalog.ts';
import { FIRE_ORB_EVIDENCE_SAMPLES, FIRE_ORB_TIMES } from '../src/math.ts';
import { scenarios,scenarioFor } from '../src/scenarios.ts';
test('every catalog spell has its own scenario rather than falling back to another spell',()=>{
 assert.deepEqual(Object.keys(scenarios).sort(),entries.map(x=>x.id).sort());
 assert.equal(new Set(Object.values(scenarios).map(x=>x.title)).size,entries.length);
 for(const entry of entries){const story=scenarioFor(entry.id);assert.equal(story,scenarios[entry.id]);assert.ok(story.intent&&story.shape&&story.motion);assert.ok(story.beats.length>=4);assert.ok(story.beats.every((b,i,a)=>Number.isFinite(b.time)&&b.time>=0&&b.time<=3&&(!i||b.time>a[i-1].time)));}
});
test('fire orb evidence samples cover the coherent attack and aftermath windows',()=>{
 const fire=entries.find(entry=>entry.id==='fire-orb')!;
 assert.equal(fire.timing.samples.length,25);
 assert.deepEqual(fire.timing.samples.map(sample=>sample.time),FIRE_ORB_EVIDENCE_SAMPLES.map(([time])=>time));
 assert.deepEqual([fire.timing.samples[0].time,fire.timing.samples.at(-1)!.time],[0,3]);
 for(let i=1;i<fire.timing.samples.length;i++)assert.ok(fire.timing.samples[i].time>fire.timing.samples[i-1].time);
 for(const required of [FIRE_ORB_TIMES.lastFlight,FIRE_ORB_TIMES.impact,FIRE_ORB_TIMES.flashPeak,FIRE_ORB_TIMES.spread,.80,FIRE_ORB_TIMES.burnPeak])assert.ok(fire.timing.samples.some(sample=>sample.time===required),`missing ${required}`);
});
