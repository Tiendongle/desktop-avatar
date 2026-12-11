export type ScenePlane = 'background' | 'midground_back' | 'foreground';

export type LightingPreset = 'Off' | 'Day' | 'Dusk' | 'Night';
export const cottageSeasons = ['spring', 'summer', 'autumn', 'winter'] as const;
export type CottageSeason = typeof cottageSeasons[number];

export interface SceneMaterial {
  normalPath: string;
  response: number;
  ySign: 1 | -1;
  xyStrength?: number;
}

export interface DeckLandingSeatDef {
  startX: number;
  spanX: number;
  offsetY: number;
}

interface SceneTextureVariant {
  path: string;
  normalPath: string;
}

export interface SceneLayerDef {
  id: string;
  path: string;
  plane: ScenePlane;
  zIndex: number;
  offsetX?: number;
  offsetY?: number;
  width?: number;
  height?: number;
  material?: SceneMaterial;
  textureVariants?: SceneTextureVariant[];
  groundExtension?: {
    left: number;
    right: number;
    leftInset?: number;
    bottomTrim?: number;
    textureVariants?: SceneTextureVariant[];
  };
  // Horizontal offset as a fraction of the added width on one side, with a canonical-pixel threshold.
  meadowPlacement?: { extensionOffset: number; minExtension?: number };
  localLight?: { offsetX: number; offsetY: number; radius: number };
  lantern?: { gripUV: [number, number]; emissionMaskPath: string };
  deckLandingSeat?: DeckLandingSeatDef;
}

export interface WaterRegionDef {
  id: string;
  plane: ScenePlane;
  zIndex: number;
  texturePath: string;
  maskPath: string;
  material?: SceneMaterial;
  roi: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  bankFalloffPx: number;
  currentSpeed: number;
  distortion: number;
  bankInfluence: number;
  waveSpacing: number;
  reflectionIntensity: number;
  animated: boolean;
}

export interface CottageSeasonDef {
  path: string;
  material: SceneMaterial;
  windowMaskPath: string;
  groundAnchor: [number, number];
  chimneyUV: [number, number];
  windows: Array<[number, number]>;
}

export interface CottageDef {
  groundX: number;
  extensionOffset?: number;
  heightInFernHeights: number;
  windowColors: Record<Exclude<LightingPreset, 'Off'>, string>;
  smokeLightAmount: number;
  seasons: Record<CottageSeason, CottageSeasonDef>;
}

export interface TerrainSplineDef {
  type: 'monotone-hermite';
  walkBounds: [number, number];
  points: Array<[number, number]>;
}

export interface PointOfInterestDef {
  id: string;
  x: number;
  extensionOffset?: number;
  kind: string;
  weight: number;
}

export interface SceneManifest {
  id: string;
  name: string;
  version: string;
  canonicalSize: {
    width: number;
    height: number;
  };
  recommendedAvatarHeightRatio: number;
  layers: SceneLayerDef[];
  meadowFiller?: Array<{
    source: string;
    x: number;
    extensionOffset: number;
    minExtension: number;
    scale: number;
    // Offset of the sprite's base from the walking surface before scaling.
    groundOffset?: number;
    plane?: ScenePlane;
    zIndex?: number;
  }>;
  waterRegions: WaterRegionDef[];
  cottage?: CottageDef;
  terrain: TerrainSplineDef;
  pointsOfInterest: PointOfInterestDef[];
}

export interface SceneBundle {
  manifest: SceneManifest;
  assetBuffers: Record<string, Uint8Array>;
}

export function sceneTextureVariants(layer: SceneLayerDef): readonly SceneTextureVariant[] {
  return layer.textureVariants ?? layer.groundExtension?.textureVariants ?? [];
}

export function sceneAssetPaths(manifest: SceneManifest): Set<string> {
  const paths = new Set<string>();
  for (const layer of manifest.layers) {
    paths.add(layer.path);
    if (layer.material) paths.add(layer.material.normalPath);
    if (layer.lantern) paths.add(layer.lantern.emissionMaskPath);
    for (const variant of sceneTextureVariants(layer)) {
      paths.add(variant.path);
      paths.add(variant.normalPath);
    }
  }
  for (const water of manifest.waterRegions) {
    paths.add(water.texturePath);
    paths.add(water.maskPath);
    if (water.material) paths.add(water.material.normalPath);
  }
  for (const season of Object.values(manifest.cottage?.seasons ?? {})) {
    paths.add(season.path);
    paths.add(season.material.normalPath);
    paths.add(season.windowMaskPath);
  }
  return paths;
}

export interface ViewportTransform {
  offsetX: number;
  offsetY: number;
  scale: number;
  width: number;
  height: number;
}

export interface ResolvedPOI {
  id: string;
  x: number;
  kind: string;
  weight: number;
}

export interface TerrainSampler {
  getSurfaceY(screenX: number): number;
  getSlopeRad(screenX: number, facing: 1 | -1): number;
  getWalkBounds(): { minX: number; maxX: number };
  getPointsOfInterest(): ReadonlyArray<ResolvedPOI>;
}
