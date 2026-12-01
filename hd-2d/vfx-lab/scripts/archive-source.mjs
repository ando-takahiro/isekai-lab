import { readFile,writeFile,readdir,mkdir,cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const round=process.argv[2];assert.match(round??'',/^round-\d{3}$/);
const root=resolve(import.meta.dirname,'..'),dir=resolve(root,'results',round),out=resolve(dir,'source');
// A frozen renderer can be archived while the next iteration is being developed.
const sourceRoot=process.argv[3]?resolve(process.argv[3]):root;
const evidence=JSON.parse(await readFile(resolve(dir,'evidence.json'),'utf8'));
async function files(dir,prefix=''){const result=[];for(const x of await readdir(dir,{withFileTypes:true})){if(x.isDirectory())result.push(...await files(resolve(dir,x.name),prefix+x.name+'/'));else if(x.isFile())result.push(prefix+x.name);}return result.sort();}
const assetNames=['arcane-ink','fire-sheet','brush-slash'];
const inputs=[...(await files(resolve(sourceRoot,'src'))).map(x=>'src/'+x),...assetNames.map(x=>'assets/'+x+'.png')];
const hash=createHash('sha256');for(const file of inputs){hash.update(file);hash.update(await readFile(resolve(file.startsWith('src/')?sourceRoot:root,file)));}
assert.equal(hash.digest('hex'),evidence.renderSourceHash,'capture must match current source before archiving');
const viewer=await readFile(resolve(dir,'viewer.html'),'utf8');assert.ok(viewer.includes(evidence.build)&&viewer.includes(evidence.renderSourceHash),'viewer must be the exact captured build');
await mkdir(out,{recursive:true});for(const name of ['src','scripts','tests'])await cp(resolve(sourceRoot,name),resolve(out,name),{recursive:true});
for(const name of ['tsconfig.json','README.md'])await cp(resolve(sourceRoot,name),resolve(out,name==='README.md'?'lab-README.md':name));
await mkdir(resolve(out,'asset-records'),{recursive:true});const manifest=[];
for(const name of assetNames){await cp(resolve(root,'assets',name+'.provenance.json'),resolve(out,'asset-records',name+'.provenance.json'));const bytes=await readFile(resolve(root,'assets',name+'.png'));manifest.push({file:'assets/'+name+'.png',sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,location:'Original licensed asset retained in the lab assets directory.'});}
await writeFile(resolve(out,'asset-records/manifest.json'),JSON.stringify(manifest,null,2)+'\n');
for(const kind of ['plan','references'])await cp(resolve(root,'results',round+'-'+kind+'.json'),resolve(out,kind+'.json'));
const pkg=JSON.parse(await readFile(resolve(root,'../../package.json'),'utf8')),lock=await readFile(resolve(root,'../../package-lock.json'));
await writeFile(resolve(out,'environment.json'),JSON.stringify({node:process.version,dependencies:pkg.devDependencies,lockSha256:createHash('sha256').update(lock).digest('hex'),capturedBuild:evidence.build,renderSourceHash:evidence.renderSourceHash},null,2)+'\n');
await writeFile(resolve(out,'README.md'),`# ${round} render source snapshot\n\nCaptured build: \`${evidence.build}\`. Render source SHA-256: \`${evidence.renderSourceHash}\`.\n\nOpen the sibling \`viewer.html\` for the exact self-contained browser build. The source, scripts and tests are preserved here; the original licensed assets are retained under the lab assets directory and identified by hashes in \`asset-records/manifest.json\`. Restore these files into an isolated copy of the lab using the recorded dependencies, then run \`npm run vfx:build\`, \`npm run vfx:typecheck\`, \`npm run vfx:test\` and \`npm run vfx:check\`.\n\nTo regenerate raw evidence, open the archived viewer and press the explicit research-export button. Raw base64 image exports are kept in ignored local artifacts; individual images and sanitized evidence are retained beside this snapshot. Reproduction depends on browser/GPU behavior and exact captured dimensions. Image equality on a different environment is not promised.\n`);
console.log(JSON.stringify({round,source:'results/'+round+'/source',build:evidence.build,renderSourceHash:evidence.renderSourceHash}));
