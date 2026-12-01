import { Scene } from '@babylonjs/core/scene.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Effect } from '@babylonjs/core/Materials/effect.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';

const FIRE_ORB_BURN_FLOOR_Y=-1.43;
const FIRE_ORB_BURN_ANCHOR_Y=.15;

export type FireShellLayer=1|2;
export type FireShellSpec={role:'orb-fire-shell-inner'|'orb-fire-shell-outer';diameters:[number,number,number];variation:number;flow:number};
export type FireFlightShellSpec={role:'orb-flight-shell-inner'|'orb-flight-shell-outer';diameters:[number,number,number];variation:number;spin:number};

/** Nested curved flight heads, elongated on the X travel axis rather than billboards. */
export function fireFlightShellLayout(layers:FireShellLayer):FireFlightShellSpec[]{
 const inner:FireFlightShellSpec={role:'orb-flight-shell-inner',diameters:[.2816,.1792,.1792],variation:.21,spin:15};
 const outer:FireFlightShellSpec={role:'orb-flight-shell-outer',diameters:[.368,.2304,.2304],variation:.69,spin:-10.5};
 return layers===1?[inner]:[inner,outer];
}

/** The two shells deliberately leave enough space for the target to read through holes. */
export function fireShellLayout(layers:FireShellLayer):FireShellSpec[]{
 const inner:FireShellSpec={role:'orb-fire-shell-inner',diameters:[1.46,3.60,1.08],variation:.19,flow:1};
 const outer:FireShellSpec={role:'orb-fire-shell-outer',diameters:[1.84,3.90,1.38],variation:.67,flow:-.72};
 return layers===1?[inner]:[inner,outer];
}

/** Matches main.ts' analytic recoil/sag displacement of the unanchored torso. */
export function fireShellAnchor(scale=1){return new Vector3(-.35,FIRE_ORB_BURN_FLOOR_Y+(FIRE_ORB_BURN_ANCHOR_Y-FIRE_ORB_BURN_FLOOR_Y)*scale,0);}

export function fireShellWorldBounds(spec:FireShellSpec){
 const anchor=fireShellAnchor();
 return {minimum:[anchor.x-spec.diameters[0]/2,anchor.y-spec.diameters[1]/2,anchor.z-spec.diameters[2]/2] as const,maximum:[anchor.x+spec.diameters[0]/2,anchor.y+spec.diameters[1]/2,anchor.z+spec.diameters[2]/2] as const,floorY:FIRE_ORB_BURN_FLOOR_Y};
}

export function fireShellMaterial(scene:Scene,name:string,variation:number,flow:number,track:(m:Material)=>void){
 const key='vfxFireOrbObjectShell';
 if(!Effect.ShadersStore[`${key}VertexShader`]){
  Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 world;uniform mat4 worldViewProjection;uniform float time;uniform float variation;uniform float flow;varying vec3 vObject;varying vec3 vWorld;float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+31.32);return fract((p.x+p.y)*p.z);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}void main(){vec3 p=position;float adv=time*(1.15+abs(flow)*.62);float y=clamp(p.y+.5,0.,1.);float coarse=n(p*vec3(4.1,2.7,4.1)+vec3(variation*11.,-adv,adv*.31));float fine=n(p*vec3(9.3,6.2,9.3)+vec3(-adv*.7,variation*19.,adv*.45));float az=atan(p.z,p.x);float tongue=pow(max(0.,sin(az*mix(5.,7.,step(.5,variation))-y*mix(14.,19.,step(.5,variation))+coarse*5.+adv*flow*2.)),3.);float upper=smoothstep(.2,.94,y);float breakup=(coarse-.5)*.14+(fine-.5)*.05+(tongue-.28)*upper*(.13+.04*variation);vec3 q=p+normalize(p)*breakup;q.y+=tongue*upper*.1;q.x+=sin(y*12.+adv+variation*8.)*.032*y;q.z+=cos(y*9.-adv*.7+variation*13.)*.032*y;vObject=q;vWorld=(world*vec4(q,1.)).xyz;gl_Position=worldViewProjection*vec4(q,1.);}`;
  Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vObject;varying vec3 vWorld;uniform float time;uniform float opacity;uniform float variation;uniform float flow;uniform float floorY;uniform float frontY;float h(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+31.32);return fract((p.x+p.y)*p.z);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}void main(){vec3 p=normalize(vObject);float adv=time*(1.6+abs(flow));vec3 q=p*vec3(4.2,2.8,4.2)+vec3(variation*13.+adv*.18,-adv,adv*.37);float large=n(q),fine=n(q*2.17+vec3(adv*.63,variation*17.,-adv*.44)),curl=n(q.yzx*1.73+vec3(-adv*.31,adv*.82,variation*7.));float height=clamp((vWorld.y-floorY)/3.05,0.,1.),az=atan(p.z,p.x),outer=step(.5,variation);float tongues=.5+.5*sin(az*mix(5.,7.,outer)-height*mix(17.,22.,outer)+large*5.+adv*flow*2.4);float density=large*.55+fine*.29+curl*.16;float broken=smoothstep(mix(.47,.55,outer),mix(.64,.7,outer),density+smoothstep(.5,.86,tongues)*.1);float gaps=smoothstep(.4,.67,n(q*1.39+vec3(7.1,-adv*.8,3.4))+fine*.16);float upperMask=.12+.88*smoothstep(.5,.75,tongues*.7+large*.28+fine*.16);upperMask=mix(1.,upperMask,smoothstep(.18,.68,height));float crownOffset=(tongues-.45)*mix(.1,.19,outer)+(.5-large)*.045;float front=1.-smoothstep(frontY-.055+crownOffset,frontY+.035+crownOffset,vWorld.y);float floorClip=smoothstep(floorY-.015,floorY+.035,vWorld.y);float taper=1.-smoothstep(.76,1.,height);float coverage=broken*gaps*upperMask*front*floorClip*(.42+.58*taper);float rootHeat=1.-smoothstep(.02,.42,height);float streak=smoothstep(.56,.82,tongues*.55+large*.3+fine*.24)*smoothstep(.08,.78,height);float heat=clamp(rootHeat*.76+large*.2+fine*.14+streak*.72+(1.-outer)*.08,0.,1.);vec3 red=vec3(.43,.009,.001),orange=vec3(1.,.105,.004),gold=vec3(1.,.52,.035);vec3 color=mix(red,orange,smoothstep(.1,.43,heat));color=mix(color,gold,smoothstep(.5,.88,heat));float alpha=coverage*opacity*mix(.68,.43,outer);if(coverage<.025||alpha<.002)discard;gl_FragColor=vec4(color*(.52+.48*coverage),alpha);}`;
 }
 const material=new ShaderMaterial(name,scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','world','time','opacity','variation','flow','floorY','frontY'],needAlphaBlending:true});
 material.backFaceCulling=false;material.alphaMode=Constants.ALPHA_ADD;material.disableDepthWrite=true;material.setFloat('variation',variation);material.setFloat('flow',flow);material.setFloat('opacity',0);material.setFloat('floorY',FIRE_ORB_BURN_FLOOR_Y);material.setFloat('frontY',FIRE_ORB_BURN_FLOOR_Y);track(material);return material;
}

export function fireFlightShellMaterial(scene:Scene,name:string,variation:number,spin:number,track:(m:Material)=>void){
 const key='vfxFireOrbFlightCurvedShell';
 if(!Effect.ShadersStore[`${key}VertexShader`]){
  Effect.ShadersStore[`${key}VertexShader`]=`precision highp float;attribute vec3 position;attribute vec3 normal;uniform mat4 worldViewProjection;uniform float time;uniform float variation;uniform float spin;varying vec3 vP;float h(vec3 p){return fract(sin(dot(p,vec3(17.13,51.71,13.37)))*43758.5);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float x00=mix(h(i),h(i+vec3(1.,0.,0.)),f.x);float x10=mix(h(i+vec3(0.,1.,0.)),h(i+vec3(1.,1.,0.)),f.x);float x01=mix(h(i+vec3(0.,0.,1.)),h(i+vec3(1.,0.,1.)),f.x);float x11=mix(h(i+vec3(0.,1.,1.)),h(i+vec3(1.,1.,1.)),f.x);float y0=mix(x00,x10,f.y);float y1=mix(x01,x11,f.y);return mix(y0,y1,f.z);}void main(){vec3 p=position;float a=time*spin;float c=cos(a),s=sin(a);p.yz=mat2(c,-s,s,c)*p.yz;float q=n(p*7.+vec3(time*4.,variation*13.,-time*3.));float nose=smoothstep(-.5,.5,p.x),tail=1.-nose;float tongues=pow(max(0.,sin(atan(p.z,p.y)*5.+p.x*9.+a*1.7+q*5.)),3.)*(.25+.75*tail);p.x-=tail*(.12+.22*tongues);p.yz*=1.+tongues*(.22+.18*variation);p+=normalize(p)*((q-.5)*.09+tongues*.045);vP=p;gl_Position=worldViewProjection*vec4(p,1.);}`;
  Effect.ShadersStore[`${key}FragmentShader`]=`precision highp float;varying vec3 vP;uniform float time;uniform float opacity;uniform float variation;uniform float spin;float h(vec3 p){return fract(sin(dot(p,vec3(17.13,51.71,13.37)))*43758.5);}float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float x00=mix(h(i),h(i+vec3(1.,0.,0.)),f.x);float x10=mix(h(i+vec3(0.,1.,0.)),h(i+vec3(1.,1.,0.)),f.x);float x01=mix(h(i+vec3(0.,0.,1.)),h(i+vec3(1.,0.,1.)),f.x);float x11=mix(h(i+vec3(0.,1.,1.)),h(i+vec3(1.,1.,1.)),f.x);float y0=mix(x00,x10,f.y);float y1=mix(x01,x11,f.y);return mix(y0,y1,f.z);}void main(){float q=n(vP*8.+vec3(time*5.,variation*17.,-time*4.));float rim=1.-smoothstep(.28,.63,length(vP.yz));float torn=smoothstep(.42,.72,q+rim*.25);float a=torn*opacity*(.32+.68*rim);if(a<.012)discard;vec3 red=vec3(.36,.006,.001),orange=vec3(1.,.11,.004),hot=vec3(1.,.82,.24);vec3 c=mix(red,orange,smoothstep(.18,.56,q+rim*.22));c=mix(c,hot,smoothstep(.58,.91,q+rim*.35));gl_FragColor=vec4(c,a);}`;
 }
 const m=new ShaderMaterial(name,scene,{vertex:key,fragment:key},{attributes:['position','normal'],uniforms:['worldViewProjection','time','opacity','variation','spin'],needAlphaBlending:true});
 m.backFaceCulling=false;m.alphaMode=Constants.ALPHA_ADD;m.disableDepthWrite=true;m.setFloat('variation',variation);m.setFloat('spin',spin);m.setFloat('opacity',0);track(m);return m;
}
