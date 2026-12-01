import {readFile,writeFile,readdir,mkdir,copyFile}from'node:fs/promises';
import {resolve,dirname,relative}from'node:path';
import {createHash}from'node:crypto';
const repo=resolve('.'),here=import.meta.dirname,out=resolve('.local/artifacts/terrain-material-integration-14');
const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
async function files(dir){const a=[];for(const d of await readdir(dir,{withFileTypes:true})){const p=resolve(dir,d.name);if(d.isDirectory())a.push(...await files(p));else a.push(p);}return a;}
const native=JSON.parse(await readFile(resolve(out,'final-captures/manifest.json'),'utf8'));
if(native.status!=='passed')throw Error('Final native validation must pass before freeze');
const assets=JSON.parse(await readFile(resolve(here,'assets.json'),'utf8')).assets;
const sources=[...(await files('hd-2d/terrain-pipeline/src')),...(await files('hd-2d/terrain-pipeline/tests')),...(await files('hd-2d/terrain-pipeline/scripts')),
 resolve('hd-2d/terrain-pipeline/map.schema.json'),resolve('hd-2d/terrain-pipeline/tsconfig.json'),resolve('hd-2d/tsconfig.json'),resolve('tsconfig.json'),resolve('package.json'),resolve('package-lock.json'),
 resolve('hd-2d/src/maps/cave-crafted-parts.ts'),resolve('docs/hd2d-material-report-2026-11-29.md'),resolve('docs/hd2d-material-terrain-handoff-2026-11-29.md'),
 resolve('hd-2d/terrain-pipeline/iterations/target-13/walk-network.json'),resolve('hd-2d/terrain-pipeline/iterations/target-13/walk-check.json'),
 resolve('hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts'),resolve('hd-2d/skills/hd2d-background-map/SKILL.md'),
 ...assets.flatMap(a=>[resolve(a.path),resolve(a.provenance)])];
const sourceSha256={};for(const p of new Set(sources)){const key=relative(repo,p);sourceSha256[key]=await hash(p);const dest=resolve(out,'source',key);await mkdir(dirname(dest),{recursive:true});await copyFile(p,dest);}
const captures={};for(const p of await files(resolve(out,'final-captures')))if(p.endsWith('.png'))captures[relative(out,p)]=await hash(p);
const identity={materialCheckpoint:'ad5c5de',handoffDocsCommit:'d6bc419',geometryCheckpoint:'target13 working source; committed baseline ef264d0',
 targetSha256:await hash('hd-2d/results/2026-11-28/cave-octopath-study/paintover-v1.png'),
 inputSha256:await hash(resolve(here,'cave-integrated.agent.json')),viewerSha256:await hash(resolve(out,'terrain-integrated.html')),reportSha256:await hash(resolve(out,'terrain-integrated-study.html')),
 geometrySha256:native.initial.geometrySha256,objectsSha256:native.initial.objectsSha256,sourceSha256,captures,
 nativeManifestSha256:await hash(resolve(out,'final-captures/manifest.json')),validationSha256:await hash(resolve(here,'validation.json')),
 runtime:{node:process.version,babylon:JSON.parse(await readFile('node_modules/@babylonjs/core/package.json','utf8')).version,esbuild:JSON.parse(await readFile('node_modules/esbuild/package.json','utf8')).version},
 generatedLargeFiles:'Standalone viewer ~25MB is ignored generated output, required to embed5 original texture images and engine for offline use. Rebuild with commands.txt; no new10MiB file is staged.',
 basis:'Fixed handoff light for all looks. Natural materials adapted from original tileable assets; original rock-model UV atlases excluded. Compiler/walkways/camera unchanged; crafted props have preserved nominal support dimensions.'};
await writeFile(resolve(here,'identity.json'),JSON.stringify(identity,null,2)+'\n');
await copyFile('hd-2d/results/2026-11-28/cave-octopath-study/paintover-v1.png',resolve(out,'reference.png'));
for(const p of await files(here)){const dest=resolve(out,'iteration',relative(here,p));await mkdir(dirname(dest),{recursive:true});await copyFile(p,dest);}
await writeFile(resolve(out,'commands.txt'),`From repository root with locked dependencies installed:\nTERRAIN_TEXTURE_SNAPSHOT=hd-2d/terrain-pipeline/iterations/target-01/baseline/textures.ts node hd-2d/terrain-pipeline/scripts/build.mjs hd-2d/terrain-pipeline/iterations/target-14/cave-integrated.agent.json .local/artifacts/terrain-material-integration-14/terrain-integrated.html\nPLAYWRIGHT_MODULE=<playwright-core module> node hd-2d/terrain-pipeline/iterations/target-14/capture-integration.mjs .local/artifacts/terrain-material-integration-14/terrain-integrated.html .local/artifacts/terrain-material-integration-14/final-captures\nnode hd-2d/terrain-pipeline/iterations/target-14/report.mjs\nRestore source/ over a matching project checkout and copy iteration/ to hd-2d/terrain-pipeline/iterations/target-14/ for historical rebuild. iteration/ contains authoreddata/plans/review; source/ preserves code and ownedassets. Built viewer andreport run offline without rebuilding.\n`);
console.log(JSON.stringify({viewer:identity.viewerSha256,geometry:identity.geometrySha256,sources:Object.keys(sourceSha256).length,captures:Object.keys(captures).length}));
