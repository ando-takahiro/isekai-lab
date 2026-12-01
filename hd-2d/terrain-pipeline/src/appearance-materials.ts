import { MaterialPluginBase, ShaderLanguage, StandardMaterial, Texture } from "@babylonjs/core";
import type { BaseTexture, MaterialDefines, Scene, SubMesh, UniformBuffer } from "@babylonjs/core";
import type { CaveDepthShade } from "./contracts.ts";

const triFunction = `
vec3 appearanceTriSample(sampler2D source, vec3 point, float density, vec3 weights) {
  vec3 x = texture2D(source, point.zy * density).rgb;
  vec3 y = texture2D(source, point.xz * density).rgb;
  vec3 z = texture2D(source, point.xy * density).rgb;
  return x * weights.x + y * weights.y + z * weights.z;
}
`;
class CaveTriplanarPlugin extends MaterialPluginBase {
  private readonly rock: Texture; private readonly earth: Texture; private readonly depthShade?: CaveDepthShade;
  constructor(material: StandardMaterial, rock: Texture, earth: Texture, depthShade?: CaveDepthShade) { super(material,"cave-world-triplanar",120,{APPEARANCE_CAVE_TRIPLANAR:false},true,true); this.rock=rock; this.earth=earth; this.depthShade=depthShade?.intensity ? depthShade : undefined; }
  override getClassName():string{return "CaveTriplanarPlugin";}
  override isCompatible(language: ShaderLanguage): boolean { return language===ShaderLanguage.GLSL; }
  override getSamplers(samplers:string[]):void { samplers.push("caveRockSampler","caveEarthSampler"); }
  override getActiveTextures(textures:BaseTexture[]):void { textures.push(this.rock,this.earth); }
  override hasTexture(texture:BaseTexture):boolean { return texture===this.rock||texture===this.earth; }
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void { subMesh.effect?.setTexture("caveRockSampler",this.rock); subMesh.effect?.setTexture("caveEarthSampler",this.earth); if (this.depthShade) { subMesh.effect?.setFloat("caveDepthStartY",this.depthShade.startY); subMesh.effect?.setFloat("caveDepthFullY",this.depthShade.fullY); subMesh.effect?.setFloat("caveDepthIntensity",this.depthShade.intensity); } }
  override getUniforms():{externalUniforms:string[]}{return this.depthShade ? {externalUniforms:["caveDepthStartY","caveDepthFullY","caveDepthIntensity"]} : {externalUniforms:[]};}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines & {APPEARANCE_CAVE_TRIPLANAR:boolean}).APPEARANCE_CAVE_TRIPLANAR=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null { if(language!==ShaderLanguage.GLSL||type!=="fragment")return null; const depthUniforms=this.depthShade ? "uniform float caveDepthStartY; uniform float caveDepthFullY; uniform float caveDepthIntensity;" : "", depthShade=this.depthShade ? "float caveDepthFactor=1.0-smoothstep(caveDepthFullY,caveDepthStartY,vPositionW.y); baseColor.rgb*=1.0-caveDepthIntensity*caveDepthFactor;" : ""; return {CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D caveRockSampler; uniform sampler2D caveEarthSampler; ${depthUniforms} ${triFunction}`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 caveWeights=pow(abs(normalize(normalW)),vec3(4.0)); caveWeights/=max(caveWeights.x+caveWeights.y+caveWeights.z,0.0001);
vec3 caveRock=appearanceTriSample(caveRockSampler,vPositionW,0.18,caveWeights); vec3 caveEarth=appearanceTriSample(caveEarthSampler,vPositionW,0.24,caveWeights);
baseColor.rgb=mix(caveRock,caveEarth,smoothstep(0.35,0.78,normalize(normalW).y));
${depthShade}
`}; }
}
class SingleTextureTriplanarPlugin extends MaterialPluginBase {
  private readonly texture:Texture; private readonly density:number;
  constructor(material:StandardMaterial,texture:Texture,density:number){super(material,"world-triplanar",120,{APPEARANCE_WORLD_TRIPLANAR:false},true,true);this.texture=texture;this.density=density;}
  override getClassName():string{return "SingleTextureTriplanarPlugin";}
  override isCompatible(language:ShaderLanguage):boolean{return language===ShaderLanguage.GLSL;}
  override getSamplers(samplers:string[]):void{samplers.push("worldTriSampler");} override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.texture);} override hasTexture(texture:BaseTexture):boolean{return texture===this.texture;}
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void{subMesh.effect?.setTexture("worldTriSampler",this.texture);subMesh.effect?.setFloat("worldTriDensity",this.density);} override getUniforms():{externalUniforms:string[]}{return{externalUniforms:["worldTriDensity"]};}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines & {APPEARANCE_WORLD_TRIPLANAR:boolean}).APPEARANCE_WORLD_TRIPLANAR=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null{if(language!==ShaderLanguage.GLSL||type!=="fragment")return null;return{CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D worldTriSampler; uniform float worldTriDensity; ${triFunction}`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 worldTriWeight=pow(abs(normalize(normalW)),vec3(4.0)); worldTriWeight/=max(worldTriWeight.x+worldTriWeight.y+worldTriWeight.z,0.0001); baseColor.rgb=appearanceTriSample(worldTriSampler,vPositionW,worldTriDensity,worldTriWeight);
`};}
}
class SlopeBlendTriplanarPlugin extends MaterialPluginBase {
  private readonly wall:Texture;private readonly top:Texture;private readonly density:number;
  constructor(material:StandardMaterial,wall:Texture,top:Texture,density:number){super(material,"slope-blend-triplanar",121,{APPEARANCE_SLOPE_BLEND:false},true,true);this.wall=wall;this.top=top;this.density=density;}
  override getClassName():string{return "SlopeBlendTriplanarPlugin";}
  override isCompatible(language:ShaderLanguage):boolean{return language===ShaderLanguage.GLSL;} override getSamplers(samplers:string[]):void{samplers.push("slopeWallSampler","slopeTopSampler");} override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.wall,this.top);} override hasTexture(texture:BaseTexture):boolean{return texture===this.wall||texture===this.top;}
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void{subMesh.effect?.setTexture("slopeWallSampler",this.wall);subMesh.effect?.setTexture("slopeTopSampler",this.top);subMesh.effect?.setFloat("slopeDensity",this.density);} override getUniforms():{externalUniforms:string[]}{return{externalUniforms:["slopeDensity"]};}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines & {APPEARANCE_SLOPE_BLEND:boolean}).APPEARANCE_SLOPE_BLEND=true;}
  override getCustomCode(type:string,language=ShaderLanguage.GLSL):Record<string,string>|null{if(language!==ShaderLanguage.GLSL||type!=="fragment")return null;return{CUSTOM_FRAGMENT_DEFINITIONS:`uniform sampler2D slopeWallSampler; uniform sampler2D slopeTopSampler; uniform float slopeDensity; ${triFunction}`,CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
vec3 slopeWeight=pow(abs(normalize(normalW)),vec3(4.0)); slopeWeight/=max(slopeWeight.x+slopeWeight.y+slopeWeight.z,0.0001); vec3 slopeWall=appearanceTriSample(slopeWallSampler,vPositionW,slopeDensity,slopeWeight); vec3 slopeTop=appearanceTriSample(slopeTopSampler,vPositionW,slopeDensity,slopeWeight); baseColor.rgb=mix(slopeWall,slopeTop,smoothstep(0.35,0.78,normalize(normalW).y));
`};}
}
const BONDED_CELL = [.72, .30, .68] as const;
const fraction = (value: number) => value - Math.floor(value);
/** World-locked cell identity shared by altar top and side shading. */
export function bondedStoneCellAt([x, y, z]: readonly [number, number, number]): { cell: [number, number, number]; family: 0 | 1 | 2 } {
  const [width, height, depth] = BONDED_CELL;
  const course = Math.floor((y + .022 * Math.sin(x * 8.7 + z * 5.3)) / height);
  const stagger = fraction(course * .5);
  const cell: [number, number, number] = [
    Math.floor((x + .023 * Math.sin(z * 6.1 + y * 5.7)) / width + stagger),
    course,
    Math.floor((z + .022 * Math.sin(x * 7.2 - y * 5.1)) / depth + stagger),
  ];
  const value = fraction(Math.sin(cell[0] * 12.9898 + cell[1] * 78.233 + cell[2] * 37.719) * 43758.5453);
  return { cell, family: Math.min(2, Math.floor(value * 3)) as 0 | 1 | 2 };
}
class BondedStonePlugin extends MaterialPluginBase {
  private readonly texture:Texture;
  constructor(material:StandardMaterial,texture:Texture){super(material,"bonded-stone-world-cells",123,{APPEARANCE_BONDED_STONE:false},true,true);this.texture=texture;}
  override getClassName():string{return "BondedStonePlugin";}
  override isCompatible(language:ShaderLanguage):boolean{return language===ShaderLanguage.GLSL;}
  override getSamplers(samplers:string[]):void{samplers.push("bondedStoneSampler");}
  override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.texture);}
  override hasTexture(texture:BaseTexture):boolean{return texture===this.texture;}
  override bindForSubMesh(_u:UniformBuffer,_s:Scene,_e:unknown,subMesh:SubMesh):void{subMesh.effect?.setTexture("bondedStoneSampler",this.texture);}
  override prepareDefines(defines:MaterialDefines):void{(defines as MaterialDefines&{APPEARANCE_BONDED_STONE:boolean}).APPEARANCE_BONDED_STONE=true;}
  override getCustomCode(type: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    if (language !== ShaderLanguage.GLSL || type !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `uniform sampler2D bondedStoneSampler; ${triFunction}
float bondedHash(vec3 cell) {
  return fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
}
`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
// Cell coordinates are continuous at each fold. Only the presentation of the
// joint changes with the face normal, just as a mortar line turns a corner.
vec3 bondedPoint = vPositionW;
vec3 bondedSize = vec3(${BONDED_CELL.join(", ")});
vec3 bondedWarp = vec3(
  0.023 * sin(bondedPoint.z * 6.1 + bondedPoint.y * 5.7),
  0.022 * sin(bondedPoint.x * 8.7 + bondedPoint.z * 5.3),
  0.022 * sin(bondedPoint.x * 7.2 - bondedPoint.y * 5.1)
);
vec3 bondedGrid = (bondedPoint + bondedWarp) / bondedSize;
float bondedStagger = fract(floor(bondedGrid.y) * 0.5);
bondedGrid.xz += vec2(bondedStagger);
vec3 bondedCell = floor(bondedGrid);
vec3 bondedLocal = fract(bondedGrid);
vec3 bondedWeight = pow(abs(normalize(normalW)), vec3(6.0));
bondedWeight /= max(bondedWeight.x + bondedWeight.y + bondedWeight.z, 0.0001);
vec3 bondedEdge = min(bondedLocal, 1.0 - bondedLocal) * bondedSize;
float bondedJoint = dot(bondedWeight, vec3(
  min(bondedEdge.y, bondedEdge.z),
  min(bondedEdge.x, bondedEdge.z),
  min(bondedEdge.x, bondedEdge.y)
));
float bondedAA = clamp(fwidth(bondedJoint) * 0.6, 0.003, 0.02);
float bondedMortar = 1.0 - smoothstep(0.009 - bondedAA, 0.020 + bondedAA, bondedJoint);
float bondedLip = smoothstep(0.010, 0.027, bondedJoint) * (1.0 - smoothstep(0.031, 0.055, bondedJoint));
float bondedVariation = bondedHash(bondedCell);
vec3 bondedStone = mix(vec3(0.45, 0.40, 0.34), vec3(0.65, 0.60, 0.52), bondedVariation);
vec3 bondedGrain = appearanceTriSample(bondedStoneSampler, bondedPoint, 0.54, bondedWeight);
float bondedValue = dot(bondedGrain, vec3(0.299, 0.587, 0.114));
bondedStone *= mix(0.72, 1.40, bondedValue) + bondedLip * 0.12;
bondedStone *= mix(1.0, 0.89, bondedWeight.y);
baseColor.rgb = mix(bondedStone, vec3(0.25, 0.23, 0.20), bondedMortar * 0.78);
`,
    };
  }
}
const baseMaterial=(name:string,scene:Scene)=>{const material=new StandardMaterial(name,scene);material.specularColor.set(0,0,0);material.emissiveColor.set(0,0,0);return material;};
export function createCaveTriplanarMaterial(name:string,scene:Scene,rock:Texture,earth:Texture,depthShade?:CaveDepthShade):StandardMaterial{const material=baseMaterial(name,scene);material.backFaceCulling=false;new CaveTriplanarPlugin(material,rock,earth,depthShade);return material;}
export function createWorldTriplanarMaterial(name:string,scene:Scene,texture:Texture,density:number):StandardMaterial{const material=baseMaterial(name,scene);new SingleTextureTriplanarPlugin(material,texture,density);return material;}
export function createSlopeBlendTriplanarMaterial(name:string,scene:Scene,wall:Texture,top:Texture,density:number):StandardMaterial{const material=baseMaterial(name,scene);new SlopeBlendTriplanarPlugin(material,wall,top,density);return material;}
export function createBondedStoneMaterial(name:string,scene:Scene,texture:Texture):StandardMaterial{const material=baseMaterial(name,scene);new BondedStonePlugin(material,texture);return material;}
