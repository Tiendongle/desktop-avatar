import { contextBridge, ipcRenderer } from 'electron';
import type { AvatarSettings, SettingsPanelAPI, SettingsPanelState } from '../src/rig/types';

const api: SettingsPanelAPI = {
  getState: () => ipcRenderer.invoke('settings:get-state'),
  getAssets: () => ipcRenderer.invoke('settings:get-assets'),
  updateSettings: (patch: Partial<AvatarSettings>) => {
    ipcRenderer.send('settings:update', patch);
  },
  selectDisplay: (displayId: number) => {
    ipcRenderer.send('settings:select-display', displayId);
  },
  previewReserveHeight: (height: number | null) => {
    ipcRenderer.send('settings:preview-reserve-height', height);
  },
  close: () => {
    ipcRenderer.send('settings:close');
  },
  quitApp: () => {
    ipcRenderer.send('settings:quit');
  },
  onStateChange: (cb: (state: SettingsPanelState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: SettingsPanelState) => {
      cb(state);
    };
    ipcRenderer.on('settings:state', listener);
    return () => ipcRenderer.removeListener('settings:state', listener);
  },
};

contextBridge.exposeInMainWorld('settingsAPI', api);
