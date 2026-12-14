import * as PIXI from 'pixi.js';
import { SceneTerrainProfile } from './terrainProfile';
import { Cottage } from './cottage';
import { SceneLantern } from './sceneLantern';
import { sceneAssetPaths, sceneTextureVariants, type CottageSeason, type LightingPreset, type SceneBundle, type SceneManifest,
  type SceneLayerDef, type SceneMaterial, type ScenePlane, type ViewportTransform } from './types';
import { litLayer, materialResources, placeSceneQuad, SceneLighting } from './sceneLighting';
import type { CycleAnchor } from './dayNightCycle';
import { WaterSurface } from './waterShader';

const MAX_DESKTOP_SCALE = 1.85;
const TEXTURE_HEADROOM = 1.15;
type LitSceneLayer = { layer: SceneLayerDef; mesh: ReturnType<typeof litLayer>; width: number; height: number };
type LayerTexture = { density: number; texture: PIXI.Texture; normal: PIXI.ImageSource };
type TextureVariantLayer = { mesh: ReturnType<typeof litLayer>; textures: LayerTexture[] };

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
  private envAlpha = 1;
  private groundExtensionWidth = 0;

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
    private readonly lighting: SceneLighting,
    private readonly cottage: Cottage | undefined,
    public readonly lantern: SceneLantern | undefined,
    private readonly groundLayers: LitSceneLayer[],
    private readonly meadowLayers: LitSceneLayer[],
    private readonly variantLayers: TextureVariantLayer[],
    private readonly unlitDisplays: PIXI.Container[]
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

  public static async load(bundle: SceneBundle, lighting = new SceneLighting(bundle.manifest)): Promise<SceneRenderer> {
    const { manifest, assetBuffers } = bundle;

    const normalPaths = new Set([...manifest.layers, ...manifest.waterRegions,
      ...Object.values(manifest.cottage?.seasons ?? {})]
      .map(item => item.material?.normalPath));
    for (const layer of manifest.layers) {
      for (const variant of sceneTextureVariants(layer)) {
        normalPaths.add(variant.normalPath);
      }
    }
    const decoded = await Promise.all(
      [...sceneAssetPaths(manifest)].map(async (assetPath) => {
        const bitmap = await decodeImageBitmap(assetBuffers[assetPath], assetPath, normalPaths.has(assetPath));
        return [assetPath, bitmap] as const;
      })
    );

    const bitmaps = new Map<string, ImageBitmap>(decoded);
    const normalSources = new Map<string, PIXI.ImageSource>();
    const loadNormal = (normalPath: string, diffuse: ImageBitmap): PIXI.ImageSource => {
      const normal = bitmaps.get(normalPath);
      if (!normal || normal.width !== diffuse.width || normal.height !== diffuse.height) {
        throw new Error(`Normal map must match diffuse dimensions: ${normalPath}`);
      }
      let source = normalSources.get(normalPath);
      if (!source) {
        source = new PIXI.ImageSource({ resource: normal, alphaMode: 'no-premultiply-alpha' });
        normalSources.set(normalPath, source);
      }
      return source;
    };
    const loadMaterial = (material: SceneMaterial, diffuse: ImageBitmap) =>
      materialResources(material, loadNormal(material.normalPath, diffuse), lighting);

    const planeRank = (plane: ScenePlane): number => {
      if (plane === 'background') return 0;
      if (plane === 'midground_back') return 1000;
      return 2000;
    };

    const backItems: Array<{ sortKey: number; display: PIXI.Container }> = [];
    const frontItems: Array<{ sortKey: number; display: PIXI.Container }> = [];
    const waterSurfaces: WaterSurface[] = [];
    const groundLayers: LitSceneLayer[] = [];
    const meadowLayers: LitSceneLayer[] = [];
    const variantLayers: TextureVariantLayer[] = [];
    const unlitDisplays: PIXI.Container[] = [];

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

    const landingSeat = manifest.layers.filter(layer => layer.deckLandingSeat).at(-1)?.deckLandingSeat ?? null;
    const groundLayer = manifest.layers.find(layer => layer.material && layer.groundExtension);
    const extension = groundLayer?.groundExtension;
    const groundX = groundLayer?.offsetX ?? 0;
    const groundWidth = groundLayer
      ? groundLayer.width ?? bitmaps.get(groundLayer.path)!.width
      : manifest.canonicalSize.width;
    const terrain = new SceneTerrainProfile(manifest.terrain, manifest.pointsOfInterest, landingSeat, extension && {
      leftEdge: groundX + (extension.leftInset ?? 0),
      rightEdge: groundX + groundWidth,
      leftSpan: extension.left,
      rightSpan: extension.right,
    });
    const fillerLayers = (manifest.meadowFiller ?? []).map((filler, index): SceneLayerDef => {
      const source = manifest.layers.find(layer => layer.id === filler.source);
      const bitmap = source && bitmaps.get(source.path);
      if (!source?.material || !bitmap || source.lantern || source.groundExtension || source.deckLandingSeat) {
        throw new Error(`Invalid meadow filler source: ${filler.source}`);
      }
      const width = source.width ?? bitmap.width;
      const height = source.height ?? bitmap.height;
      const sourceX = (source.offsetX ?? 0) + width / 2;
      const groundOffset = filler.groundOffset ?? ((source.offsetY ?? 0) + height - terrain.sampleCanonicalY(sourceX));
      return {
        ...source,
        id: `meadow-filler-${index}`,
        plane: filler.plane ?? source.plane,
        zIndex: filler.zIndex ?? source.zIndex,
        width: width * filler.scale,
        height: height * filler.scale,
        offsetX: filler.x - width * filler.scale / 2,
        offsetY: terrain.sampleCanonicalY(filler.x) + (groundOffset - height) * filler.scale,
        meadowPlacement: { extensionOffset: filler.extensionOffset, minExtension: filler.minExtension },
      };
    });

    let lantern: SceneLantern | undefined;
    for (const layerDef of [...manifest.layers, ...fillerLayers]) {
      const bitmap = bitmaps.get(layerDef.path);
      if (!bitmap) {
        throw new Error(`Missing texture for layer: ${layerDef.id}`);
      }
      const texture = PIXI.Texture.from(bitmap);
      let display: PIXI.Container;
      if (layerDef.material) {
        const material = loadMaterial(layerDef.material, bitmap);
        if (layerDef.lantern && layerDef.localLight) {
          const mask = bitmaps.get(layerDef.lantern.emissionMaskPath);
          if (!mask || mask.width !== bitmap.width || mask.height !== bitmap.height) {
            throw new Error(`Lantern emission map must match diffuse dimensions: ${layerDef.id}`);
          }
          const mesh = litLayer(layerDef, texture, material, { lantern: PIXI.Texture.from(mask).source });
          lantern = new SceneLantern(mesh, layerDef, lighting, layerDef.lantern.gripUV, layerDef.localLight);
          display = mesh;
        } else {
          const mesh = litLayer(layerDef, texture, material);
          display = mesh;
          const width = layerDef.width ?? texture.width;
          const height = layerDef.height ?? texture.height;
          const variants = sceneTextureVariants(layerDef);
          if (variants.length > 0) {
            const textures: LayerTexture[] = [{ density: texture.width / width, texture, normal: material.uNormal }];
            for (const variant of variants) {
              const diffuse = bitmaps.get(variant.path);
              if (!diffuse || diffuse.width * bitmap.height !== diffuse.height * bitmap.width) {
                throw new Error(`Texture variant must match source proportions: ${variant.path}`);
              }
              textures.push({
                density: diffuse.width / width,
                texture: PIXI.Texture.from(diffuse),
                normal: loadNormal(variant.normalPath, diffuse),
              });
            }
            textures.sort((a, b) => a.density - b.density);
            variantLayers.push({ mesh, textures });
          }
          if (layerDef.groundExtension) groundLayers.push({ layer: layerDef, mesh, width, height });
          if (layerDef.meadowPlacement) {
            mesh.visible = (layerDef.meadowPlacement.minExtension ?? 0) <= 0;
            meadowLayers.push({ layer: layerDef, mesh, width, height });
          }
        }
      } else {
        const sprite = new PIXI.Sprite(texture);
        sprite.position.set(layerDef.offsetX ?? 0, layerDef.offsetY ?? 0);
        sprite.setSize(layerDef.width ?? texture.width, layerDef.height ?? texture.height);
        unlitDisplays.push(sprite);
        display = sprite;
      }
      const target = layerDef.plane === 'foreground' ? frontItems : backItems;
      target.push({
        sortKey: planeRank(layerDef.plane) + layerDef.zIndex,
        display,
      });
    }

    const cottage = manifest.cottage && new Cottage(manifest.cottage, lighting,
      terrain, manifest.canonicalSize.width, bitmaps, loadMaterial);
    if (cottage) {
      backItems.push({ sortKey: planeRank('midground_back'), display: cottage.container });
    }
    return new SceneRenderer(manifest, terrain, backItems, frontItems, waterSurfaces, lighting, cottage, lantern,
      groundLayers, meadowLayers, variantLayers, unlitDisplays);
  }

  public resize(canvasWidth: number, canvasHeight: number, fernHeight?: number, pixelRatio = 1): ViewportTransform {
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
    this.lighting.setViewport(this.viewport);

    for (const container of [this.backContainer, this.frontContainer, this.debugContainer]) {
      container.position.set(offsetX, offsetY);
      container.scale.set(scale, scale);
    }

    const renderDensity = scale * pixelRatio;
    // Keep 1× at native size, with sampling headroom for the larger textures.
    const textureDensity = renderDensity <= 1 ? renderDensity : renderDensity * TEXTURE_HEADROOM;
    for (const { mesh, textures } of this.variantLayers) {
      const match = textures.find(texture => texture.density >= textureDensity) ?? textures[textures.length - 1];
      if (mesh.texture === match.texture) continue;
      mesh.texture = match.texture;
      mesh.shader!.resources.uDiffuse = match.texture.source;
      mesh.shader!.resources.uNormal = match.normal;
    }

    const groundExtension = this.groundLayers.length > 0 && scale > 0 ? offsetX / scale : 0;
    if (groundExtension !== this.groundExtensionWidth) {
      this.groundExtensionWidth = groundExtension;
      for (const { layer, mesh, width, height } of this.groundLayers) {
        placeSceneQuad(mesh.geometry, (layer.offsetX ?? 0) - groundExtension, layer.offsetY ?? 0,
          width + 2 * groundExtension, height);
        const uv = mesh.geometry.getBuffer('aUV');
        const inset = groundExtension / width;
        // Keep the crossing at its authored scale and sample reflected edge art across the margins.
        uv.data.set([-inset, 0, 1 + inset, 0, 1 + inset, 1, -inset, 1]);
        uv.update();
      }
      for (const { layer, mesh, width, height } of this.meadowLayers) {
        const { extensionOffset, minExtension = 0 } = layer.meadowPlacement!;
        mesh.visible = groundExtension >= minExtension;
        if (!mesh.visible) continue;
        const x = layer.offsetX ?? 0;
        const shift = groundExtension * extensionOffset;
        const slopeOffset = this.terrain.sampleCanonicalY(x + width / 2 + shift)
          - this.terrain.sampleCanonicalY(x + width / 2);
        placeSceneQuad(mesh.geometry, x + shift, (layer.offsetY ?? 0) + slopeOffset, width, height);
      }
    }
    this.terrain.setViewport(this.viewport, groundExtension);
    this.lantern?.setViewport(this.viewport, this.terrain, groundExtension);
    if (this.manifest.cottage && scale > 0) {
      const height = fernHeight === undefined ? canonicalH * this.manifest.recommendedAvatarHeightRatio : fernHeight / scale;
      this.cottage?.place(height * this.manifest.cottage.heightInFernHeights, groundExtension);
    }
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
    const targetEnv = this.environmentVisible ? 1 : 0;
    const diff = targetEnv - this.envAlpha;
    if (Math.abs(diff) <= 0.004) {
      this.envAlpha = targetEnv;
    } else {
      this.envAlpha += diff * (1 - Math.exp(-Math.max(0, dt) * 12));
    }
    this.applyEnvAlpha();

    this.lighting.update(dt, paused);
    this.cottage?.update(dt, paused);
    if (this.envAlpha > 0.001) {
      for (const water of this.waterSurfaces) {
        water.update(dt, paused);
      }
    }
  }

  public renderEffects(renderer: PIXI.Renderer): void {
    if (this.envAlpha > 0.001) this.cottage?.renderEffects(renderer);
  }

  public setCottage(season: CottageSeason, visible: boolean, smoke: boolean, immediate = false): void {
    this.cottage?.setAppearance(season, visible, smoke, immediate);
  }

  public setEnvironmentVisible(visible: boolean, immediate = false): void {
    this.environmentVisible = visible;
    this.lighting.setRigLightingEnabled(visible, immediate);
    if (immediate) {
      this.envAlpha = visible ? 1 : 0;
      this.applyEnvAlpha();
      if (!visible) {
        this.debugGraphics.clear();
      } else if (this.debugContainer.visible) {
        this.terrain.drawDebugGuide(this.debugGraphics);
      }
      return;
    }
    this.backContainer.visible = true;
    this.frontContainer.visible = true;
    if (visible && this.debugContainer.visible) {
      this.terrain.drawDebugGuide(this.debugGraphics);
    }
  }

  private applyEnvAlpha(): void {
    const visible = this.envAlpha > 0.001;
    this.backContainer.visible = visible;
    this.frontContainer.visible = visible;
    this.lighting.setEnvAlpha(this.envAlpha);
    for (const water of this.waterSurfaces) {
      water.setOpacity(this.envAlpha);
    }
    for (const item of this.unlitDisplays) {
      item.alpha = this.envAlpha;
    }
    this.debugContainer.alpha = this.envAlpha;
    if (!visible && !this.environmentVisible) {
      this.debugGraphics.clear();
    }
  }

  public isEnvironmentVisible(): boolean {
    return this.environmentVisible;
  }

  public setWaterAnimated(animated: boolean, immediate = false): void {
    for (const water of this.waterSurfaces) {
      water.setAnimated(animated, immediate);
    }
  }

  public setLighting(preset: LightingPreset, lantern: boolean, immediate = false): void {
    this.lighting.setPreset(preset, lantern, immediate);
  }

  public setDayNightCycle(
    enabled: boolean,
    followLocal: boolean,
    transitionSeconds: number,
    anchor: CycleAnchor,
    immediate = false
  ): void {
    this.lighting.setDayNightCycle(enabled, followLocal, transitionSeconds, anchor, immediate);
  }

  public setMouseFollowActive(active: boolean): void {
    this.lighting.setMouseFollowActive(active);
  }

  public setLightDirection(x?: number, y?: number): void {
    this.lighting.setDirection(x, y);
  }

  public setHoverOverflow(
    enabled: boolean,
    reserveLineY: number,
    cursorX: number,
    cursorY: number,
    cursorInside: boolean
  ): void {
    this.lighting.setHoverOverflow(enabled, reserveLineY, cursorX, cursorY, cursorInside);
  }

  public putLanternDown(screenX: number): void {
    if (!this.lantern?.carried) return;
    const { minX, maxX } = this.terrain.getWalkBounds();
    const x = this.terrain.screenToCanonicalX(Math.min(maxX, Math.max(minX, screenX)));
    this.lantern.setDown(x, this.terrain.sampleCanonicalY(x));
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
    if (!this.environmentVisible || this.envAlpha < 0.25) return false;
    const { minX, maxX } = this.terrain.getWalkBounds();
    const edgePad = 32 * this.viewport.scale;
    if (clientX < minX - edgePad || clientX > maxX + edgePad) {
      return false;
    }
    const surfaceY = this.terrain.getSurfaceY(clientX);
    return clientY >= surfaceY - 24 * this.viewport.scale && clientY <= this.viewport.height;
  }

  public hitTestCottage(clientX: number, clientY: number): boolean {
    if (!this.environmentVisible || this.envAlpha < 0.25 || !this.cottage) return false;
    return this.cottage.hitTest(clientX, clientY, this.viewport);
  }

  public getCottageScreenBounds(): { x: number; y: number; width: number; height: number } | null {
    if (!this.environmentVisible || this.envAlpha < 0.25 || !this.cottage) return null;
    return this.cottage.getScreenBounds(this.viewport);
  }
}
