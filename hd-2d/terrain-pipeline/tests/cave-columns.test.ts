import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCaveColumns,caveColumnsToTiled} from '../src/cave-columns.ts';
import type {CaveVolumeLayer} from '../src/contracts.ts';
test('column projection preserves two separated cave air levels and exports their height properties',()=>{
 const layer:CaveVolumeLayer={id:'stacked-air',type:'cave-volume',domain:{min:[0,0,0],max:[4,8,4]},voxelSize:.5,chunkSize:2,chambers:[{id:'low',center:[2,2,2],halfSize:[1.5,1,1.5],roundness:.2},{id:'high',center:[2,6,2],halfSize:[1.5,1,1.5],roundness:.2}],rifts:[]};
 const columns=projectCaveColumns(layer,1,1,.25),c=columns.columns.find(c=>c.x===1&&c.z===1)!;
 assert.equal(c.air.length,2);for(const[v,expected]of [[c.air[0].floor,1],[c.air[0].ceiling,3],[c.air[1].floor,5],[c.air[1].ceiling,7]])assert.ok(Math.abs(v-expected)<1e-4);
 const tmj=caveColumnsToTiled(columns);assert.equal(tmj.layers.length,2);assert.equal(new Set(tmj.layers.flatMap(l=>l.objects.map(o=>o.id))).size,tmj.nextobjectid-1);
 assert.ok(tmj.layers[0].objects.every(o=>o.properties.some(p=>p.name==='floorY')&&o.properties.some(p=>p.name==='ceilingY')));
 assert.throws(()=>projectCaveColumns(layer,1,0),/positive/);assert.throws(()=>projectCaveColumns(layer,1,.001),/budget/);
});
