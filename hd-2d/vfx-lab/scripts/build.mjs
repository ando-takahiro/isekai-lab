import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root=resolve(import.meta.dirname,'..'), stage=resolve(root,`.stage-${process.pid}-${Date.now()}`), output=resolve(root,'index.html');
async function optional(path, fallback){try{return await readFile(path, 'utf8')}catch{return fallback}}
async function data(path){try{const b=await readFile(path);return `data:image/png;base64,${b.toString('base64')}`}catch{return undefined}}
async function exists(path){try{await access(path);return true}catch{return false}}
async function filesUnder(dir,prefix=''){const out=[];for(const item of await readdir(dir,{withFileTypes:true})){const relative=prefix?`${prefix}/${item.name}`:item.name;if(item.isDirectory())out.push(...await filesUnder(resolve(dir,item.name),relative));else if(item.isFile())out.push(relative);}return out.sort();}
await mkdir(stage,{recursive:true});
try { const thumbRows=await Promise.all(['sigil-vector','sigil-ink','fire-orb','fire-flipbook','lightning-branch','lightning-cage','ice-burst','ice-shatter','heal-helix','heal-petals','portal-vortex','portal-runes','shield-fresnel','shield-impact','slash-ribbon','slash-ink'].map(async id=>[id,await data(resolve(root,'results/thumbnails',`${id}.png`))])); const thumbs=Object.fromEntries(thumbRows.filter((x)=>x[1]));
 const sourceFiles=[...(await filesUnder(resolve(root,'src'))).map(file=>`src/${file}`),'assets/arcane-ink.png','assets/fire-sheet.png','assets/brush-slash.png'];
 const sourceHash=createHash('sha256');for(const file of sourceFiles){sourceHash.update(file);sourceHash.update(await readFile(resolve(root,file)));}const renderSourceHash=sourceHash.digest('hex');
 const review=JSON.parse(await optional(resolve(root,'results/review.json'),'null'));
 const assets={ink:await data(resolve(root,'assets/arcane-ink.png')),fire:await data(resolve(root,'assets/fire-sheet.png')),slash:await data(resolve(root,'assets/brush-slash.png'))};
 const provenance=await Promise.all(['arcane-ink','fire-sheet','brush-slash'].map(async name=>JSON.parse(await readFile(resolve(root,'assets',`${name}.provenance.json`),'utf8'))));
 const resultLinks=[];for(const round of ['round-018','round-017','round-016','round-015','round-014','round-013','round-012','round-011','round-010','round-009','round-008','round-007','round-006','round-005','round-004','round-003','round-002','round-001'])if(await exists(resolve(root,'results',round,'index.html')))resultLinks.push({label:round,href:`results/${round}/index.html`});
 const licenses={babylon:await readFile(resolve(root,'../../node_modules/@babylonjs/core/license.md'),'utf8'),provenance};
 const result=await build({entryPoints:[resolve(root,'src/main.ts')],bundle:true,format:'iife',platform:'browser',target:'es2022',minify:true,write:false,legalComments:'inline',define:{'__VFX_META__':JSON.stringify({build:'pending',renderSourceHash,thumbs,review,assets,licenses,resultLinks})}});
 let js=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'); const id=createHash('sha256').update(js).digest('hex').slice(0,12);js=js.replace('build:"pending"',`build:"${id}"`);const html=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>魔法 VFX 試作標本</title><style>${await readFile(resolve(root,'src/style.css'),'utf8')}</style><body><script>${js}</script></body></html>`;await writeFile(resolve(stage,'index.html'),html);await rename(resolve(stage,'index.html'),output);console.log(`vfx-lab standalone build ${id} (${Object.keys(thumbs).length} thumbnails embedded)`);
} finally {await rm(stage,{recursive:true,force:true});}
