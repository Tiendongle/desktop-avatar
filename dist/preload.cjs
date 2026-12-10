"use strict";

// electron/preload.ts
var import_electron = require("electron");
var api = {
  setIgnoreMouseEvents: (ignore) => {
    import_electron.ipcRenderer.send("avatar:set-ignore-mouse", ignore);
  },
  showContextMenu: () => {
    import_electron.ipcRenderer.send("avatar:show-context-menu");
  },
  loadRigData: () => import_electron.ipcRenderer.invoke("avatar:load-rig-data"),
  loadSceneData: (sceneId = "river-crossing") => import_electron.ipcRenderer.invoke("avatar:load-scene-data", sceneId),
  getInitialState: () => import_electron.ipcRenderer.invoke("avatar:get-initial-state"),
  notifyReady: () => {
    import_electron.ipcRenderer.send("avatar:ready");
  },
  saveCaptureStrip: (pngDataUrl) => {
    import_electron.ipcRenderer.send("avatar:save-capture-strip", pngDataUrl);
  },
  onSettingsChange: (cb) => {
    const listener = (_event, settings) => {
      cb(settings);
    };
    import_electron.ipcRenderer.on("avatar:settings", listener);
    return () => import_electron.ipcRenderer.removeListener("avatar:settings", listener);
  },
  onWindowMetrics: (cb) => {
    const listener = (_event, metrics) => {
      cb(metrics);
    };
    import_electron.ipcRenderer.on("avatar:metrics", listener);
    return () => import_electron.ipcRenderer.removeListener("avatar:metrics", listener);
  },
  onLightDirection: (cb) => {
    const listener = (_event, x, y) => cb(x, y);
    import_electron.ipcRenderer.on("avatar:light-direction", listener);
    return () => import_electron.ipcRenderer.removeListener("avatar:light-direction", listener);
  }
};
import_electron.contextBridge.exposeInMainWorld("avatarAPI", api);
//# sourceMappingURL=preload.cjs.map
