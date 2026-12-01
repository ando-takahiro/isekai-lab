import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const width=48,depth=38,tileSize=.5;
const inside=(x,z,p)=>{let yes=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[c,d]=p[j];if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)yes=!yes;}return yes;};
const noise=(x,z)=>.022*Math.sin(x*2.8+z*.6)+.018*Math.cos(z*3.3-x*.8);
const ridge=(x,z,cx,cz,h,sx,sz)=>Math.max(0,h-Math.abs(x-cx)*sx-Math.abs(z-cz)*sz);
const profiles={
 bank:[{at:0,offset:0},{at:.42,offset:-.32},{at:1,offset:0}],
 path:[{at:0,offset:0},{at:.52,offset:-.22},{at:1,offset:0}],
 buttress:[{at:0,offset:0},{at:.32,offset:.28},{at:.68,offset:-.48},{at:1,offset:0}],
 cut:[{at:0,offset:0},{at:.3,offset:-.52},{at:.76,offset:-.24},{at:1,offset:0}],
 taper:[{at:0,offset:0},{at:.56,offset:-.42},{at:1,offset:0}],
 shelf:[{at:0,offset:0},{at:.22,offset:.3},{at:.61,offset:-.38},{at:1,offset:0}]
};
function terrain(id,polygon,height,baseHeight,family,material=1,contour=.7){const tiles=Array.from({length:width*depth},(_,i)=>inside((i%width+.5)*tileSize,(Math.floor(i/width)+.5)*tileSize,polygon)?material:0),heights=Array.from({length:(width+1)*(depth+1)},(_,i)=>{const x=i%(width+1)*tileSize,z=Math.floor(i/(width+1))*tileSize;return +(height(x,z)+noise(x,z)).toFixed(4);});return{id,type:'terrain',baseHeight,heights,tiles,...(family?{profile:{kind:'rock',contour,roughness:.5,strata:6,bevel:.3,wallMaterial:1,section:profiles[family]}}:{})};}
const layers=[
 terrain('01-near-connected-ridge',[[.2,.6],[2.3,.4],[4.6,1.2],[7.5,.8],[9.2,1.4],[12.5,.6],[15.2,1.2],[17.8,.8],[20.8,1.7],[22.8,1.1],[23,2.6],[21.4,3.5],[18.7,4.1],[16.5,3.8],[14,3.3],[11.8,4],[9.4,3.6],[7,3.8],[4.6,3.2],[2.7,3.6],[.6,2.8]],(x,z)=>.4+ridge(x,z,4.3,1.3,1.3,.13,.75)+ridge(x,z,21,1.8,.7,.23,.85),-4,'bank',3,.85),
 terrain('02-continuous-walking-shelf',[[.7,6.4],[3.2,5.9],[5.9,6.6],[8.7,6.2],[11,6.6],[13.4,6],[15.8,6.5],[18.2,6.1],[20.6,6.8],[22.6,6.6],[23,8],[20.5,8.8],[18.2,8.2],[15.8,8.7],[13.7,8.1],[11.6,9],[9,8.5],[7.8,10.8],[2.8,11.1],[1,8.7]],()=>.65,-4,'path',3,.85),
 terrain('03-supported-stone-landing',[[2.6,9.75],[8.4,9.75],[8.4,12.7],[2.6,12.7]],()=>2.8,-1.5,null,2),
 terrain('04-left-connected-face',[[.1,10.4],[1.2,10.8],[2.3,12.7],[4.1,12.9],[5.7,13.7],[6.5,15.3],[5.3,16.7],[3.1,17.3],[.3,16.2]],(x,z)=>3.35+ridge(x,z,1.3,14.5,.95,.22,.35),-4,'buttress',1,.65),
 terrain('04b-left-rising-spine',[[.2,13.8],[1.7,13.7],[3.4,14.6],[4.3,15.5],[5,16.5],[4,18.1],[2.5,18.5],[.3,17.5]],(x,z)=>4.7+ridge(x,z,1.2,17,1.65,.5,.65),2.9,'taper',1,.65),
 terrain('05-left-receding-shelf',[[4.9,12.3],[6.7,12.5],[8.9,12.9],[10.2,12.6],[12.5,14],[11.1,15.3],[9.5,15.1],[8.2,16],[6,15.5],[5.3,14]],(x,z)=>3.2+ridge(x,z,9.6,14.5,1,.2,.45),-4,'shelf',1,.65),
 terrain('06-right-recessed-wall',[[19,11.6],[20.7,12.1],[22,11.4],[23.2,12.3],[22.6,14.1],[23.3,16.1],[22.1,17.7],[20.5,18],[18.4,16.7],[18.3,15.1],[17.3,14]],(x,z)=>3.7+ridge(x,z,21.5,15.2,1.05,.3,.32),-4,'cut',1,.65),
 terrain('06b-right-upper-spine',[[20.3,15],[21.6,14.8],[22.8,15.8],[23.1,17.3],[21.8,18.5],[19.8,18.2],[19.2,17]],(x,z)=>5+ridge(x,z,21.6,17.2,1.5,.65,.7),3.5,'taper',1,.7),
 terrain('07-right-reaching-shelf',[[13.6,10.8],[15.3,10.1],[17.2,10.8],[18.8,10.6],[20.8,11.9],[20,13.2],[18.6,12.9],[17.2,13.6],[15.4,13],[13.9,12.6]],(x,z)=>2.65+ridge(x,z,18.7,12.3,.85,.25,.7),-4,'shelf',1,.65),
 terrain('08-distant-neck',[[10.2,16.3],[11.8,15.7],[13.6,16.5],[15.4,16],[17.6,16.9],[18.9,18.2],[17.5,18.7],[15.7,18.1],[14.1,18.5],[11.8,18.3],[10.3,17.6]],(x,z)=>4+ridge(x,z,11.8,17.6,1.5,.45,.55)+ridge(x,z,17.6,18,.5,.3,.6),-4,'buttress',1,.7)
];
const source=JSON.parse(await readFile(resolve(import.meta.dirname,'../target-03/cave-section.agent.json')));
const near=layers[0],walk=layers[1];layers.push({id:'09-river-channel',type:'water',level:-.12,tiles:Array.from({length:width*depth},(_,i)=>{const z=(Math.floor(i/width)+.5)*tileSize,x=(i%width+.5)*tileSize;return z>2.5&&z<7.3&&!near.tiles[i]&&!walk.tiles[i]&&x>.2?1:0;})});
layers.push(structuredClone(source.layers.find(l=>l.type==='objects')));
const m={version:1,name:'洞窟の渡り場 · 接続した岩塊と大きな切断面',width,depth,tileSize,seed:246813,layers};await writeFile(resolve(import.meta.dirname,'cave-masses.agent.json'),JSON.stringify(m,null,2)+'\n');console.log('Authored 48x38 connected rock composition; broad regional plane families, unchanged structures.');
