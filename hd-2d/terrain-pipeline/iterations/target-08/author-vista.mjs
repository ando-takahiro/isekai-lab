import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const here=import.meta.dirname;
const source=JSON.parse(await readFile(resolve(here,'../target-06/cave-rim.agent.json')));
const width=100,depth=108,tileSize=.5,shift=20,alpha=-2;
const R=[-Math.sin(alpha),Math.cos(alpha)], F=[-Math.cos(alpha),-Math.sin(alpha)];
const hero=[21,17], local=(x,z)=>[(x-hero[0])*R[0]+(z-hero[1])*R[1],(x-hero[0])*F[0]+(z-hero[1])*F[1]];
const world=([u,d])=>[hero[0]+u*R[0]+d*F[0],hero[1]+u*R[1]+d*F[1]];
const inside=(x,z,p)=>{let yes=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[c,d]=p[j];if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)yes=!yes;}return yes;};
const round=n=>+n.toFixed(4), clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const profile={kind:'rock',contour:.75,roughness:.5,strata:6,bevel:.3,wallMaterial:1,section:[{at:0,offset:0},{at:.38,offset:-.32},{at:.72,offset:.18},{at:1,offset:0}],rim:{width:.24,drop:.14,variation:.25}};
function region(id,points,top,base=-14,lower){
 const poly=points.map(world),tiles=Array.from({length:width*depth},(_,i)=>inside((i%width+.5)*tileSize,(Math.floor(i/width)+.5)*tileSize,poly)?1:0);
 const field=fn=>Array.from({length:(width+1)*(depth+1)},(_,i)=>round(fn(...local(i%(width+1)*tileSize,Math.floor(i/(width+1))*tileSize))));
 return{id,type:'terrain',baseHeight:base,tiles,heights:field(top),profile:structuredClone(profile),...(lower?{baseHeights:field(lower),bottomCap:true,cameraOccluder:true}:{})};
}
function padded(layer){
 const out=structuredClone(layer);
 if(out.type==='objects'){out.objects.forEach(o=>{o.z+=10;o.x+=10;});return out;}
 out.tiles=Array(width*depth).fill(0);
 for(let z=0;z<source.depth;z++)for(let x=0;x<source.width;x++)out.tiles[(z+shift)*width+x+20]=layer.tiles[z*source.width+x];
 if(out.type==='terrain')out.heights=Array.from({length:(width+1)*(depth+1)},(_,i)=>layer.heights[clamp(Math.floor(i/(width+1))-shift,0,source.depth)*(source.width+1)+clamp(i%(width+1)-20,0,source.width)]);
 return out;
}
const sceneView={target:[round(hero[0]+F[0]*5),-.3,round(hero[1]+F[1]*5)],alpha,beta:1.1,height:22,cutaway:{focus:[21,.65,17],radius:2.2}};
const baseline={...source,name:'旧来の奥上がり · 共通構図',width,depth,sceneView,layers:source.layers.map(padded)};
const descending=structuredClone(baseline);descending.name='奥へ下がる岩棚 · 天井なし';
descending.layers=descending.layers.filter(l=>!['04b-left-rising-spine','06b-right-upper-spine','05-left-receding-shelf','06-right-recessed-wall','08-distant-neck'].includes(l.id));
for(const layer of descending.layers){
 if(layer.type!=='terrain'||!layer.profile||/^(01|02)/.test(layer.id))continue;
 layer.baseHeight=-14;
 layer.heights=layer.heights.map((h,i)=>{const x=i%(width+1)*tileSize,z=Math.floor(i/(width+1))*tileSize,[u,d]=local(x,z),t=clamp((d-3.5)/5,0,1);return round(h*(1-t)+(.7-.23*Math.max(0,d-5)+.24*Math.sin(u*.55+d*.3))*t);});
}
// Narrow staggered ribbons leave projected breathing spaces between depth bands.
const far=[
 ['11-far-left-shoulder',[[-16,12],[-8,11],[-4,12],[-3,13.5],[-6,14.5],[-10,14],[-16,15]],-.8],
 ['12-far-right-shoulder',[[4,14],[8,12.5],[16,14],[16,16.5],[10,16],[7,17],[3,16]],-1.4],
 ['13-far-left-step',[[-16,20],[-10,19],[-6,20],[-4,21.5],[-7,23],[-11,22],[-16,23]],-2.7],
 ['14-far-right-step',[[2,22],[6,20.5],[16,22],[16,24.5],[10,24],[6,25],[1,24]],-3.4],
 ['15-distant-turn',[[-14,29],[-9,27.5],[-4,29],[1,28],[7,29],[13,28.5],[15,31],[8,32],[3,30.5],[-2,32],[-8,30.5],[-14,32]],-4.7],
 ['16-farthest-turn',[[-9,35],[-3,33],[2,34],[7,33.5],[10,35],[7,37],[2,36],[-4,37],[-9,36.5]],-6],
];
for(const[id,p,y]of far){
 const expanded=p;
 const l=region(id,expanded,(u,d)=>y+.15*Math.sin(u*.6)+.12*Math.cos(d*.7));
 l.baseHeights=l.heights.map((h,i)=>{const[u,d]=local(i%(width+1)*tileSize,Math.floor(i/(width+1))*tileSize);return round(h-3.2-1.4*Math.max(0,Math.cos(u*.55+d*.38)));});
 l.bottomCap=true;descending.layers.splice(-2,0,l);
}
// Far ledges hang from the side masses: varying underside heights break the
// common deep extrusion. Near walkable faces remain the approved original.
for(const l of descending.layers){if(l.type!=='terrain'||!l.profile||!/^(05|06|07|08)-/.test(l.id))continue;
 l.baseHeights=l.heights.map((h,i)=>{const[u,d]=local(i%(width+1)*tileSize,Math.floor(i/(width+1))*tileSize);return round(Math.max(-13.5,h-4.5-1.2*Math.max(0,Math.cos(u*.6+d*.4))));});l.bottomCap=true;
}

// Side walls continue from the near chamber to the receding gorge. They are coherent
// authored cell regions, rather than individually scattered rock instances.
const enclosed=structuredClone(descending);enclosed.name='奥へ下がる洞窟 · 壁と起伏した天井';
enclosed.layers.splice(-2,0,
 region('20-left-enclosing-wall',[[-22,-8],[-18,-7],[-17,3],[-19,9],[-22,12]],(u,d)=>20-.08*Math.max(0,d)),
 region('21-right-enclosing-wall',[[18,-7],[22,-7],[22,12],[19,10],[17,4]],(u,d)=>20-.1*Math.max(0,d)),
);
const roofs=[
 ['30-roof-left',[[-17,-9],[-6,-10],[-5,-5],[-8,0],[-7,5],[-12,8],[-16,5]],-10,-4],
 ['31-roof-near-centre',[[-6,-13],[5,-13],[6,-8],[3,-6],[-3,-7],[-6,-5]],-1,-9],
 ['32-roof-right',[[5,-12],[15,-10],[17,-3],[14,3],[8,2],[7,-3],[5,-5]],11,-4],
 ['33-roof-left-back',[[-16,6],[-11,5],[-7,10],[-9,14],[-6,17],[-10,22],[-15,21]],-10,13],
 ['34-roof-right-back',[[11,3],[16,4],[16,17],[11,23],[7,20],[10,14],[7,10]],11,13],
 ['35-far-arch',[[-13,24],[-9,22],[-4,25],[0,24],[4,23],[12,25],[13,30],[7,29],[2,31],[-3,29],[-10,30]],0,27],
];
for(const[id,p,cu,cd]of roofs){
 const l=region(id,p,(u,d)=>22+.3*Math.sin(u*.25+d*.17),3,
  (u,d)=>Math.max(4.5,8.7-Math.max(0,3.9-Math.abs(u-cu)*.6-Math.abs(d-cd)*1.1)+.3*Math.sin(u*.7+d*.3)));
 // A closed cap's lower footprint must match its authored outer section endpoints.
 if(id==='35-far-arch'){l.baseHeight=-1;l.baseHeights=l.baseHeights.map((h,i)=>{const[u,d]=local(i%(width+1)*tileSize,Math.floor(i/(width+1))*tileSize);return round(Math.max(.25,2.2-1.9*Math.max(0,Math.cos(u*.65+d*.3))));});}
 l.profile.rim={width:.3,drop:.12,variation:.25};enclosed.layers.splice(-2,0,l);
}
await mkdir(here,{recursive:true});
for(const[name,map]of[['control',baseline],['descending',descending],['enclosed',enclosed]])await writeFile(resolve(here,`cave-${name}.agent.json`),JSON.stringify(map)+'\n');
console.log(JSON.stringify({width,depth,hero,sceneView,layers:enclosed.layers.length,farShelves:far.length,ceilingChunks:roofs.length}));
