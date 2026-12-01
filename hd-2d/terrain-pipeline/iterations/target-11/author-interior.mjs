import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {riverFootprint} from '../target-10/water-footprint.mjs';
const here=import.meta.dirname,spec=JSON.parse(await readFile(resolve(here,'../target-10/cave-section.agent.json'))),cave=spec.layers.find(l=>l.type==='cave-volume');
const alpha=-2,R=[-Math.sin(alpha),Math.cos(alpha)],F=[-Math.cos(alpha),-Math.sin(alpha)],round=n=>+n.toFixed(4),point=(u,y,d)=>[round(21+R[0]*u+F[0]*d),y,round(17+R[1]*u+F[1]*d)];
cave.domain={min:[-18,-17,-25],max:[58,20,66]};cave.voxelSize=.85;
// A chamber surrounds the photographer, extending well behind and below the view.
cave.chambers[0]={...cave.chambers[0],id:'surrounding-main-cavern',center:point(0,(.65+10.5)/2,-8),halfSize:[24,(10.5-.65)/2,22],roundness:3};
const shaft=cave.rifts.find(r=>r.id==='descending-main-chasm');
shaft.radii=[5.5,12,5.5];shaft.path=shaft.path.map(([x,y,z],i)=>i===0?point(1,-3,7):[x,-3,z]);
const water=spec.layers.find(l=>l.type==='water'),footprint=riverFootprint(spec,cave,water.level,[21,14.9]);water.tiles=footprint.tiles;
spec.name='洞窟11 · 内部から見渡す低いカメラ';
spec.sceneView={...spec.sceneView,target:point(0,.7,5),locked:true,perspective:{position:point(0,8,-18),fov:.7,near:.15,far:200}};
delete spec.sceneView.section;delete spec.sceneView.cutaway;
await writeFile(resolve(here,'cave-interior.agent.json'),JSON.stringify(spec)+'\n');
await writeFile(resolve(here,'cave-design.json'),JSON.stringify(cave,null,2)+'\n');
await writeFile(resolve(here,'water-footprint.json'),JSON.stringify(footprint.report,null,2)+'\n');
console.log(JSON.stringify({eye:spec.sceneView.perspective.position,target:spec.sceneView.target,room:cave.chambers[0],domain:cave.domain,voxelSize:cave.voxelSize,water:footprint.report}));
