import {readFile,writeFile} from 'node:fs/promises';
import {sampleCaveAir} from '../../src/cave-volume.ts';
const spec=JSON.parse(await readFile(new URL('cave-ledges.agent.json',import.meta.url))),cave=spec.layers.find(l=>l.type==='cave-volume'),view=spec.sceneView,eye=view.perspective.position,sub=(a,b)=>a.map((n,i)=>n-b[i]),dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0),norm=a=>a.map(n=>n/Math.hypot(...a)),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],forward=norm(sub(view.target,eye)),right=norm(cross([0,1,0],forward)),up=cross(forward,right),field=p=>sampleCaveAir(cave,...p,spec.seed),tangent=Math.tan(view.perspective.fov/2);
const shelves=[];
for(const mass of cave.rockMasses.filter(m=>m.id!=='right-river-divide')){
 const centre=mass.footprint.reduce((s,p)=>s.map((n,i)=>n+p[i]/mass.footprint.length),[0,0]),visible=[];
 for(const corner of [...mass.footprint,centre])for(const t of [.25,.5,.75]){
  const point=[centre[0]+(corner[0]-centre[0])*t,mass.top+.2,centre[1]+(corner[1]-centre[1])*t];
  if(field(point)>=0||field([point[0],mass.top-.5,point[2]])<=0)continue;
  const relative=sub(point,eye),depth=dot(relative,forward),x=dot(relative,right)/(depth*tangent*1280/720),y=dot(relative,up)/(depth*tangent);if(depth<=0||Math.abs(x)>1||Math.abs(y)>1)continue;
  const length=Math.hypot(...relative);let blocked=false;
  for(let distance=.15;distance<length-.4;distance+=.2)if(field(eye.map((n,i)=>n+relative[i]*distance/length))>=0){blocked=true;break;}
  if(!blocked)visible.push({point,pixel:[+(640*(1+x)).toFixed(1),+(360*(1-y)).toFixed(1)]});
 }
 shelves.push({id:mass.id,top:mass.top,visibleSamples:visible.length,visible});
}
const report={status:shelves.filter(s=>s.visibleSamples>0).length>=3?'passed':'failed',scope:'Sampled line of sight to ledge upper faces at default landscape camera; actual image review remains authoritative.',shelves,visibleShelfCount:shelves.filter(s=>s.visibleSamples>0).length};
await writeFile(new URL('ledge-check.json',import.meta.url),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,shelves:shelves.map(({visible,...s})=>s)}));if(report.status!=='passed')process.exitCode=1;
