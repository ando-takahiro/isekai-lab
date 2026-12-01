import { compileMap } from '../src/compile.ts';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
const args=process.argv.slice(2); const input=resolve(args[0] ?? new URL('../examples/cave.agent.json',import.meta.url).pathname); const output=resolve(args[1] ?? new URL('../generated',import.meta.url).pathname);
if(args.length>2) throw Error('usage: node scripts/compile.mjs [map.json] [output-directory]');
const raw=await readFile(input,'utf8'), spec=JSON.parse(raw), compiled=compileMap(spec);
await mkdir(output,{recursive:true});
await writeFile(resolve(output,'scene.meshes.json'),JSON.stringify(compiled));
let obj='# Terrain surfaces only; objects are descriptors in scene.meshes.json\n', offset=1;
for(const m of Object.values(compiled.meshes)){obj+=`o ${m.id}\n`;for(let i=0;i<m.positions.length;i+=3)obj+=`v ${m.positions.slice(i,i+3).join(' ')}\n`;for(let i=0;i<m.uvs.length;i+=2)obj+=`vt ${m.uvs.slice(i,i+2).join(' ')}\n`;for(let i=0;i<m.normals.length;i+=3)obj+=`vn ${m.normals.slice(i,i+3).join(' ')}\n`;for(let i=0;i<m.indices.length;i+=3)obj+=`f ${[m.indices[i],m.indices[i+2],m.indices[i+1]].map(n=>`${n+offset}/${n+offset}/${n+offset}`).join(' ')}\n`;offset+=m.positions.length/3;}
await writeFile(resolve(output,'terrain.obj'),obj);
// Lossless grayscale PNGs, 16-bit heights and 8-bit occupancy, no imaging dependency.
function crc32(b){let c=0xffffffff;for(const v of b){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function chunk(type,data){const tag=Buffer.from(type),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([tag,data])));return Buffer.concat([len,tag,data,crc]);}
function png(w,h,depth,values){const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=depth;const rowBytes=w*(depth/8),pixels=Buffer.alloc((rowBytes+1)*h);for(let z=0;z<h;z++)for(let x=0;x<w;x++){const p=z*(rowBytes+1)+1+x*(depth/8);if(depth===16)pixels.writeUInt16BE(values[z*w+x],p);else pixels[p]=values[z*w+x];}return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);}
const heightmaps=[];let index=0;
for(const layer of spec.layers){if(layer.type!=='terrain')continue;const vals=layer.heights.filter(v=>v!==null),min=vals.length?Math.min(...vals):0,max=vals.length?Math.max(...vals):0,range=max-min||1,name=`height-${String(index++).padStart(2,'0')}`;await writeFile(resolve(output,`${name}.png`),png(spec.width+1,spec.depth+1,16,layer.heights.map(v=>v===null?0:Math.round((v-min)/range*65535))));await writeFile(resolve(output,`${name}-mask.png`),png(spec.width,spec.depth,8,layer.tiles.map(v=>v?255:0)));heightmaps.push({layer:layer.id,image:`${name}.png`,occupancy:`${name}-mask.png`,sampleSize:[spec.width+1,spec.depth+1],encoding:'16-bit unsigned grayscale, big-endian PNG',decode:'height = min + pixel / 65535 * range',min,range,baseHeight:layer.baseHeight,visible:layer.visible!==false});}
const sourceDigest=createHash('sha256');for(const file of ['../src/contracts.ts','../src/compile.ts','../src/contour.ts'])sourceDigest.update(await readFile(new URL(file,import.meta.url)));
const manifest={version:1,compilerSha256:sourceDigest.digest('hex'),inputSha256:createHash('sha256').update(raw).digest('hex'),compiler:'terrain-pipeline-v1',stats:compiled.stats,warnings:compiled.warnings,heightmaps,outputs:['scene.meshes.json','terrain.obj'],objectExport:'Object descriptors in scene.meshes.json; Both CLI and viewer OBJ export terrain and water only; expanded object geometry remains in the viewer.'};
await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify(manifest,null,2));
