import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const here=import.meta.dirname, width=112,depth=128,tileSize=.5;
const old=JSON.parse(await readFile(resolve(here,'../target-08/cave-control.agent.json')));
const alpha=-2,yaw=Math.atan2(Math.cos(alpha),-Math.sin(alpha));
const R=[-Math.sin(alpha),Math.cos(alpha)],F=[-Math.cos(alpha),-Math.sin(alpha)];
const point=(u,y,d)=>[+(21+u*R[0]+d*F[0]).toFixed(4),y,+(17+u*R[1]+d*F[1]).toFixed(4)];
const chamber=(id,u,d,halfX,halfDepth,floor,roof,roundness)=>({id,center:point(u,(floor+roof)/2,d),halfSize:[halfX,(roof-floor)/2,halfDepth],roundness,yaw});
const volume={
 id:'cave-rock',type:'cave-volume',domain:{min:[2,-17,1],max:[54,14,62]},voxelSize:.65,chunkSize:5,
 blend:.45,warp:{amplitude:.35,scale:3.6},materials:{floor:3,wall:1,ceiling:1},
 chambers:[
  chamber('landing-chamber',0,0,16,10.5,.65,9.8,1.7),
  chamber('left-recess',-8,15,8.5,8,-1.8,8.6,1.6),
  chamber('right-gallery',9,18,8.8,7,-2.8,9.1,1.3),
  chamber('lower-left-chamber',-6,29,9.5,8,-4.4,7.8,1.7),
  chamber('lower-right-chamber',6,32,8.2,9,-5.8,7.2,1.5),
  chamber('distant-turn',0,39,8,6,-7.2,6.5,1.6),
 ],
 rifts:[
  {id:'descending-main-chasm',path:[point(1,-5,5),point(-1,-5,14),point(1,-5,23),point(-2,-5,32),point(0,-5,39)],radii:[3.1,10,3.1]},
  {id:'left-fracture',path:[point(-3,-4,13),point(-10,-5,20),point(-11,-6,28)],radii:[1.35,6,1.35]},
  {id:'river-cut',path:[[10,-2,14.9],[18,-2,14.9],[26,-2,14.9],[34,-2,14.9]],radii:[2.5,4,2.5]},
 ],
};
function expand(layer){
 const out=structuredClone(layer);if(layer.type==='objects')return out;
 out.tiles=Array(width*depth).fill(0);
 for(let z=0;z<old.depth;z++)for(let x=0;x<old.width;x++)out.tiles[z*width+x]=layer.tiles[z*old.width+x];
 if(layer.type==='terrain')out.heights=Array.from({length:(width+1)*(depth+1)},(_,i)=>layer.heights[Math.min(old.depth,Math.floor(i/(width+1)))*(old.width+1)+Math.min(old.width,i%(width+1))]);
 return out;
}
const stone=expand(old.layers.find(l=>l.id==='03-supported-stone-landing'));
const objects=expand(old.layers.find(l=>l.type==='objects'));
const water={id:'river-water',type:'water',level:-.12,tiles:Array.from({length:width*depth},(_,i)=>{const x=(i%width+.5)*tileSize,z=(Math.floor(i/width)+.5)*tileSize;return x>10.5&&x<33.5&&z>12.9&&z<16.9?1:0;})};
// Refine water against the same air field after the runtime is available.
try{const{sampleCaveAir}=await import('../../src/cave-volume.ts');water.tiles=water.tiles.map((v,i)=>v&&sampleCaveAir(volume,(i%width+.5)*tileSize,water.level,(Math.floor(i/width)+.5)*tileSize,old.seed)<0?1:0);}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
const spec={version:1,name:'洞窟の渡り場 · 岩体を空洞と亀裂で掘る',width,depth,tileSize,seed:old.seed,
 sceneView:{...old.sceneView,cutaway:{focus:point(0,.65,12),radius:10.5}},layers:[volume,stone,water,objects]};
await writeFile(resolve(here,'cave-volume.agent.json'),JSON.stringify(spec)+'\n');
const fixture={version:1,name:'連結した空洞の境界試験',width:16,depth:16,tileSize:.5,seed:old.seed,
 sceneView:{target:[4,3,4],alpha:-2,beta:1.1,height:12,cutaway:{focus:[4,2,4],radius:3}},
 layers:[{id:'cavity-fixture',type:'cave-volume',domain:{min:[0,0,0],max:[8,8,8]},voxelSize:.4,chunkSize:2,blend:.2,
 chambers:[{id:'room-a',center:[3,3,4],halfSize:[2,2,2],roundness:.6},{id:'room-b',center:[5,4,4],halfSize:[1.5,2,1.8],roundness:.5}],rifts:[{id:'connecting-crack',path:[[3,3,4],[5,4,4]],radii:[.7,1,.7]}],materials:{floor:3,wall:1,ceiling:1}}]};
await writeFile(resolve(here,'cavity.fixture.json'),JSON.stringify(fixture)+'\n');
console.log(JSON.stringify({chambers:volume.chambers.length,rifts:volume.rifts.length,voxelSize:volume.voxelSize,domain:volume.domain,layers:spec.layers.length}));
