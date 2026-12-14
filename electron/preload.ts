import { contextBridge, ipcRenderer } from 'electron';
import type { CycleAnchor } from '../src/engine/dayNightCycle';
import type {
  AvatarAPI,
  AvatarSettings,
  CursorOverlayPoint,
  ReservePreviewState,
  ReserveState,
  SettingsAnchor,
  WindowMetrics,
} from '../src/rig/types';

const api: AvatarAPI = {
  setIgnoreMouseEvents: (ignore: boolean) => {
    ipcRenderer.send('avatar:set-ignore-mouse', ignore);
  },
  showContextMenu: () => {
    ipcRenderer.send('avatar:show-context-menu');
  },
  openSettings: (anchor?: SettingsAnchor) => {
    ipcRenderer.send('avatar:open-settings', anchor);
  },
  loadRigData: () => ipcRenderer.invoke('avatar:load-rig-data'),
  loadSceneData: (sceneId = 'river-crossing') =>
    ipcRenderer.invoke('avatar:load-scene-data', sceneId),
  getInitialState: () => ipcRenderer.invoke('avatar:get-initial-state'),
  notifyReady: () => {
    ipcRenderer.send('avatar:ready');
  },
  saveCaptureStrip: (pngDataUrl: string) => {
    ipcRenderer.send('avatar:save-capture-strip', pngDataUrl);
  },
  onSettingsChange: (cb: (settings: AvatarSettings) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, settings: AvatarSettings) => {
      cb(settings);
    };
    ipcRenderer.on('avatar:settings', listener);
    return () => ipcRenderer.removeListener('avatar:settings', listener);
  },
  onWindowMetrics: (cb: (metrics: WindowMetrics) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, metrics: WindowMetrics) => {
      cb(metrics);
    };
    ipcRenderer.on('avatar:metrics', listener);
    return () => ipcRenderer.removeListener('avatar:metrics', listener);
  },
  onLightDirection: cb => {
    const listener = (_event: Electron.IpcRendererEvent, x: number) => cb(x);
    ipcRenderer.on('avatar:light-direction', listener);
    return () => ipcRenderer.removeListener('avatar:light-direction', listener);
  },
  onReservePreview: (cb: (preview: ReservePreviewState | null) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, preview: ReservePreviewState | null) => cb(preview);
    ipcRenderer.on('avatar:reserve-preview', listener);
    return () => ipcRenderer.removeListener('avatar:reserve-preview', listener);
  },
  onReserveState: (cb: (state: ReserveState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: ReserveState) => cb(state);
    ipcRenderer.on('avatar:reserve-state', listener);
    return () => ipcRenderer.removeListener('avatar:reserve-state', listener);
  },
  onCursorOverlay: (cb: (point: CursorOverlayPoint) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, point: CursorOverlayPoint) => cb(point);
    ipcRenderer.on('avatar:cursor', listener);
    return () => ipcRenderer.removeListener('avatar:cursor', listener);
  },
  onCycleAnchor: (cb: (anchor: CycleAnchor) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, anchor: CycleAnchor) => cb(anchor);
    ipcRenderer.on('avatar:cycle-anchor', listener);
    return () => ipcRenderer.removeListener('avatar:cycle-anchor', listener);
  },
};

contextBridge.exposeInMainWorld('avatarAPI', api);
