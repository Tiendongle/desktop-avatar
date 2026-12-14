import * as PIXI from 'pixi.js';
import { DEFAULT_CYCLE_TRANSITION_SECONDS, sampleCycle, type CycleAnchor } from './dayNightCycle';
import type { LightingPreset, SceneLayerDef, SceneManifest, SceneMaterial, ViewportTransform } from './types';

const presets = {
  Off: { tint: [1, 1, 1], power: 0, smokeTone: [1, 1, 0.98], windowPower: 0, windowGain: 1 },
  Day: { tint: [1, 1, 1], power: 0.08, smokeTone: [1, 1, 0.98], windowPower: 0, windowGain: 1 },
  Dusk: { tint: [1, 0.83, 0.68], power: 0.4, smokeTone: [1.22, 0.92, 0.65], windowPower: 0.16, windowGain: 1.056 },
  Night: { tint: [0.55, 0.68, 0.9], power: 0.8, smokeTone: [0.65, 0.79, 1.15], windowPower: 0.48, windowGain: 1.46 },
};

const fixedDirection = [-0.7, -0.7, 0.8] as const;
const LIGHT_FADE_RATE = 10;
const MANUAL_LIGHT_FADE_RATE = 5.5;
const CYCLE_LIGHT_FADE_RATE = 1.2;

function stepScalar(current: number, target: number, rate: number, dt: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= 0.00005) return target;
  return current + diff * (1 - Math.exp(-Math.max(0, dt) * rate));
}

function stepVec3(
  current: Float32Array | number[],
  target: readonly [number, number, number],
  rate: number,
  dt: number
): void {
  current[0] = stepScalar(current[0], target[0], rate, dt);
  current[1] = stepScalar(current[1], target[1], rate, dt);
  current[2] = stepScalar(current[2], target[2], rate, dt);
}

export class SceneLighting {
  readonly uniforms = new PIXI.UniformGroup({
    uTint: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
    uDirection: { value: new Float32Array(fixedDirection), type: 'vec3<f32>' },
    uRelief: { value: 0, type: 'f32' },
    uRigLightingEnabled: { value: 1, type: 'f32' },
    uEnvAlpha: { value: 1, type: 'f32' },
    uHoverFade: { value: new Float32Array([0, 0, -10000, 0]), type: 'vec4<f32>' },
    uSceneViewport: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
    // Emitter x, y and radius in canonical scene pixels.
    uEmitter: { value: new Float32Array(3), type: 'vec3<f32>' },
    uLocalPower: { value: 0, type: 'f32' },
    uLanternEmission: { value: 0, type: 'f32' },
    uWindowColor: { value: new Float32Array(3), type: 'vec3<f32>' },
    uWindowPower: { value: 0, type: 'f32' },
    uWindowGain: { value: 1, type: 'f32' },
    uWindow1: { value: new Float32Array(3), type: 'vec3<f32>' },
    uWindow2: { value: new Float32Array(3), type: 'vec3<f32>' },
    uWindow3: { value: new Float32Array(3), type: 'vec3<f32>' },
    uSmokeTone: { value: new Float32Array(3), type: 'vec3<f32>' },
  });
  private readonly windowColors: NonNullable<SceneManifest['cottage']>['windowColors'] | undefined;
  private readonly windowRgb = {
    Day: [1, 1, 1] as [number, number, number],
    Dusk: [1, 1, 1] as [number, number, number],
    Night: [1, 1, 1] as [number, number, number],
  };
  private preset: LightingPreset = 'Off';
  private lightTime = 0;

  private targetTint: [number, number, number] = [1, 1, 1];
  private targetRelief = 0;
  private targetSmokeTone: [number, number, number] = [1, 1, 0.98];
  private targetWindowColor: [number, number, number] = [1, 1, 1];
  private currentPresetPower = 0;
  private targetPresetPower = 0;
  private currentWindowPower = 0;
  private targetWindowPower = 0;
  private currentWindowGain = 1;
  private targetWindowGain = 1;
  private currentLanternStrength = 0;
  private targetLanternStrength = 0;
  private currentRigStrength = 1;
  private targetRigStrength = 1;
  private currentCottageStrength = 0;
  private targetCottageStrength = 0;
  private currentFireplaceWeight = 0;
  private targetFireplaceWeight = 0;
  private hoverTargetStrength = 0;
  private hoverCurrentStrength = 0;

  private cycleEnabled = false;
  private cycleFollowLocal = false;
  private cycleTransitionSeconds = DEFAULT_CYCLE_TRANSITION_SECONDS;
  private cycleAnchor: CycleAnchor = { originMs: Date.now(), originStage: 0 };
  private targetSunX: number = fixedDirection[0];
  private gentleBlendRemaining = 0;
  private mouseFollowActive = false;

  constructor(manifest: SceneManifest) {
    this.windowColors = manifest.cottage?.windowColors;
    if (this.windowColors) {
      for (const key of ['Day', 'Dusk', 'Night'] as const) {
        const rgb = new PIXI.Color(this.windowColors[key]).toRgbArray();
        this.windowRgb[key] = [rgb[0], rgb[1], rgb[2]];
      }
    }
    this.setPreset('Off', false, true);
    const layer = manifest.layers.find(layer => layer.localLight);
    if (layer?.localLight) {
      const light = layer.localLight;
      this.uniforms.uniforms.uEmitter.set([
        (layer.offsetX ?? 0) + light.offsetX, (layer.offsetY ?? 0) + light.offsetY, light.radius,
      ]);
    }
  }

  setPreset(preset: LightingPreset, lantern: boolean, immediate = false): void {
    this.preset = preset;
    this.targetLanternStrength = lantern ? 1 : 0;
    if (this.cycleEnabled) {
      if (immediate) {
        this.currentLanternStrength = this.targetLanternStrength;
      }
      this.applyCycleTargets(immediate);
      return;
    }

    const cfg = presets[preset];
    this.targetTint = [cfg.tint[0], cfg.tint[1], cfg.tint[2]];
    this.targetRelief = preset === 'Off' ? 0 : 0.85;
    this.targetSmokeTone = [cfg.smokeTone[0], cfg.smokeTone[1], cfg.smokeTone[2]];
    this.targetPresetPower = cfg.power;
    this.targetWindowPower = cfg.windowPower;
    this.targetWindowGain = cfg.windowGain;
    this.targetFireplaceWeight = preset === 'Night' ? 1 : 0;

    if (this.windowColors) {
      const rgb = this.windowRgb[preset === 'Off' ? 'Day' : preset];
      this.targetWindowColor = [rgb[0], rgb[1], rgb[2]];
    }

    if (immediate) {
      const u = this.uniforms.uniforms;
      u.uTint.set(this.targetTint);
      u.uRelief = this.targetRelief;
      u.uSmokeTone.set(this.targetSmokeTone);
      u.uWindowColor.set(this.targetWindowColor);
      this.currentPresetPower = this.targetPresetPower;
      this.currentWindowPower = this.targetWindowPower;
      this.currentWindowGain = this.targetWindowGain;
      this.currentLanternStrength = this.targetLanternStrength;
      this.currentFireplaceWeight = this.targetFireplaceWeight;
    }
    this.updateLightLevels();
  }

  setDayNightCycle(
    enabled: boolean,
    followLocal: boolean,
    transitionSeconds: number,
    anchor: CycleAnchor,
    immediate = false
  ): void {
    const modeChanged = this.cycleEnabled !== enabled || this.cycleFollowLocal !== followLocal;
    this.cycleEnabled = enabled;
    this.cycleFollowLocal = followLocal;
    this.cycleTransitionSeconds = transitionSeconds;
    this.cycleAnchor = { ...anchor };
    if (immediate) {
      this.gentleBlendRemaining = 0;
    } else if (modeChanged) {
      this.gentleBlendRemaining = 3.5;
    }
    if (enabled) {
      this.applyCycleTargets(immediate);
    } else {
      this.setPreset(this.preset, this.targetLanternStrength > 0.5, immediate);
    }
  }

  setMouseFollowActive(active: boolean): void {
    this.mouseFollowActive = active;
  }

  private applyCycleTargets(immediate = false): void {
    const sample = sampleCycle(
      this.cycleFollowLocal,
      this.cycleAnchor,
      this.cycleTransitionSeconds
    );
    this.targetTint = sample.tint;
    this.targetRelief = sample.relief;
    this.targetSmokeTone = sample.smokeTone;
    this.targetPresetPower = sample.power;
    this.targetWindowPower = sample.windowPower;
    this.targetWindowGain = sample.windowGain;
    this.targetFireplaceWeight = sample.fireplaceWeight;

    if (this.windowColors) {
      this.targetWindowColor = [
        this.windowRgb.Day[0] * sample.windowDayWeight +
          this.windowRgb.Dusk[0] * sample.windowDuskWeight +
          this.windowRgb.Night[0] * sample.windowNightWeight,
        this.windowRgb.Day[1] * sample.windowDayWeight +
          this.windowRgb.Dusk[1] * sample.windowDuskWeight +
          this.windowRgb.Night[1] * sample.windowNightWeight,
        this.windowRgb.Day[2] * sample.windowDayWeight +
          this.windowRgb.Dusk[2] * sample.windowDuskWeight +
          this.windowRgb.Night[2] * sample.windowNightWeight,
      ];
    }

    this.targetSunX = sample.sunX;
    if (!this.mouseFollowActive && immediate) {
      this.uniforms.uniforms.uDirection[0] = sample.sunX;
    }

    if (immediate) {
      const u = this.uniforms.uniforms;
      u.uTint.set(this.targetTint);
      u.uRelief = this.targetRelief;
      u.uSmokeTone.set(this.targetSmokeTone);
      u.uWindowColor.set(this.targetWindowColor);
      this.currentPresetPower = this.targetPresetPower;
      this.currentWindowPower = this.targetWindowPower;
      this.currentWindowGain = this.targetWindowGain;
      this.currentFireplaceWeight = this.targetFireplaceWeight;
    }
    this.updateLightLevels();
  }

  setCottageVisible(visible: boolean, immediate = false): void {
    this.targetCottageStrength = visible ? 1 : 0;
    if (immediate) {
      this.currentCottageStrength = this.targetCottageStrength;
    }
    this.updateLightLevels();
  }

  setCottageStrength(strength: number): void {
    const clamped = Math.max(0, Math.min(1, strength));
    this.currentCottageStrength = clamped;
    this.targetCottageStrength = clamped;
    this.updateLightLevels();
  }

  setEnvAlpha(alpha: number): void {
    this.uniforms.uniforms.uEnvAlpha = Math.max(0, Math.min(1, alpha));
  }

  update(dt: number, paused = false): void {
    if (!paused) {
      this.lightTime += dt;
    }
    this.gentleBlendRemaining = Math.max(0, this.gentleBlendRemaining - Math.max(0, dt));
    const ambientRate = this.cycleEnabled || this.gentleBlendRemaining > 0
      ? CYCLE_LIGHT_FADE_RATE
      : MANUAL_LIGHT_FADE_RATE;
    const u = this.uniforms.uniforms;
    if (this.cycleEnabled) {
      this.applyCycleTargets(false);
      if (!this.mouseFollowActive) {
        u.uDirection[0] = stepScalar(u.uDirection[0], this.targetSunX, ambientRate, dt);
        u.uDirection[1] = stepScalar(u.uDirection[1], fixedDirection[1], ambientRate, dt);
      }
    }
    stepVec3(u.uTint, this.targetTint, ambientRate, dt);
    u.uRelief = stepScalar(u.uRelief, this.targetRelief, ambientRate, dt);
    stepVec3(u.uSmokeTone, this.targetSmokeTone, ambientRate, dt);
    stepVec3(u.uWindowColor, this.targetWindowColor, ambientRate, dt);
    this.currentPresetPower = stepScalar(this.currentPresetPower, this.targetPresetPower, ambientRate, dt);
    this.currentWindowPower = stepScalar(this.currentWindowPower, this.targetWindowPower, ambientRate, dt);
    this.currentWindowGain = stepScalar(this.currentWindowGain, this.targetWindowGain, ambientRate, dt);
    this.currentLanternStrength = stepScalar(this.currentLanternStrength, this.targetLanternStrength, LIGHT_FADE_RATE, dt);
    this.currentRigStrength = stepScalar(this.currentRigStrength, this.targetRigStrength, LIGHT_FADE_RATE, dt);
    this.currentCottageStrength = stepScalar(this.currentCottageStrength, this.targetCottageStrength, LIGHT_FADE_RATE, dt);
    this.currentFireplaceWeight = stepScalar(this.currentFireplaceWeight, this.targetFireplaceWeight, ambientRate, dt);
    this.hoverCurrentStrength = stepScalar(this.hoverCurrentStrength, this.hoverTargetStrength, 14, dt);
    u.uRigLightingEnabled = this.currentRigStrength;
    u.uHoverFade[3] = this.hoverCurrentStrength;
    this.updateLightLevels();
  }

  setHoverOverflow(
    enabled: boolean,
    reserveLineY: number,
    cursorX: number,
    cursorY: number,
    cursorInside: boolean
  ): void {
    const active = enabled && cursorInside && cursorY < reserveLineY + 64;
    this.hoverTargetStrength = active ? 1 : 0;
    const u = this.uniforms.uniforms;
    u.uHoverFade[2] = reserveLineY;
    if (active) {
      u.uHoverFade[0] = cursorX;
      u.uHoverFade[1] = cursorY;
    }
  }

  private updateLightLevels(): void {
    const u = this.uniforms.uniforms;
    const power = this.currentPresetPower;
    const t = this.lightTime;
    if (this.currentLanternStrength > 0.001 && power > 0 && u.uEmitter[2] > 0) {
      // Overlap smooth oscillations so the flame flutters without snapping or an obvious beat.
      const flicker = 1 + 0.072 * Math.sin(t * 5.9) + 0.051 * Math.sin(t * 9.7 + 0.8) +
        0.026 * Math.sin(t * 16.4 + 1.6);
      u.uLocalPower = power * flicker * this.currentLanternStrength;
      u.uLanternEmission = (0.42 + power * 0.58) * flicker * this.currentLanternStrength;
    } else {
      u.uLocalPower = 0;
      u.uLanternEmission = 0;
    }

    // The three panes share one slower fire inside the cottage.
    const rawFlicker = 0.12 * Math.sin(t * 1.35 + 0.4) + 0.045 * Math.sin(t * 2.67 + 1.3);
    const fireplace = this.currentCottageStrength > 0.001 && this.currentFireplaceWeight > 0.001
      ? 1 + rawFlicker * this.currentFireplaceWeight
      : 1;
    u.uWindowPower = this.currentWindowPower * fireplace * this.currentCottageStrength;
    u.uWindowGain = 1 + (this.currentWindowGain * fireplace - 1) * this.currentCottageStrength;
  }

  placeLocalLight(x: number, y: number): void {
    const emitter = this.uniforms.uniforms.uEmitter;
    emitter[0] = x;
    emitter[1] = y;
  }

  placeWindows(windows: ReadonlyArray<readonly [number, number]>, x: number, y: number,
    width: number, height: number): void {
    const u = this.uniforms.uniforms;
    for (const [i, light] of [u.uWindow1, u.uWindow2, u.uWindow3].entries()) {
      const uv = windows[i];
      light.set(uv ? [x + uv[0] * width, y + uv[1] * height, height * 0.38] : [0, 0, 0]);
    }
  }

  setDirection(x: number = fixedDirection[0], y: number = fixedDirection[1]): void {
    const direction = this.uniforms.uniforms.uDirection;
    direction[0] = x;
    direction[1] = y;
  }

  setViewport({ offsetX, offsetY, scale }: ViewportTransform): void {
    this.uniforms.uniforms.uSceneViewport.set([offsetX, offsetY, 1 / Math.max(1e-4, scale)]);
  }

  setRigLightingEnabled(enabled: boolean, immediate = false): void {
    this.targetRigStrength = enabled ? 1 : 0;
    if (immediate) {
      this.currentRigStrength = this.targetRigStrength;
      this.uniforms.uniforms.uRigLightingEnabled = this.currentRigStrength;
    }
  }
}

export function materialResources(material: Pick<SceneMaterial, 'response' | 'ySign' | 'xyStrength'>,
  normal: PIXI.ImageSource, lighting: SceneLighting) {
  return {
    uNormal: normal,
    sceneLighting: lighting.uniforms,
    materialUniforms: new PIXI.UniformGroup({
      uNormalScale: { value: new Float32Array([
        material.xyStrength ?? 1, (material.xyStrength ?? 1) * material.ySign,
      ]), type: 'vec2<f32>' },
      uResponse: { value: material.response, type: 'f32' },
      uLayerOpacity: { value: 1, type: 'f32' },
    }),
  };
}

export const hoverOverflowGLSL = `
uniform vec3 uSceneViewport;
uniform vec4 uHoverFade;

float hoverOverflowAlpha() {
  if (uHoverFade.w <= 0.001) return 1.0;
  vec2 screenPos = uSceneViewport.xy + vScene / uSceneViewport.z;
  float above = smoothstep(uHoverFade.z + 6.0, uHoverFade.z - 12.0, screenPos.y);
  if (above <= 0.001) return 1.0;
  float dist = distance(screenPos, uHoverFade.xy);
  float nearCursor = 1.0 - smoothstep(85.0, 220.0, dist);
  return 1.0 - above * nearCursor * uHoverFade.w * 0.88;
}
`;

export const lightingGLSL = `
uniform highp sampler2D uNormal;
uniform vec2 uNormalScale;
uniform float uResponse, uRelief, uLocalPower, uEnvAlpha;
uniform vec3 uDirection, uTint, uEmitter;
uniform float uWindowPower;
uniform vec3 uWindowColor, uWindow1, uWindow2, uWindow3;
in vec2 vScene;
${hoverOverflowGLSL}

float lightFalloff(vec3 light) {
  float falloff = max(0.0, 1.0 - distance(vScene, light.xy) / max(light.z, 0.001));
  return falloff * falloff;
}

vec3 lightingFactorForNormal(vec3 n) {
  float relief = 1.0 + uRelief * uResponse * (max(0.0, dot(n, normalize(uDirection))) - 0.55);
  vec3 factor = relief * uTint + lightFalloff(uEmitter) * uLocalPower * vec3(1.0, 0.65, 0.28);
  if (uWindowPower > 0.0) {
    float glow = lightFalloff(uWindow1) + lightFalloff(uWindow2) + lightFalloff(uWindow3);
    factor += glow * uWindowPower * uWindowColor;
  }
  return factor;
}

vec3 lightingFactor(vec3 encoded) {
  vec3 n = encoded * 2.0 - 1.0;
  return lightingFactorForNormal(normalize(vec3(n.xy * uNormalScale, n.z)));
}
`;

export const sceneVertex = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vScene;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vUV = aUV;
  vScene = aPosition;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

export function sceneQuad(x: number, y: number, width: number, height: number): PIXI.MeshGeometry {
  return new PIXI.MeshGeometry({
    positions: new Float32Array([x, y, x + width, y, x + width, y + height, x, y + height]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
}

export function placeSceneQuad(geometry: PIXI.MeshGeometry, x: number, y: number, width: number, height: number): void {
  const positions = geometry.getBuffer('aPosition');
  positions.data.set([x, y, x + width, y, x + width, y + height, x, y + height]);
  positions.update();
}

export function litLayer(layer: SceneLayerDef, texture: PIXI.Texture,
  resources: ReturnType<typeof materialResources>,
  masks: { window?: PIXI.TextureSource; lantern?: PIXI.TextureSource } = {}) {
  const width = layer.width ?? texture.width;
  const height = layer.height ?? texture.height;
  const extension = layer.groundExtension;
  const groundUniforms = extension && new PIXI.UniformGroup({
    uGroundExtension: {
      value: new Float32Array([
        extension.left / width, extension.right / width, (extension.leftInset ?? 0) / width,
        (extension.bottomTrim ?? 0) / height,
      ]),
      type: 'vec4<f32>',
    },
  });
  const shader = PIXI.Shader.from({
    gl: {
      vertex: sceneVertex,
      fragment: `#version 300 es
        precision highp float;
        in vec2 vUV;
        uniform highp sampler2D uDiffuse;
        uniform float uLayerOpacity;
        ${extension ? 'uniform vec4 uGroundExtension;' : ''}
        ${masks.window ? 'uniform highp sampler2D uWindowMask; uniform float uWindowGain;' : ''}
        ${masks.lantern ? 'uniform highp sampler2D uLanternMask; uniform float uLanternEmission;' : ''}
        out vec4 finalColor;
        ${lightingGLSL}
        void main() {
          vec2 uv = vUV;
          ${extension ? `
          float normalXSign = 1.0;
          float leftEdge = uGroundExtension.z;
          if (uv.x < leftEdge || uv.x > 1.0) {
            bool left = uv.x < leftEdge;
            float span = left ? uGroundExtension.x : uGroundExtension.y;
            float phase = mod(left ? leftEdge - uv.x : uv.x - 1.0, span * 2.0);
            float inward = min(phase, span * 2.0 - phase);
            uv.x = left ? leftEdge + inward : 1.0 - inward;
            normalXSign = phase < span ? -1.0 : 1.0;
          }
          // Ease out the painted alpha taper before it exposes the desktop edge.
          float bottomTrim = uGroundExtension.w;
          if (bottomTrim > 0.0) {
            uv.y -= bottomTrim * smoothstep(1.0 - 3.0 * bottomTrim, 1.0, uv.y);
          }
          ` : ''}
          vec4 diffuse = texture(uDiffuse, uv);
          vec3 rgb = diffuse.rgb;
          if (uRelief > 0.0) {
            vec3 normal = texture(uNormal, uv).rgb;
            ${extension ? 'normal.x = 0.5 + (normal.x - 0.5) * normalXSign;' : ''}
            rgb *= lightingFactor(normal);
          }
          // Pixi uploads premultiplied diffuse pixels. Keep the result within that alpha.
          ${masks.lantern ? `
          float flame = clamp(texture(uLanternMask, vUV).a * uLanternEmission, 0.0, 1.0);
          rgb = mix(rgb, vec3(1.0, 0.72, 0.28) * diffuse.a, flame);
          ` : ''}
          vec4 facade = vec4(clamp(rgb, vec3(0.0), vec3(diffuse.a)), diffuse.a);
          ${masks.window ? `
          // The seasonal diffuse already contains the translucent glass. Composite the
          // emissive backing through its own mask, with the facade over the backing.
          float coverage = texture(uWindowMask, vUV).a;
          vec3 interior = uWindowColor * uWindowGain;
          vec4 backing = vec4(interior * coverage, coverage);
          vec4 litWindow = facade + backing * (1.0 - facade.a);
          finalColor = vec4(min(litWindow.rgb, vec3(litWindow.a)), litWindow.a) * (uEnvAlpha * uLayerOpacity * hoverOverflowAlpha());
          ` : 'finalColor = facade * (uEnvAlpha * uLayerOpacity * hoverOverflowAlpha());'}
        }`,
    },
    resources: {
      uDiffuse: texture.source, ...resources,
      ...(groundUniforms && { groundUniforms }),
      ...(masks.window && { uWindowMask: masks.window }),
      ...(masks.lantern && { uLanternMask: masks.lantern }),
    },
  });
  const geometry = sceneQuad(layer.offsetX ?? 0, layer.offsetY ?? 0,
    width, height);
  return new PIXI.Mesh({ geometry, shader, texture });
}
