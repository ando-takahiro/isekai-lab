import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {riverFootprint} from '../target-10/water-footprint.mjs';
const here=import.meta.dirname,spec=JSON.parse(await readFile(resolve(here,'../target-12/cave-ledges.agent.json'))),cave=spec.layers.find(l=>l.type==='cave-volume');
const alpha=-2,R=[-Math.sin(alpha),Math.cos(alpha)],F=[-Math.cos(alpha),-Math.sin(alpha)],round=n=>+n.toFixed(4),point=(u,y,d)=>[round(21+R[0]*u+F[0]*d),y,round(17+R[1]*u+F[1]*d)],yaw=Math.atan2(R[1],R[0]);
const room=(id,u,d,w,length,floor,roof,roundness,turn=0)=>({id,center:point(u,(floor+roof)/2,d),halfSize:[w,(roof-floor)/2,length],roundness,yaw:yaw+turn});
const section=values=>values.map(([at,offset])=>({at,offset}));
const mass=(id,bottom,top,outline,bevel,baseExpand,profile)=>({id,footprint:outline.map(([u,d])=>{const p=point(u,0,d);return[p[0],p[2]];}),bottom,top,bevel,baseExpand,section:section(profile)});
// The traversable network is authored before the surrounding rock experiment.
const objects=spec.layers.find(l=>l.type==='objects').objects,bridge=objects.find(o=>o.kind==='bridge'),stairs=objects.find(o=>o.kind==='stairs');
bridge.width=6.2;bridge.z=14.9;
for(const lamp of objects.filter(o=>o.kind==='lantern')){if(Math.abs(lamp.x-19)<.1)lamp.z=18.35;if(Math.abs(lamp.x-25.1)<.1)lamp.z=19.25;}
const ground=(id,points,width=4)=>({id,points,width,laneWidth:1,headroom:2.8,surface:'terrain'}),clear=(id,points,width=1.3)=>({id,points,width,laneWidth:1,headroom:2.8,surface:'clearance'});
const count=Math.max(2,Math.round(stairs.height/.22)),stairPoints=[[stairs.x,.65,16.65],...Array.from({length:count},(_,i)=>[stairs.x,round(stairs.y+stairs.height*(i+1)/count),round(stairs.z-stairs.depth/2+(i+.5)*stairs.depth/count)]),[stairs.x,2.84,20.5]];
cave.walkways=[
 ground('walk-left-approach',[[11,.65,16.65],[16.5,.65,16.65]]),
 ground('walk-main-bank',[[16.5,.65,16.65],[18.3,.65,16.65],[20.5,.65,17.9],[26.3,.65,18.15],[29.3,.65,18.3]]),
 ground('walk-near-bank',[[26.3,.65,11.6],[30.8,.65,11.4]]),
 clear('walk-bridge',[[26.3,.76,18.15],[26.3,.76,11.6]],1.4),
 clear('walk-stairs',stairPoints,1.4),
 clear('walk-altar',[[16.5,2.84,20.5],[15.4,2.84,20.65]],1.2),
];
// The camera room stays intact. Far rooms turn away from a single straight back wall.
cave.domain={min:[-18,-31,-25],max:[96,21,150]};cave.voxelSize=1;
cave.chambers[1].roundness=4.2;cave.chambers[2].yaw=yaw+.18;cave.chambers[2].roundness=4.1;cave.chambers[3].yaw=yaw-.27;cave.chambers[3].roundness=4.4;
cave.rifts=cave.rifts.filter(r=>r.id!=='distant-bending-opening');
cave.chambers.push(room('crooked-back-gallery',3,102,7,16,-25,-2.5,3.5,.26),room('hidden-lower-turn',-6,119,5,10,-25,-7,3,-.18));
for(const [i,m]of cave.rockMasses.entries())if(m.id!=='right-river-divide')m.section=section(i%2?[[0,0],[.42,-.5],[.77,-1.4],[.94,.5],[1,.75]]:[[0,.7],[.36,-.8],[.68,-1.8],[1,.45]]);
cave.rockMasses.push(
 mass('left-ceiling-cove',-23,15,[[-31,5],[-24,7],[-21,13],[-22,22],[-19,29],[-22,39],[-31,40]],.8,1.5,[[0,1],[.48,-.5],[.68,.8],[.84,3.2],[1,8.5]]),
 mass('right-ceiling-cove',-24,15,[[22,12],[30,11],[32,43],[25,43],[22,35],[24,25],[21,18]],.9,1.2,[[0,1.5],[.45,-.5],[.65,1],[.84,5],[1,10]]),
 mass('left-upper-stratum',.8,3.4,[[-29,18],[-20,18],[-15,20],[-9,20.5],[-7,22.5],[-11,25],[-19,26],[-29,28]],.45,0,[[0,-1.5],[.35,-.7],[.7,.8],[1,.4]]),
 mass('right-upper-stratum',-2.1,.8,[[30,31],[22,30],[17,32],[12,34],[11,36],[18,39],[30,40]],.5,0,[[0,-1],[.4,-.6],[.8,1.1],[1,.4]]),
 mass('foreground-left',-10,1.3,[[-10,-7.5],[-7,-8],[-4,-6.8],[-3.5,-5.2],[-5,-4.5],[-8.5,-4.8],[-11,-6]],.5,1.4,[[0,0],[.45,.5],[.78,-.4],[1,0]]),
 mass('foreground-right',-4,2.2,[[5.8,-8],[10,-9],[14,-7.5],[13,-5.4],[9,-5.5],[6.8,-6.4]],.6,1,[[0,0],[.4,.6],[.8,-.6],[1,0]]),
);
const water=spec.layers.find(l=>l.type==='water'),footprint=riverFootprint(spec,cave,water.level,[21,14.9]);water.tiles=footprint.tiles;
spec.name='洞窟13 · 道を保ち、岩を自由にする';
const network={kind:'authored-walk-network-v1',actorHeight:1.8,sampledLaneWidth:1,maximumStep:.3,paths:cave.walkways,connections:[['walk-left-approach','walk-main-bank'],['walk-main-bank','walk-bridge'],['walk-bridge','walk-near-bank'],['walk-main-bank','walk-stairs'],['walk-stairs','walk-altar']],support:{'walk-bridge':bridge.id,'walk-stairs':stairs.id,'walk-altar':'03-supported-stone-landing'},note:'Design/support validation only; no new character controller or navigation gameplay is introduced.'};
await writeFile(resolve(here,'cave-free-shapes.agent.json'),JSON.stringify(spec)+'\n');
await writeFile(resolve(here,'cave-design.json'),JSON.stringify(cave,null,2)+'\n');
await writeFile(resolve(here,'walk-network.json'),JSON.stringify(network,null,2)+'\n');
await writeFile(resolve(here,'water-footprint.json'),JSON.stringify(footprint.report,null,2)+'\n');
console.log(JSON.stringify({paths:cave.walkways.length,rockMasses:cave.rockMasses.length,bridgeLength:bridge.width,water:footprint.report}));
