import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import './loader.js';

const source = readFileSync(new URL('./renderer.js', import.meta.url), 'utf8');
const sort = source.slice(source.indexOf('function sort(){'), source.indexOf('function tex('));
const points = new Float32Array(5 * 18);
// IDs 0..2 baseline; IDs 3..4 added.  Cape IDs are 1 and 3.
[[-1, 1], [1, 2], [0, 3], [-2, 4], [2, 5]].forEach(([x, z], id) => points.set([x, 0, z], id * 18));
const context = vm.createContext({ P: points, N: 5, Z: 18, baselineN: 3, pointSet: 'added', half: 'screenLeft', cape: false,
  capeMask: Uint8Array.from([0, 1, 0, 1, 0]), dirty: false, visibleN: 0, IB: {}, selected: [],
  G: { ARRAY_BUFFER: 1, bindBuffer() {}, bufferSubData(_a, _b, ids) { context.selected = [...ids]; } },
  basis: () => ({ position: [0, 0, 0], forward: [0, 0, 1] }) });
vm.runInContext(sort, context);
context.sort();
assert.deepEqual(context.selected, [], 'added + cape hidden + left must intersect before depth sort');
context.cape = true; context.sort();
assert.deepEqual(context.selected, [3], 'only added cape point on left is drawn');
context.half = 'screenRight'; context.sort();
assert.deepEqual(context.selected, [4], 'half intersection leaves only the added right-side point');

// The renderer's wrapper keeps an intended cape state through an unmasked preset.
assert.match(source, /const restoreViewState=state=>\{if\(typeof state\?\.cape==="boolean"\)cape=state\.cape;return setViewState\(state\)\}/);
assert.match(source, /cape,coverage:!!cov/);

const { validate } = globalThis.PaintViewerLoader;
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mNk+M/wHwAF/gL+3MxZ5wAAAABJRU5ErkJggg==';
const row = new Float32Array(18); row[3] = 1; row[10] = 1;
const data = { schema:'isekai.paint-viewer', version:1, name:'x', vertices:1, pointStride:18, pointsBase64:Buffer.from(new Uint8Array(row.buffer)).toString('base64'), fovDegrees:49,
  charts:{hair:{y_min:-1,y_max:1,center_xz:[0,0],radii_xz:[1,1]},cape:{y_min:-1,y_max:1}}, images:{hairAtlas:png,capeAtlas:png,hairCoverage:png,capeCoverage:png}, hashes:Object.fromEntries(['geometry','pointAttributes','manifest','hairAtlas','capeAtlas','hairCoverage','capeCoverage'].map(k=>[k,'a'.repeat(64)])) };
assert.throws(() => validate({ ...data, capeMaskBase64: Buffer.from([0, 1]).toString('base64') }, atob), /ケープマスクの長さ/);
assert.throws(() => validate({ ...data, capeMaskBase64: Buffer.from([2]).toString('base64') }, atob), /ケープマスクの値/);
console.log('repair controls PASS: added/cape/half intersection, cape restoration hook, malformed masks');
