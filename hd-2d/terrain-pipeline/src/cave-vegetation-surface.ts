import { Constants, MaterialPluginBase, RawTexture, ShaderLanguage, Texture } from "@babylonjs/core";
import type { BaseTexture, Scene, StandardMaterial, SubMesh, UniformBuffer } from "@babylonjs/core";
import type { MapSpec, WaterLayer } from "./contracts.ts";
import type { CaveTrailMask } from "./cave-trail-mask.ts";

const TILE_SIZE = 256;

function paintUnderstory(): Uint8Array {
  const pixels = new Uint8Array(TILE_SIZE * TILE_SIZE * 4);
  let seed = 51923;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stamp = (x: number, y: number, rx: number, ry: number, channel: number, value: number) => {
    for (let v = -ry; v <= ry; v++) for (let u = -rx; u <= rx; u++) {
      const fade = Math.max(0, 1 - Math.hypot(u / rx, v / ry));
      const index = (((y + v + TILE_SIZE) % TILE_SIZE) * TILE_SIZE + (x + u + TILE_SIZE) % TILE_SIZE) * 4 + channel;
      pixels[index] = Math.max(pixels[index], Math.round(fade * value));
    }
  };
  for (let patch = 0; patch < 61; patch++) {
    const x = Math.floor(random() * TILE_SIZE), y = Math.floor(random() * TILE_SIZE);
    stamp(x, y, 7 + Math.floor(random() * 14), 5 + Math.floor(random() * 12), 0, 110 + random() * 105);
    for (let grain = 0; grain < 23; grain++) {
      const dx = Math.floor((random() - .5) * 31), dy = Math.floor((random() - .5) * 23);
      stamp(x + dx, y + dy, 2 + Math.floor(random() * 5), 2 + Math.floor(random() * 4), 0, 115 + random() * 140);
    }
  }
  for (let grain = 0; grain < 380; grain++) {
    const x = Math.floor(random() * TILE_SIZE), y = Math.floor(random() * TILE_SIZE);
    const fleck = grain % 5 === 0 ? 3 : 0;
    stamp(x, y, 2 + fleck + Math.floor(random() * 5), 2 + fleck + Math.floor(random() * 4), 1, 125 + random() * 130);
    if (grain % 3 === 0) stamp(x + 7, y - 5, 4, 3, 1, 120 + random() * 105);
    stamp(x - 4, y + 5, 4 + Math.floor(random() * 5), 1 + Math.floor(random() * 3), 2, 85 + random() * 145);
  }
  return pixels;
}

/** A small filtered map of distance to the visible water footprint. Height stays in world space. */
function shoreMask(spec: MapSpec): { texture: Uint8Array; level: number } {
  const { width, depth, tileSize } = spec;
  const water = spec.layers.find((layer): layer is WaterLayer => layer.type === "water" && layer.visible !== false);
  const unreached = 65535;
  const distance = new Uint16Array(width * depth).fill(unreached);
  const queue = new Uint32Array(distance.length);
  let head = 0, tail = 0;
  for (const [index, wet] of (water?.tiles ?? []).entries()) {
    if (!wet) continue;
    distance[index] = 0;
    queue[tail++] = index;
  }
  const visit = (index: number, steps: number) => {
    if (distance[index] <= steps) return;
    distance[index] = steps;
    queue[tail++] = index;
  };
  while (head < tail) {
    const index = queue[head++], x = index % width, z = Math.floor(index / width), next = distance[index] + 1;
    if (x > 0) visit(index - 1, next);
    if (x + 1 < width) visit(index + 1, next);
    if (z > 0) visit(index - width, next);
    if (z + 1 < depth) visit(index + width, next);
  }
  const texture = new Uint8Array(distance.length * 4);
  distance.forEach((steps, index) => {
    if (steps !== unreached) texture[index * 4] = Math.round(255 * Math.max(0, 1 - Math.max(0, steps - .5) * tileSize / 3.2));
    texture[index * 4 + 3] = 255;
  });
  return { texture, level: water?.level ?? 0 };
}

interface SurfaceTextures {
  detail: RawTexture;
  shore: RawTexture;
  map: [number, number, number];
  enabled: boolean;
  quietStains: boolean;
  sparseCover: boolean;
  trail?: { mask: CaveTrailMask; texture: RawTexture };
}

const trailShader = `
uniform sampler2D understoryWear;
uniform vec3 understoryWearOrigin;
uniform vec3 understoryWearStep;
uniform vec3 understoryWearCells;
uniform vec3 understoryWearAtlas;

float understoryWearSlice(vec2 horizontal, float slice) {
  float columns = understoryWearAtlas.z;
  vec2 tile = vec2(mod(slice, columns), floor(slice / columns));
  vec2 pixel = tile * understoryWearCells.xz + horizontal + 0.5;
  return texture2D(understoryWear, pixel / understoryWearAtlas.xy).r;
}

float understoryWearAt(vec3 position) {
  vec3 grid = (position - understoryWearOrigin) / understoryWearStep;
  vec3 last = understoryWearCells - 1.0;
  if (any(lessThan(grid, vec3(0.0))) || any(greaterThan(grid, last))) return 0.0;
  float below = floor(grid.y);
  return mix(understoryWearSlice(grid.xz, below), understoryWearSlice(grid.xz, min(below + 1.0, last.y)), fract(grid.y));
}
`;

class CaveUnderstoryPlugin extends MaterialPluginBase {
  private readonly textures: SurfaceTextures;
  private readonly masonry: boolean;

  constructor(material: StandardMaterial, textures: SurfaceTextures, masonry: boolean) {
    super(material, "cave-understory", 127, undefined, true, true);
    this.textures = textures;
    this.masonry = masonry;
  }

  override getClassName(): string { return "CaveUnderstoryPlugin"; }
  override isCompatible(language: ShaderLanguage): boolean { return language === ShaderLanguage.GLSL; }
  override getSamplers(samplers: string[]): void {
    samplers.push("understoryDetail", "understoryShore");
    if (this.textures.trail && !this.masonry) samplers.push("understoryWear");
  }
  override getActiveTextures(active: BaseTexture[]): void {
    active.push(this.textures.detail, this.textures.shore);
    if (this.textures.trail && !this.masonry) active.push(this.textures.trail.texture);
  }
  override hasTexture(texture: BaseTexture): boolean {
    return texture === this.textures.detail || texture === this.textures.shore || (!this.masonry && texture === this.textures.trail?.texture);
  }
  override getUniforms(): { externalUniforms: string[] } {
    const externalUniforms = ["understoryMap", "understoryEnabled"];
    if (this.textures.trail && !this.masonry) externalUniforms.push("understoryWearOrigin", "understoryWearStep", "understoryWearCells", "understoryWearAtlas");
    return { externalUniforms };
  }

  override bindForSubMesh(_uniforms: UniformBuffer, _scene: Scene, _engine: unknown, mesh: SubMesh): void {
    mesh.effect?.setTexture("understoryDetail", this.textures.detail);
    mesh.effect?.setTexture("understoryShore", this.textures.shore);
    mesh.effect?.setFloat3("understoryMap", ...this.textures.map);
    mesh.effect?.setFloat("understoryEnabled", this.textures.enabled ? 1 : 0);
    const trail = this.textures.trail;
    if (trail && !this.masonry && mesh.effect) {
      mesh.effect.setTexture("understoryWear", trail.texture);
      mesh.effect.setFloat3("understoryWearOrigin", ...trail.mask.origin);
      mesh.effect.setFloat3("understoryWearStep", ...trail.mask.step);
      mesh.effect.setFloat3("understoryWearCells", ...trail.mask.cells);
      mesh.effect.setFloat3("understoryWearAtlas", trail.mask.width, trail.mask.height, trail.mask.columns);
    }
  }

  override getCustomCode(type: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    if (type !== "fragment" || language !== ShaderLanguage.GLSL) return null;
    const quietStains = this.textures?.quietStains;
    const trail = this.textures?.trail && !this.masonry;
    const sparseCover = this.textures?.sparseCover;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
uniform sampler2D understoryDetail;
uniform sampler2D understoryShore;
uniform vec3 understoryMap;
uniform float understoryEnabled;
${trail ? trailShader : ""}`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
if (understoryEnabled > 0.5) {
  vec3 n = normalize(normalW);
  vec3 p = vPositionW;
  vec3 w = pow(abs(n), vec3(5.0));
  w /= max(w.x + w.y + w.z, 0.0001);
  vec3 detail = texture2D(understoryDetail, p.zy * 0.64 + 0.37).rgb * w.x
              + texture2D(understoryDetail, p.xz * 0.64).rgb * w.y
              + texture2D(understoryDetail, p.xy * 0.64 + 0.72).rgb * w.z;
  float mottling = sin(p.x * 0.91 + sin(p.z * 1.48 + p.y) * 1.15)
                 * sin(p.z * 1.01 - p.y * 1.2 + cos(p.x * 1.37));
  float growth = smoothstep(-0.62, 0.74, mottling);
  float height = p.y - understoryMap.z;
  vec2 shoreUV = p.xz / understoryMap.xy;
  float shore = texture2D(understoryShore, shoreUV).r
              * step(0.0, min(shoreUV.x, shoreUV.y)) * step(max(shoreUV.x, shoreUV.y), 1.0)
              * smoothstep(-0.18, 0.08, height) * (1.0 - smoothstep(0.70, 2.05, height));
  float upward = smoothstep(-0.07, 0.65, n.y);
  float shoulder = smoothstep(0.05, 0.32, n.y) * (1.0 - smoothstep(0.63, 0.99, n.y));
  ${this.masonry ? `
  // BondedStonePlugin provides a continuous mortar mask across the cap and sides.
  float coverage = (0.19 * upward + 0.54 * bondedMortar) * (0.14 + 0.86 * growth);
  float grainCoverage = (0.15 * upward + 0.62 * bondedMortar) * (0.35 + 0.65 * growth);
  shore = 0.0;
  ` : `
  float depth = smoothstep(-16.0, -3.6, p.y);
  float coverage = (0.035 * upward + (0.24 * upward + 0.43 * shoulder) * growth + 0.56 * shore) * depth;
  float grainCoverage = ((0.12 + 0.42 * upward + 0.44 * shoulder) * (0.22 + 0.78 * growth) + 0.57 * shore) * depth;
  `}
  ${trail ? `
  // The shared tile contains small stains and plant detail, while the atlas
  // locates the worn path independently of the repeating material.
  float wear = understoryWearAt(p);
  float habitat = smoothstep(0.19, 0.76, n.y) * smoothstep(-10.4, -3.3, p.y);
  float roughness = clamp(detail.r + 0.35 * (1.0 - growth), 0.0, 1.0);
  ${sparseCover ? `
  float pocket = smoothstep(0.30, 0.82, growth + 0.22 * detail.r);
  float carpet = habitat * pocket * clamp(0.035 + 0.53 * shore + 0.15 * shoulder + 0.17 * detail.r, 0.0, 0.66);
  ` : `
  float carpet = habitat * clamp(0.32 + 0.44 * growth + 0.14 * shoulder + 0.17 * shore + 0.20 * detail.r, 0.0, 0.91);
  `}
  float transition = wear * (1.0 - wear);
  float growthWeight = carpet * clamp(1.0 - wear + transition * (roughness - 0.42) * 0.84, 0.0, 1.0);
  vec3 bareGround = baseColor.rgb * mix(vec3(1.0), ${sparseCover ? "vec3(1.17, 1.10, 1.00)" : "vec3(1.09, 1.035, 0.95)"}, wear * habitat);
  ${sparseCover ? `
  vec3 mossTone = mix(vec3(0.24, 0.25, 0.16), vec3(0.39, 0.39, 0.25), smoothstep(0.07, 0.72, detail.r));
  vec3 mossGround = mix(baseColor.rgb * vec3(0.81, 0.88, 0.64), mossTone, 0.46);
  ` : `
  vec3 mossTone = mix(vec3(0.21, 0.23, 0.105), vec3(0.40, 0.425, 0.205), smoothstep(0.07, 0.72, detail.r));
  vec3 mossGround = mix(baseColor.rgb * vec3(0.66, 0.74, 0.43), mossTone, 0.48);
  `}
  mossGround += vec3(0.025, 0.020, 0.008) * smoothstep(0.25, 0.72, detail.b);
  baseColor.rgb = mix(bareGround, mossGround, growthWeight);
  ` : quietStains ? `
  float stain = 0.20 + 0.60 * smoothstep(0.08, 0.60, detail.r);
  float deposit = smoothstep(0.20, 0.67, detail.g) * grainCoverage * (0.30 + 0.70 * smoothstep(0.33, 0.85, growth));
  float wetStain = shore * (0.26 + 0.74 * growth) * (0.45 + 0.55 * detail.r);
  baseColor.rgb *= 1.0 - 0.17 * wetStain;
  baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * vec3(0.73, 0.86, 0.59), coverage * stain * 0.79);
  baseColor.rgb *= 1.0 - smoothstep(0.18, 0.65, detail.b) * coverage * 0.12;
  baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * 1.24 + vec3(0.02, 0.018, 0.012), deposit * 0.50);
  ` : `
  float moss = smoothstep(0.11, 0.68, detail.r) * coverage;
  float grains = smoothstep(0.15, 0.63, detail.g) * grainCoverage;
  float litter = smoothstep(0.20, 0.66, detail.b) * coverage;
  float wet = shore * smoothstep(0.11, 0.68, detail.r + 0.26 * growth);
  baseColor.rgb *= 1.0 - 0.15 * wet;
  baseColor.rgb = mix(baseColor.rgb, baseColor.rgb * vec3(0.71, 0.86, 0.51) + vec3(0.040, 0.061, 0.015), moss * 0.88);
  baseColor.rgb = mix(baseColor.rgb, vec3(0.45, 0.39, 0.26), litter * 0.67);
  baseColor.rgb = mix(baseColor.rgb, vec3(0.85, 0.80, 0.67), min(0.80, grains * 0.80));
  vec3 glintHalf = normalize(normalize(vEyePosition.xyz - p) + normalize(vec3(0.48, 1.0, -0.30)));
  float glint = pow(max(0.0, dot(glintHalf, n)), 24.0) * wet * grains;
  baseColor.rgb += vec3(0.115, 0.122, 0.108) * glint;
  `}
}`,
    };
  }
}

export function createCaveUnderstorySurface(scene: Scene, spec: MapSpec, trailMask?: CaveTrailMask) {
  const mask = shoreMask(spec);
  const detail = RawTexture.CreateRGBATexture(paintUnderstory(), TILE_SIZE, TILE_SIZE, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  const shore = RawTexture.CreateRGBATexture(mask.texture, spec.width, spec.depth, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  detail.name = "cave-understory-detail";
  detail.wrapU = detail.wrapV = Texture.WRAP_ADDRESSMODE;
  shore.name = "cave-understory-shore";
  shore.wrapU = shore.wrapV = Texture.CLAMP_ADDRESSMODE;
  const trailTexture = trailMask ? RawTexture.CreateRTexture(trailMask.texels, trailMask.width, trailMask.height, scene,
    false, false, Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE) : undefined;
  if (trailTexture) {
    trailTexture.name = "cave-understory-wear";
    trailTexture.gammaSpace = false;
    trailTexture.wrapU = trailTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
  }
  const textures: SurfaceTextures = {
    detail, shore, map: [spec.width * spec.tileSize, spec.depth * spec.tileSize, mask.level], enabled: true,
    quietStains: spec.appearance?.vegetation !== "cave-understory-v1",
    sparseCover: spec.appearance?.vegetation === "cave-understory-v4",
    trail: trailMask && trailTexture ? { mask: trailMask, texture: trailTexture } : undefined,
  };
  return {
    bind(material: StandardMaterial, masonry = false) { new CaveUnderstoryPlugin(material, textures, masonry); },
    setEnabled(enabled: boolean) { textures.enabled = enabled; scene.resetCachedMaterial(); },
    dispose() { detail.dispose(); shore.dispose(); trailTexture?.dispose(); },
    textureBytes: Math.ceil(TILE_SIZE ** 2 * 4 * 4 / 3) + mask.texture.byteLength + (trailMask?.texels.byteLength ?? 0),
  };
}
