import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import './loader.js';

const { create, validate } = globalThis.PaintViewerLoader;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mNk+M/wHwAF/gL+3MxZ5wAAAABJRU5ErkJggg==';
const HASH = 'a'.repeat(64);

function payload(name = 'default') {
  const point = new Float32Array(18);
  point[3] = 1;
  point[10] = 1;
  point[14] = 1;
  return {
    schema: 'isekai.paint-viewer', version: 1, name, vertices: 1, pointStride: 18,
    pointsBase64: Buffer.from(new Uint8Array(point.buffer)).toString('base64'),
    fovDegrees: 49.1,
    charts: { hair: { y_min: -1, y_max: 1, center_xz: [0, 0], radii_xz: [1, 1] }, cape: { y_min: -1, y_max: 1 } },
    images: { hairAtlas: PNG, capeAtlas: PNG, hairCoverage: PNG, capeCoverage: PNG },
    hashes: { geometry: HASH, pointAttributes: HASH, manifest: HASH, hairAtlas: HASH, capeAtlas: HASH, hairCoverage: HASH, capeCoverage: HASH },
    viewConfig: { initialHalf: 'screen-left', initialMode: 'shape', initialCamera: { yaw: 315, pitch: -25, radius: 1.5, target: [0, 0, 0] } },
  };
}

function rewritePoint(data, change) {
  const bytes = Buffer.from(data.pointsBase64, 'base64');
  const copy = new Uint8Array(bytes);
  const points = new Float32Array(copy.buffer);
  change(points);
  data.pointsBase64 = Buffer.from(copy).toString('base64');
}

function meshPayload() {
  const encode = (Type, values) => Buffer.from(new Type(values).buffer).toString('base64');
  return {schema:'isekai.mesh-viewer', version:1, name:'mesh', vertices:3, triangles:1,
    fovDegrees:49.1, positionsBase64:encode(Float32Array,[0,0,0,1,0,0,0,1,0]),
    normalsBase64:encode(Float32Array,[0,0,1,0,0,1,0,0,1]),
    colorsBase64:encode(Float32Array,[1,0,0,1,0,0,1,0,0]),
    indicesBase64:encode(Uint32Array,[0,1,2]), sourceHashes:{meshNpZ:HASH,positions:HASH,faces:HASH}};
}
{
  validate(meshPayload());
  for (const mutate of [
    x => x.vertices=4, x => x.sourceHashes.faces='missing',
    x => x.indicesBase64=Buffer.from(new Uint32Array([0,1,3]).buffer).toString('base64'),
    x => x.indicesBase64=Buffer.from(new Uint32Array([0,0,1]).buffer).toString('base64'),
    x => x.normalsBase64=Buffer.from(new Float32Array(9).buffer).toString('base64'),
    x => x.positionsBase64=Buffer.from(new Float32Array([0,0,0,1,0,0,2,0,0]).buffer).toString('base64'),
    x => x.colorsBase64=Buffer.from(new Float32Array([NaN,0,0,1,0,0,1,0,0]).buffer).toString('base64'),
    x => x.viewConfig={initialHalf:'all',initialMode:'shape',initialCamera:{yaw:0,pitch:0,radius:0,target:[0,0,0]}},
  ]) { const bad=meshPayload(); mutate(bad); assert.throws(()=>validate(bad)); }
}

{
  const comparison = payload('point comparison');
  const row = Buffer.from(comparison.pointsBase64, 'base64');
  comparison.vertices = 2;
  comparison.pointsBase64 = Buffer.concat([row, row]).toString('base64');
  comparison.pointCountComparison = { baselineCount: 1, baselineLabel: '標準', expandedLabel: '除外なし' };
  validate(comparison, atob);
  for (const baselineCount of [-1, 0, 1.5, 2, 3]) {
    assert.throws(() => validate({ ...comparison, pointCountComparison: { ...comparison.pointCountComparison, baselineCount } }, atob), /点数比較設定/);
  }
  assert.throws(() => validate({ ...comparison, pointCountComparison: { ...comparison.pointCountComparison, expandedLabel: 2 } }, atob), /点数比較設定/);
  comparison.capeMaskBase64 = Buffer.from([0, 1]).toString('base64');
  comparison.focusViews = [{ label: '欠損部', yaw: 20, pitch: -10, radius: 1.2, target: [0, 0, 0] }];
  validate(comparison, atob);
  assert.throws(() => validate({ ...comparison, capeMaskBase64: Buffer.from([2, 0]).toString('base64') }, atob), /ケープマスクの値/);
  assert.throws(() => validate({ ...comparison, capeMaskBase64: Buffer.from([0]).toString('base64') }, atob), /ケープマスクの長さ/);
  assert.throws(() => validate({ ...comparison, focusViews: [{ ...comparison.focusViews[0], target: [0, 0] }] }, atob), /注目視点/);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
  return { promise, resolve, reject };
}

function renderer(camera = { yaw: 45, pitch: 0, radius: 1.5, target: [0, 0, 0] }, manualReady = false, manualCamera = false) {
  const ready = deferred();
  const rendered = deferred();
  const calls = [];
  const value = {
    ready: ready.promise,
    disposed: false,
    calls,
    snapshot: () => ({ ready: true, camera: structuredClone(camera), mode: 'shape', half: 'screenLeft', coverage: false, cssSize: [800, 600], framebuffer: [1280, 960], aspectStretch: 1 }),
    setCamera: (...args) => { calls.push(args); camera = { yaw: args[0], pitch: args[1], radius: args[2], target: [...args[3]] }; return manualCamera ? rendered.promise : Promise.resolve(true); },
    setViewState: (state) => { calls.push(structuredClone(state)); camera = structuredClone(state.camera); return manualCamera ? rendered.promise : Promise.resolve(true); },
    dispose: () => { value.disposed = true; rendered.resolve(false); if (manualReady) ready.reject(Error('disposed')); },
    resolveReady: () => ready.resolve(true),
    resolveCamera: () => rendered.resolve(true),
    setCurrentCamera: (next) => { camera = structuredClone(next); },
  };
  if (!manualReady) ready.resolve(true);
  return value;
}

class FakeImage {
  set src(value) {
    queueMicrotask(() => {
      if (value.endsWith(',HANG')) return;
      if (value.endsWith(',AAAA')) this.onerror?.(Error('bad png'));
      else { this.naturalWidth = 1; this.naturalHeight = 1; this.onload?.(); }
    });
  }
}

function harness(renderers, presets = [], timeoutMs = 1000) {
  const elements = {
    stage: { children: [], appendChild(frame) { this.children.push(frame); frame.parent = this; } },
    dataset: { textContent: '' }, message: { textContent: '' }, open: {}, reset: {},
    'preset-buttons': { children: [], appendChild(button) { this.children.push(button); }, querySelectorAll() { return this.children; } },
  };
  const frames = [];
  const document = {
    getElementById: (id) => elements[id],
    createElement: (tag) => {
      if (tag === 'button') return { dataset: {}, textContent: '', classList: { toggle() {} } };
      assert.equal(tag, 'iframe');
      const rendererApi = renderers.shift();
      assert.ok(rendererApi, 'a fake renderer must be supplied');
      const frame = {
        contentWindow: {}, className: '', removed: false,
        remove() { this.removed = true; if (this.parent) this.parent.children = this.parent.children.filter((item) => item !== this); },
        set srcdoc(value) {
          this._srcdoc = value;
          // Model Safari's initial about:blank load before the real srcdoc.
          queueMicrotask(() => {
            this.onload?.();
            this.contentWindow.__allViewPaint = rendererApi;
            queueMicrotask(() => this.onload?.());
          });
        },
      };
      frames.push(frame);
      return frame;
    },
  };
  const api = create({ document, Image: FakeImage, shell: '<payload>__PAYLOAD__</payload>', meshShell: '<mesh>__PAYLOAD__</mesh>', defaultData: payload(), presets, atob, timeoutMs });
  return { api, elements, frames };
}

// A browser decoder that never settles must fail this transaction instead of
// leaving the visible dataset on an endless loading badge.
{
  const initial = renderer();
  const h = harness([initial], [], 10);
  await settle();
  const hanging = payload('hanging png'); hanging.images.hairAtlas = 'data:image/png;base64,HANG';
  assert.equal(await h.api.load(hanging), false);
  assert.equal(h.api.snapshot().dataset, 'default');
  assert.match(h.elements.message.textContent, /PNGの復号がタイムアウト/);
}

// RAW-only payloads must be physically unable to select material paint and
// must prove the exact source PLY hash used for their portable rows.
{
  const raw = payload('raw');
  rewritePoint(raw, (p) => { p[14] = 0; p[4] = p[15] = .25; p[5] = p[16] = .5; p[6] = p[17] = .75; });
  raw.rawOnly = true; raw.rawSourcePlySha256 = HASH;
  validate(raw, atob);
  const material = structuredClone(raw); rewritePoint(material, (p) => { p[14] = 1; });
  assert.throws(() => validate(material, atob), /RAW専用/);
  assert.throws(() => validate({ ...raw, rawSourcePlySha256: 'b'.repeat(64) }, atob), /RAW元PLY/);
  assert.throws(() => validate({ ...raw, rawOnly: 'yes' }, atob), /rawOnly設定/);
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

// Mesh needs no PNG decoding; mixed geometry swaps retain the same camera and
// half/mode transaction and reject malformed candidates without replacement.
{
  const initial=renderer(), mesh=renderer(), gs=renderer();
  const h=harness([initial,mesh,gs]); await settle();
  const camera={yaw:270,pitch:-25,radius:.62,target:[-.17,.18,0]};
  initial.setCurrentCamera(camera);
  assert.equal(await h.api.load(meshPayload()),true);
  assert.ok(h.frames[1]._srcdoc.startsWith('<mesh>'));
  assert.deepEqual(mesh.calls[0].camera,camera);
  assert.equal(mesh.calls[0].half,'screenLeft');
  assert.equal(initial.disposed,true);
  const bad=meshPayload(); bad.triangles=2;
  assert.equal(await h.api.load(bad),false);
  assert.equal(h.api.snapshot().dataset,'mesh');
  assert.equal(mesh.disposed,false);
  assert.equal(await h.api.load(payload('GS again')),true);
  assert.ok(h.frames[2]._srcdoc.startsWith('<payload>'));
  assert.deepEqual(gs.calls[0].camera,camera);
  assert.equal(mesh.disposed,true);
}

// Embedded preset swaps use the exact same transaction and retain renderer state.
{
  const initial = renderer();
  const old = renderer();
  const oldData = payload('old preset');
  const h = harness([initial, old], [{ id: 'old-stage1', label: '旧GS', data: oldData }]);
  await settle();
  assert.equal(await h.api.loadPreset('old-stage1'), true);
  assert.equal(h.api.snapshot().dataset, 'old preset');
  assert.deepEqual(old.calls[0], { camera: { yaw: 45, pitch: 0, radius: 1.5, target: [0, 0, 0] }, half: 'screenLeft', mode: 'shape', coverage: false });
  assert.equal(await h.api.loadPreset('missing'), false);
}

// Runtime validation covers the imported binary rather than only source text.
assert.equal(validate(payload()).name, 'default');
for (const mutate of [
  (x) => { x.schema = 'wrong'; },
  (x) => { x.vertices = 2; },
  (x) => rewritePoint(x, (p) => { p[14] = 4; }),
  (x) => rewritePoint(x, (p) => { p[10] = 0; }),
  (x) => rewritePoint(x, (p) => { p[7] = 31; }),
  (x) => rewritePoint(x, (p) => { p[0] = Number.NaN; }),
  (x) => { x.images.hairAtlas = 'https://example.invalid/a.png'; },
  (x) => { delete x.hashes.geometry; },
]) {
  const bad = payload('bad'); mutate(bad); assert.throws(() => validate(bad));
}

// Failed image decoding retains the current dataset and creates no GPU frame.
{
  const initial = renderer();
  const h = harness([initial]);
  await settle();
  const bad = payload('bad png'); bad.images.hairAtlas = 'data:image/png;base64,AAAA';
  assert.equal(await h.api.load(bad), false);
  assert.equal(h.api.snapshot().dataset, 'default');
  assert.equal(h.frames.length, 1);
  assert.match(h.elements.message.textContent, /PNGを復号できません/);
}

// Promotion waits for renderer.ready and the camera-restored frame.
{
  const initial = renderer();
  const candidate = renderer(undefined, true, true);
  const h = harness([initial, candidate]);
  await settle();
  const wanted = { yaw: 123, pitch: -17, radius: 2.25, target: [0.1, 0.2, 0.3] };
  initial.setCurrentCamera(wanted);
  const loading = h.api.load(payload('<alternate>'));
  await settle();
  assert.equal(h.frames[1].className, 'candidate');
  assert.equal(h.api.snapshot().dataset, 'default');
  candidate.resolveReady();
  await settle();
  assert.equal(h.api.snapshot().dataset, 'default');
  assert.deepEqual(candidate.calls[0], { camera: wanted, half: 'screenLeft', mode: 'shape', coverage: false });
  candidate.resolveCamera();
  assert.equal(await loading, true);
  assert.equal(h.api.snapshot().dataset, '<alternate>');
  assert.equal(h.elements.dataset.textContent, '<alternate>');
  assert.equal(initial.disposed, true);
  assert.equal(h.frames[1].className, 'active');
  assert.deepEqual(h.api.snapshot().renderer.cssSize, [800, 600]);
  assert.equal(h.api.snapshot().renderer.aspectStretch, 1);
  assert.equal(h.api.snapshot().renderer.mode, 'shape');
  assert.equal(h.api.snapshot().renderer.half, 'screenLeft');
}

// A failed latest request cancels an older staged frame, but keeps active data.
{
  const initial = renderer();
  const stale = renderer(undefined, true);
  const h = harness([initial, stale]);
  await settle();
  const oldRequest = h.api.load(payload('stale'));
  await settle();
  const badLatest = payload('invalid latest'); badLatest.schema = 'wrong';
  assert.equal(await h.api.load(badLatest), false);
  stale.resolveReady();
  assert.equal(await oldRequest, false);
  assert.equal(h.api.snapshot().dataset, 'default');
  assert.equal(stale.disposed, true);
  assert.match(h.elements.message.textContent, /対応していないスキーマ/);
}

// One focused static invariant remains for math requiring a real WebGL context.
const rendererSource = readFileSync(new URL('./renderer.js', import.meta.url), 'utf8');
assert.match(rendererSource, /q=Math\.min\(devicePixelRatio\|\|1,2,1280\/cw,1280\/ch\)/);
assert.match(rendererSource, /WEBGL_lose_context/);
assert.match(rendererSource, /half==="screenLeft"&&x<=0/);
assert.match(rendererSource, /half==="screenRight"&&x>=0/);
assert.match(rendererSource, /vec3\(\.78,\.80,\.82\)\*r\.a\+checker\*\(1\.-r\.a\)/);
const shaderHash = (name) => createHash('sha256').update(rendererSource.match(new RegExp('const ' + name + '=`([\\s\\S]*?)`;'))[1]).digest('hex');
// VS intentionally changed for native-parity close-camera Jacobian clamping,
// z<=.01 rejection and max-viewport radius rejection. Other shaders stay frozen.
assert.equal(shaderHash('VS'), '50331e806f6a13857a7bb89b9f5dfb2bc444ac005c1cf22d08d1198dcdbd5ed3');
assert.equal(shaderHash('FS'), 'b08db0a6a9fc0324c9a96d88edf87de38d73616f3409560a11e35609b12b77b6');

// RAW-only label normalization must not make a MutationObserver feed its own
// text mutation forever (this blocked Safari before the first iframe frame).
{
  const builder = readFileSync(new URL('./build_paint_viewer.py', import.meta.url), 'utf8');
  const rawUi = builder.match(/RAW_ONLY_UI = r'''([\s\S]*?)'''/)[1];
  const watchers = [];
  let writes = 0;
  const colour = { _text: 'Rawを見る', onclick: null, get textContent() { return this._text; }, set textContent(value) {
    writes += 1; this._text = value; queueMicrotask(() => watchers.forEach((watch) => watch()));
  } };
  const document = { querySelector: (selector) => selector === '#toggle-mode' ? colour : { hidden: false }, createElement: () => ({ className: '', textContent: '' }) };
  const context = vm.createContext({ window: { __ALL_VIEW_INPUT__: { rawOnly: true }, __allViewPaint: { setMode() {}, setViewState() {} } }, document,
    MutationObserver: class { constructor(callback) { this.callback = callback; } observe() { watchers.push(this.callback); } } });
  // header is the only selector that needs appendChild in this isolated DOM.
  document.querySelector = (selector) => selector === '#toggle-mode' ? colour : selector === 'header' ? { appendChild() {} } : { hidden: false };
  vm.runInContext(rawUi, context);
  await settle();
  assert.equal(colour.textContent, '元の色');
  assert.equal(writes, 1, 'observer must settle after its own label update');
}
console.log('paint viewer loader execution: PASS (validation/PNG/ready/camera/race/aspect-controls/dispose)');
