import * as PIXI from 'pixi.js';
import type { LightingPreset, SceneLayerDef, SceneManifest, SceneMaterial, ViewportTransform } from './types';

const presets = {
  Off: { tint: [1, 1, 1], power: 0, smokeTone: [1, 1, 0.98], windowPower: 0, windowGain: 1 },
  Day: { tint: [1, 1, 1], power: 0.08, smokeTone: [1, 1, 0.98], windowPower: 0, windowGain: 1 },
  Dusk: { tint: [1, 0.83, 0.68], power: 0.4, smokeTone: [1.22, 0.92, 0.65], windowPower: 0.16, windowGain: 1.056 },
  Night: { tint: [0.55, 0.68, 0.9], power: 0.8, smokeTone: [0.65, 0.79, 1.15], windowPower: 0.48, windowGain: 1.46 },
};

const fixedDirection = [-0.7, -0.7, 0.8] as const;

export class SceneLighting {
  readonly uniforms = new PIXI.UniformGroup({
    uTint: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
    uDirection: { value: new Float32Array(fixedDirection), type: 'vec3<f32>' },
    uRelief: { value: 0, type: 'f32' },
    uRigLightingEnabled: { value: 1, type: 'f32' },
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
  private preset: LightingPreset = 'Off';
  private lanternEnabled = false;
  private cottageVisible = false;
  private lightTime = 0;

  constructor(manifest: SceneManifest) {
    this.windowColors = manifest.cottage?.windowColors;
    this.setPreset('Off', false);
    const layer = manifest.layers.find(layer => layer.localLight);
    if (layer?.localLight) {
      const light = layer.localLight;
      this.uniforms.uniforms.uEmitter.set([
        (layer.offsetX ?? 0) + light.offsetX, (layer.offsetY ?? 0) + light.offsetY, light.radius,
      ]);
    }
  }

  setPreset(preset: LightingPreset, lantern: boolean): void {
    this.preset = preset;
    this.lanternEnabled = lantern;
    const u = this.uniforms.uniforms;
    u.uTint.set(presets[preset].tint);
    u.uRelief = preset === 'Off' ? 0 : 0.85;
    u.uSmokeTone.set(presets[preset].smokeTone);
    if (this.windowColors) {
      const color = new PIXI.Color(this.windowColors[preset === 'Off' ? 'Day' : preset]);
      color.toRgbArray(u.uWindowColor);
    }
    this.updateLightLevels();
  }

  setCottageVisible(visible: boolean): void {
    this.cottageVisible = visible;
    this.updateLightLevels();
  }

  update(dt: number): void {
    this.lightTime += dt;
    this.updateLightLevels();
  }

  private updateLightLevels(): void {
    const u = this.uniforms.uniforms;
    const { power, windowPower, windowGain } = presets[this.preset];
    const t = this.lightTime;
    if (this.lanternEnabled && power > 0 && u.uEmitter[2] > 0) {
      // Overlap smooth oscillations so the flame flutters without snapping or an obvious beat.
      const flicker = 1 + 0.072 * Math.sin(t * 5.9) + 0.051 * Math.sin(t * 9.7 + 0.8) +
        0.026 * Math.sin(t * 16.4 + 1.6);
      u.uLocalPower = power * flicker;
      u.uLanternEmission = (0.42 + power * 0.58) * flicker;
    } else {
      u.uLocalPower = 0;
      u.uLanternEmission = 0;
    }

    // The three panes share one slower fire inside the cottage.
    const fireplace = this.cottageVisible && this.preset === 'Night'
      ? 1 + 0.12 * Math.sin(t * 1.35 + 0.4) + 0.045 * Math.sin(t * 2.67 + 1.3)
      : 1;
    u.uWindowPower = this.cottageVisible ? windowPower * fireplace : 0;
    u.uWindowGain = windowGain * fireplace;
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

  setRigLightingEnabled(enabled: boolean): void {
    this.uniforms.uniforms.uRigLightingEnabled = enabled ? 1 : 0;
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
    }),
  };
}

export const lightingGLSL = `
uniform highp sampler2D uNormal;
uniform vec2 uNormalScale;
uniform float uResponse, uRelief, uLocalPower;
uniform vec3 uDirection, uTint, uEmitter;
uniform float uWindowPower;
uniform vec3 uWindowColor, uWindow1, uWindow2, uWindow3;
in vec2 vScene;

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
          finalColor = vec4(min(litWindow.rgb, vec3(litWindow.a)), litWindow.a);
          ` : 'finalColor = facade;'}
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
