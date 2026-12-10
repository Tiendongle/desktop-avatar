"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// electron/main.ts
var import_electron = require("electron");
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));

// src/engine/types.ts
function sceneAssetPaths(manifest) {
  const paths = /* @__PURE__ */ new Set();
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

// electron/main.ts
var STRIP_HEIGHT = 280;
var captureStripPath = process.env.AVATAR_CAPTURE_STRIP || "";
var captureScenePath = process.env.AVATAR_CAPTURE_SCENE || "";
var captureOutputPath = captureScenePath || captureStripPath;
var captureMode = captureScenePath ? "scene" : captureStripPath ? "walk" : "none";
var settings = {
  paused: false,
  displayHeight: 96,
  debugSkeleton: false,
  alwaysOnTop: true,
  showEnvironment: true,
  animatedWater: true,
  lightingPreset: "Day",
  lightFollowsMouse: false,
  lanternLight: false,
  clickGroundToWalk: false
};
var win = null;
var tray = null;
var lightTimer;
function syncMouseLight() {
  clearInterval(lightTimer);
  const target = win;
  if (!target || target.isDestroyed() || captureOutputPath || !settings.lightFollowsMouse || !settings.showEnvironment || settings.lightingPreset === "Off") return;
  let lastX;
  let lastY;
  const update = () => {
    const point = import_electron.screen.getCursorScreenPoint();
    const area = import_electron.screen.getDisplayNearestPoint(point).workArea;
    const x = Math.max(-1, Math.min(1, 2 * (point.x - area.x) / area.width - 1));
    const y = Math.max(-1, Math.min(1, 2 * (point.y - area.y) / area.height - 1));
    if (lastX === x && lastY === y) return;
    lastX = x;
    lastY = y;
    target.webContents.send("avatar:light-direction", x, y);
  };
  update();
  lightTimer = setInterval(update, 1e3 / 30);
}
function getRigDir() {
  return import_node_path.default.join(import_electron.app.getAppPath(), "assets", "rig");
}
function getScenesDir() {
  return import_node_path.default.join(import_electron.app.getAppPath(), "assets", "scenes");
}
function getOverlayBounds() {
  const { workArea } = import_electron.screen.getPrimaryDisplay();
  const height = Math.min(STRIP_HEIGHT, workArea.height);
  return {
    x: workArea.x,
    y: workArea.y + workArea.height - height,
    width: workArea.width,
    height
  };
}
function applyAlwaysOnTop(targetWin, enabled) {
  if (!enabled) {
    targetWin.setAlwaysOnTop(false);
    return;
  }
  if (process.platform === "darwin") {
    targetWin.setAlwaysOnTop(true, "floating");
  } else {
    targetWin.setAlwaysOnTop(true, "screen-saver");
  }
}
function broadcastSettings() {
  if (win && !win.isDestroyed()) {
    win.webContents.send("avatar:settings", { ...settings });
  }
  syncMouseLight();
  refreshTrayMenu();
}
function repositionOverlay() {
  if (!win || win.isDestroyed()) return;
  const bounds = getOverlayBounds();
  win.setBounds(bounds);
  const metrics = { width: bounds.width, height: bounds.height };
  win.webContents.send("avatar:metrics", metrics);
  syncMouseLight();
}
function buildContextMenu() {
  return import_electron.Menu.buildFromTemplate([
    {
      label: settings.paused ? "Resume Walking" : "Pause Walking",
      click: () => {
        settings.paused = !settings.paused;
        broadcastSettings();
      }
    },
    { type: "separator" },
    {
      label: "Size",
      submenu: [
        {
          label: "Tiny (72px)",
          type: "radio",
          checked: settings.displayHeight === 72,
          click: () => {
            settings.displayHeight = 72;
            broadcastSettings();
          }
        },
        {
          label: "Compact (96px)",
          type: "radio",
          checked: settings.displayHeight === 96,
          click: () => {
            settings.displayHeight = 96;
            broadcastSettings();
          }
        },
        {
          label: "Medium (128px)",
          type: "radio",
          checked: settings.displayHeight === 128,
          click: () => {
            settings.displayHeight = 128;
            broadcastSettings();
          }
        },
        {
          label: "Large (168px)",
          type: "radio",
          checked: settings.displayHeight === 168,
          click: () => {
            settings.displayHeight = 168;
            broadcastSettings();
          }
        }
      ]
    },
    {
      label: "Environment",
      submenu: [
        {
          label: "Show River Crossing",
          type: "checkbox",
          checked: settings.showEnvironment,
          click: (item) => {
            settings.showEnvironment = item.checked;
            broadcastSettings();
          }
        },
        {
          label: "Lighting",
          submenu: ["Off", "Day", "Dusk", "Night"].map((preset) => ({
            label: preset,
            type: "radio",
            checked: settings.lightingPreset === preset,
            click: () => {
              settings.lightingPreset = preset;
              broadcastSettings();
            }
          }))
        },
        {
          label: "Light Follows Mouse",
          type: "checkbox",
          enabled: settings.showEnvironment && settings.lightingPreset !== "Off",
          checked: settings.lightFollowsMouse,
          click: (item) => {
            settings.lightFollowsMouse = item.checked;
            broadcastSettings();
          }
        },
        {
          label: "Lantern Light",
          type: "checkbox",
          enabled: settings.lightingPreset !== "Off",
          checked: settings.lanternLight,
          click: (item) => {
            settings.lanternLight = item.checked;
            broadcastSettings();
          }
        },
        {
          label: "Animated Water",
          type: "checkbox",
          checked: settings.animatedWater,
          click: (item) => {
            settings.animatedWater = item.checked;
            broadcastSettings();
          }
        },
        {
          label: "Click Ground to Walk",
          type: "checkbox",
          checked: settings.clickGroundToWalk,
          click: (item) => {
            settings.clickGroundToWalk = item.checked;
            broadcastSettings();
          }
        }
      ]
    },
    {
      label: "Debug IK & Terrain",
      type: "checkbox",
      checked: settings.debugSkeleton,
      click: (item) => {
        settings.debugSkeleton = item.checked;
        broadcastSettings();
      }
    },
    {
      label: "Always on Top",
      type: "checkbox",
      checked: settings.alwaysOnTop,
      click: (item) => {
        settings.alwaysOnTop = item.checked;
        if (win && !win.isDestroyed()) {
          applyAlwaysOnTop(win, settings.alwaysOnTop);
        }
        broadcastSettings();
      }
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        import_electron.app.quit();
      }
    }
  ]);
}
function refreshTrayMenu() {
  if (tray) {
    tray.setContextMenu(buildContextMenu());
  }
}
function createTray() {
  const iconPath = import_node_path.default.join(getRigDir(), "parts", "head_face_hair.png");
  const icon = import_electron.nativeImage.createFromPath(iconPath).resize({ width: 22, height: 22 });
  tray = new import_electron.Tray(icon);
  tray.setToolTip("Desktop Avatar");
  tray.setContextMenu(buildContextMenu());
}
function createOverlayWindow() {
  const bounds = getOverlayBounds();
  win = new import_electron.BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    webPreferences: {
      preload: import_node_path.default.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  if (process.platform === "darwin") {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  applyAlwaysOnTop(win, settings.alwaysOnTop);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.on("closed", () => clearInterval(lightTimer));
  win.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    const prefix = `[renderer:${level}]`;
    const loc = sourceId ? ` (${sourceId}:${line})` : "";
    if (level >= 2) {
      console.error(`${prefix} ${message}${loc}`);
    } else {
      console.log(`${prefix} ${message}${loc}`);
    }
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error("[desktop-avatar] Render process gone:", details.reason, details.exitCode);
  });
  win.webContents.on("did-finish-load", () => {
    if (!win || win.isDestroyed()) return;
    const current = win.getBounds();
    win.webContents.send("avatar:settings", { ...settings });
    win.webContents.send("avatar:metrics", {
      width: current.width,
      height: current.height
    });
  });
  win.loadFile(import_node_path.default.join(__dirname, "index.html"));
}
function registerIpc() {
  import_electron.ipcMain.on("avatar:set-ignore-mouse", (_event, ignore) => {
    if (!win || win.isDestroyed()) return;
    if (ignore) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else {
      win.setIgnoreMouseEvents(false);
    }
  });
  import_electron.ipcMain.on("avatar:show-context-menu", () => {
    if (!win || win.isDestroyed()) return;
    buildContextMenu().popup({ window: win });
  });
  import_electron.ipcMain.handle("avatar:load-rig-data", () => {
    const rigDir = getRigDir();
    const manifestPath = import_node_path.default.join(rigDir, "rig.json");
    const manifest = JSON.parse(import_node_fs.default.readFileSync(manifestPath, "utf8"));
    const partBuffers = {};
    for (const [partName, partDef] of Object.entries(manifest.parts)) {
      const partPath = import_node_path.default.join(rigDir, partDef.path);
      partBuffers[partName] = new Uint8Array(import_node_fs.default.readFileSync(partPath));
    }
    return { manifest, partBuffers };
  });
  import_electron.ipcMain.handle("avatar:load-scene-data", (_event, sceneId = "river-crossing") => {
    if (!/^[a-zA-Z0-9_-]+$/.test(sceneId)) {
      throw new Error(`Invalid sceneId: ${sceneId}`);
    }
    const sceneDir = import_node_path.default.join(getScenesDir(), sceneId);
    const manifestPath = import_node_path.default.join(sceneDir, "scene.json");
    const manifest = JSON.parse(import_node_fs.default.readFileSync(manifestPath, "utf8"));
    const assetBuffers = {};
    const addAsset = (relPath) => {
      if (assetBuffers[relPath]) return;
      const resolved = import_node_path.default.resolve(sceneDir, relPath);
      if (!resolved.startsWith(sceneDir + import_node_path.default.sep)) {
        throw new Error(`Scene asset escapes directory: ${relPath}`);
      }
      assetBuffers[relPath] = new Uint8Array(import_node_fs.default.readFileSync(resolved));
    };
    for (const assetPath of sceneAssetPaths(manifest)) addAsset(assetPath);
    return { manifest, assetBuffers };
  });
  import_electron.ipcMain.on("avatar:ready", () => {
    console.log("[desktop-avatar] Renderer ready");
    if (win && !win.isDestroyed()) win.webContents.send("avatar:settings", { ...settings });
    syncMouseLight();
    if (process.env.AVATAR_SMOKE_TEST === "1") {
      setTimeout(() => {
        import_electron.app.exit(0);
      }, 500);
    }
  });
  import_electron.ipcMain.handle("avatar:get-initial-state", () => {
    const bounds = win && !win.isDestroyed() ? win.getBounds() : getOverlayBounds();
    return {
      settings: { ...settings },
      metrics: { width: bounds.width, height: bounds.height },
      captureMode
    };
  });
  import_electron.ipcMain.on("avatar:save-capture-strip", (_event, pngDataUrl) => {
    if (!captureOutputPath) return;
    const base64 = pngDataUrl.replace(/^data:image\/png;base64,/, "");
    const buffer = Buffer.from(base64, "base64");
    import_node_fs.default.mkdirSync(import_node_path.default.dirname(captureOutputPath), { recursive: true });
    import_node_fs.default.writeFileSync(captureOutputPath, buffer);
    console.log(`[desktop-avatar] Saved capture output to ${captureOutputPath}`);
    import_electron.app.exit(0);
  });
}
var gotSingleInstanceLock = captureOutputPath ? true : import_electron.app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.log("Desktop Avatar is already running. Check the system tray to quit the existing instance.");
  import_electron.app.quit();
} else {
  import_electron.app.whenReady().then(() => {
    if (process.platform === "darwin") {
      import_electron.app.dock?.hide();
    }
    registerIpc();
    if (!captureOutputPath) {
      createTray();
    }
    createOverlayWindow();
    import_electron.screen.on("display-metrics-changed", repositionOverlay);
    import_electron.screen.on("display-added", repositionOverlay);
    import_electron.screen.on("display-removed", repositionOverlay);
  });
  import_electron.app.on("window-all-closed", () => {
    import_electron.app.quit();
  });
}
//# sourceMappingURL=main.cjs.map
