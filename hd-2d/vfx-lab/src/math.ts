/** Pure, seeded helpers: samples never depend on previous rendered frames. */
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const easeOut = (n: number) => 1 - (1 - clamp01(n)) ** 3;
export const pulse = (time: number, duration = 3) => time <= 0 || time >= duration ? 0 : Math.sin(Math.PI * clamp01(time / duration));
/** Smooth finite lifetime used by every rendered effect; exactly absent at both endpoints. */
export function effectLife(time: number, duration = 3) {
  if (time <= 0 || time >= duration) return 0;
  const smooth = (n: number) => { const p = clamp01(n); return p * p * (3 - 2 * p); };
  return smooth(time / .12) * (1 - smooth((time - (duration - .35)) / .35));
}
export function hash(seed: number, index: number) {
  let x = (seed | 0) ^ Math.imul(index + 1, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export function particleSample(time: number, seed: number, index: number, duration = 3) {
  const p = clamp01(time / duration), a = hash(seed, index) * Math.PI * 2;
  return { p, angle: a, radius: hash(seed + 17, index) * easeOut(p), height: (hash(seed + 31, index) - .5) * 2 * easeOut(p), life: pulse(time, duration) };
}

export const FIRE_ORB_TIMES = {
  seedStart: .08,
  seedFull: .20,
  compressionStart: .32,
  compressionPeak: .49,
  launch: .52,
  lastFlight: .595,
  impact: .60,
  flashPeak: .608,
  impactPeak: .608,
  flashEnd: .608,
  eruptionStart: .625,
  spread: .68,
  burnPeak: .94,
  eruptionEnd: 1.25,
  handoff: 1.70,
  burnEnd: 2.05,
  smokePeak: 1.70,
  smokeEnd: 2.05,
} as const;
export const FIRE_ORB_LAUNCH_TIME = FIRE_ORB_TIMES.launch;
export const FIRE_ORB_IMPACT_TIME = FIRE_ORB_TIMES.impact;
export const FIRE_ORB_START = { x: -2.4, y: .2, z: -.2 } as const;
/** Front-left face of the training dummy, shared by projectile, impact and light. */
export const FIRE_ORB_TARGET = { x: -.35, y: .2, z: -.2 } as const;

const smoothWindow = (start: number, end: number, time: number) => {
  const p = clamp01((time - start) / (end - start));
  return p * p * (3 - 2 * p);
};

/** One stateless absolute-time contract for every fire-orb visual and reaction. */
export function fireOrbBeat(time: number) {
  const flightProgress = clamp01((time - FIRE_ORB_TIMES.launch) / (FIRE_ORB_TIMES.impact - FIRE_ORB_TIMES.launch));
  const seed = smoothWindow(FIRE_ORB_TIMES.seedStart, FIRE_ORB_TIMES.seedFull, time)
    * (1 - smoothWindow(.515, FIRE_ORB_TIMES.launch, time));
  const compression = smoothWindow(FIRE_ORB_TIMES.compressionStart, FIRE_ORB_TIMES.compressionPeak, time)
    * (1 - smoothWindow(.515, FIRE_ORB_TIMES.launch, time));
  const flash = 0;
  const eruption = smoothWindow(FIRE_ORB_TIMES.impact + .002, FIRE_ORB_TIMES.eruptionStart, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.handoff, FIRE_ORB_TIMES.burnEnd, time));
  const burn = smoothWindow(FIRE_ORB_TIMES.impact + .002, FIRE_ORB_TIMES.eruptionStart, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.handoff, FIRE_ORB_TIMES.burnEnd, time));
  const smoke = 0;
  const recoil = smoothWindow(FIRE_ORB_TIMES.impact, FIRE_ORB_TIMES.impact + .004, time)
    * (1 - smoothWindow(FIRE_ORB_TIMES.flashEnd, FIRE_ORB_TIMES.spread, time));
  const handoff = smoothWindow(FIRE_ORB_TIMES.handoff, FIRE_ORB_TIMES.burnEnd, time);
  return {
    time,
    seed,
    compression,
    flightProgress,
    inFlight: time >= FIRE_ORB_TIMES.launch && time < FIRE_ORB_TIMES.impact,
    impacted: time >= FIRE_ORB_TIMES.impact,
    flash,
    recoil,
    eruption,
    burn,
    smoke,
    handoff,
  };
}

export const FIRE_ORB_EVIDENCE_SAMPLES = [
  [0, 'idle'], [.02, 'gather prelude'], [.08, 'gather focus'], [.12, 'warm sphere starts'], [.20, 'fireball formed'], [.36, 'compression begins'],
  [.44, 'tight compression'], [.49, 'maximum compression'], [.515, 'release edge'], [.52, 'launch'],
  [.535, 'fast flight 1'], [.55, 'fast flight 2'], [.56, 'fast flight 3'], [.58, 'fast flight 4'],
  [.595, 'last flight'], [.60, 'contact'], [.608, 'feet ignite'], [.625, 'ground ignition'],
  [.68, 'leg-height fire'], [.80, 'head-height fire'], [.94, 'full-body fire peak'], [1.25, 'sustained body fire'],
  [1.55, 'fire thinning'], [2.25, 'clear'], [3, 'idle'],
] as const;

export const FIRE_ORB_BURN_FLOOR_Y=-1.43;
export const FIRE_ORB_BURN_ANCHOR_Y=.15;
export const FIRE_ORB_BURN_TOP_Y=1.58;

/** Fixed-world post-impact envelope. It never inherits the target's recoil or sag. */
export function fireOrbBurnEnvelope(time:number){
  const rise=smoothWindow(FIRE_ORB_TIMES.impact+.002,.80,time);
  const opacity=smoothWindow(FIRE_ORB_TIMES.impact+.002,FIRE_ORB_TIMES.eruptionStart,time)
    *(1-smoothWindow(FIRE_ORB_TIMES.handoff,FIRE_ORB_TIMES.burnEnd,time));
  return {
    floorY:FIRE_ORB_BURN_FLOOR_Y,
    anchorY:FIRE_ORB_BURN_ANCHOR_Y,
    frontY:FIRE_ORB_BURN_FLOOR_Y+(FIRE_ORB_BURN_TOP_Y-FIRE_ORB_BURN_FLOOR_Y)*rise,
    topY:FIRE_ORB_BURN_TOP_Y,
    rise,
    opacity,
    visible:opacity>0,
  };
}

export const FIRE_ORB_GATHER_COUNT = 18;
const FIRE_ORB_GATHER_TARGET = { x: FIRE_ORB_START.x, y: .37, z: FIRE_ORB_START.z } as const;
/** Static inputs shared by the CPU sampler and the one-mesh gather shader. */
export function fireOrbGatherSpec(seed:number,index:number){
  const z=hash(seed+401,index)*2-1,angle=hash(seed+409,index)*Math.PI*2,horizontal=Math.sqrt(Math.max(0,1-z*z)),radius=.22+hash(seed+419,index)*.43;
  return {start:.006+hash(seed+431,index)*.052,duration:.155+hash(seed+433,index)*.055,offset:{x:Math.cos(angle)*horizontal*radius,y:z*radius,z:Math.sin(angle)*horizontal*radius},variation:hash(seed+439,index)};
}
/** Stateless actual gather center. `1-u*u` matches vfxFireOrbGatherBatch exactly. */
export function fireOrbGatherSample(time:number,seed:number,index:number){
  const spec=fireOrbGatherSpec(seed,index),age=time-spec.start,u=clamp01(age/spec.duration),active=age>=0&&age<=spec.duration,inward=1-u*u,life=active?(1-u)*(1-u*.34):0;
  const position={x:FIRE_ORB_GATHER_TARGET.x+spec.offset.x*inward,y:FIRE_ORB_GATHER_TARGET.y+spec.offset.y*inward,z:FIRE_ORB_GATHER_TARGET.z+spec.offset.z*inward};
  return {...spec,age,u,active,life,inward,radius:Math.hypot(spec.offset.x*inward,spec.offset.y*inward,spec.offset.z*inward),position};
}

/**
 * Absolute-time straight fire-orb path. The power curve keeps accelerating
 * through contact; no ease-out or vertical deviation is allowed before the hit.
 */
export function fireOrbTrajectory(time: number) {
  const beat = fireOrbBeat(time), u = beat.flightProgress;
  const distance = u * (.82 + .18 * u);
  if (u === 1) return { ...FIRE_ORB_TARGET, progress: u, inFlight: false, impacted: true };
  return {
    x: FIRE_ORB_START.x + (FIRE_ORB_TARGET.x - FIRE_ORB_START.x) * distance,
    y: FIRE_ORB_START.y + (FIRE_ORB_TARGET.y - FIRE_ORB_START.y) * distance,
    z: FIRE_ORB_START.z + (FIRE_ORB_TARGET.z - FIRE_ORB_START.z) * distance,
    progress: u,
    inFlight: beat.inFlight,
    impacted: beat.impacted,
  };
}

/**
 * Seeded, finite contact-backwash sample.  The projectile approaches on +X,
 * so every emitted tongue travels back toward -X; it has no state between
 * frames and therefore survives arbitrary seeks.
 */
export function fireOrbBackwashSample(time:number,seed:number,index:number){
  const {start,duration,angle,fan,speed}=fireOrbBackwashSpec(seed,index);
  const age=time-start, u=clamp01(age/duration);
  const active=age>=0&&age<=duration;
  const dragRate=15;
  const travel=active?(1-Math.exp(-dragRate*Math.max(0,age)))/dragRate:0;
  const instantaneous=active?Math.exp(-dragRate*Math.max(0,age)):0;
  return {
    start,duration,age,active,life:active?(1-u)*(1-u*.28):0,
    // Always negative: contact point backwards along the incoming X axis.
    velocity:{x:-speed*instantaneous,y:Math.cos(angle)*fan*instantaneous,z:Math.sin(angle)*fan*instantaneous},
    position:{x:FIRE_ORB_TARGET.x-speed*travel,y:FIRE_ORB_TARGET.y+Math.cos(angle)*fan*travel,z:FIRE_ORB_TARGET.z+Math.sin(angle)*fan*travel},
    rotation:angle,
  };
}

/** Static seeded parameters shared by the pure sampler and the batched shader. */
export function fireOrbBackwashSpec(seed:number,index:number){
  return {
    start:FIRE_ORB_TIMES.impact+hash(seed+211,index)*.045,
    duration:.10+hash(seed+223,index)*.09,
    angle:hash(seed+227,index)*Math.PI*2,
    fan:1.5+hash(seed+229,index)*3.5,
    speed:4.5+hash(seed+233,index)*6,
    variation:hash(seed+239,index),
  };
}

export function fireOrbStoryState(time:number,seed=31415){
  const beat=fireOrbBeat(time),trajectory=fireOrbTrajectory(time),burnEnvelope=fireOrbBurnEnvelope(time);
  const phase=time<FIRE_ORB_TIMES.seedStart?'idle':time<FIRE_ORB_TIMES.compressionStart?'fireball-forming':time<FIRE_ORB_TIMES.launch?'compression':time<FIRE_ORB_TIMES.impact?'flight':time<FIRE_ORB_TIMES.burnPeak?'grounded-ignition':time<FIRE_ORB_TIMES.burnEnd?'full-body-fire':'idle';
  const seedScale=beat.seed*(1-.56*beat.compression);
  const gather=Array.from({length:FIRE_ORB_GATHER_COUNT},(_,index)=>fireOrbGatherSample(time,seed,index));
  return {phase,envelopes:{seed:beat.seed,seedScale,compression:beat.compression,ignition:beat.eruption,burn:beat.burn,recoil:beat.recoil,gather:gather.some(sample=>sample.active)?1:0,burnEnvelope},trajectory,gather,renderContract:{seed:{shape:'sphere',upright:false,visible:beat.seed>0&&!beat.inFlight,center:[FIRE_ORB_START.x,.37,FIRE_ORB_START.z],diameter:.09*seedScale,alphaMode:ConstantsLike.ALPHA_ADD,depthWrite:false},gather:{count:FIRE_ORB_GATHER_COUNT,visible:gather.some(sample=>sample.active),target:FIRE_ORB_GATHER_TARGET,alphaMode:ConstantsLike.ALPHA_ADD,depthWrite:false},flight:{visible:beat.inFlight,headOuterDiameters:[.368,.2304,.2304],straight:true,alphaMode:ConstantsLike.ALPHA_ADD,depthWrite:false},postImpact:{visibleRoles:burnEnvelope.visible?['orb-fire-shell-inner','orb-fire-shell-outer']:[],meshCount:burnEnvelope.visible?2:0,floorAnchored:true,smoke:false,...burnEnvelope,alphaMode:ConstantsLike.ALPHA_ADD,depthWrite:false}}};
}

// Kept numeric and dependency-free so pure timing tests do not import Babylon.
const ConstantsLike={ALPHA_ADD:1} as const;
