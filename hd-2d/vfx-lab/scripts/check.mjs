import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';
import { entries } from '../src/catalog.ts';

const lab = resolve(import.meta.dirname, '..');
const html = await readFile(resolve(lab, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(x => x[1]);
assert.ok(scripts.length > 0, 'standalone bundle is present');
for (const script of scripts) new Script(script);
assert.equal(/<script[^>]+src\s*=/i.test(html), false, 'no external script dependency');
assert.equal(/<link[^>]+rel=["']stylesheet/i.test(html), false, 'styles are embedded');
assert.equal(/@import\s|url\(\s*["']?https?:/i.test(html), false, 'no remote CSS resource');
assert.equal(new Set(entries.map(x => x.id)).size, 16, '16 unique experiments');
const families = new Map();
for (const e of entries) families.set(e.family, (families.get(e.family) ?? 0) + 1);
assert.equal(families.size, 8, '8 distinct families');
assert.ok([...families.values()].every(n => n === 2), 'two methods per family');
const manifest = JSON.parse(await readFile(resolve(lab, 'assets', 'manifest.json'), 'utf8'));
for (const asset of manifest.assets) {
  const bytes = await readFile(resolve(lab, 'assets', asset.path));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, `asset hash: ${asset.path}`);
  const provenance = JSON.parse(await readFile(resolve(lab, 'assets', asset.provenance), 'utf8'));
  assert.ok(provenance.prompt || provenance.sourceURL, `asset provenance: ${asset.path}`);
  assert.ok(html.includes(bytes.toString('base64')), `asset embedded: ${asset.path}`);
}
assert.equal(/\/Users\//.test(html), false, 'no personal absolute path in deliverable');
console.log(JSON.stringify({ status: 'passed', experiments: entries.length, families: families.size, embeddedAssets: manifest.assets.length, htmlBytes: Buffer.byteLength(html), checks: ['bundle parse', 'embedded script/style resources', 'catalog coverage', 'asset provenance and embedding', 'no personal paths'], limit: 'Static package checks do not establish rendered appearance, GPU speed, or actual runtime network behavior.' }, null, 2));
