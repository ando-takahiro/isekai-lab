import {readFile,writeFile} from 'node:fs/promises';
import {sampleCaveAir} from '../../src/cave-volume.ts';
const spec=JSON.parse(await readFile(new URL('cave-free-shapes.agent.json',import.meta.url))),cave=spec.layers.find(l=>l.type==='cave-volume'),view=spec.sceneView,eye=view.perspective.position;
const add=(a,b)=>a.map((n,i)=>n+b[i]),scale=(a,n)=>a.map(v=>v*n),sub=(a,b)=>a.map((n,i)=>n-b[i]),norm=a=>scale(a,1/Math.hypot(...a)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],field=p=>sampleCaveAir(cave,...p,spec.seed);
const forward=norm(sub(view.target,eye)),right=norm(cross([0,1,0],forward)),up=cross(forward,right),tangent=Math.tan(view.perspective.fov/2),reports=[];
for(const [width,height] of [[1280,720],[393,852]]){
 const rays=[];let maxNearField=-Infinity;
 for(let v=0;v<9;v++)for(let u=0;u<9;u++){
  const ray=norm(add(forward,add(scale(right,(-1+u/4)*tangent*width/height),scale(up,(1-v/4)*tangent))));
  maxNearField=Math.max(maxNearField,field(add(eye,scale(ray,view.perspective.near))));
  let hit=null;
  for(let distance=.15;distance<view.perspective.far;distance+=.2){const point=add(eye,scale(ray,distance));if(point.some((n,i)=>n<cave.domain.min[i]||n>cave.domain.max[i]))break;if(field(point)>=0){hit={point,distance:+distance.toFixed(2)};break;}}
  rays.push({u,v,hit});
 }
 reports.push({viewport:[width,height],maxNearField,misses:rays.filter(r=>!r.hit).length,rays});
}
const result={status:field(eye)<0&&reports.every(r=>r.misses===0&&r.maxNearField<0)?'passed':'failed',eye,eyeField:field(eye),pitchDegrees:Math.asin(-forward[1])*180/Math.PI,noCutaway:!view.cutaway,noSection:!view.section,reports,limitation:'Source-field ray coverage is sampled, not a replacement for actual image review.'};
await writeFile(new URL('interior-check.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({...result,reports:reports.map(({rays,...rest})=>rest)}));if(result.status!=='passed')process.exitCode=1;
