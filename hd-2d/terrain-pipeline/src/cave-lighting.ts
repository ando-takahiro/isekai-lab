import {
  Color3, Constants, DirectionalLight, MaterialPluginBase, Mesh, MeshBuilder, PointLight,
  RawTexture, Scene, ShaderLanguage, ShadowGenerator, StandardMaterial, Texture, Vector3,
} from "@babylonjs/core";
import type { AbstractMesh, MaterialDefines } from "@babylonjs/core";
import type { MapSpec, TerrainObject } from "./contracts.ts";

/** Preview states for the cave-lighting study. `current` is the untouched map look. */
export type CaveLightingMode = "current" | "local" | "ramp" | "fog" | "finish";
export type CaveLightingRevision = "contrast";

export interface CaveLightingHandle {
  setMode(mode: CaveLightingMode): void;
  dispose(): void;
}

type LightSnapshot = {
  direction: Vector3;
  intensity: number;
  diffuse: Color3;
  specular: Color3;
};

type FogSnapshot = {
  enabled: boolean;
  mode: number;
  density: number;
  color: Color3;
  start: number;
  end: number;
};

type LocalLight = { light: PointLight; shadows: ShadowGenerator; pane: Mesh; core: Mesh };

function makeLanternHaloMaterial(scene: Scene): StandardMaterial {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((x + .5) / size - .5, (y + .5) / size - .5) * 2;
    const offset = (y * size + x) * 4;
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - radius) ** 2.1)], offset);
  }
  const opacity = RawTexture.CreateRGBATexture(pixels, size, size, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  opacity.wrapU = opacity.wrapV = Texture.CLAMP_ADDRESSMODE;
  opacity.gammaSpace = false;
  const material = new StandardMaterial("cave-study-lantern-halo", scene);
  material.disableLighting = true;
  material.diffuseColor = Color3.Black();
  material.emissiveColor = Color3.FromHexString("#ff9d4d");
  material.opacityTexture = opacity;
  material.alphaMode = Constants.ALPHA_ADD;
  material.alpha = .40;
  return material;
}

/**
 * An intentionally quiet post-light treatment. It operates after each material's
 * texture and lighting plugins, so the cave's existing world-space material
 * remains the source of its detail. It is enabled only for the ramp preview.
 */
class CaveToneRampPlugin extends MaterialPluginBase {
  private active = false;
  private contrast = false;
  private readonly naturalRock: boolean;
  private readonly bankStudy: boolean;

  constructor(material: StandardMaterial, bankStudy = false) {
    super(material, "cave-tone-ramp", 240, { CAVE_TONE_RAMP: false, CAVE_CONTRAST: false }, true, false);
    this.bankStudy = bankStudy;
    this.naturalRock = material.name === "appearance-cave-world-triplanar";
  }

  override getClassName(): string { return "CaveToneRampPlugin"; }
  override isCompatible(language: ShaderLanguage): boolean { return language === ShaderLanguage.GLSL; }

  setActive(active: boolean, contrast = false): void {
    if (this.active === active && this.contrast === contrast) return;
    this.active = active;
    this.contrast = contrast;
    this._enable(active);
    this.markAllDefinesAsDirty();
  }

  override prepareDefines(defines: MaterialDefines): void {
    const extended = defines as MaterialDefines & { CAVE_TONE_RAMP: boolean; CAVE_CONTRAST: boolean };
    extended.CAVE_TONE_RAMP = this.active;
    extended.CAVE_CONTRAST = this.active && this.contrast && this.naturalRock;
  }

  override getCustomCode(type: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    if (type !== "fragment" || language !== ShaderLanguage.GLSL) return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
float caveHash21(vec2 cell) { return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453); }
float caveDome(vec2 point, float scale) {
  vec2 scaled = point * scale, cell = floor(scaled), local = fract(scaled);
  vec2 jitter = vec2(caveHash21(cell), caveHash21(cell + 19.3)) - 0.5;
  vec2 centre = vec2(0.5) + jitter * 0.31;
  float radius = mix(0.20, 0.43, caveHash21(cell + 41.7));
  float oval = mix(0.68, 1.24, caveHash21(cell + 7.1));
  float radial = length((local - centre) / vec2(radius, radius * oval));
  return (1.0 - smoothstep(0.46, 1.0, radial)) * mix(0.45, 1.0, caveHash21(cell + 3.9));
}
float cavePebbleHeightAt(vec2 point) { return 0.76 * caveDome(point, 2.35) + 0.24 * caveDome(point + 1.8, 5.4); }
${this.bankStudy ? `float caveBankNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(caveHash21(i), caveHash21(i + vec2(1.0, 0.0)), f.x),
             mix(caveHash21(i + vec2(0.0, 1.0)), caveHash21(i + 1.0), f.x), f.y);
}` : ""}
`,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
#ifdef CAVE_CONTRAST
  // Restrict the micro-relief to the central natural-rock walk band. The
  // jittered elliptical cell domes avoid directional sine-wave banding.
  vec2 cavePebblePoint = vPositionW.xz;
  float caveWalkBand = 1.0 - smoothstep(1.15, 7.4, length(cavePebblePoint - vec2(18.1, 18.2)));
  float caveUpward = smoothstep(0.48, 0.88, normalW.y);
  float cavePebbleMask = caveWalkBand * caveUpward;
  ${this.bankStudy ? `
  float caveBankMottle = caveBankNoise(cavePebblePoint * 0.36) * 0.72
                        + caveBankNoise(cavePebblePoint * 0.91 + 3.7) * 0.28;
  baseColor.rgb *= 1.0 + (caveBankMottle - 0.5) * 0.23 * cavePebbleMask;
  ` : `
  if (cavePebbleMask > 0.001) {
    float cavePebbleHeight = cavePebbleHeightAt(cavePebblePoint);
    float caveEpsilon = 0.018;
    vec2 cavePebbleGradient = vec2(
      cavePebbleHeightAt(cavePebblePoint + vec2(caveEpsilon, 0.0)) - cavePebbleHeightAt(cavePebblePoint - vec2(caveEpsilon, 0.0)),
      cavePebbleHeightAt(cavePebblePoint + vec2(0.0, caveEpsilon)) - cavePebbleHeightAt(cavePebblePoint - vec2(0.0, caveEpsilon))
    ) / (2.0 * caveEpsilon);
    normalW = normalize(normalW + vec3(-cavePebbleGradient.x, 0.0, -cavePebbleGradient.y) * 0.025 * cavePebbleMask);
    baseColor.rgb *= mix(1.0, 0.80 + 0.55 * cavePebbleHeight, cavePebbleMask);
  }
  `}
#endif
`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
#ifdef CAVE_TONE_RAMP
  // diffuseBase is the post-shadow direct-light accumulator provided by the
  // StandardMaterial light fragment. The ramp therefore follows illuminated
  // value instead of turning every upward-facing floor facet orange.
  float caveDiffuse = clamp(dot(diffuseBase, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  float caveTone = smoothstep(0.035, 0.82, caveDiffuse);
  vec3 caveCool = vec3(0.87, 0.90, 0.92);
  vec3 caveWarm = vec3(1.035, 0.965, 0.88);
  color.rgb *= mix(caveCool, caveWarm, caveTone);
#ifdef CAVE_CONTRAST
  // Keep unlit foreground dark. The narrow highlight response belongs to the
  // actual point lights and perturbed walk-band normal above.
  color.rgb *= mix(vec3(0.80, 0.82, 0.84), vec3(1.12, 0.98, 0.78), caveTone);
#endif
#endif
`,
    };
  }
}

function objectById(spec: MapSpec, id: string): TerrainObject | undefined {
  for (const layer of spec.layers) {
    if (layer.type !== "objects" || layer.visible === false) continue;
    const found = layer.objects.find((object) => object.id === id && object.kind === "lantern");
    if (found) return found;
  }
  return undefined;
}

function snapshot(light: DirectionalLight): LightSnapshot {
  return {
    direction: light.direction.clone(), intensity: light.intensity,
    diffuse: light.diffuse.clone(), specular: light.specular.clone(),
  };
}

function restore(light: DirectionalLight, value: LightSnapshot): void {
  light.direction.copyFrom(value.direction);
  light.intensity = value.intensity;
  light.diffuse.copyFrom(value.diffuse);
  light.specular.copyFrom(value.specular);
}

/**
 * Adds the bounded preview lights lazily. Until a non-current mode is selected,
 * this creates no scene lights or shadow defines and therefore leaves the
 * capture baseline intact.
 */
export function createCaveLighting(
  scene: Scene,
  spec: MapSpec,
  directional: DirectionalLight,
  fill: import("@babylonjs/core").HemisphericLight,
  revision?: CaveLightingRevision,
  bankStudy = false,
): CaveLightingHandle {
  const contrast = revision === "contrast";
  const keySnapshot = snapshot(directional);
  const fillSnapshot = { direction: fill.direction.clone(), intensity: fill.intensity, diffuse: fill.diffuse.clone(), specular: fill.specular.clone(), ground: fill.groundColor.clone() };
  const fogSnapshot: FogSnapshot = {
    enabled: scene.fogEnabled, mode: scene.fogMode, density: scene.fogDensity,
    color: scene.fogColor.clone(), start: scene.fogStart, end: scene.fogEnd,
  };
  const lanterns = ["landing-light", "path-light"].map((id) => objectById(spec, id)).filter((object): object is TerrainObject => Boolean(object));
  const receivers = new Map<AbstractMesh, boolean>();
  const ramps: CaveToneRampPlugin[] = [];
  const stairMaterialLightCounts = new Map<StandardMaterial, number>();
  let localLights: LocalLight[] | undefined;
  let stairBounce: DirectionalLight | undefined;
  let haloMaterial: StandardMaterial | undefined;
  const halos: Mesh[] = [];
  let disposed = false;

  const resetFog = () => {
    scene.fogEnabled = fogSnapshot.enabled;
    scene.fogMode = fogSnapshot.mode;
    scene.fogDensity = fogSnapshot.density;
    scene.fogColor.copyFrom(fogSnapshot.color);
    scene.fogStart = fogSnapshot.start;
    scene.fogEnd = fogSnapshot.end;
  };

  const resetLights = () => {
    restore(directional, keySnapshot);
    fill.direction.copyFrom(fillSnapshot.direction);
    fill.intensity = fillSnapshot.intensity;
    fill.diffuse.copyFrom(fillSnapshot.diffuse);
    fill.specular.copyFrom(fillSnapshot.specular);
    fill.groundColor.copyFrom(fillSnapshot.ground);
    localLights?.forEach(({ light, pane, core }) => { light.setEnabled(false); pane.setEnabled(false); core.setEnabled(false); });
    halos.forEach((halo) => halo.setEnabled(false));
    stairBounce?.setEnabled(false);
    receivers.forEach((value, mesh) => { mesh.receiveShadows = value; });
  };

  const setRamp = (active: boolean) => {
    if (active && ramps.length === 0) {
      for (const material of scene.materials) if (material instanceof StandardMaterial && !material.name.startsWith("cave-study-lantern-")) ramps.push(new CaveToneRampPlugin(material, bankStudy));
    }
    ramps.forEach((plugin) => plugin.setActive(active, contrast));
    scene.resetCachedMaterial();
  };

  const makeLocalLights = () => {
    if (localLights) return localLights;
    // A directional shadow map is cheaper than a cube map. The PointLight still
    // illuminates radially while its downwards shadow cone covers the walk band.
    // Lamps are modelled as an opaque housing around the emissive core in the
    // base scene. They cannot be their own shadow caster. Water and the thin
    // overlay meshes would add six shadow-map draws without contributing a
    // stable occluder to the rock-and-walkway study.
    const allMeshes = scene.meshes.filter((mesh) => mesh.isEnabled() && mesh.isVisible
      && !/lantern-|water|walkway-debug/i.test(mesh.name));
    receivers.clear();
    for (const mesh of allMeshes) receivers.set(mesh, mesh.receiveShadows);
    localLights = lanterns.map((lantern, index) => {
      // The source sits above the 0.38-unit lantern housing rather than inside
      // it. This preserves the visible fixture and allows light to leave it.
      const light = new PointLight(`cave-study-${lantern.id}`, new Vector3(lantern.x, lantern.y + lantern.height + .30, lantern.z), scene);
      light.diffuse = Color3.FromHexString(contrast ? (index === 0 ? "#ffe0a3" : "#ffd38a") : (index === 0 ? "#ffbd73" : "#f4a85e"));
      light.specular = Color3.Black();
      light.intensity = contrast ? (index === 0 ? 3.25 : 3.85) : (index === 0 ? 1.38 : 1.34);
      light.range = contrast ? (index === 0 ? 4.4 : 6.7) : (index === 0 ? 5.35 : 8.3);
      light.direction = new Vector3(.05, -1, -.08);
      light.shadowAngle = Math.PI * .70;
      const shadows = new ShadowGenerator(512, light);
      shadows.usePoissonSampling = true;
      shadows.setDarkness(.28);
      // The experiment has fixed terrain, lamps and camera. Render the map on
      // its first use, then reuse it while the preview mode remains active.
      const shadowMap = shadows.getShadowMap();
      if (shadowMap) shadowMap.refreshRate = 0;
      for (const mesh of allMeshes) {
        shadows.addShadowCaster(mesh);
        mesh.receiveShadows = true;
      }
      // The original core is intentionally enclosed by the opaque housing.
      // These panes are a mode-local visual cue, built only after a lighting
      // preview is chosen, and sit just beyond the housing's 0.32-unit sides.
      const paneMaterial = new StandardMaterial("cave-study-lantern-pane", scene);
      paneMaterial.disableLighting = true;
      paneMaterial.diffuseColor = Color3.Black();
      paneMaterial.alpha = contrast ? .70 : 1;
      paneMaterial.emissiveColor = Color3.FromHexString(contrast ? (index === 0 ? "#ffb257" : "#f0a04f") : (index === 0 ? "#ffbc62" : "#f5a656"));
      const pane = MeshBuilder.CreateBox(`cave-study-lantern-pane-${lantern.id}`, { width: .325, height: .20, depth: .325 }, scene);
      pane.position.set(lantern.x, lantern.y + lantern.height + .05, lantern.z);
      pane.material = paneMaterial;
      pane.isPickable = false;
      pane.setEnabled(false);
      const coreMaterial = new StandardMaterial("cave-study-lantern-core", scene);
      coreMaterial.disableLighting = true;
      coreMaterial.diffuseColor = Color3.Black();
      coreMaterial.emissiveColor = Color3.FromHexString("#fff0b2");
      const core = MeshBuilder.CreateBox(`cave-study-lantern-core-${lantern.id}`, { width: .16, height: .13, depth: .16 }, scene);
      core.position.set(lantern.x, lantern.y + lantern.height + .05, lantern.z - .185);
      core.material = coreMaterial;
      core.isPickable = false;
      core.setEnabled(false);
      return { light, shadows, pane, core };
    });
    return localLights;
  };

  const activateLocal = (finish = false) => {
    const lights = makeLocalLights();
    directional.intensity = contrast ? (bankStudy ? .40 : .30) : .57;
    directional.diffuse = Color3.FromHexString("#d7c4ab");
    directional.specular = Color3.Black();
    fill.intensity = contrast ? (bankStudy ? .100 : .065) : .145;
    fill.diffuse = Color3.FromHexString("#91a4b4");
    fill.groundColor = Color3.FromHexString("#273441");
    fill.specular = Color3.Black();
    // `current` restores the original values. Reassert receivers whenever a
    // lighting mode is entered so a local → current → local switch is sound.
    receivers.forEach((_value, mesh) => { mesh.receiveShadows = true; });
    if (contrast && !stairBounce) {
      stairBounce = new DirectionalLight("cave-study-stair-bounce", new Vector3(0, -.34, .94), scene);
      stairBounce.diffuse = Color3.FromHexString("#c4874e");
      stairBounce.specular = Color3.Black();
      stairBounce.intensity = .46;
      const stairMeshes = scene.meshes.filter((mesh) => /crafted-stair-|stairs-landing-stairs|landing-stairs/i.test(mesh.name));
      stairBounce.includedOnlyMeshes.push(...stairMeshes);
      for (const mesh of stairMeshes) if (mesh.material instanceof StandardMaterial) {
        if (!stairMaterialLightCounts.has(mesh.material)) stairMaterialLightCounts.set(mesh.material, mesh.material.maxSimultaneousLights);
        mesh.material.maxSimultaneousLights = 5;
      }
    }
    stairBounce?.setEnabled(contrast);
    lights.forEach(({ light, pane, core }) => { light.setEnabled(true); pane.setEnabled(!contrast || finish); core.setEnabled(contrast && finish); });
    if (finish && !haloMaterial && lights.length > 0) {
      haloMaterial = makeLanternHaloMaterial(scene);
      for (const { core } of lights) {
        const halo = MeshBuilder.CreatePlane(`${core.name}-halo`, { size: 1.65, sideOrientation: Mesh.DOUBLESIDE }, scene);
        halo.position.copyFrom(core.position);
        halo.position.z -= .10;
        halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
        halo.isPickable = false;
        halo.material = haloMaterial;
        halos.push(halo);
      }
    }
    if (finish) halos.forEach((halo) => halo.setEnabled(true));
  };

  const setMode = (mode: CaveLightingMode) => {
    if (disposed) return;
    setRamp(false);
    resetLights();
    resetFog();
    if (mode === "current") return;
    const finish = contrast && mode === "finish";
    activateLocal(finish);
    if (mode === "ramp") setRamp(true);
    if (mode === "fog" || finish) {
      setRamp(true);
      scene.fogEnabled = true;
      scene.fogMode = Scene.FOGMODE_EXP2;
      scene.fogColor = Color3.FromHexString(contrast ? "#353c40" : "#454d52");
      scene.fogDensity = contrast ? .0065 : .0108;
    }
  };

  return {
    setMode,
    dispose() {
      if (disposed) return;
      setRamp(false);
      resetLights();
      resetFog();
      localLights?.forEach(({ shadows, light, pane, core }) => { shadows.dispose(); pane.material?.dispose(); core.material?.dispose(); pane.dispose(); core.dispose(); light.dispose(); });
      halos.forEach((halo) => halo.dispose());
      haloMaterial?.dispose(false, true);
      stairBounce?.dispose();
      stairMaterialLightCounts.forEach((count, material) => { material.maxSimultaneousLights = count; });
      localLights = undefined;
      disposed = true;
    },
  };
}
