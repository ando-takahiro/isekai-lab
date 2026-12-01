// Large supported terrain planes, not independently placed rock objects.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const base=resolve(import.meta.dirname),m=JSON.parse(await readFile(resolve(base,'cave-selective.agent.json')));
const ramp=(v,a,b)=>Math.max(0,Math.min(1,(v-a)/(b-a)));
const round=v=>+v.toFixed(4);
for(const l of m.layers){if(!l.profile)continue;
 l.heights=l.heights.map((h,i)=>{const x=i%(m.width+1)*m.tileSize,z=Math.floor(i/(m.width+1))*m.tileSize;let delta=0;
 switch(l.id){
 case '01-near-eroded-bank':delta=(1-ramp(z,1.2,3.2))*(.65+.5*Math.max(0,1-Math.abs(x-4.5)/5)+.35*ramp(x,16,21));break;
 case '04-left-enclosure':delta=.35*ramp(z,11.4,14.2)-.25*ramp(x,0,5);break;
 case '04b-left-upper-ridge':delta=.9*ramp(z,14.8,17.8)+.35*Math.max(0,1-Math.abs(x-2.1)/2.6);break;
 case '05-receding-left-shelf':delta=-.5*(1-ramp(z,12.4,14.8))+.45*ramp(x,6,11.5);break;
 case '06-right-wall-mass':delta=.3*ramp(z,11,15)-.25*ramp(x,18,23);break;
 case '06b-right-upper-ridge':delta=.7*ramp(z,14.4,17.9)+.35*Math.max(0,1-Math.abs(x-21.1)/2.3);break;
 case '07-right-middle-shelf':delta=-.4+.9*ramp(x,14.5,19.8)+.25*ramp(z,10.1,12.5);break;
 case '08-distant-recess':delta=.35*ramp(z,15.8,18.2)-.4*Math.max(0,1-Math.abs(x-13.4)/1.8);break;
 }
 return round(h+delta);
 });
}
m.name='洞窟の渡り場 · 大面の高低差と選択的な岩棚';
await writeFile(resolve(base,'cave-mass.agent.json'),JSON.stringify(m,null,2)+'\n');
console.log('Authored macro-height variant. Cell masks and all structures remain unchanged.');
