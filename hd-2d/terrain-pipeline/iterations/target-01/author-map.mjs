// Agent-authored spatial design. Produces only schema data; rendering rules live in src/.
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const width=72,depth=56,tileSize=.325;
function inside(x,z,polygon){let yes=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const[a,b]=polygon[i],[c,d]=polygon[j];if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)yes=!yes;}return yes;}
const noise=(x,z)=>.035*Math.sin(x*2.8+z*.6)+.025*Math.cos(z*3.3-x*.8);
function terrain(id,polygon,height,baseHeight,kind='rock',top=1){
  const tiles=Array.from({length:width*depth},(_,i)=>inside((i%width+.5)*tileSize,(Math.floor(i/width)+.5)*tileSize,polygon)?top:0);
  const heights=Array.from({length:(width+1)*(depth+1)},(_,i)=>{const x=(i%(width+1))*tileSize,z=Math.floor(i/(width+1))*tileSize;return +(height+noise(x,z)*(kind==='stone'?.15:1)).toFixed(4);});
  return {id,type:'terrain',baseHeight,heights,tiles,...(kind==='rock'?{profile:{kind:'rock',roughness:.58,strata:8,bevel:.35,wallMaterial:1}}:{})};
}
const front=[[.2,.8],[3,.6],[5.7,1.3],[8.5,1.4],[11,.8],[13.6,1.3],[16,.9],[18.6,1.6],[22.5,1.2],[23,2.6],[21.2,3.9],[18.5,4.3],[16.4,3.9],[14.1,3.7],[12.2,4.3],[9.8,4.1],[7.6,3.7],[5.5,4.0],[3.2,3.2],[.5,3.8]];
const walking=[[.8,6.2],[3.2,5.9],[5.8,6.6],[8.7,6.2],[11,6.6],[13.4,6.0],[15.8,6.5],[18.2,6.1],[20.6,6.8],[22.6,6.6],[23,8.0],[20.5,8.8],[18.2,8.2],[15.8,8.7],[13.7,8.1],[11.6,9.0],[9,8.5],[7.8,10.8],[2.8,11.1],[1,8.7]];
const layers=[terrain('01-near-eroded-bank',front,.45,-4,'rock',3),terrain('02-continuous-walking-shelf',walking,.65,-4,'rock',3),terrain('03-supported-stone-landing',[[2.6,9.75],[8.4,9.75],[8.4,12.7],[2.6,12.7]],2.8,-1.5,'stone',2),terrain('04-left-enclosure',[[.0,10.9],[1.1,11.4],[2.1,13.7],[4.4,13.1],[6,14.3],[6.8,16.8],[5.6,18.2],[0,18.2]],5.3,-4),terrain('05-receding-left-shelf',[[5.3,12.8],[7.6,12.3],[9.2,13.6],[11.7,13.2],[12.8,14.3],[11.2,15.3],[8.3,14.8],[6.6,15.6],[5.2,14.6]],3.7,-4),terrain('06-right-wall-mass',[[18.9,11.4],[21.1,11.8],[22.1,10.6],[23.4,10.2],[23.4,18.2],[18.1,18.2],[17.1,16.3],[18.5,14.6]],5.9,-4),terrain('07-right-middle-shelf',[[13.3,10.8],[15.2,10.0],[17.3,10.7],[19.3,10.2],[21.1,11.7],[20,13],[17.8,12.6],[15.8,13.4],[13.7,12.6]],2.9,-4),terrain('08-distant-recess',[[10.8,16.3],[12.6,15.8],[14.7,16.5],[16.5,15.9],[18.2,17.6],[17.5,18.2],[10.4,18.2]],4.4,-4)];
const occupied=(layer,x,z)=>layer.tiles[z*width+x]!==0;
const river=Array.from({length:width*depth},(_,i)=>{const x=i%width,z=Math.floor(i/width),wx=(x+.5)*tileSize,wz=(z+.5)*tileSize;return wz>2.6&&wz<7.3&&!occupied(layers[0],x,z)&&!occupied(layers[1],x,z)&&wx>.2?1:0;});
layers.push({id:'09-river-channel',type:'water',level:-.12,tiles:river});
const o=(id,kind,x,z,y,width,depth,height,rotation=0)=>({id,kind,x,z,y,width,depth,height,rotation});
layers.push({id:'10-supported-structures',type:'objects',objects:[o('landing-stairs','stairs',6.5,8.5,.65,2.3,2.5,2.15),o('river-crossing','bridge',16.3,5.25,.68,4.6,1.6,.8,Math.PI/2),o('left-ruin-pier','pillar',3.0,11.5,2.8,.75,.75,2.2),o('right-ruin-pier','pillar',7.8,12.1,2.8,.65,.65,1.5),o('landing-light','lantern',4.0,10.6,2.8,.4,.4,1.7),o('path-light','lantern',9,7.3,.65,.4,.4,1.7),o('bridge-light','lantern',15.1,7.5,.65,.4,.4,1.7),o('supply-a','crate',3.8,12,2.8,.65,.65,.65),o('supply-b','crate',4.5,12,2.8,.65,.65,.65),o('crystal-near','crystal',18.2,3.3,.45,.32,.32,.8),o('crystal-landing','crystal',3.4,10.4,2.8,.35,.35,.9)]});
const spec={version:1,name:'洞窟の渡り場 · 形状研究01',width,depth,tileSize,seed:246813,layers};
await writeFile(resolve(import.meta.dirname,'cave-shape.agent.json'),JSON.stringify(spec,null,2)+'\n');
console.log('Authored layered shape map: 72x56, 10 semantic layers.');
