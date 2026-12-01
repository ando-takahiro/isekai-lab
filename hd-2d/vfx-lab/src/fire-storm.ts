import { clamp01, FIRE_ORB_TIMES } from './math.ts';

const smooth=(a:number,b:number,x:number)=>{const u=clamp01((x-a)/(b-a));return u*u*(3-2*u);};

/** Exact integral of smoothstep(a,b,t) from -infinity through time. */
function integratedSmooth(a:number,b:number,time:number){
 const u=clamp01((time-a)/(b-a));
 return (b-a)*(u*u*u-.5*u*u*u*u)+(time>b?time-b:0);
}

/**
 * Stateless wind field for the post-impact fire storm. Angle is the analytic
 * integral of a non-negative velocity, so seeking can never reverse the storm.
 */
export function fireStormMotion(time:number,enabled=true){
 const t=Math.max(0,Math.min(3,time));
 const start=FIRE_ORB_TIMES.impactPeak;
 const angularVelocity=enabled?12*smooth(start,.82,t)-8.5*smooth(FIRE_ORB_TIMES.handoff,FIRE_ORB_TIMES.smokeEnd,t):0;
 const angle=enabled?12*integratedSmooth(start,.82,t)-8.5*integratedSmooth(FIRE_ORB_TIMES.handoff,FIRE_ORB_TIMES.smokeEnd,t):0;
 const formation=smooth(FIRE_ORB_TIMES.impactPeak,.82,t);
 const dispersal=smooth(1.55,FIRE_ORB_TIMES.smokeEnd,t);
 return {
  angle,
  angularVelocity:Math.max(0,angularVelocity),
  twist:enabled?formation*(1-.38*dispersal):0,
  rise:smooth(FIRE_ORB_TIMES.spread,2.25,t),
  spread:formation*(.2+.8*smooth(.82,1.55,t)),
  dispersal,
 };
}

