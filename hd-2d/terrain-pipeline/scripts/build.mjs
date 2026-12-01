import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { validateMap } from '../src/compile.ts';
const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
if (args.length > 2) throw Error('usage: build.mjs [map.json] [output.html]');
const mapPath = resolve(args[0] ?? resolve(root, 'examples/cave.agent.json'));
validateMap(JSON.parse(await readFile(mapPath, 'utf8')));
const bundled = await build({
  entryPoints: [resolve(root, 'src/entry.ts')], bundle: true, format: 'iife',
  platform: 'browser', target: 'es2022', minify: true, legalComments: 'inline', write: false,
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.jpeg': 'dataurl' },
  plugins: [{ name: 'authored-map', setup(builder) {
    builder.onResolve({ filter: /cave\.agent\.json$/ }, () => ({ path: mapPath }));
    if (process.env.TERRAIN_TEXTURE_SNAPSHOT) builder.onResolve({ filter: /textures\.ts$/ }, () => ({ path: resolve(process.env.TERRAIN_TEXTURE_SNAPSHOT) }));
  } }],
});
const bundle = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const license = await readFile(resolve(root, '../../node_modules/@babylonjs/core/license.md'), 'utf8');
const hash = createHash('sha256').update(bundle).digest('hex');
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob:; worker-src blob:"><title>洞窟の渡り場 — Terrain Pipeline</title></head><body><template id="third-party-notices">Babylon.js — Apache-2.0\n${license.replace(/</g,'&lt;')}</template><script>${bundle}</script></body></html>`;
const dest = resolve(args[1] ?? resolve(root, '../dist/terrain-pipeline.html'));
await mkdir(dirname(dest), { recursive: true }); await writeFile(dest, html);
console.log(`standalone terrain HTML · ${Buffer.byteLength(html)} bytes · bundle sha256 ${hash.slice(0,16)}`);
