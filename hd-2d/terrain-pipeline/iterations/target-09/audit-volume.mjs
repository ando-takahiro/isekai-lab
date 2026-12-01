import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const [specArg,meshArg,reportArg]=process.argv.slice(2);
const spec=JSON.parse(await readFile(resolve(specArg))),compiled=JSON.parse(await readFile(resolve(meshArg))),cave=spec.layers.find(layer=>layer.type==='cave-volume');
assert.ok(cave,'spec must contain a cave-volume layer');
const meshes=Object.values(compiled.meshes).filter(mesh=>mesh.layerId===cave.id);
let triangles=0;const roles={floor:0,wall:0,ceiling:0};
for(const mesh of meshes){
  for(let index=0;index<mesh.normals.length;index+=3)assert.ok(Math.abs(Math.hypot(...mesh.normals.slice(index,index+3))-1)<1e-6);
  triangles+=mesh.indices.length/3;roles[mesh.surfaceRole]+=mesh.indices.length/3;
}

function audit(keyOf){
  const edges=new Map(),vertices=new Map(),points=[],parent=[];
  const find=id=>{while(parent[id]!==id){parent[id]=parent[parent[id]];id=parent[id];}return id;};
  const node=point=>{const key=keyOf(point);if(!vertices.has(key)){const id=vertices.size;vertices.set(key,id);points.push(point);parent.push(id);}return vertices.get(key);};
  let degenerateTriangles=0;
  for(const mesh of meshes)for(let offset=0;offset<mesh.indices.length;offset+=3){
    const triangle=mesh.indices.slice(offset,offset+3).map(index=>mesh.positions.slice(index*3,index*3+3)),ids=triangle.map(node);
    if(new Set(ids).size<3)degenerateTriangles++;
    for(let edge=0;edge<3;edge++){
      const a=ids[edge],b=ids[(edge+1)%3],key=a<b?`${a}:${b}`:`${b}:${a}`,record=edges.get(key)??{count:0,a:Math.min(a,b),b:Math.max(a,b)};record.count++;edges.set(key,record);parent[find(a)]=find(b);
    }
  }
  const open=[...edges.values()].filter(edge=>edge.count===1),over=[...edges.values()].filter(edge=>edge.count>2),sample=records=>records.slice(0,6).map(edge=>({count:edge.count,a:points[edge.a],b:points[edge.b]}));
  return {uniqueGeometricVertices:vertices.size,openEdges:open.length,nonmanifoldEdges:over.length,degenerateTriangles,connectedSurfaceComponents:new Set(parent.map((_,id)=>find(id))).size,openEdgeExamples:sample(open),nonmanifoldEdgeExamples:sample(over)};
}

const precisionAudits={
  exact:audit(point=>point.map(value=>String(value)).join(':')),
  digits6:audit(point=>point.map(value=>value.toFixed(6)).join(':')),
  digits8:audit(point=>point.map(value=>value.toFixed(8)).join(':')),
  digits12:audit(point=>point.map(value=>value.toFixed(12)).join(':')),
};
const exact=precisionAudits.exact,failurePoints=[...exact.openEdgeExamples,...exact.nonmanifoldEdgeExamples].flatMap(edge=>[edge.a,edge.b]),boundaryTolerance=(cave.voxelSize??1)*.01,authoredBoundaryHints=(cave.rockMasses??[]).flatMap(mass=>{const margin=(mass.baseExpand??0)+Math.max(0,...(mass.section??[]).map(knot=>Math.abs(knot.offset))),xs=mass.footprint.map(point=>point[0]),zs=mass.footprint.map(point=>point[1]),nearFootprint=point=>point[0]>=Math.min(...xs)-margin&&point[0]<=Math.max(...xs)+margin&&point[2]>=Math.min(...zs)-margin&&point[2]<=Math.max(...zs)+margin;return [['bottom',mass.bottom],['top',mass.top]].filter(([,height])=>failurePoints.some(point=>nearFootprint(point)&&Math.abs(point[1]-height)<=boundaryTolerance)).map(([boundary,height])=>({featureId:mass.id,boundary,height,tolerance:boundaryTolerance}));});
const report={status:'passed',scope:'Actual cavity meshes combined across role/material/chunk boundaries; architecture/water excluded. Exact IEEE-number keys are authoritative; rounded audits diagnose weld-key false positives.',triangles,roles,...exact,precisionAudits,roundingDiagnosis:undefined,authoredBoundaryHints};
const rounded=Object.entries(precisionAudits).filter(([name])=>name!=='exact');
if(exact.openEdges===0&&exact.nonmanifoldEdges===0&&exact.degenerateTriangles===0&&exact.connectedSurfaceComponents===1&&rounded.some(([,value])=>value.openEdges!==0||value.nonmanifoldEdges!==0))report.roundingDiagnosis='Rounded coordinate keys create false topology failures; exact shared coordinates pair correctly.';
try{assert.equal(exact.degenerateTriangles,0);assert.equal(exact.openEdges,0);assert.equal(exact.nonmanifoldEdges,0);assert.equal(exact.connectedSurfaceComponents,1);}catch(error){report.status='failed';report.error=error.message;}
await writeFile(resolve(reportArg),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));if(report.status!=='passed')process.exitCode=1;
