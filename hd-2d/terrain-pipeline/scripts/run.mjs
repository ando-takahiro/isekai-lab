import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..'), args = process.argv.slice(2);
if (args.length > 2) throw Error('usage: run.mjs [map.json] [output-directory]');
const input = resolve(args[0] ?? resolve(root, 'examples/cave.agent.json'));
const output = resolve(args[1] ?? resolve(root, 'generated'));
for (const [script,params] of [
  ['compile.mjs',[input,output]],
  ['build.mjs',[input,resolve(output,'viewer.html')]],
]) {
  const result = spawnSync(process.execPath, [resolve(import.meta.dirname,script),...params], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('Mesh, heightmaps and standalone viewer are ready. Material textures are generated when the viewer opens.');
