"use strict";

// electron/settingsPreload.ts
var import_electron = require("electron");
var api = {
  getState: () => import_electron.ipcRenderer.invoke("settings:get-state"),
  getAssets: () => import_electron.ipcRenderer.invoke("settings:get-assets"),
  updateSettings: (patch) => {
    import_electron.ipcRenderer.send("settings:update", patch);
  },
  selectDisplay: (displayId) => {
    import_electron.ipcRenderer.send("settings:select-display", displayId);
  },
  previewReserveHeight: (height) => {
    import_electron.ipcRenderer.send("settings:preview-reserve-height", height);
  },
  close: () => {
    import_electron.ipcRenderer.send("settings:close");
  },
  quitApp: () => {
    import_electron.ipcRenderer.send("settings:quit");
  },
  onStateChange: (cb) => {
    const listener = (_event, state) => {
      cb(state);
    };
    import_electron.ipcRenderer.on("settings:state", listener);
    return () => import_electron.ipcRenderer.removeListener("settings:state", listener);
  }
};
import_electron.contextBridge.exposeInMainWorld("settingsAPI", api);
//# sourceMappingURL=settingsPreload.cjs.map
