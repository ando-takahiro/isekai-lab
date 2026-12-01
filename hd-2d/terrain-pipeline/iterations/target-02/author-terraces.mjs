import { readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const spec=JSON.parse(await readFile(resolve(import.meta.dirname,'../target-01/cave-shape.agent.json'),'utf8'));
const W=spec.width,D=spec.depth,T=spec.tileSize;
function split(id,oldHeight,lowerHeight,newId,threshold){
 const lower=spec.layers.find(layer=>layer.id===id),upper=structuredClone(lower);
 lower.heights=lower.heights.map(h=>+(h-oldHeight+lowerHeight).toFixed(4));
 upper.id=newId;upper.baseHeight=lowerHeight-.3;
 upper.tiles=upper.tiles.map((tile,i)=>{const x=(i%W+.5)*T,z=(Math.floor(i/W)+.5)*T;return tile&&threshold(x,z)?tile:0;});
 spec.layers.splice(spec.layers.indexOf(lower)+1,0,upper);
}
// Regional terraces are authored as support-related layers, not scattered rocks.
split('04-left-enclosure',5.3,3.4,'04b-left-upper-ridge',(x,z)=>z>14.8+.7*Math.sin(x*.65));
split('06-right-wall-mass',5.9,3.3,'06b-right-upper-ridge',(x,z)=>z>14.5+.8*Math.sin(x*.8));
spec.name='洞窟の渡り場 · 領域輪郭と段丘の研究02';
await writeFile(resolve(import.meta.dirname,'cave-terraces.agent.json'),JSON.stringify(spec,null,2)+'\n');
console.log(`Authored ${W}x${D} terrace design with ${spec.layers.length} layers.`);
