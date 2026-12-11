import type { CottageSeason, LightingPreset, SceneBundle } from '../engine/types';

export interface PartDef {
  path: string;
  normalPath?: string;
  width: number;
  height: number;
  pivot: [number, number];
  defaultScale: number;
}

export interface SlotDef {
  name: string;
  zIndex: number;
  bone: string;
  part: string;
  tint: string | null;
}

export interface BoneDef {
  name: string;
  parent: string | null;
  x: number;
  y: number;
  restRotation: number;
  length: number;
}

export interface AngleLimit {
  minDeg: number;
  maxDeg: number;
}

export interface IKChainDef {
  rootBone: string;
  midBone: string;
  endBone: string;
  bendDirection: number;
  limits: {
    root: AngleLimit;
    mid: AngleLimit;
  };
}

export interface SecondaryPhysicsDef {
  bone: string;
  stiffness: number;
  damping: number;
  maxAngleDeg: number;
}

export interface RigManifest {
  meta: {
    name: string;
    referenceImage: string;
    artStyle: string;
    canonicalFacing: 'right' | 'left';
    defaultDisplayHeight: number;
    farLimbTint: string;
    coordinateSystem: {
      xAxis: string;
      yAxis: string;
      rotationUnit: string;
      positiveRotation: string;
      limbBindAxis: string;
      rigToDisplayScale: number;
    };
  };
  parts: Record<string, PartDef>;
  slots: SlotDef[];
  bones: BoneDef[];
  ikChains: Record<string, IKChainDef>;
  secondaryPhysics: Record<string, SecondaryPhysicsDef>;
}

export type CaptureMode = 'none' | 'walk' | 'scene';

export interface AvatarSettings {
  paused: boolean;
  displayHeight: number;
  debugSkeleton: boolean;
  alwaysOnTop: boolean;
  showEnvironment: boolean;
  animatedWater: boolean;
  lightingPreset: LightingPreset;
  lightFollowsMouse: boolean;
  lanternLight: boolean;
  cottageVisible: boolean;
  cottageSeason: CottageSeason;
  chimneySmoke: boolean;
  clickGroundToWalk: boolean;
}

export interface WindowMetrics {
  width: number;
  height: number;
  scaleFactor: number;
}

export interface AvatarAPI {
  setIgnoreMouseEvents: (ignore: boolean) => void;
  showContextMenu: () => void;
  loadRigData: () => Promise<{
    manifest: RigManifest;
    partBuffers: Record<string, Uint8Array>;
    normalBuffers?: Record<string, Uint8Array>;
  }>;
  loadSceneData: (sceneId?: string) => Promise<SceneBundle>;
  getInitialState: () => Promise<{
    settings: AvatarSettings;
    metrics: WindowMetrics;
    captureMode: CaptureMode;
  }>;
  notifyReady: () => void;
  saveCaptureStrip: (pngDataUrl: string) => void;
  onSettingsChange: (cb: (settings: AvatarSettings) => void) => () => void;
  onWindowMetrics: (cb: (metrics: WindowMetrics) => void) => () => void;
  onLightDirection: (cb: (x: number) => void) => () => void;
}
