import {readFile,writeFile,mkdir,cp,readdir} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'../..'),artifact=resolve(root,'../../.local/artifacts/terrain-shape-target-04');
const hash=b=>createHash('sha256').update(b).digest('hex');
await mkdir(artifact,{recursive:true});
const files=['map.schema.json','agent-brief.md','README.md','tsconfig.json'];
for(const dir of ['src','scripts','tests'])for(const file of await readdir(resolve(root,dir)))if(/\.(ts|mjs)$/.test(file))files.push(dir+'/'+file);
const sources=[];for(const file of files){const b=await readFile(resolve(root,file));const dest=resolve(artifact,'source-snapshot',file);await mkdir(resolve(dest,'..'),{recursive:true});await writeFile(dest,b);sources.push({path:file,sha256:hash(b)});}
for(const file of await readdir(import.meta.dirname))if(/\.(json|mjs|html|md)$/.test(file))await cp(resolve(import.meta.dirname,file),resolve(artifact,file));
const texture=hash(await readFile(resolve(root,'src/textures.ts'))),frozen=hash(await readFile(resolve(root,'iterations/target-01/baseline/textures.ts')));
const manifest={targetSha256:hash(await readFile(resolve(root,'../results/2026-11-28/cave-octopath-study/paintover-v1.png'))),materialSourceSha256:texture,frozenMaterialSha256:frozen,materialUnchanged:texture===frozen,sources,artifactRoot:relative(resolve(root,'../..'),artifact),note:'Source snapshot preserves this experiment independently of future edits. See commands.md for regeneration.'};
await writeFile(resolve(import.meta.dirname,'identity.json'),JSON.stringify(manifest,null,2)+'\n');await writeFile(resolve(artifact,'identity.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({sourceFiles:sources.length,materialUnchanged:manifest.materialUnchanged}));
