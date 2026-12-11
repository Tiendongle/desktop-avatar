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
var import_node_fs2 = __toESM(require("node:fs"));
var import_node_path2 = __toESM(require("node:path"));

// src/engine/types.ts
var cottageSeasons = ["spring", "summer", "autumn", "winter"];
function sceneTextureVariants(layer) {
  return layer.textureVariants ?? layer.groundExtension?.textureVariants ?? [];
}
function sceneAssetPaths(manifest) {
  const paths = /* @__PURE__ */ new Set();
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

// electron/preferences.ts
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
var filename = "avatar-settings.json";
var avatarSizes = [
  { name: "Tiny", height: 72 },
  { name: "Compact", height: 96 },
  { name: "Medium", height: 128 },
  { name: "Large", height: 168 }
];
var lightingPresets = ["Off", "Day", "Dusk", "Night"];
var defaultAvatarSettings = {
  paused: false,
  displayHeight: 96,
  debugSkeleton: false,
  alwaysOnTop: true,
  showEnvironment: true,
  animatedWater: true,
  lightingPreset: "Day",
  lightFollowsMouse: true,
  lanternLight: true,
  cottageVisible: true,
  cottageSeason: "summer",
  chimneySmoke: true,
  clickGroundToWalk: false
};
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function loadPreferences(userData) {
  const settings2 = { ...defaultAvatarSettings };
  try {
    const saved = JSON.parse(import_node_fs.default.readFileSync(import_node_path.default.join(userData, filename), "utf8"));
    if (!isRecord(saved)) return { settings: settings2 };
    const values = saved.settings;
    if (isRecord(values)) {
      for (const key of Object.keys(settings2)) {
        const value = values[key];
        if (key === "displayHeight") {
          const size = avatarSizes.find((size2) => size2.height === value);
          if (size) settings2.displayHeight = size.height;
        } else if (key === "lightingPreset") {
          settings2.lightingPreset = lightingPresets.find((preset) => preset === value) ?? settings2.lightingPreset;
        } else if (key === "cottageSeason") {
          settings2.cottageSeason = cottageSeasons.find((season) => season === value) ?? settings2.cottageSeason;
        } else if (typeof value === "boolean") {
          settings2[key] = value;
        }
      }
    }
    const id = saved.preferredDisplayId;
    return { settings: settings2, preferredDisplayId: typeof id === "number" && Number.isSafeInteger(id) ? id : void 0 };
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn("[desktop-avatar] Could not load preferences:", error);
    }
    return { settings: settings2 };
  }
}
function savePreferences(userData, preferences) {
  const target = import_node_path.default.join(userData, filename);
  const temporary = target + ".tmp";
  try {
    import_node_fs.default.mkdirSync(userData, { recursive: true });
    import_node_fs.default.writeFileSync(temporary, JSON.stringify(preferences, null, 2) + "\n", "utf8");
    import_node_fs.default.renameSync(temporary, target);
  } catch (error) {
    console.warn("[desktop-avatar] Could not save preferences:", error);
  }
}

// electron/main.ts
var STRIP_HEIGHT = 280;
var captureStripPath = process.env.AVATAR_CAPTURE_STRIP || "";
var captureScenePath = process.env.AVATAR_CAPTURE_SCENE || "";
var captureOutputPath = captureScenePath || captureStripPath;
var captureMode = captureScenePath ? "scene" : captureStripPath ? "walk" : "none";
var settings = { ...defaultAvatarSettings };
var win = null;
var tray = null;
var lightTimer;
var selectedDisplayId;
var preferredDisplayId;
function saveCurrentPreferences() {
  if (!captureOutputPath) savePreferences(import_electron.app.getPath("userData"), { settings, preferredDisplayId });
}
function getOverlayDisplay() {
  return import_electron.screen.getAllDisplays().find((display) => display.id === selectedDisplayId) ?? import_electron.screen.getPrimaryDisplay();
}
function syncMouseLight() {
  clearInterval(lightTimer);
  const target = win;
  if (!target || target.isDestroyed() || captureOutputPath || !settings.lightFollowsMouse || !settings.showEnvironment || settings.lightingPreset === "Off") return;
  const { workArea: area } = getOverlayDisplay();
  let lastX;
  const update = () => {
    const { x: cursorX } = import_electron.screen.getCursorScreenPoint();
    const x = Math.max(-1, Math.min(1, 2 * (cursorX - area.x) / area.width - 1));
    if (lastX === x) return;
    lastX = x;
    target.webContents.send("avatar:light-direction", x);
  };
  update();
  lightTimer = setInterval(update, 1e3 / 30);
}
function getRigDir() {
  return import_node_path2.default.join(import_electron.app.getAppPath(), "assets", "rig");
}
function getScenesDir() {
  return import_node_path2.default.join(import_electron.app.getAppPath(), "assets", "scenes");
}
function getOverlayBounds({ workArea } = getOverlayDisplay()) {
  const cottageHeight = settings.showEnvironment && settings.cottageVisible ? Math.ceil(settings.displayHeight * (settings.chimneySmoke ? 4.2 : 2) + 72) : 0;
  const height = Math.min(Math.max(STRIP_HEIGHT, cottageHeight), workArea.height);
  return {
    x: workArea.x,
    y: workArea.y + workArea.height - height,
    width: workArea.width,
    height
  };
}
function getWindowMetrics(display = getOverlayDisplay()) {
  const { width, height } = win && !win.isDestroyed() ? win.getBounds() : getOverlayBounds(display);
  return { width, height, scaleFactor: display.scaleFactor };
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
  saveCurrentPreferences();
  if (win && !win.isDestroyed()) {
    win.webContents.send("avatar:settings", { ...settings });
    if (win.getBounds().height !== getOverlayBounds().height) repositionOverlay();
  }
  syncMouseLight();
  refreshTrayMenu();
}
function repositionOverlay() {
  if (!win || win.isDestroyed()) return;
  const display = getOverlayDisplay();
  win.setBounds(getOverlayBounds(display));
  win.webContents.send("avatar:metrics", getWindowMetrics(display));
  syncMouseLight();
}
function updateDisplays() {
  if (!import_electron.screen.getAllDisplays().some((display) => display.id === selectedDisplayId)) {
    selectedDisplayId = void 0;
  }
  repositionOverlay();
  refreshTrayMenu();
}
function buildContextMenu() {
  const displays = import_electron.screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id);
  const primaryId = import_electron.screen.getPrimaryDisplay().id;
  const activeId = getOverlayDisplay().id;
  const monitorMenu = displays.length > 1 ? [{
    label: "Monitor",
    submenu: displays.map((display, index) => {
      const name = display.label ? ` \xB7 ${display.label}` : "";
      const primary = display.id === primaryId ? " \xB7 Primary" : "";
      return {
        label: `Monitor ${index + 1}${name} (${display.size.width} \xD7 ${display.size.height})${primary}`,
        type: "radio",
        checked: display.id === activeId,
        click: () => {
          selectedDisplayId = display.id;
          preferredDisplayId = display.id;
          saveCurrentPreferences();
          updateDisplays();
        }
      };
    })
  }] : [];
  return import_electron.Menu.buildFromTemplate([
    {
      label: settings.paused ? "Resume Walking" : "Pause Walking",
      click: () => {
        settings.paused = !settings.paused;
        broadcastSettings();
      }
    },
    { type: "separator" },
    ...monitorMenu,
    {
      label: "Size",
      submenu: avatarSizes.map(({ name, height }) => ({
        label: `${name} (${height}px)`,
        type: "radio",
        checked: settings.displayHeight === height,
        click: () => {
          settings.displayHeight = height;
          broadcastSettings();
        }
      }))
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
          submenu: lightingPresets.map((preset) => ({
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
          label: "Cottage",
          submenu: [
            {
              label: "Show Cottage",
              type: "checkbox",
              checked: settings.cottageVisible,
              click: (item) => {
                settings.cottageVisible = item.checked;
                broadcastSettings();
              }
            },
            {
              label: "Chimney Smoke",
              type: "checkbox",
              enabled: settings.cottageVisible,
              checked: settings.chimneySmoke,
              click: (item) => {
                settings.chimneySmoke = item.checked;
                broadcastSettings();
              }
            },
            { type: "separator" },
            ...cottageSeasons.map((season) => ({
              label: season[0].toUpperCase() + season.slice(1),
              type: "radio",
              checked: settings.cottageSeason === season,
              click: () => {
                settings.cottageSeason = season;
                broadcastSettings();
              }
            }))
          ]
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
  const iconPath = import_node_path2.default.join(getRigDir(), "parts", "head_face_hair.png");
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
    alwaysOnTop: settings.alwaysOnTop,
    focusable: false,
    webPreferences: {
      preload: import_node_path2.default.join(__dirname, "preload.cjs"),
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
    win.webContents.send("avatar:settings", { ...settings });
    win.webContents.send("avatar:metrics", getWindowMetrics());
  });
  win.loadFile(import_node_path2.default.join(__dirname, "index.html"));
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
    const manifestPath = import_node_path2.default.join(rigDir, "rig.json");
    const manifest = JSON.parse(import_node_fs2.default.readFileSync(manifestPath, "utf8"));
    const partBuffers = {};
    const normalBuffers = {};
    for (const [partName, partDef] of Object.entries(manifest.parts)) {
      const partPath = import_node_path2.default.join(rigDir, partDef.path);
      partBuffers[partName] = new Uint8Array(import_node_fs2.default.readFileSync(partPath));
      if (partDef.normalPath) {
        normalBuffers[partName] = new Uint8Array(import_node_fs2.default.readFileSync(import_node_path2.default.join(rigDir, partDef.normalPath)));
      }
    }
    return { manifest, partBuffers, normalBuffers };
  });
  import_electron.ipcMain.handle("avatar:load-scene-data", (_event, sceneId = "river-crossing") => {
    if (!/^[a-zA-Z0-9_-]+$/.test(sceneId)) {
      throw new Error(`Invalid sceneId: ${sceneId}`);
    }
    const sceneDir = import_node_path2.default.join(getScenesDir(), sceneId);
    const manifestPath = import_node_path2.default.join(sceneDir, "scene.json");
    const manifest = JSON.parse(import_node_fs2.default.readFileSync(manifestPath, "utf8"));
    const assetBuffers = {};
    const addAsset = (relPath) => {
      if (assetBuffers[relPath]) return;
      const resolved = import_node_path2.default.resolve(sceneDir, relPath);
      if (!resolved.startsWith(sceneDir + import_node_path2.default.sep)) {
        throw new Error(`Scene asset escapes directory: ${relPath}`);
      }
      assetBuffers[relPath] = new Uint8Array(import_node_fs2.default.readFileSync(resolved));
    };
    for (const assetPath of sceneAssetPaths(manifest)) addAsset(assetPath);
    return { manifest, assetBuffers };
  });
  import_electron.ipcMain.on("avatar:ready", () => {
    console.log("[desktop-avatar] Renderer ready");
    if (win && !win.isDestroyed()) {
      win.webContents.send("avatar:settings", { ...settings });
      win.webContents.send("avatar:metrics", getWindowMetrics());
    }
    syncMouseLight();
    if (process.env.AVATAR_SMOKE_TEST === "1") {
      setTimeout(() => {
        import_electron.app.exit(0);
      }, 500);
    }
  });
  import_electron.ipcMain.handle("avatar:get-initial-state", () => ({
    settings: { ...settings },
    metrics: getWindowMetrics(),
    captureMode
  }));
  import_electron.ipcMain.on("avatar:save-capture-strip", (_event, pngDataUrl) => {
    if (!captureOutputPath) return;
    const base64 = pngDataUrl.replace(/^data:image\/png;base64,/, "");
    const buffer = Buffer.from(base64, "base64");
    import_node_fs2.default.mkdirSync(import_node_path2.default.dirname(captureOutputPath), { recursive: true });
    import_node_fs2.default.writeFileSync(captureOutputPath, buffer);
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
      const saved = loadPreferences(import_electron.app.getPath("userData"));
      Object.assign(settings, saved.settings);
      preferredDisplayId = saved.preferredDisplayId;
      selectedDisplayId = import_electron.screen.getAllDisplays().find((display) => display.id === preferredDisplayId)?.id;
      createTray();
    }
    createOverlayWindow();
    import_electron.screen.on("display-metrics-changed", updateDisplays);
    import_electron.screen.on("display-added", updateDisplays);
    import_electron.screen.on("display-removed", updateDisplays);
  });
  import_electron.app.on("window-all-closed", () => {
    import_electron.app.quit();
  });
}
//# sourceMappingURL=main.cjs.map
