import * as PIXI from 'pixi.js';
import { CottageSmoke } from './cottageSmoke';
import { litLayer, placeSceneQuad, type materialResources, type SceneLighting } from './sceneLighting';
import type { SceneTerrainProfile } from './terrainProfile';
import { cottageSeasons, type CottageDef, type CottageSeason, type SceneMaterial, type ViewportTransform } from './types';

const edgeMargin = 8;
const HIT_MASK_SIZE = 96;

interface CottageAlphaMask {
  width: number;
  height: number;
  data: Uint8Array;
}

function buildAlphaMask(bitmap: ImageBitmap): CottageAlphaMask | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = HIT_MASK_SIZE;
  canvas.height = HIT_MASK_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, HIT_MASK_SIZE, HIT_MASK_SIZE);
  ctx.drawImage(bitmap, 0, 0, HIT_MASK_SIZE, HIT_MASK_SIZE);
  const pixels = ctx.getImageData(0, 0, HIT_MASK_SIZE, HIT_MASK_SIZE).data;
  const data = new Uint8Array(HIT_MASK_SIZE * HIT_MASK_SIZE);
  for (let i = 0; i < data.length; i++) {
    data[i] = pixels[i * 4 + 3];
  }
  return { width: HIT_MASK_SIZE, height: HIT_MASK_SIZE, data };
}

function stepAlpha(current: number, target: number, rate: number, dt: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= 0.004) return target;
  return current + diff * (1 - Math.exp(-Math.max(0, dt) * rate));
}

export class Cottage {
  readonly container = new PIXI.Container();
  private readonly smoke: CottageSmoke;
  private readonly facades = new Map<CottageSeason, ReturnType<typeof litLayer>>();
  private readonly alphaMasks = new Map<CottageSeason, CottageAlphaMask>();
  private readonly seasonAlphas = new Map<CottageSeason, number>();
  private season: CottageSeason = 'summer';
  private targetVisible = true;
  private cottageAlpha = 1;
  private targetSmoke = true;
  private smokeAlpha = 1;
  private smokeNeedsReset = false;
  private height = 0;
  private groundExtension = 0;
  private placedBounds: { x: number; y: number; width: number; height: number } | null = null;

  constructor(private readonly def: CottageDef, private readonly lighting: SceneLighting,
    private readonly terrain: SceneTerrainProfile, private readonly sceneWidth: number, bitmaps: Map<string, ImageBitmap>,
    loadMaterial: (material: SceneMaterial, diffuse: ImageBitmap) => ReturnType<typeof materialResources>) {
    this.smoke = new CottageSmoke(lighting, def.smokeLightAmount);
    this.container.addChild(this.smoke.mesh);
    const textures = new Map<ImageBitmap, PIXI.Texture>();
    const textureFor = (bitmap: ImageBitmap) => {
      let texture = textures.get(bitmap);
      if (!texture) {
        texture = PIXI.Texture.from(bitmap);
        textures.set(bitmap, texture);
      }
      return texture;
    };
    for (const season of cottageSeasons) {
      const entry = def.seasons[season];
      const diffuse = bitmaps.get(entry.path);
      const mask = bitmaps.get(entry.windowMaskPath);
      if (!diffuse || !mask || diffuse.width !== mask.width || diffuse.height !== mask.height) {
        throw new Error(`Cottage window mask must match its diffuse: ${season}`);
      }
      const facade = litLayer({ id: season, path: entry.path, plane: 'background', zIndex: 0 },
        textureFor(diffuse), loadMaterial(entry.material, diffuse), { window: textureFor(mask).source });
      this.facades.set(season, facade);
      this.seasonAlphas.set(season, season === this.season ? 1 : 0);
      const alphaMask = buildAlphaMask(diffuse);
      if (alphaMask) {
        this.alphaMasks.set(season, alphaMask);
      }
      this.container.addChild(facade);
    }
    this.setAppearance(this.season, true, true, true);
  }

  setAppearance(season: CottageSeason, visible: boolean, showSmoke: boolean, immediate = false): void {
    const seasonChanged = season !== this.season;
    this.season = season;
    this.targetVisible = visible;
    this.targetSmoke = showSmoke;

    if (seasonChanged) {
      const activeFacade = this.facades.get(season);
      if (activeFacade) {
        this.container.setChildIndex(activeFacade, this.container.children.length - 1);
      }
    }

    if (immediate) {
      this.cottageAlpha = visible ? 1 : 0;
      this.smokeAlpha = showSmoke ? 1 : 0;
      for (const key of cottageSeasons) {
        this.seasonAlphas.set(key, key === season ? 1 : 0);
      }
      if (!visible || !showSmoke) {
        this.smoke.reset();
        this.smokeNeedsReset = false;
      }
    }

    if (seasonChanged && this.height > 0) {
      this.place(this.height);
    }
    this.applyVisualAlphas();
  }

  place(requestedHeight: number, groundExtension = this.groundExtension): void {
    this.height = requestedHeight;
    this.groundExtension = groundExtension;
    const left = edgeMargin - groundExtension;
    const right = this.sceneWidth + groundExtension - edgeMargin;
    const groundX = this.def.groundX + groundExtension * (this.def.extensionOffset ?? 0);

    for (const key of cottageSeasons) {
      const variant = this.def.seasons[key];
      const facade = this.facades.get(key)!;
      const aspect = facade.texture.width / facade.texture.height;
      const width = Math.min(requestedHeight * aspect, this.sceneWidth - 2 * edgeMargin);
      const height = width / aspect;
      const anchorOffsetX = width * variant.groundAnchor[0];
      const x = Math.max(left, Math.min(groundX - anchorOffsetX, right - width));
      const y = this.terrain.sampleCanonicalY(x + anchorOffsetX) - height * variant.groundAnchor[1];
      placeSceneQuad(facade.geometry, x, y, width, height);

      if (key === this.season) {
        this.placedBounds = { x, y, width, height };
        this.lighting.placeWindows(variant.windows, x, y, width, height);
        this.smoke.place(x + width * variant.chimneyUV[0], y + height * variant.chimneyUV[1], width / 512);
      }
    }
  }

  hitTest(screenX: number, screenY: number, viewport: ViewportTransform): boolean {
    if (!this.targetVisible || this.cottageAlpha < 0.25 || !this.placedBounds || viewport.scale <= 0) return false;
    const cx = (screenX - viewport.offsetX) / viewport.scale;
    const cy = (screenY - viewport.offsetY) / viewport.scale;
    const { x, y, width, height } = this.placedBounds;
    if (cx < x || cx > x + width || cy < y || cy > y + height) return false;

    const mask = this.alphaMasks.get(this.season);
    if (!mask) return true;
    const u = Math.min(mask.width - 1, Math.max(0, Math.floor(((cx - x) / width) * mask.width)));
    const v = Math.min(mask.height - 1, Math.max(0, Math.floor(((cy - y) / height) * mask.height)));
    return mask.data[v * mask.width + u] >= 24;
  }

  getScreenBounds(viewport: ViewportTransform): { x: number; y: number; width: number; height: number } | null {
    if (!this.targetVisible || this.cottageAlpha < 0.25 || !this.placedBounds || viewport.scale <= 0) return null;
    const { x, y, width, height } = this.placedBounds;
    return {
      x: viewport.offsetX + x * viewport.scale,
      y: viewport.offsetY + y * viewport.scale,
      width: width * viewport.scale,
      height: height * viewport.scale,
    };
  }

  update(dt: number, paused = false): void {
    this.cottageAlpha = stepAlpha(this.cottageAlpha, this.targetVisible ? 1 : 0, 11, dt);
    this.smokeAlpha = stepAlpha(this.smokeAlpha, this.targetSmoke ? 1 : 0, 10, dt);

    for (const key of cottageSeasons) {
      const current = this.seasonAlphas.get(key) ?? 0;
      const isActive = key === this.season;
      const next = stepAlpha(current, isActive ? 1 : 0, isActive ? 12 : 5, dt);
      this.seasonAlphas.set(key, next);
    }

    this.applyVisualAlphas();

    const effSmoke = this.smokeAlpha * this.cottageAlpha;
    if (effSmoke > 0.001) {
      this.smokeNeedsReset = true;
      if (!paused) {
        this.smoke.update(dt);
      }
    } else if (this.smokeNeedsReset) {
      this.smoke.reset();
      this.smokeNeedsReset = false;
    }
  }

  renderEffects(renderer: PIXI.Renderer): void {
    if (this.container.visible && this.smoke.mesh.visible) {
      this.smoke.render(renderer);
    }
  }

  private applyVisualAlphas(): void {
    this.container.visible = this.cottageAlpha > 0.001;
    for (const [key, facade] of this.facades) {
      const alpha = (this.seasonAlphas.get(key) ?? 0) * this.cottageAlpha;
      facade.visible = alpha > 0.001;
      const uniforms = (facade.shader!.resources.materialUniforms as PIXI.UniformGroup).uniforms;
      uniforms.uLayerOpacity = alpha;
    }
    this.lighting.setCottageStrength(this.cottageAlpha);
    const effSmoke = this.smokeAlpha * this.cottageAlpha;
    this.smoke.setOpacity(effSmoke);
    this.smoke.mesh.visible = effSmoke > 0.001;
  }
}
