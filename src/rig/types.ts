import type { CycleAnchor } from '../engine/dayNightCycle';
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
  reserveScreenSpace: boolean;
  reserveScreenHeight: number | null;
  hideOnFullscreen: boolean;
  fadeOverflowOnHover: boolean;
  dayNightCycle: boolean;
  dayNightFollowLocal: boolean;
  dayNightTransitionSeconds: number;
}

export interface WindowMetrics {
  width: number;
  height: number;
  scaleFactor: number;
}

export interface ReserveState {
  active: boolean;
  reservedHeight: number;
}

export interface CursorOverlayPoint {
  x: number;
  y: number;
  inside: boolean;
}

export interface SettingsAnchor {
  x: number;
  y: number;
  fromCottage?: boolean;
}

export interface ReservePreviewState {
  active: boolean;
  height: number;
  isAuto: boolean;
  enabled: boolean;
}

export interface DisplayOption {
  id: number;
  label: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export interface SettingsPanelAssets {
  parchmentGrain: string;
  popoverFrame: string;
  popoverMask: string;
  fernPortrait: string;
  bridgeVignette: string;
  woodDivider: string;
  woodPillLight: string;
  woodPillMoss: string;
  leafPillLight: string;
  leafPillMoss: string;
  sliderAcorn: string;
  seasonSpring: string;
  seasonSummer: string;
  seasonAutumn: string;
  seasonWinter: string;
  fernHead: string;
}

export interface SettingsPanelState {
  settings: AvatarSettings;
  displays: DisplayOption[];
  activeDisplayId: number;
  autoReserveHeight: number;
  minReserveHeight: number;
  maxReserveHeight: number;
  platform: string;
  reserveSupported: boolean;
  fromCottage: boolean;
  notchOffsetX: number | null;
  cycleAnchor: CycleAnchor;
}

export interface SettingsPanelAPI {
  getState: () => Promise<SettingsPanelState>;
  getAssets: () => Promise<SettingsPanelAssets>;
  updateSettings: (patch: Partial<AvatarSettings>) => void;
  selectDisplay: (displayId: number) => void;
  previewReserveHeight: (height: number | null) => void;
  close: () => void;
  quitApp: () => void;
  onStateChange: (cb: (state: SettingsPanelState) => void) => () => void;
}

export interface AvatarAPI {
  setIgnoreMouseEvents: (ignore: boolean) => void;
  showContextMenu: () => void;
  openSettings: (anchor?: SettingsAnchor) => void;
  loadRigData: () => Promise<{
    manifest: RigManifest;
    partBuffers: Record<string, Uint8Array>;
    normalBuffers?: Record<string, Uint8Array>;
  }>;
  loadSceneData: (sceneId?: string) => Promise<SceneBundle>;
  getInitialState: () => Promise<{
    settings: AvatarSettings;
    metrics: WindowMetrics;
    reserveState: ReserveState;
    cycleAnchor: CycleAnchor;
    captureMode: CaptureMode;
  }>;
  notifyReady: () => void;
  saveCaptureStrip: (pngDataUrl: string) => void;
  onSettingsChange: (cb: (settings: AvatarSettings) => void) => () => void;
  onWindowMetrics: (cb: (metrics: WindowMetrics) => void) => () => void;
  onLightDirection: (cb: (x: number) => void) => () => void;
  onReservePreview: (cb: (preview: ReservePreviewState | null) => void) => () => void;
  onReserveState: (cb: (state: ReserveState) => void) => () => void;
  onCursorOverlay: (cb: (point: CursorOverlayPoint) => void) => () => void;
  onCycleAnchor: (cb: (anchor: CycleAnchor) => void) => () => void;
}
