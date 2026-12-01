import test from 'node:test';
import assert from 'node:assert/strict';
import { fireFlightShellLayout, fireShellAnchor, fireShellLayout, fireShellWorldBounds } from '../src/fire-shell.ts';
import { FIRE_ORB_BURN_FLOOR_Y } from '../src/math.ts';

test('dual fire shells are finite, nested, and use distinct flow directions',()=>{
 const [inner,outer]=fireShellLayout(2);
 assert.equal(inner.role,'orb-fire-shell-inner');
 assert.equal(outer.role,'orb-fire-shell-outer');
 for(let axis=0;axis<3;axis++) assert.ok(outer.diameters[axis]!>inner.diameters[axis]!);
 assert.ok(inner.flow*outer.flow<0);
 assert.ok([...inner.diameters,...outer.diameters,inner.flow,outer.flow].every(Number.isFinite));
});
test('flight shells are at most half the R9 size on every axis',()=>{
 const shells=fireFlightShellLayout(2),r9=[[.88,.56,.56],[1.15,.72,.72]];
 shells.forEach((shell,index)=>shell.diameters.forEach((diameter,axis)=>assert.ok(diameter<=r9[index]![axis]!*.5)));
});
test('full-height shells remain floor anchored and cover boots through helmet',()=>{
 const full=fireShellAnchor();assert.equal(full.x,-.35);assert.ok(Math.abs(full.y-.15)<1e-12);assert.equal(full.z,0);
 for(const shell of fireShellLayout(2)){
  const bounds=fireShellWorldBounds(shell);
  assert.ok(bounds.minimum[1]<FIRE_ORB_BURN_FLOOR_Y);
  assert.ok(bounds.maximum[1]>1.3);
  assert.equal(bounds.floorY,FIRE_ORB_BURN_FLOOR_Y);
 }
 for(const scale of [.45,.58,1]){
  const anchor=fireShellAnchor(scale),bottom=anchor.y-fireShellLayout(2)[0]!.diameters[1]*scale/2;
  assert.ok(bottom<FIRE_ORB_BURN_FLOOR_Y,'scaled geometry must still cross the fixed floor');
 }
});
