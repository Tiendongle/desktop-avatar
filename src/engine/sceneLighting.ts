import * as PIXI from 'pixi.js';
import type { LightingPreset, SceneLayerDef, SceneManifest, SceneMaterial } from './types';

const presets = {
  Off: { tint: [1, 1, 1], power: 0 },
  Day: { tint: [1, 1, 1], power: 0.08 },
  Dusk: { tint: [1, 0.83, 0.68], power: 0.4 },
  Night: { tint: [0.55, 0.68, 0.9], power: 0.8 },
};

const fixedDirection = [-0.7, -0.7, 0.8] as const;

export class SceneLighting {
  readonly uniforms = new PIXI.UniformGroup({
    uTint: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
    uDirection: { value: new Float32Array(fixedDirection), type: 'vec3<f32>' },
    uRelief: { value: 0, type: 'f32' },
    // Emitter x, y and radius in canonical scene pixels.
    uEmitter: { value: new Float32Array(3), type: 'vec3<f32>' },
    uLocalPower: { value: 0, type: 'f32' },
  });

  constructor(manifest: SceneManifest) {
    const layer = manifest.layers.find(layer => layer.localLight);
    if (layer?.localLight) {
      const light = layer.localLight;
      this.uniforms.uniforms.uEmitter.set([
        (layer.offsetX ?? 0) + light.offsetX, (layer.offsetY ?? 0) + light.offsetY, light.radius,
      ]);
    }
  }

  setPreset(preset: LightingPreset, lantern: boolean): void {
    const u = this.uniforms.uniforms;
    u.uTint.set(presets[preset].tint);
    u.uRelief = preset === 'Off' ? 0 : 0.85;
    u.uLocalPower = lantern && u.uEmitter[2] > 0 ? presets[preset].power : 0;
  }

  setDirection(x: number = fixedDirection[0], y: number = fixedDirection[1]): void {
    const direction = this.uniforms.uniforms.uDirection;
    direction[0] = x;
    direction[1] = y;
  }
}

export function materialResources(material: SceneMaterial, normal: ImageBitmap, lighting: SceneLighting) {
  return {
    uNormal: new PIXI.ImageSource({ resource: normal, alphaMode: 'no-premultiply-alpha' }),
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
in vec2 vScene;

vec3 lightingFactor(vec3 encoded) {
  vec3 n = encoded * 2.0 - 1.0;
  n = normalize(vec3(n.xy * uNormalScale, n.z));
  float relief = 1.0 + uRelief * uResponse * (max(0.0, dot(n, normalize(uDirection))) - 0.55);
  float falloff = max(0.0, 1.0 - distance(vScene, uEmitter.xy) / max(uEmitter.z, 0.001));
  return relief * uTint + falloff * falloff * uLocalPower * vec3(1.0, 0.65, 0.28);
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

export function litLayer(layer: SceneLayerDef, texture: PIXI.Texture, resources: ReturnType<typeof materialResources>) {
  const shader = PIXI.Shader.from({
    gl: {
      vertex: sceneVertex,
      fragment: `#version 300 es
        precision highp float;
        in vec2 vUV;
        uniform highp sampler2D uDiffuse;
        out vec4 finalColor;
        ${lightingGLSL}
        void main() {
          vec4 diffuse = texture(uDiffuse, vUV);
          vec3 rgb = diffuse.rgb;
          if (uRelief > 0.0) rgb *= lightingFactor(texture(uNormal, vUV).rgb);
          // Pixi uploads premultiplied diffuse pixels. Keep the result within that alpha.
          finalColor = vec4(clamp(rgb, vec3(0.0), vec3(diffuse.a)), diffuse.a);
        }`,
    },
    resources: { uDiffuse: texture.source, ...resources },
  });
  const geometry = sceneQuad(layer.offsetX ?? 0, layer.offsetY ?? 0,
    layer.width ?? texture.width, layer.height ?? texture.height);
  return new PIXI.Mesh({ geometry, shader });
}
