import * as PIXI from 'pixi.js';
import { hoverOverflowGLSL, placeSceneQuad, sceneQuad, sceneVertex, type SceneLighting } from './sceneLighting';
import { ChimneySmoke, defaults, makeSmokeTextures } from './vendor/cottage-smoke.mjs';

// The simulation uses the handoff's 512-pixel cottage texture space. The field has
// room for the rising plume and is rasterized at half resolution.
const field = { width: 640, height: 500, originX: 320, originY: 390 };

const smokeFragment = `#version 300 es
precision highp float;
in vec2 vUV;
in vec2 vScene;
uniform highp sampler2D uDensity;
uniform vec3 uDirection, uSmokeTone;
uniform float uRelief, uSmokeLightAmount, uSmokeOpacity, uEnvAlpha;
out vec4 finalColor;
${hoverOverflowGLSL}

const vec2 fieldSize = vec2(${field.width}.0, ${field.height}.0);
const vec2 origin = vec2(${field.originX}.0, ${field.originY}.0);

float densityAt(vec2 position) {
  vec2 uv = position / fieldSize;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  return texture(uDensity, uv).a;
}

void main() {
  float density = texture(uDensity, vUV).a;
  if (density == 0.0) discard;

  vec2 position = vUV * fieldSize;
  vec2 toLight = origin + uDirection.xy * 350.0 - position;
  float distanceToLight = length(toLight);
  vec2 lightStep = toLight / max(1.0, distanceToLight) * 20.0;
  vec2 fixedStep = vec2(-20.0);
  float attenuation = distanceToLight / 490.0;
  float amount = uSmokeLightAmount * uRelief / (1.0 + attenuation * attenuation);
  float fixedDensity = 0.0;
  float litDensity = 0.0;
  for (int i = 1; i <= 3; i++) {
    fixedDensity += densityAt(position + fixedStep * float(i)) / 3.0;
    litDensity += densityAt(position + lightStep * float(i)) / 3.0;
  }
  float upstream = mix(fixedDensity, litDensity, amount);
  float shadow = min(1.0, upstream * 1.6 + max(0.0, upstream - density) * 0.8) * 0.18;
  float highlight = max(0.0, density - upstream) * 0.12;
  vec3 base = vec3(226.0, 220.0, 207.0);
  vec3 cool = vec3(146.0, 155.0, 163.0);
  vec3 warm = vec3(249.0, 244.0, 230.0);
  vec3 rgb = (base + (cool - base) * shadow + (warm - base) * highlight) / 255.0;
  rgb *= mix(vec3(1.0), uSmokeTone * (0.88 + 0.24 * (1.0 - upstream)), amount);
  finalColor = vec4(min(rgb, vec3(1.0)) * density, density) * (uSmokeOpacity * uEnvAlpha * hoverOverflowAlpha());
}
`;

export class CottageSmoke {
  readonly mesh: PIXI.Mesh<PIXI.MeshGeometry, PIXI.Shader>;
  private readonly simulation = new ChimneySmoke();
  private readonly particles = new PIXI.Container();
  private readonly textures = makeSmokeTextures().map(canvas => PIXI.Texture.from(canvas));
  private readonly sprites = Array.from({ length: defaults.max }, () => {
    const sprite = new PIXI.Sprite();
    sprite.anchor.set(0.5);
    sprite.visible = false;
    this.particles.addChild(sprite);
    return sprite;
  });
  private readonly density = PIXI.RenderTexture.create({ width: field.width, height: field.height, resolution: 0.5 });
  private readonly geometry = sceneQuad(0, 0, 1, 1);
  private readonly smokeUniforms: PIXI.UniformGroup<{
    uSmokeLightAmount: { value: number; type: 'f32' };
    uSmokeOpacity: { value: number; type: 'f32' };
  }>;
  private dirty = true;

  constructor(lighting: SceneLighting, amount: number) {
    this.smokeUniforms = new PIXI.UniformGroup({
      uSmokeLightAmount: { value: amount, type: 'f32' },
      uSmokeOpacity: { value: 1, type: 'f32' },
    });
    const shader = PIXI.Shader.from({
      gl: { vertex: sceneVertex, fragment: smokeFragment },
      resources: {
        uDensity: this.density.source,
        sceneLighting: lighting.uniforms,
        smokeUniforms: this.smokeUniforms,
      },
    });
    this.mesh = new PIXI.Mesh({ geometry: this.geometry, shader });
  }

  setOpacity(opacity: number): void {
    this.smokeUniforms.uniforms.uSmokeOpacity = Math.max(0, Math.min(1, opacity));
  }

  place(chimneyX: number, chimneyY: number, scale: number): void {
    placeSceneQuad(this.geometry, chimneyX - field.originX * scale, chimneyY - field.originY * scale,
      field.width * scale, field.height * scale);
  }

  reset(): void {
    this.simulation.reset();
    for (const sprite of this.sprites) sprite.visible = false;
    this.dirty = true;
  }

  update(dt: number): void {
    const particles = this.simulation.update(dt);
    for (const [i, sprite] of this.sprites.entries()) {
      const particle = particles[i];
      sprite.visible = !!particle;
      if (!particle) continue;
      sprite.texture = this.textures[particle.variant];
      sprite.position.set(field.originX + particle.x, field.originY + particle.y);
      sprite.setSize(particle.width, particle.height);
      sprite.rotation = particle.angle;
      sprite.alpha = particle.alpha;
    }
    this.dirty = true;
  }

  render(renderer: PIXI.Renderer): void {
    if (!this.mesh.visible || !this.dirty) return;
    renderer.render({ container: this.particles, target: this.density, clear: true });
    this.dirty = false;
  }
}
