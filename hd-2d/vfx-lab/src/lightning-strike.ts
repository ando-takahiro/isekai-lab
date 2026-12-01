import { hash } from './math.ts';

export type StrikePoint={x:number;y:number;z:number};
export const LIGHTNING_STRIKE_SAMPLES=[0,.02,.08,.14,.155,.16,.175,.20,.23,.26,.29,.32,.42,1.12,2.25,3] as const;
export const LIGHTNING_TARGET={head:{x:-.35,y:1.15,z:0},shoulders:{x:-.35,y:.32,z:0},feet:{x:-.35,y:-1.42,z:0}} as const;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(a:number,b:number,x:number)=>{const p=clamp((x-a)/(b-a));return p*p*(3-2*p);};
const window=(a:number,b:number,fade:number,t:number)=>smooth(a,a+fade,t)*(1-smooth(b-fade,b,t));
const point=(x:number,y:number,z:number):StrikePoint=>({x,y,z});

function jagged(seed:number,start:StrikePoint,end:StrikePoint,steps:number,spread:number):StrikePoint[]{
 const out:StrikePoint[]=[];
 for(let i=0;i<=steps;i++){if(i===0){out.push(point(start.x,start.y,start.z));continue;}if(i===steps){out.push(point(end.x,end.y,end.z));continue;}const u=i/steps,w=Math.sin(Math.PI*u),side=(hash(seed,i)-.5)*spread*w,depth=(hash(seed+41,i)-.5)*spread*w;out.push(point(start.x+(end.x-start.x)*u+side,start.y+(end.y-start.y)*u,start.z+(end.z-start.z)*u+depth));}
 return out;
}
function localZigzag(seed:number,start:StrikePoint,end:StrikePoint):StrikePoint[]{
 const dx=end.x-start.x,dz=end.z-start.z,length=Math.max(.001,Math.hypot(dx,dz)),px=-dz/length,pz=dx/length,steps=3+Math.floor(hash(seed,0)*2),out=[point(start.x,start.y,start.z)];
 for(let i=1;i<steps;i++){const u=i/steps,side=(i%2?-1:1)*(.052+hash(seed,i)*.026);out.push(point(start.x+dx*u+px*side,start.y+(end.y-start.y)*u+(hash(seed+17,i)-.5)*.028,start.z+dz*u+pz*side));}
 out.push(point(end.x,end.y,end.z));return out;
}
export function lightningChannels(seed:number){
 const head=LIGHTNING_TARGET.head,feet=LIGHTNING_TARGET.feet;
 const top=point(-.08+(hash(seed,1)-.5)*.32,3.25,.10+(hash(seed,2)-.5)*.45);
 const main=jagged(seed+101,top,head,10,.36).concat(jagged(seed+157,head,feet,8,.18).slice(1));
 const leader=jagged(seed+211,top,point(head.x+.04,1.62,head.z),6,.22);
 const secondary=jagged(seed+317,point(head.x-.18,.92,.06),feet,6,.14);
 const branches=[
  jagged(seed+401,main[2]!,point(main[2]!.x-.62,2.36,main[2]!.z+.32),3,.13),
  jagged(seed+433,main[4]!,point(main[4]!.x+.55,1.88,main[4]!.z-.46),3,.12),
  jagged(seed+467,main[8]!,point(main[8]!.x-.42,.94,main[8]!.z+.38),3,.10),
 ];
 const anchors=[point(-.74,.34,-.28),point(.10,.30,-.27),point(-.35,.84,-.29),point(-.56,-.84,-.22),point(-.13,-1.25,-.16),point(-.35,1.14,-.12),point(-.92,.02,-.18),point(.18,-.42,-.18)];
 const localArcs=anchors.map((start,index)=>{const angle=hash(seed+503,index)*Math.PI*2,length=.18+hash(seed+557,index)*.20,end=point(start.x+Math.cos(angle)*length,start.y+(hash(seed+601,index)-.5)*length*.7,start.z+Math.sin(angle)*length);return localZigzag(seed+641+index*31,start,end);});
 return {main,leader,secondary,branches,localArcs};
}
export function lightningSpark(seed:number,index:number,time:number){
 const origin=index%3===0?LIGHTNING_TARGET.head:index%3===1?LIGHTNING_TARGET.feet:LIGHTNING_TARGET.shoulders;
 const secondary=index%5===0,start=(secondary?.282:.162)+hash(seed+809,index)*.026,duration=.025+hash(seed+823,index)*.045,age=time-start,active=age>=0&&age<=duration,u=clamp(age/duration),angle=hash(seed+811,index)*Math.PI*2,side=.08+hash(seed+853,index)*.27;
 return {start,duration,position:point(origin.x+Math.cos(angle)*side*u,origin.y+(.06+hash(seed+887,index)*.20)*u-.25*u*u,origin.z+Math.sin(angle)*side*u),scale:(1-u)*(.35+hash(seed+919,index)*.35),active};
}
export function lightningLocalArcSample(time:number,seed:number,index:number){
 const secondary=index%3===0,start=(secondary?.282:.162)+hash(seed+947,index)*.024,duration=.025+hash(seed+971,index)*.045,age=time-start,active=age>=0&&age<=duration;
 return {start,duration,age,active,life:active?(1-clamp(age/duration))*.92+.08:0,secondary};
}
export function lightningStrikeState(time:number,seed=31415){
 const leader=window(.02,.14,.035,time),main=window(.16,.24,.012,time),restrike=window(.28,.325,.010,time),localArcs=Array.from({length:8},(_,index)=>lightningLocalArcSample(time,seed,index)),sparks=Array.from({length:24},(_,index)=>lightningSpark(seed,index,time));
 const reaction=main*.92+restrike*.48;
 return {time,seed,leader,main,restrike,localArcs,sparks,reaction,contacted:main>0||restrike>0,light:main*2.65+restrike*1.25,channels:{main:main>0,secondary:restrike>0,leader:leader>0},target:LIGHTNING_TARGET};
}
