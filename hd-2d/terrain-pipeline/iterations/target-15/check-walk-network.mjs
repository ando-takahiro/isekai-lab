import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {sampleCaveAir} from '../../src/cave-volume.ts';
const here=import.meta.dirname;
const [inputPath=resolve(here,'cave-detail.agent.json'),meshPath=resolve('.local/artifacts/terrain-shape-target-15/generated/scene.meshes.json'),reportPath=resolve(here,'walk-check.json')]=process.argv.slice(2);
const spec=JSON.parse(await readFile(inputPath)),network=JSON.parse(await readFile(resolve(here,'walk-network.json'))),compiled=JSON.parse(await readFile(meshPath)),cave=spec.layers.find(l=>l.type==='cave-volume'),objects=spec.layers.find(l=>l.type==='objects').objects,bins=new Map(),ceilingBins=new Map(),cell=2;
for(const mesh of Object.values(compiled.meshes))if(mesh.material!=='water')for(let i=0;i<mesh.indices.length;i+=3){
 const ids=mesh.indices.slice(i,i+3),p=ids.map(j=>mesh.positions.slice(j*3,j*3+3)),ny=ids.reduce((s,j)=>s+mesh.normals[j*3+1],0)/3,target=ny>.25?bins:ny<-.05?ceilingBins:null;if(!target)continue;
 const minX=Math.floor(Math.min(...p.map(v=>v[0]))/cell),maxX=Math.floor(Math.max(...p.map(v=>v[0]))/cell),minZ=Math.floor(Math.min(...p.map(v=>v[2]))/cell),maxZ=Math.floor(Math.max(...p.map(v=>v[2]))/cell);
 for(let z=minZ;z<=maxZ;z++)for(let x=minX;x<=maxX;x++){const key=x+':'+z;if(!target.has(key))target.set(key,[]);target.get(key).push(p);}
}
const objectTop=(o,x,z)=>{
 const dx=x-o.x,dz=z-o.z,c=Math.cos(o.rotation??0),s=Math.sin(o.rotation??0),u=dx*c+dz*s,v=-dx*s+dz*c;
 if(Math.abs(u)>o.width/2+1e-6||Math.abs(v)>o.depth/2+1e-6)return null;
 if(o.kind==='bridge')return o.y+.08;
 if(o.kind==='stairs'){const n=Math.max(2,Math.round(o.height/.22)),i=Math.min(n-1,Math.floor((v+o.depth/2)/o.depth*n));return o.y+o.height*(i+1)/n;}
 return null;
};
const supportAt=(x,z,expected)=>{
 const values=[];
 for(const [a,b,c]of bins.get(Math.floor(x/cell)+':'+Math.floor(z/cell))??[]){const den=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]);if(Math.abs(den)<1e-10)continue;const u=((b[2]-c[2])*(x-c[0])+(c[0]-b[0])*(z-c[2]))/den,v=((c[2]-a[2])*(x-c[0])+(a[0]-c[0])*(z-c[2]))/den;if(u>=-1e-6&&v>=-1e-6&&u+v<=1+1e-6)values.push(u*a[1]+v*b[1]+(1-u-v)*c[1]);}
 for(const object of objects){const top=objectTop(object,x,z);if(top!==null)values.push(top);}
 const candidates=values.filter(y=>y<=expected+.8&&y>=expected-.8);return candidates.length?Math.max(...candidates):null;
};
const errors=[],paths=[];let samples=0;
for(const path of network.paths){
 const offsets=[-network.sampledLaneWidth/2,0,network.sampledLaneWidth/2],previous=new Map();let pathSamples=0,minimumClearance=Infinity,maxStep=0,maxHeightError=0;
 for(let j=0;j+1<path.points.length;j++){
  const a=path.points[j],b=path.points[j+1],dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz),n=Math.max(1,Math.ceil(length/.12));
  for(let i=0;i<=n;i++)for(const offset of offsets){
   const t=i/n,x=a[0]+dx*t-dz/length*offset,z=a[2]+dz*t+dx/length*offset,expected=a[1]+(b[1]-a[1])*t,foot=supportAt(x,z,expected);samples++;pathSamples++;
   if(foot===null){errors.push({path:path.id,type:'no actual mesh/prop support',x,z,expected});continue;}
   maxHeightError=Math.max(maxHeightError,Math.abs(foot-expected));if(Math.abs(foot-expected)>.36)errors.push({path:path.id,type:'surface too far from authored floor',x,z,expected,foot});
   const old=previous.get(offset);if(old!==undefined){const step=Math.abs(foot-old);maxStep=Math.max(maxStep,step);if(step>network.maximumStep+.02)errors.push({path:path.id,type:'excessive step',x,z,step});}previous.set(offset,foot);
   let ceiling=Infinity;for(const [a,b,c]of ceilingBins.get(Math.floor(x/cell)+':'+Math.floor(z/cell))??[]){const den=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]);if(Math.abs(den)<1e-10)continue;const u=((b[2]-c[2])*(x-c[0])+(c[0]-b[0])*(z-c[2]))/den,v=((c[2]-a[2])*(x-c[0])+(a[0]-c[0])*(z-c[2]))/den,y=u*a[1]+v*b[1]+(1-u-v)*c[1];if(u>=-1e-6&&v>=-1e-6&&u+v<=1+1e-6&&y>foot+.08)ceiling=Math.min(ceiling,y);}const clear=ceiling-foot;minimumClearance=Math.min(minimumClearance,clear);if(clear<network.actorHeight)errors.push({path:path.id,type:'actual mesh headroom obstruction',x,z,foot,clear});for(let h=.2;h<=network.actorHeight+.01;h+=.2)if(sampleCaveAir(cave,x,Math.max(foot,expected)+h,z,spec.seed)>=.02){errors.push({path:path.id,type:'source headroom obstruction',x,z,foot,h});break;}
   for(const o of objects.filter(o=>!['bridge','stairs'].includes(o.kind))){const c=Math.cos(o.rotation??0),s=Math.sin(o.rotation??0),dx=x-o.x,dz=z-o.z,u=dx*c+dz*s,v=-dx*s+dz*c;if(Math.abs(u)<o.width/2+.1&&Math.abs(v)<o.depth/2+.1&&o.y+o.height>foot+.1&&o.y<foot+network.actorHeight)errors.push({path:path.id,type:'prop obstruction',object:o.id,x,z});}
  }
 }
 paths.push({id:path.id,samples:pathSamples,minimumClearance,maxStep,maxHeightError});
}
const connections=network.connections.map(([a,b])=>{const first=network.paths.find(p=>p.id===a),second=network.paths.find(p=>p.id===b);let gap=Infinity;for(const p of first.points)for(const q of second.points)gap=Math.min(gap,Math.hypot(p[0]-q[0],p[2]-q[2]));if(gap>.25)errors.push({type:'disconnected authored paths',a,b,gap});return{a,b,gap};});
const result={status:errors.length?'failed':'passed',scope:'Generated upward mesh faces plus analytic bridge/stair deck support; sampled 1-unit lane, actual mesh ceiling and source headroom above authored floor. Not a character controller or continuous swept-capsule navigation proof.',samples,paths,connections,errorCount:errors.length,errorTypes:errors.reduce((r,e)=>(r[e.type]=(r[e.type]??0)+1,r),{}),errors:errors.slice(0,35)};
await writeFile(reportPath,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({...result,errors:result.errors.slice(0,4)}));if(errors.length)process.exitCode=1;
