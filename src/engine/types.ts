export type ScenePlane = 'background' | 'midground_back' | 'foreground';

export type LightingPreset = 'Off' | 'Day' | 'Dusk' | 'Night';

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
  localLight?: { offsetX: number; offsetY: number; radius: number };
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

export interface TerrainSplineDef {
  type: 'monotone-hermite';
  walkBounds: [number, number];
  points: Array<[number, number]>;
}

export interface PointOfInterestDef {
  id: string;
  x: number;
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
  waterRegions: WaterRegionDef[];
  terrain: TerrainSplineDef;
  pointsOfInterest: PointOfInterestDef[];
}

export interface SceneBundle {
  manifest: SceneManifest;
  assetBuffers: Record<string, Uint8Array>;
}

export function sceneAssetPaths(manifest: SceneManifest): Set<string> {
  const paths = new Set<string>();
  for (const layer of manifest.layers) {
    paths.add(layer.path);
    if (layer.material) paths.add(layer.material.normalPath);
  }
  for (const water of manifest.waterRegions) {
    paths.add(water.texturePath);
    paths.add(water.maskPath);
    if (water.material) paths.add(water.material.normalPath);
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
