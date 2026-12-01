import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import './loader.js';

// Execute the actual renderer selection/sort and point-set setter, without a GPU.
const source = readFileSync(new URL('./renderer.js', import.meta.url), 'utf8');
const sort = source.slice(source.indexOf('function sort(){'), source.indexOf('function tex('));
const setter = source.slice(source.indexOf('function setPointSet('), source.indexOf('function setMode('));
const coordinates = [[-1, 0, 1], [1, 0, 2], [0, 0, 3], [-2, 0, 4], [2, 0, 5]];
const points = new Float32Array(coordinates.length * 18);
coordinates.forEach((xyz, index) => points.set(xyz, index * 18));
const frozen = Array.from(points);
const context = vm.createContext({ P: points, N: 5, Z: 18, baselineN: 3, pointSet: 'expanded', half: 'all', cape: true, capeMask: null,
  dirty: false, visibleN: 0, IB: {}, selected: [],
  G: { ARRAY_BUFFER: 1, bindBuffer() {}, bufferSubData(_target, _offset, ids) { context.selected = Array.from(ids); } },
  basis: () => ({position: [0, 0, 0], forward: [0, 0, 1]}), syncControls() {}, nextRender: () => Promise.resolve(true) });
vm.runInContext(sort + setter, context);
for (const [pointSet, half, expected] of [
  ['baseline', 'all', [2, 1, 0]], ['expanded', 'all', [4, 3, 2, 1, 0]],
  ['baseline', 'screenLeft', [2, 0]], ['expanded', 'screenLeft', [3, 2, 0]],
  ['baseline', 'screenRight', [2, 1]], ['expanded', 'screenRight', [4, 2, 1]],
]) {
  context.half = half;
  await context.setPointSet(pointSet);
  assert.equal(context.dirty, true);
  context.sort();
  assert.deepEqual(context.selected, expected);
  assert.equal(context.visibleN, expected.length);
  assert.equal(context.dirty, false);
}
assert.throws(() => context.setPointSet('invalid'), /unknown point set/);
assert.deepEqual(Array.from(context.P), frozen, 'selection does not edit point rows');
console.log('point-count selection PASS: exact prefix, both halves/centreline, depth order, selected draw count');
