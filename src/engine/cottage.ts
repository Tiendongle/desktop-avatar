import * as PIXI from 'pixi.js';
import { CottageSmoke } from './cottageSmoke';
import { litLayer, placeSceneQuad, type materialResources, type SceneLighting } from './sceneLighting';
import type { SceneTerrainProfile } from './terrainProfile';
import { cottageSeasons, type CottageDef, type CottageSeason, type SceneMaterial } from './types';

const edgeMargin = 8;

export class Cottage {
  readonly container = new PIXI.Container();
  private readonly smoke: CottageSmoke;
  private readonly facades = new Map<CottageSeason, ReturnType<typeof litLayer>>();
  private season: CottageSeason = 'summer';
  private showSmoke = true;
  private height = 0;
  private groundExtension = 0;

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
      this.container.addChild(facade);
    }
    this.setAppearance(this.season, true, true);
  }

  setAppearance(season: CottageSeason, visible: boolean, showSmoke: boolean): void {
    const seasonChanged = season !== this.season;
    if (seasonChanged || showSmoke !== this.showSmoke || visible !== this.container.visible) {
      this.smoke.reset();
    }
    this.season = season;
    this.showSmoke = showSmoke;
    this.container.visible = visible;
    this.smoke.mesh.visible = showSmoke;
    for (const [key, facade] of this.facades) facade.visible = key === season;
    this.lighting.setCottageVisible(visible);
    if (seasonChanged && this.height > 0) this.place(this.height);
  }

  place(requestedHeight: number, groundExtension = this.groundExtension): void {
    this.height = requestedHeight;
    this.groundExtension = groundExtension;
    const variant = this.def.seasons[this.season];
    const facade = this.facades.get(this.season)!;
    const aspect = facade.texture.width / facade.texture.height;
    const width = Math.min(requestedHeight * aspect, this.sceneWidth - 2 * edgeMargin);
    const height = width / aspect;
    const anchorOffsetX = width * variant.groundAnchor[0];
    const groundX = this.def.groundX + groundExtension * (this.def.extensionOffset ?? 0);
    const left = edgeMargin - groundExtension;
    const right = this.sceneWidth + groundExtension - edgeMargin;
    const x = Math.max(left, Math.min(groundX - anchorOffsetX, right - width));
    const y = this.terrain.sampleCanonicalY(x + anchorOffsetX) - height * variant.groundAnchor[1];
    placeSceneQuad(facade.geometry, x, y, width, height);
    this.lighting.placeWindows(variant.windows, x, y, width, height);
    this.smoke.place(x + width * variant.chimneyUV[0], y + height * variant.chimneyUV[1], width / 512);
  }

  update(dt: number): void {
    if (this.container.visible && this.showSmoke) this.smoke.update(dt);
  }

  renderEffects(renderer: PIXI.Renderer): void {
    if (this.container.visible) this.smoke.render(renderer);
  }
}
