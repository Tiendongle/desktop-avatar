import * as PIXI from 'pixi.js';
import { SceneTerrainProfile } from './terrainProfile';
import { sceneAssetPaths, type LightingPreset, type SceneBundle, type SceneManifest,
  type SceneMaterial, type ScenePlane, type ViewportTransform } from './types';
import { litLayer, materialResources, SceneLighting } from './sceneLighting';
import { WaterSurface } from './waterShader';

const MAX_DESKTOP_SCALE = 1.85;

async function decodeImageBitmap(bytes: Uint8Array, assetPath: string, normalMap: boolean): Promise<ImageBitmap> {
  if (!bytes) {
    throw new Error(`Missing PNG buffer for scene asset: ${assetPath}`);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob, normalMap
    ? { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }
    : { premultiplyAlpha: 'premultiply' });
  if (bitmap.width <= 0 || bitmap.height <= 0) {
    throw new Error(`Decoded empty bitmap for scene asset: ${assetPath}`);
  }
  return bitmap;
}

export class SceneRenderer {
  public readonly root = new PIXI.Container();
  public readonly backContainer = new PIXI.Container();
  public readonly actorContainer = new PIXI.Container();
  public readonly frontContainer = new PIXI.Container();
  public readonly debugContainer = new PIXI.Container();

  public readonly manifest: SceneManifest;
  public readonly terrain: SceneTerrainProfile;

  private readonly waterSurfaces: WaterSurface[] = [];
  private readonly debugGraphics = new PIXI.Graphics();
  private environmentVisible = true;

  private viewport: ViewportTransform = {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    width: 1240,
    height: 120,
  };

  private constructor(
    manifest: SceneManifest,
    terrain: SceneTerrainProfile,
    backItems: Array<{ sortKey: number; display: PIXI.Container }>,
    frontItems: Array<{ sortKey: number; display: PIXI.Container }>,
    waterSurfaces: WaterSurface[],
    private readonly lighting: SceneLighting
  ) {
    this.manifest = manifest;
    this.terrain = terrain;
    this.waterSurfaces = waterSurfaces;

    backItems.sort((a, b) => a.sortKey - b.sortKey);
    for (const item of backItems) {
      this.backContainer.addChild(item.display);
    }

    frontItems.sort((a, b) => a.sortKey - b.sortKey);
    for (const item of frontItems) {
      this.frontContainer.addChild(item.display);
    }

    this.debugContainer.visible = false;
    this.debugContainer.addChild(this.debugGraphics);

    // 2.5D sandboxing: background+deck -> actor rig -> front railings/foliage -> terrain debug
    this.root.addChild(this.backContainer);
    this.root.addChild(this.actorContainer);
    this.root.addChild(this.frontContainer);
    this.root.addChild(this.debugContainer);
  }

  public static async load(bundle: SceneBundle): Promise<SceneRenderer> {
    const { manifest, assetBuffers } = bundle;

    const normalPaths = new Set([...manifest.layers, ...manifest.waterRegions]
      .map(item => item.material?.normalPath));
    const lighting = new SceneLighting(manifest);

    const decoded = await Promise.all(
      [...sceneAssetPaths(manifest)].map(async (assetPath) => {
        const bitmap = await decodeImageBitmap(assetBuffers[assetPath], assetPath, normalPaths.has(assetPath));
        return [assetPath, bitmap] as const;
      })
    );

    const bitmaps = new Map<string, ImageBitmap>(decoded);
    const loadMaterial = (material: SceneMaterial, diffuse: ImageBitmap) => {
      const normal = bitmaps.get(material.normalPath);
      if (!normal || normal.width !== diffuse.width || normal.height !== diffuse.height) {
        throw new Error(`Normal map must match diffuse dimensions: ${material.normalPath}`);
      }
      return materialResources(material, normal, lighting);
    };

    const planeRank = (plane: ScenePlane): number => {
      if (plane === 'background') return 0;
      if (plane === 'midground_back') return 1000;
      return 2000;
    };

    const backItems: Array<{ sortKey: number; display: PIXI.Container }> = [];
    const frontItems: Array<{ sortKey: number; display: PIXI.Container }> = [];
    const waterSurfaces: WaterSurface[] = [];

    for (const waterDef of manifest.waterRegions) {
      const waterBitmap = bitmaps.get(waterDef.texturePath);
      const maskBitmap = bitmaps.get(waterDef.maskPath);
      if (!waterBitmap || !maskBitmap) {
        throw new Error(`Missing water textures for region: ${waterDef.id}`);
      }
      const material = waterDef.material && loadMaterial(waterDef.material, waterBitmap);
      const surface = new WaterSurface(waterDef, waterBitmap, maskBitmap, material);
      waterSurfaces.push(surface);
      const target = waterDef.plane === 'foreground' ? frontItems : backItems;
      target.push({
        sortKey: planeRank(waterDef.plane) + waterDef.zIndex,
        display: surface.mesh,
      });
    }

    let landingSeat = null;
    for (const layerDef of manifest.layers) {
      const bitmap = bitmaps.get(layerDef.path);
      if (!bitmap) {
        throw new Error(`Missing texture for layer: ${layerDef.id}`);
      }
      if (layerDef.deckLandingSeat) {
        landingSeat = layerDef.deckLandingSeat;
      }
      const texture = PIXI.Texture.from(bitmap);
      let display: PIXI.Container;
      if (layerDef.material) {
        display = litLayer(layerDef, texture, loadMaterial(layerDef.material, bitmap));
      } else {
        const sprite = new PIXI.Sprite(texture);
        sprite.position.set(layerDef.offsetX ?? 0, layerDef.offsetY ?? 0);
        sprite.setSize(layerDef.width ?? texture.width, layerDef.height ?? texture.height);
        display = sprite;
      }
      const target = layerDef.plane === 'foreground' ? frontItems : backItems;
      target.push({
        sortKey: planeRank(layerDef.plane) + layerDef.zIndex,
        display,
      });
    }

    const terrain = new SceneTerrainProfile(
      manifest.terrain,
      manifest.pointsOfInterest,
      landingSeat
    );

    return new SceneRenderer(manifest, terrain, backItems, frontItems, waterSurfaces, lighting);
  }

  public resize(canvasWidth: number, canvasHeight: number): ViewportTransform {
    const canonicalW = this.manifest.canonicalSize.width;
    const canonicalH = this.manifest.canonicalSize.height;
    const rawScale = canvasWidth / canonicalW;
    const scale = rawScale <= MAX_DESKTOP_SCALE ? rawScale : MAX_DESKTOP_SCALE;
    const offsetX = rawScale <= MAX_DESKTOP_SCALE ? 0 : (canvasWidth - canonicalW * scale) * 0.5;
    const offsetY = canvasHeight - canonicalH * scale;

    this.viewport = {
      offsetX,
      offsetY,
      scale,
      width: canvasWidth,
      height: canvasHeight,
    };

    for (const container of [this.backContainer, this.frontContainer, this.debugContainer]) {
      container.position.set(offsetX, offsetY);
      container.scale.set(scale, scale);
    }

    this.terrain.setViewport(this.viewport);
    if (this.debugContainer.visible) {
      this.terrain.drawDebugGuide(this.debugGraphics);
    }
    return { ...this.viewport };
  }

  public getViewport(): ViewportTransform {
    return { ...this.viewport };
  }

  public getRecommendedAvatarHeight(): number {
    return Math.round(
      this.manifest.canonicalSize.height *
        this.viewport.scale *
        this.manifest.recommendedAvatarHeightRatio
    );
  }

  public update(dt: number, paused: boolean): void {
    if (!this.environmentVisible) return;
    for (const water of this.waterSurfaces) {
      water.update(dt, paused);
    }
  }

  public setEnvironmentVisible(visible: boolean): void {
    this.environmentVisible = visible;
    this.backContainer.visible = visible;
    this.frontContainer.visible = visible;
    if (!visible) {
      this.debugGraphics.clear();
    } else if (this.debugContainer.visible) {
      this.terrain.drawDebugGuide(this.debugGraphics);
    }
  }

  public isEnvironmentVisible(): boolean {
    return this.environmentVisible;
  }

  public setWaterAnimated(animated: boolean): void {
    for (const water of this.waterSurfaces) {
      water.setAnimated(animated);
    }
  }

  public setLighting(preset: LightingPreset, lantern: boolean): void {
    this.lighting.setPreset(preset, lantern);
  }

  public setLightDirection(x?: number, y?: number): void {
    this.lighting.setDirection(x, y);
  }

  public setDebugVisible(visible: boolean): void {
    this.debugContainer.visible = visible;
    if (visible && this.environmentVisible) {
      this.terrain.drawDebugGuide(this.debugGraphics);
    } else {
      this.debugGraphics.clear();
    }
  }

  public hitTestWalkable(clientX: number, clientY: number): boolean {
    if (!this.environmentVisible) return false;
    const { minX, maxX } = this.terrain.getWalkBounds();
    const edgePad = 32 * this.viewport.scale;
    if (clientX < minX - edgePad || clientX > maxX + edgePad) {
      return false;
    }
    const surfaceY = this.terrain.getSurfaceY(clientX);
    return clientY >= surfaceY - 24 * this.viewport.scale && clientY <= this.viewport.height;
  }
}
