import { contextBridge, ipcRenderer } from 'electron';
import type { AvatarAPI, AvatarSettings, WindowMetrics } from '../src/rig/types';

const api: AvatarAPI = {
  setIgnoreMouseEvents: (ignore: boolean) => {
    ipcRenderer.send('avatar:set-ignore-mouse', ignore);
  },
  showContextMenu: () => {
    ipcRenderer.send('avatar:show-context-menu');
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
    const listener = (_event: Electron.IpcRendererEvent, x: number, y: number) => cb(x, y);
    ipcRenderer.on('avatar:light-direction', listener);
    return () => ipcRenderer.removeListener('avatar:light-direction', listener);
  },
};

contextBridge.exposeInMainWorld('avatarAPI', api);
