import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {riverFootprint} from '../target-10/water-footprint.mjs';
const here=import.meta.dirname,spec=JSON.parse(await readFile(resolve(here,'../target-11/cave-interior.agent.json'))),cave=spec.layers.find(l=>l.type==='cave-volume');
const alpha=-2,R=[-Math.sin(alpha),Math.cos(alpha)],F=[-Math.cos(alpha),-Math.sin(alpha)],round=n=>+n.toFixed(4),point=(u,y,d)=>[round(21+R[0]*u+F[0]*d),y,round(17+R[1]*u+F[1]*d)],yaw=Math.atan2(R[1],R[0]);
const room=(id,u,d,w,length,floor,roof,roundness)=>({id,center:point(u,(floor+roof)/2,d),halfSize:[w,(roof-floor)/2,length],roundness,yaw});
// Open a connected, deep hall; preserve the complete camera-surrounding chamber.
cave.domain={min:[-18,-29,-25],max:[96,21,134]};cave.voxelSize=1.1;
cave.chambers=[cave.chambers[0],room('great-rift-hall',0,23,24,17,-22,12.5,3.6),room('offset-middle-vault',4,48,22,20,-23,8.8,3.1),room('lower-distant-vault',-2,76,20,22,-24,4.2,2.6)];
cave.rifts.push({id:'distant-bending-opening',path:[point(1,-13,88),point(-3,-13,102),point(4,-13,111)],radii:[5.5,10,6.8]});
const spur=(id,top,outline,bevel,baseExpand)=>({id,footprint:outline.map(([u,d])=>{const p=point(u,0,d);return[p[0],p[2]];}),bottom:-27,top,bevel,baseExpand});
cave.rockMasses=[
 spur('right-river-divide',.65,[[11.5,2],[28,1],[28,12],[13.5,12],[12,9]],.25,1.2),
 spur('left-near-promontory',-1,[[-28,8],[-17,8],[-13,9],[-10,10],[-6,10.5],[-4.5,13],[-7.8,15.5],[-11,16],[-14,20],[-28,20]],.55,3.4),
 spur('right-middle-shelf',-3.5,[[28,18],[17,18],[14,19],[10,19.8],[7,22],[6,24.2],[9,26],[14,27.5],[17,31],[28,31]],.65,3.8),
 spur('left-middle-buttress',-5,[[-28,30],[-18,30],[-14,32],[-10,32.5],[-7,35],[-8,37.5],[-12,38],[-15,42],[-28,43]],.5,4.1),
 spur('right-distant-ledge',-6.5,[[29,42],[20,42],[16,43],[11,45],[7,46.5],[8,49],[12,50.5],[17,54],[29,56]],.7,4.8),
 spur('left-far-step',-8.5,[[-28,57],[-17,58],[-12,61],[-7,62],[-4,65],[-7,68],[-12,69],[-17,74],[-28,74]],.8,4.6),
];
const water=spec.layers.find(l=>l.type==='water'),footprint=riverFootprint(spec,cave,water.level,[21,14.9]);water.tiles=footprint.tiles;
spec.name='洞窟12 · 岩棚と奥の開口';spec.sceneView.locked=false;
await writeFile(resolve(here,'cave-ledges.agent.json'),JSON.stringify(spec)+'\n');
await writeFile(resolve(here,'cave-design.json'),JSON.stringify(cave,null,2)+'\n');
await writeFile(resolve(here,'water-footprint.json'),JSON.stringify(footprint.report,null,2)+'\n');
console.log(JSON.stringify({rooms:cave.chambers.length,spurs:cave.rockMasses.map(m=>({id:m.id,top:m.top})),water:footprint.report,eye:spec.sceneView.perspective.position}));
