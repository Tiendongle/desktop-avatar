import * as PIXI from 'pixi.js';
import type { WaterRegionDef } from './types';

const WATER_VERTEX_GLSL = `#version 300 es
in vec2 aPosition;
in vec2 aUV;

out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main(void) {
  vUV = aUV;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}
`;

const WATER_FRAGMENT_GLSL = `#version 300 es
precision highp float;
precision highp int;

in vec2 vUV;
out vec4 finalColor;

uniform highp sampler2D uWaterTex;
uniform highp sampler2D uMaskBankTex;

uniform float uMotionTime;
uniform float uWaveTime;
uniform float uDistortion;
uniform float uBankInfluence;
uniform float uWaveSpacing;
uniform float uReflection;

// The V0.18 sampler treats integer positions as texel centers and wraps both neighbors.
vec3 sampleWater(vec2 position, ivec2 size) {
  vec2 wrapped = mod(position, vec2(size));
  ivec2 base = ivec2(wrapped);
  ivec2 next = (base + 1) % size;
  vec2 weight = fract(wrapped);
  vec3 top = mix(texelFetch(uWaterTex, base, 0).rgb,
                 texelFetch(uWaterTex, ivec2(next.x, base.y), 0).rgb, weight.x);
  vec3 bottom = mix(texelFetch(uWaterTex, ivec2(base.x, next.y), 0).rgb,
                    texelFetch(uWaterTex, next, 0).rgb, weight.x);
  return mix(top, bottom, weight.y);
}

void main(void) {
  ivec2 region = textureSize(uMaskBankTex, 0);
  ivec2 pixel = min(ivec2(vUV * vec2(region)), region - 1);
  vec2 maskBank = texelFetch(uMaskBankTex, pixel, 0).rg;
  float alpha = maskBank.r;
  if (alpha == 0.0) {
    discard;
  }

  float x = float(pixel.x);
  float y = float(pixel.y);
  float depth = y / max(1.0, float(region.y - 1));
  float spread = 1.5 + depth * 0.7;

  float motion = uMotionTime;
  float edge = maskBank.g * uBankInfluence;

  float groupWave = 0.5 + 0.5 * sin(
    y * 0.29 - motion * 1.05 +
    0.85 * sin(x * 0.037 + motion * 0.19) +
    0.45 * sin(y * 0.12 + motion * 0.27)
  );
  float gate = pow(clamp(groupWave, 0.0, 1.0), 1.0 + uWaveSpacing * 3.0);
  float calm = 1.0 - uWaveSpacing * (1.0 - gate);

  ivec2 waterSize = textureSize(uWaterTex, 0);
  float u = (x - float(region.x) * 0.5) / spread * 4.0 + float(waterSize.x) * 0.5
    + uDistortion * calm * (4.0 * sin(y * 0.22 + motion * 0.8) + 2.0 * sin(x * 0.08 - motion * 0.5))
    + edge * 3.0 * sin(y * 0.24 - motion * 0.85);

  float v = y * 3.4 - motion * 12.0 * (1.0 - 0.32 * edge)
    + uDistortion * calm * 2.0 * sin(x * 0.07 + y * 0.13 + motion * 0.7)
    + edge * 2.2 * sin(y * 0.31 - motion * 1.1);

  float shimmerRaw = max(
    0.0,
    sin(x * 0.13 + y * 0.38 + sin(x * 0.055 - uWaveTime * 0.9) * 1.7 + uWaveTime * 1.2) *
    sin(x * 0.047 - y * 0.19 + uWaveTime * 0.65)
  );
  float shimmer = pow(shimmerRaw, 5.0) * uReflection * (22.0 / 255.0);

  vec3 detail = sampleWater(vec2(u, v), waterSize);
  vec3 smoothed = (sampleWater(vec2(u, v - 12.0), waterSize) + 2.0 * detail
    + sampleWater(vec2(u, v + 12.0), waterSize)) * 0.25;
  float blend = uWaveSpacing * (1.0 - gate) * 0.92;
  vec3 rgb = clamp(mix(detail, smoothed, blend) + shimmer * calm * vec3(0.85, 1.0, 1.05), 0.0, 1.0);

  // Premultiplied alpha output for PixiJS v8 WebGL pipeline
  finalColor = vec4(rgb * alpha, alpha);
}
`;

export class WaterSurface {
  public readonly mesh: PIXI.Mesh<PIXI.MeshGeometry, PIXI.Shader>;
  public readonly def: WaterRegionDef;

  private readonly uniforms: PIXI.UniformGroup<{
    uMotionTime: { value: number; type: 'f32' };
    uWaveTime: { value: number; type: 'f32' };
    uDistortion: { value: number; type: 'f32' };
    uBankInfluence: { value: number; type: 'f32' };
    uWaveSpacing: { value: number; type: 'f32' };
    uReflection: { value: number; type: 'f32' };
  }>;

  private clock = 0;
  private animated: boolean;

  constructor(def: WaterRegionDef, waterBitmap: ImageBitmap, maskBitmap: ImageBitmap) {
    this.def = def;
    this.animated = def.animated;

    const waterSource = new PIXI.BufferImageSource({
      resource: WaterSurface.readPixels(waterBitmap, 0, 0, waterBitmap.width, waterBitmap.height),
      width: waterBitmap.width,
      height: waterBitmap.height,
      format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'nearest',
    });
    const maskBankSource = WaterSurface.buildMaskBankSource(def, maskBitmap);

    const { x, y, width, height } = def.roi;
    const positions = new Float32Array([
      x, y,
      x + width, y,
      x + width, y + height,
      x, y + height,
    ]);
    const uvs = new Float32Array([
      0, 0,
      1, 0,
      1, 1,
      0, 1,
    ]);
    const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
    const geometry = new PIXI.MeshGeometry({ positions, uvs, indices });

    this.uniforms = new PIXI.UniformGroup({
      uMotionTime: { value: 0, type: 'f32' },
      uWaveTime: { value: 0, type: 'f32' },
      uDistortion: { value: def.distortion, type: 'f32' },
      uBankInfluence: { value: def.bankInfluence, type: 'f32' },
      uWaveSpacing: { value: def.waveSpacing, type: 'f32' },
      uReflection: { value: def.reflectionIntensity, type: 'f32' },
    });

    const shader = PIXI.Shader.from({
      gl: {
        vertex: WATER_VERTEX_GLSL,
        fragment: WATER_FRAGMENT_GLSL,
      },
      resources: {
        uWaterTex: waterSource,
        uMaskBankTex: maskBankSource,
        waterUniforms: this.uniforms,
      },
    });

    this.mesh = new PIXI.Mesh({ geometry, shader });
  }

  private static readPixels(bitmap: ImageBitmap, x: number, y: number, width: number, height: number): Uint8ClampedArray {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Failed to create 2D context for water pixels');
    }
    ctx.drawImage(bitmap, -x, -y);
    return ctx.getImageData(0, 0, width, height).data;
  }

  private static buildMaskBankSource(def: WaterRegionDef, maskBitmap: ImageBitmap): PIXI.BufferImageSource {
    const { x: roiX, y: roiY, width, height } = def.roi;
    const maskPixels = WaterSurface.readPixels(maskBitmap, roiX, roiY, width, height);
    // R stores mask coverage and G stores the precomputed shoreline falloff.
    const maskBank = new Float32Array(width * height * 2);
    const falloff = Math.max(1, def.bankFalloffPx);

    for (let y = 0; y < height; y++) {
      const rowStart = y * width;
      let left = width;
      let right = -1;
      for (let x = 0; x < width; x++) {
        const pixel = rowStart + x;
        const value = maskPixels[pixel * 4];
        maskBank[pixel * 2] = value / 255;
        if (value > 127) {
          left = Math.min(left, x);
          right = x;
        }
      }

      for (let x = left; x <= right; x++) {
        const distance = Math.min(x - left, right - x);
        maskBank[(rowStart + x) * 2 + 1] = Math.exp(-distance / falloff);
      }
    }

    return new PIXI.BufferImageSource({
      resource: maskBank,
      width,
      height,
      format: 'rg32float',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'nearest',
    });
  }

  public update(dt: number, paused: boolean): void {
    if (!paused) {
      this.clock += Math.min(dt, 0.05) * this.def.currentSpeed;
    }
    this.uniforms.uniforms.uWaveTime = this.clock;
    this.uniforms.uniforms.uMotionTime = this.animated ? this.clock : 0;
  }

  public setAnimated(animated: boolean): void {
    this.animated = animated;
    this.uniforms.uniforms.uMotionTime = animated ? this.clock : 0;
  }

  public setReflectionIntensity(intensity: number): void {
    this.uniforms.uniforms.uReflection = intensity;
  }
}
