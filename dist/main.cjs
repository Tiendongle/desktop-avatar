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
var import_electron2 = require("electron");
var import_node_fs3 = __toESM(require("node:fs"));
var import_node_path3 = __toESM(require("node:path"));

// src/engine/dayNightCycle.ts
var CYCLE_TRANSITION_STOPS = [
  60,
  120,
  180,
  300,
  600,
  900,
  1200,
  1800,
  2700,
  3600,
  5400
];
var DEFAULT_CYCLE_TRANSITION_SECONDS = 600;
var MIN_CYCLE_TRANSITION_SECONDS = CYCLE_TRANSITION_STOPS[0];
var MAX_CYCLE_TRANSITION_SECONDS = CYCLE_TRANSITION_STOPS[CYCLE_TRANSITION_STOPS.length - 1];
var KEYFRAMES = {
  Day: {
    tint: [1, 1, 1],
    relief: 0.85,
    power: 0.08,
    smokeTone: [1, 1, 0.98],
    windowPower: 0,
    windowGain: 1,
    windowWeights: [1, 0, 0],
    fireplaceWeight: 0
  },
  GoldenHour: {
    tint: [1, 0.93, 0.84],
    relief: 0.85,
    power: 0.2,
    smokeTone: [1.11, 0.97, 0.82],
    windowPower: 0.06,
    windowGain: 1.02,
    windowWeights: [0.55, 0.45, 0],
    fireplaceWeight: 0.12
  },
  Dusk: {
    tint: [1, 0.83, 0.68],
    relief: 0.85,
    power: 0.4,
    smokeTone: [1.22, 0.92, 0.65],
    windowPower: 0.16,
    windowGain: 1.056,
    windowWeights: [0, 1, 0],
    fireplaceWeight: 0.35
  },
  BlueHour: {
    tint: [0.76, 0.75, 0.82],
    relief: 0.85,
    power: 0.62,
    smokeTone: [0.9, 0.84, 0.94],
    windowPower: 0.33,
    windowGain: 1.24,
    windowWeights: [0, 0.45, 0.55],
    fireplaceWeight: 0.72
  },
  Night: {
    tint: [0.55, 0.68, 0.9],
    relief: 0.85,
    power: 0.8,
    smokeTone: [0.65, 0.79, 1.15],
    windowPower: 0.48,
    windowGain: 1.46,
    windowWeights: [0, 0, 1],
    fireplaceWeight: 1
  },
  PreDawn: {
    tint: [0.72, 0.76, 0.88],
    relief: 0.85,
    power: 0.54,
    smokeTone: [0.86, 0.85, 0.98],
    windowPower: 0.28,
    windowGain: 1.2,
    windowWeights: [0, 0.4, 0.6],
    fireplaceWeight: 0.6
  },
  Dawn: {
    tint: [1, 0.88, 0.78],
    relief: 0.85,
    power: 0.28,
    smokeTone: [1.14, 0.94, 0.76],
    windowPower: 0.1,
    windowGain: 1.035,
    windowWeights: [0, 1, 0],
    fireplaceWeight: 0.2
  },
  Morning: {
    tint: [1, 0.95, 0.9],
    relief: 0.85,
    power: 0.15,
    smokeTone: [1.06, 0.98, 0.89],
    windowPower: 0.03,
    windowGain: 1.01,
    windowWeights: [0.6, 0.4, 0],
    fireplaceWeight: 0.06
  }
};
var STAGE_SEQUENCE = [
  KEYFRAMES.Day,
  KEYFRAMES.GoldenHour,
  KEYFRAMES.Dusk,
  KEYFRAMES.BlueHour,
  KEYFRAMES.Night,
  KEYFRAMES.PreDawn,
  KEYFRAMES.Dawn,
  KEYFRAMES.Morning,
  KEYFRAMES.Day
];
function stageForPreset(preset) {
  if (preset === "Dusk") return 1;
  if (preset === "Night") return 2;
  return 0;
}
function computeTimedStage(anchor, transitionSeconds, nowMs = Date.now()) {
  const stepMs = Math.max(MIN_CYCLE_TRANSITION_SECONDS, transitionSeconds) * 1e3;
  const elapsed = Math.max(0, nowMs - anchor.originMs);
  return ((anchor.originStage + elapsed / stepMs) % 4 + 4) % 4;
}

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
  clickGroundToWalk: false,
  reserveScreenSpace: false,
  reserveScreenHeight: null,
  hideOnFullscreen: true,
  fadeOverflowOnHover: true,
  dayNightCycle: false,
  dayNightFollowLocal: false,
  dayNightTransitionSeconds: DEFAULT_CYCLE_TRANSITION_SECONDS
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
        } else if (key === "reserveScreenHeight") {
          if (value === null) {
            settings2.reserveScreenHeight = null;
          } else if (typeof value === "number" && Number.isFinite(value)) {
            settings2.reserveScreenHeight = Math.max(40, Math.min(2e3, Math.round(value)));
          }
        } else if (key === "dayNightTransitionSeconds") {
          if (typeof value === "number" && Number.isFinite(value)) {
            settings2.dayNightTransitionSeconds = Math.max(
              MIN_CYCLE_TRANSITION_SECONDS,
              Math.min(MAX_CYCLE_TRANSITION_SECONDS, Math.round(value))
            );
          }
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

// electron/screenReserve.ts
var import_electron = require("electron");
var import_node_child_process = require("node:child_process");
var import_node_fs2 = __toESM(require("node:fs"));
var import_node_path2 = __toESM(require("node:path"));
var import_node_readline = __toESM(require("node:readline"));
function getHelperBinaryName() {
  if (process.platform === "win32") return "win-appbar-helper.exe";
  if (process.platform === "darwin") return "mac-window-guard";
  return null;
}
var ScreenReserveManager = class {
  constructor(callbacks) {
    this.callbacks = callbacks;
  }
  proc = null;
  ready = false;
  disposed = false;
  fullscreenActive = false;
  activeDisplayId = null;
  activeReservedRectDip = null;
  lastRequestKey = null;
  pendingReserve = null;
  pendingReleaseResolvers = [];
  isSupported() {
    const binPath = this.getHelperPath();
    return binPath !== null && import_node_fs2.default.existsSync(binPath);
  }
  isFullscreenActive() {
    return this.fullscreenActive;
  }
  getReservedRect(displayId) {
    if (this.activeDisplayId !== displayId || !this.activeReservedRectDip) {
      return null;
    }
    return { ...this.activeReservedRectDip };
  }
  reserve(display, heightDip) {
    if (this.disposed || !this.isSupported()) return;
    let left;
    let top;
    let right;
    let bottom;
    let height;
    if (process.platform === "win32") {
      const boundsPx = import_electron.screen.dipToScreenRect(null, display.bounds);
      const heightPx = Math.max(1, Math.round(heightDip * display.scaleFactor));
      left = boundsPx.x;
      top = boundsPx.y;
      right = boundsPx.x + boundsPx.width;
      bottom = boundsPx.y + boundsPx.height;
      height = heightPx;
    } else {
      const area = display.workArea;
      left = Math.round(area.x);
      top = Math.round(area.y);
      right = Math.round(area.x + area.width);
      bottom = Math.round(area.y + area.height);
      height = Math.max(1, Math.round(heightDip));
    }
    const requestKey = `${display.id}:${left},${top},${right},${bottom}:${height}`;
    if (requestKey === this.lastRequestKey && (this.proc !== null || this.pendingReserve !== null)) {
      return;
    }
    this.lastRequestKey = requestKey;
    this.activeDisplayId = display.id;
    const command = JSON.stringify({ cmd: "reserve", left, top, right, bottom, height });
    this.ensureProcess();
    if (this.ready && this.proc) {
      this.sendLine(command);
    } else {
      this.pendingReserve = { displayId: display.id, requestKey, command };
    }
  }
  async release() {
    this.pendingReserve = null;
    this.lastRequestKey = null;
    const hadActive = this.activeDisplayId !== null || this.activeReservedRectDip !== null;
    this.activeDisplayId = null;
    this.activeReservedRectDip = null;
    if (this.fullscreenActive) {
      this.fullscreenActive = false;
      this.callbacks.onFullscreenChange(false);
    }
    if (hadActive) {
      this.callbacks.onReservedRect(null, null);
    }
    if (!this.proc || this.proc.killed) return;
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      this.pendingReleaseResolvers.push(finish);
      setTimeout(finish, 300);
      this.sendLine(JSON.stringify({ cmd: "release" }));
    });
  }
  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingReserve = null;
    this.lastRequestKey = null;
    this.activeDisplayId = null;
    this.activeReservedRectDip = null;
    const proc = this.proc;
    if (!proc) return;
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
        }
        finish();
      }, 450);
      proc.once("exit", () => {
        clearTimeout(timer);
        finish();
      });
      try {
        proc.stdin.write(JSON.stringify({ cmd: "quit" }) + "\n");
        proc.stdin.end();
      } catch {
        clearTimeout(timer);
        try {
          proc.kill();
        } catch {
        }
        finish();
      }
    });
    this.proc = null;
  }
  getHelperPath() {
    const binName = getHelperBinaryName();
    if (!binName) return null;
    return import_electron.app.isPackaged ? import_node_path2.default.join(process.resourcesPath, binName) : import_node_path2.default.join(__dirname, binName);
  }
  ensureProcess() {
    if (this.proc || this.disposed) return;
    const binPath = this.getHelperPath();
    if (!binPath || !import_node_fs2.default.existsSync(binPath)) return;
    const args = process.platform === "win32" ? ["--parent-pid", String(process.pid)] : [];
    const child = (0, import_node_child_process.spawn)(binPath, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    this.proc = child;
    this.ready = false;
    const rl = import_node_readline.default.createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        this.handleEvent(msg);
      } catch (err) {
        console.warn("[desktop-avatar] Invalid helper message:", trimmed, err);
      }
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) console.warn("[desktop-avatar] Screen reserve helper:", text);
    });
    child.on("exit", () => {
      rl.close();
      if (this.proc === child) {
        this.proc = null;
        this.ready = false;
      }
      const resolvers = this.pendingReleaseResolvers.splice(0);
      for (const resolve of resolvers) resolve();
    });
  }
  sendLine(line) {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) return;
    try {
      this.proc.stdin.write(line + "\n");
    } catch (err) {
      console.warn("[desktop-avatar] Failed writing to screen reserve helper:", err);
    }
  }
  handleEvent(msg) {
    if (msg.event === "ready") {
      this.ready = true;
      if (this.pendingReserve) {
        const { command } = this.pendingReserve;
        this.pendingReserve = null;
        this.sendLine(command);
      }
      return;
    }
    if (msg.event === "reserved") {
      if (this.activeDisplayId === null) return;
      const rawRect = {
        x: msg.left,
        y: msg.top,
        width: Math.max(0, msg.right - msg.left),
        height: Math.max(0, msg.bottom - msg.top)
      };
      const dipRect = process.platform === "win32" ? import_electron.screen.screenToDipRect(null, rawRect) : rawRect;
      this.activeReservedRectDip = dipRect;
      this.callbacks.onReservedRect({ ...dipRect }, this.activeDisplayId);
      return;
    }
    if (msg.event === "released") {
      const resolvers = this.pendingReleaseResolvers.splice(0);
      for (const resolve of resolvers) resolve();
      return;
    }
    if (msg.event === "fullscreen") {
      if (this.fullscreenActive !== msg.active) {
        this.fullscreenActive = msg.active;
        this.callbacks.onFullscreenChange(msg.active);
      }
      return;
    }
    if (msg.event === "permission") {
      this.callbacks.onPermissionChange?.(msg.granted);
      return;
    }
    if (msg.event === "error") {
      console.warn("[desktop-avatar] Screen reserve helper error:", msg.message, msg.win32Error ?? "", msg.cbSize ?? "");
      this.lastRequestKey = null;
    }
  }
};

// electron/main.ts
var STRIP_HEIGHT = 280;
var MIN_RESERVE_HEIGHT = 40;
var MAX_AVATAR_HEIGHT = Math.max(...avatarSizes.map((size) => size.height));
var SETTINGS_WIDTH = 446;
var SETTINGS_BASE_HEIGHT = 768;
var captureStripPath = process.env.AVATAR_CAPTURE_STRIP || "";
var captureScenePath = process.env.AVATAR_CAPTURE_SCENE || "";
var captureOutputPath = captureScenePath || captureStripPath;
var captureMode = captureScenePath ? "scene" : captureStripPath ? "walk" : "none";
var settings = { ...defaultAvatarSettings };
var win = null;
var settingsWin = null;
var tray = null;
var lightTimer;
var selectedDisplayId;
var preferredDisplayId;
var activePreviewHeight = null;
var fullscreenActive = false;
var lastSettingsAnchor = null;
var currentNotchOffsetX = null;
var cachedPanelAssets = null;
var isQuitting = false;
var cycleAnchor = { originMs: Date.now(), originStage: 0 };
var screenReserve = !captureOutputPath && process.env.AVATAR_SMOKE_TEST !== "1" ? new ScreenReserveManager({
  onReservedRect: () => {
    repositionOverlay();
    pushReserveState();
    pushSettingsPanelState();
  },
  onFullscreenChange: (active) => {
    fullscreenActive = active;
    syncOverlayVisibility();
  }
}) : null;
function saveCurrentPreferences() {
  if (!captureOutputPath) savePreferences(import_electron2.app.getPath("userData"), { settings, preferredDisplayId });
}
function getOverlayDisplay() {
  return import_electron2.screen.getAllDisplays().find((display) => display.id === selectedDisplayId) ?? import_electron2.screen.getPrimaryDisplay();
}
function getUnreservedWorkArea(display = getOverlayDisplay()) {
  if (process.platform === "darwin") {
    return display.workArea;
  }
  const reserved = screenReserve?.getReservedRect(display.id);
  if (!reserved) return display.workArea;
  const top = Math.min(display.workArea.y, reserved.y);
  const bottom = reserved.y + reserved.height;
  return {
    x: reserved.x,
    y: top,
    width: reserved.width,
    height: Math.max(100, bottom - top)
  };
}
function getMaxReserveHeight(display = getOverlayDisplay()) {
  const area = getUnreservedWorkArea(display);
  return Math.max(120, Math.round(area.height * 0.4));
}
function getAutoReserveHeight(display = getOverlayDisplay()) {
  const area = getUnreservedWorkArea(display);
  const raw = settings.showEnvironment ? Math.round(120 * Math.min(area.width / 1240, 1.85)) : settings.displayHeight + 12;
  return Math.max(MIN_RESERVE_HEIGHT, Math.min(getMaxReserveHeight(display), raw));
}
function getEffectiveReserveHeight(display = getOverlayDisplay()) {
  const target = settings.reserveScreenHeight ?? getAutoReserveHeight(display);
  return Math.max(MIN_RESERVE_HEIGHT, Math.min(getMaxReserveHeight(display), target));
}
function syncScreenReservation() {
  if (!screenReserve || captureOutputPath || process.env.AVATAR_SMOKE_TEST === "1") return;
  const display = getOverlayDisplay();
  if (settings.reserveScreenSpace && screenReserve.isSupported()) {
    screenReserve.reserve(display, getEffectiveReserveHeight(display));
  } else {
    void screenReserve.release().then(() => {
      repositionOverlay();
      pushSettingsPanelState();
    });
  }
}
function syncOverlayVisibility() {
  if (!win || win.isDestroyed()) return;
  if (settings.hideOnFullscreen && fullscreenActive) {
    if (win.isVisible()) win.hide();
  } else if (!win.isVisible()) {
    win.showInactive();
    applyAlwaysOnTop(win, settings.alwaysOnTop);
  }
  if (process.platform === "darwin") {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: !settings.hideOnFullscreen });
  }
}
function getReserveState(display = getOverlayDisplay()) {
  return {
    active: settings.reserveScreenSpace && Boolean(screenReserve?.isSupported()),
    reservedHeight: getEffectiveReserveHeight(display)
  };
}
function pushReserveState(display = getOverlayDisplay()) {
  if (win && !win.isDestroyed()) {
    win.webContents.send("avatar:reserve-state", getReserveState(display));
  }
}
function pushCycleAnchor() {
  if (win && !win.isDestroyed()) {
    win.webContents.send("avatar:cycle-anchor", { ...cycleAnchor });
  }
}
function rebaseCycleAnchor(nextStage) {
  cycleAnchor = {
    originMs: Date.now(),
    originStage: nextStage ?? computeTimedStage(cycleAnchor, settings.dayNightTransitionSeconds)
  };
}
function syncCursorTracking() {
  clearInterval(lightTimer);
  const target = win;
  if (!target || target.isDestroyed() || captureOutputPath) return;
  const needMouseLight = settings.lightFollowsMouse && settings.showEnvironment && (settings.dayNightCycle || settings.lightingPreset !== "Off");
  const needHoverFade = settings.reserveScreenSpace && settings.fadeOverflowOnHover && Boolean(screenReserve?.isSupported());
  if (!needMouseLight && !needHoverFade) {
    target.webContents.send("avatar:cursor", { x: 0, y: 0, inside: false });
    return;
  }
  const area = getUnreservedWorkArea(getOverlayDisplay());
  let lastX;
  let lastCursorX = Number.NaN;
  let lastCursorY = Number.NaN;
  let lastInside = false;
  const update = () => {
    if (target.isDestroyed()) return;
    const cursor = import_electron2.screen.getCursorScreenPoint();
    if (needMouseLight) {
      const x = Math.max(-1, Math.min(1, 2 * (cursor.x - area.x) / area.width - 1));
      if (lastX !== x) {
        lastX = x;
        target.webContents.send("avatar:light-direction", x);
      }
    }
    if (needHoverFade) {
      const bounds = target.getBounds();
      const localX = Math.round(cursor.x - bounds.x);
      const localY = Math.round(cursor.y - bounds.y);
      const inside = cursor.x >= bounds.x - 160 && cursor.x <= bounds.x + bounds.width + 160 && cursor.y >= bounds.y - 160 && cursor.y <= bounds.y + bounds.height;
      if (localX !== lastCursorX || localY !== lastCursorY || inside !== lastInside) {
        lastCursorX = localX;
        lastCursorY = localY;
        lastInside = inside;
        target.webContents.send("avatar:cursor", { x: localX, y: localY, inside });
      }
    }
  };
  update();
  lightTimer = setInterval(update, needHoverFade ? 1e3 / 60 : 1e3 / 30);
}
function getRigDir() {
  return import_node_path3.default.join(import_electron2.app.getAppPath(), "assets", "rig");
}
function getScenesDir() {
  return import_node_path3.default.join(import_electron2.app.getAppPath(), "assets", "scenes");
}
function getUiDir() {
  return import_node_path3.default.join(import_electron2.app.getAppPath(), "assets", "ui");
}
function readPngDataUrl(filePath) {
  try {
    const buf = import_node_fs3.default.readFileSync(filePath);
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}
function getSettingsPanelAssets() {
  if (cachedPanelAssets) return cachedPanelAssets;
  const rigDir = getRigDir();
  const uiDir = getUiDir();
  cachedPanelAssets = {
    parchmentGrain: readPngDataUrl(import_node_path3.default.join(uiDir, "parchment-grain.png")),
    popoverFrame: readPngDataUrl(import_node_path3.default.join(uiDir, "popover-frame.png")),
    popoverMask: readPngDataUrl(import_node_path3.default.join(uiDir, "popover-mask.png")),
    fernPortrait: readPngDataUrl(import_node_path3.default.join(uiDir, "fern-portrait.png")),
    bridgeVignette: readPngDataUrl(import_node_path3.default.join(uiDir, "bridge-vignette.png")),
    woodDivider: readPngDataUrl(import_node_path3.default.join(uiDir, "wood-divider.png")),
    woodPillLight: readPngDataUrl(import_node_path3.default.join(uiDir, "wood-pill-light.png")),
    woodPillMoss: readPngDataUrl(import_node_path3.default.join(uiDir, "wood-pill-moss.png")),
    leafPillLight: readPngDataUrl(import_node_path3.default.join(uiDir, "leaf-pill-light.png")),
    leafPillMoss: readPngDataUrl(import_node_path3.default.join(uiDir, "leaf-pill-moss.png")),
    sliderAcorn: readPngDataUrl(import_node_path3.default.join(uiDir, "slider-acorn.png")),
    seasonSpring: readPngDataUrl(import_node_path3.default.join(uiDir, "season-spring.png")),
    seasonSummer: readPngDataUrl(import_node_path3.default.join(uiDir, "season-summer.png")),
    seasonAutumn: readPngDataUrl(import_node_path3.default.join(uiDir, "season-autumn.png")),
    seasonWinter: readPngDataUrl(import_node_path3.default.join(uiDir, "season-winter.png")),
    fernHead: readPngDataUrl(import_node_path3.default.join(rigDir, "parts", "head_face_hair.png"))
  };
  return cachedPanelAssets;
}
function getSortedDisplays() {
  const primaryId = import_electron2.screen.getPrimaryDisplay().id;
  return import_electron2.screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id).map((display) => ({
    id: display.id,
    label: display.label || "",
    width: display.size.width,
    height: display.size.height,
    isPrimary: display.id === primaryId
  }));
}
function buildSettingsPanelState() {
  const display = getOverlayDisplay();
  return {
    settings: { ...settings },
    displays: getSortedDisplays(),
    activeDisplayId: display.id,
    autoReserveHeight: getAutoReserveHeight(display),
    minReserveHeight: MIN_RESERVE_HEIGHT,
    maxReserveHeight: getMaxReserveHeight(display),
    platform: process.platform,
    reserveSupported: Boolean(screenReserve?.isSupported()),
    fromCottage: Boolean(lastSettingsAnchor?.fromCottage && currentNotchOffsetX !== null),
    notchOffsetX: currentNotchOffsetX,
    cycleAnchor: { ...cycleAnchor }
  };
}
function pushSettingsPanelState() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send("settings:state", buildSettingsPanelState());
  }
}
function closeSettingsPopover() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.close();
  }
}
function openSettingsPopover(anchor) {
  if (captureOutputPath || process.env.AVATAR_SMOKE_TEST === "1") return;
  if (settingsWin && !settingsWin.isDestroyed()) {
    closeSettingsPopover();
    return;
  }
  lastSettingsAnchor = anchor ?? null;
  const display = anchor ? import_electron2.screen.getDisplayNearestPoint({ x: Math.round(anchor.x), y: Math.round(anchor.y) }) : getOverlayDisplay();
  const area = getUnreservedWorkArea(display);
  const width = Math.min(SETTINGS_WIDTH, Math.max(300, area.width - 16));
  const height = Math.min(SETTINGS_BASE_HEIGHT, Math.max(380, area.height - 16));
  let rawX;
  let rawY;
  if (anchor?.fromCottage) {
    rawX = Math.round(anchor.x - width * 0.5);
    rawY = Math.round(anchor.y - height + 4);
  } else {
    rawX = Math.round(area.x + area.width - width - 16);
    rawY = Math.round(area.y + area.height - height - 16);
  }
  const winX = Math.max(area.x + 8, Math.min(area.x + area.width - width - 8, rawX));
  const winY = Math.max(area.y + 8, Math.min(area.y + area.height - height - 8, rawY));
  if (anchor?.fromCottage) {
    const relativeX = anchor.x - winX - 12;
    currentNotchOffsetX = Math.max(28, Math.min(width - 52, Math.round(relativeX)));
  } else {
    currentNotchOffsetX = null;
  }
  settingsWin = new import_electron2.BrowserWindow({
    x: winX,
    y: winY,
    width,
    height,
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: import_node_path3.default.join(__dirname, "settingsPreload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (process.platform === "darwin") {
    settingsWin.setAlwaysOnTop(true, "floating");
  } else {
    settingsWin.setAlwaysOnTop(true, "screen-saver");
  }
  settingsWin.once("ready-to-show", () => {
    if (!settingsWin || settingsWin.isDestroyed()) return;
    settingsWin.show();
    settingsWin.focus();
  });
  settingsWin.on("closed", () => {
    settingsWin = null;
    lastSettingsAnchor = null;
    currentNotchOffsetX = null;
    activePreviewHeight = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send("avatar:reserve-preview", null);
      repositionOverlay();
    }
  });
  settingsWin.loadFile(import_node_path3.default.join(__dirname, "settingsPanel.html"));
}
function getOverlayBounds(display = getOverlayDisplay()) {
  const area = getUnreservedWorkArea(display);
  if (captureOutputPath) {
    const cottageHeight = settings.showEnvironment && settings.cottageVisible ? Math.ceil(settings.displayHeight * (settings.chimneySmoke ? 4.2 : 2) + 72) : 0;
    const height2 = Math.min(Math.max(STRIP_HEIGHT, cottageHeight), area.height);
    return {
      x: area.x,
      y: area.y + area.height - height2,
      width: area.width,
      height: height2
    };
  }
  const stableHeight = Math.max(
    STRIP_HEIGHT,
    Math.ceil(MAX_AVATAR_HEIGHT * 4.2 + 72),
    getMaxReserveHeight(display) + 52
  );
  const height = Math.min(stableHeight, area.height);
  return {
    x: area.x,
    y: area.y + area.height - height,
    width: area.width,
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
    applyAlwaysOnTop(win, settings.alwaysOnTop);
    const desired = getOverlayBounds();
    const current = win.getBounds();
    if (current.height !== desired.height || current.y !== desired.y) {
      repositionOverlay();
    }
  }
  syncScreenReservation();
  syncOverlayVisibility();
  pushReserveState();
  pushCycleAnchor();
  syncCursorTracking();
  refreshTrayMenu();
  pushSettingsPanelState();
}
function repositionOverlay() {
  if (!win || win.isDestroyed()) return;
  const display = getOverlayDisplay();
  const nextBounds = getOverlayBounds(display);
  const current = win.getBounds();
  if (current.x !== nextBounds.x || current.y !== nextBounds.y || current.width !== nextBounds.width || current.height !== nextBounds.height) {
    win.setBounds(nextBounds);
  }
  win.webContents.send("avatar:metrics", getWindowMetrics(display));
  pushReserveState(display);
  syncCursorTracking();
}
function updateDisplays() {
  if (!import_electron2.screen.getAllDisplays().some((display) => display.id === selectedDisplayId)) {
    selectedDisplayId = void 0;
  }
  syncScreenReservation();
  repositionOverlay();
  refreshTrayMenu();
  pushSettingsPanelState();
}
function buildContextMenu() {
  const displays = import_electron2.screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id);
  const primaryId = import_electron2.screen.getPrimaryDisplay().id;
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
  return import_electron2.Menu.buildFromTemplate([
    {
      label: "Settings\u2026",
      click: () => {
        openSettingsPopover();
      }
    },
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
          submenu: [
            {
              label: "Day & Night Cycle",
              type: "checkbox",
              checked: settings.dayNightCycle,
              click: (item) => {
                if (item.checked && !settings.dayNightCycle) {
                  rebaseCycleAnchor(stageForPreset(settings.lightingPreset));
                }
                settings.dayNightCycle = item.checked;
                broadcastSettings();
              }
            },
            {
              label: "Follow Local Time",
              type: "checkbox",
              enabled: settings.dayNightCycle,
              checked: settings.dayNightFollowLocal,
              click: (item) => {
                settings.dayNightFollowLocal = item.checked;
                broadcastSettings();
              }
            },
            { type: "separator" },
            ...lightingPresets.map((preset) => ({
              label: preset,
              type: "radio",
              checked: !settings.dayNightCycle && settings.lightingPreset === preset,
              click: () => {
                settings.dayNightCycle = false;
                settings.lightingPreset = preset;
                broadcastSettings();
              }
            }))
          ]
        },
        {
          label: "Light Follows Mouse",
          type: "checkbox",
          enabled: settings.showEnvironment && (settings.dayNightCycle || settings.lightingPreset !== "Off"),
          checked: settings.lightFollowsMouse,
          click: (item) => {
            settings.lightFollowsMouse = item.checked;
            broadcastSettings();
          }
        },
        {
          label: "Lantern Light",
          type: "checkbox",
          enabled: settings.dayNightCycle || settings.lightingPreset !== "Off",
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
    {
      label: "Hide in Fullscreen Apps",
      type: "checkbox",
      checked: settings.hideOnFullscreen,
      click: (item) => {
        settings.hideOnFullscreen = item.checked;
        broadcastSettings();
      }
    },
    {
      label: "Reserve Screen Space",
      type: "checkbox",
      enabled: Boolean(screenReserve?.isSupported()),
      checked: settings.reserveScreenSpace,
      click: (item) => {
        settings.reserveScreenSpace = item.checked;
        broadcastSettings();
      }
    },
    {
      label: "Fade Overflow on Hover",
      type: "checkbox",
      enabled: settings.reserveScreenSpace && Boolean(screenReserve?.isSupported()),
      checked: settings.fadeOverflowOnHover,
      click: (item) => {
        settings.fadeOverflowOnHover = item.checked;
        broadcastSettings();
      }
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        import_electron2.app.quit();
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
  const iconPath = import_node_path3.default.join(getRigDir(), "parts", "head_face_hair.png");
  const icon = import_electron2.nativeImage.createFromPath(iconPath).resize({ width: 22, height: 22 });
  tray = new import_electron2.Tray(icon);
  tray.setToolTip("Desktop Avatar");
  tray.setContextMenu(buildContextMenu());
  tray.on("click", () => openSettingsPopover());
}
function createOverlayWindow() {
  const bounds = getOverlayBounds();
  win = new import_electron2.BrowserWindow({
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
      preload: import_node_path3.default.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  if (process.platform === "darwin") {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: !settings.hideOnFullscreen });
  }
  applyAlwaysOnTop(win, settings.alwaysOnTop);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.on("closed", () => {
    clearInterval(lightTimer);
    closeSettingsPopover();
  });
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
    pushReserveState();
    pushCycleAnchor();
  });
  win.loadFile(import_node_path3.default.join(__dirname, "index.html"));
}
function registerIpc() {
  import_electron2.ipcMain.on("avatar:set-ignore-mouse", (_event, ignore) => {
    if (!win || win.isDestroyed()) return;
    if (ignore) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else {
      win.setIgnoreMouseEvents(false);
    }
  });
  import_electron2.ipcMain.on("avatar:show-context-menu", () => {
    if (!win || win.isDestroyed()) return;
    buildContextMenu().popup({ window: win });
  });
  import_electron2.ipcMain.on("avatar:open-settings", (_event, anchor) => {
    openSettingsPopover(anchor);
  });
  import_electron2.ipcMain.handle("settings:get-state", () => buildSettingsPanelState());
  import_electron2.ipcMain.handle("settings:get-assets", () => getSettingsPanelAssets());
  import_electron2.ipcMain.on("settings:update", (_event, patch) => {
    if (!patch || typeof patch !== "object") return;
    if (typeof patch.paused === "boolean") settings.paused = patch.paused;
    if (typeof patch.displayHeight === "number" && avatarSizes.some((s) => s.height === patch.displayHeight)) {
      settings.displayHeight = patch.displayHeight;
    }
    if (typeof patch.debugSkeleton === "boolean") settings.debugSkeleton = patch.debugSkeleton;
    if (typeof patch.alwaysOnTop === "boolean") settings.alwaysOnTop = patch.alwaysOnTop;
    if (typeof patch.showEnvironment === "boolean") settings.showEnvironment = patch.showEnvironment;
    if (typeof patch.animatedWater === "boolean") settings.animatedWater = patch.animatedWater;
    if (typeof patch.lightingPreset === "string" && lightingPresets.includes(patch.lightingPreset)) {
      settings.lightingPreset = patch.lightingPreset;
      if (patch.dayNightCycle === void 0) {
        settings.dayNightCycle = false;
      }
    }
    if (typeof patch.dayNightCycle === "boolean") {
      if (patch.dayNightCycle && !settings.dayNightCycle) {
        rebaseCycleAnchor(stageForPreset(settings.lightingPreset));
      }
      settings.dayNightCycle = patch.dayNightCycle;
    }
    if (typeof patch.dayNightFollowLocal === "boolean") {
      settings.dayNightFollowLocal = patch.dayNightFollowLocal;
    }
    if (typeof patch.dayNightTransitionSeconds === "number" && Number.isFinite(patch.dayNightTransitionSeconds)) {
      const clampedSecs = Math.max(
        MIN_CYCLE_TRANSITION_SECONDS,
        Math.min(MAX_CYCLE_TRANSITION_SECONDS, Math.round(patch.dayNightTransitionSeconds))
      );
      if (settings.dayNightCycle && !settings.dayNightFollowLocal && clampedSecs !== settings.dayNightTransitionSeconds) {
        rebaseCycleAnchor();
      }
      settings.dayNightTransitionSeconds = clampedSecs;
    }
    if (typeof patch.lightFollowsMouse === "boolean") settings.lightFollowsMouse = patch.lightFollowsMouse;
    if (typeof patch.lanternLight === "boolean") settings.lanternLight = patch.lanternLight;
    if (typeof patch.cottageVisible === "boolean") settings.cottageVisible = patch.cottageVisible;
    if (typeof patch.cottageSeason === "string" && cottageSeasons.includes(patch.cottageSeason)) {
      settings.cottageSeason = patch.cottageSeason;
    }
    if (typeof patch.chimneySmoke === "boolean") settings.chimneySmoke = patch.chimneySmoke;
    if (typeof patch.clickGroundToWalk === "boolean") settings.clickGroundToWalk = patch.clickGroundToWalk;
    if (typeof patch.reserveScreenSpace === "boolean") settings.reserveScreenSpace = patch.reserveScreenSpace;
    if (patch.reserveScreenHeight === null) {
      settings.reserveScreenHeight = null;
    } else if (typeof patch.reserveScreenHeight === "number" && Number.isFinite(patch.reserveScreenHeight)) {
      settings.reserveScreenHeight = Math.max(
        MIN_RESERVE_HEIGHT,
        Math.min(getMaxReserveHeight(), Math.round(patch.reserveScreenHeight))
      );
    }
    if (typeof patch.hideOnFullscreen === "boolean") settings.hideOnFullscreen = patch.hideOnFullscreen;
    if (typeof patch.fadeOverflowOnHover === "boolean") settings.fadeOverflowOnHover = patch.fadeOverflowOnHover;
    broadcastSettings();
  });
  import_electron2.ipcMain.on("settings:select-display", (_event, displayId) => {
    if (!import_electron2.screen.getAllDisplays().some((d) => d.id === displayId)) return;
    selectedDisplayId = displayId;
    preferredDisplayId = displayId;
    saveCurrentPreferences();
    updateDisplays();
  });
  import_electron2.ipcMain.on("settings:preview-reserve-height", (_event, height) => {
    if (!win || win.isDestroyed()) return;
    if (height === null) {
      activePreviewHeight = null;
      repositionOverlay();
      win.webContents.send("avatar:reserve-preview", null);
      return;
    }
    const clamped = Math.max(MIN_RESERVE_HEIGHT, Math.min(getMaxReserveHeight(), Math.round(height)));
    activePreviewHeight = clamped;
    repositionOverlay();
    win.webContents.send("avatar:reserve-preview", {
      active: true,
      height: clamped,
      isAuto: settings.reserveScreenHeight === null && clamped === getAutoReserveHeight(),
      enabled: settings.reserveScreenSpace
    });
  });
  import_electron2.ipcMain.on("settings:close", () => {
    closeSettingsPopover();
  });
  import_electron2.ipcMain.on("settings:quit", () => {
    import_electron2.app.quit();
  });
  import_electron2.ipcMain.handle("avatar:load-rig-data", () => {
    const rigDir = getRigDir();
    const manifestPath = import_node_path3.default.join(rigDir, "rig.json");
    const manifest = JSON.parse(import_node_fs3.default.readFileSync(manifestPath, "utf8"));
    const partBuffers = {};
    const normalBuffers = {};
    for (const [partName, partDef] of Object.entries(manifest.parts)) {
      const partPath = import_node_path3.default.join(rigDir, partDef.path);
      partBuffers[partName] = new Uint8Array(import_node_fs3.default.readFileSync(partPath));
      if (partDef.normalPath) {
        normalBuffers[partName] = new Uint8Array(import_node_fs3.default.readFileSync(import_node_path3.default.join(rigDir, partDef.normalPath)));
      }
    }
    return { manifest, partBuffers, normalBuffers };
  });
  import_electron2.ipcMain.handle("avatar:load-scene-data", (_event, sceneId = "river-crossing") => {
    if (!/^[a-zA-Z0-9_-]+$/.test(sceneId)) {
      throw new Error(`Invalid sceneId: ${sceneId}`);
    }
    const sceneDir = import_node_path3.default.join(getScenesDir(), sceneId);
    const manifestPath = import_node_path3.default.join(sceneDir, "scene.json");
    const manifest = JSON.parse(import_node_fs3.default.readFileSync(manifestPath, "utf8"));
    const assetBuffers = {};
    const addAsset = (relPath) => {
      if (assetBuffers[relPath]) return;
      const resolved = import_node_path3.default.resolve(sceneDir, relPath);
      if (!resolved.startsWith(sceneDir + import_node_path3.default.sep)) {
        throw new Error(`Scene asset escapes directory: ${relPath}`);
      }
      assetBuffers[relPath] = new Uint8Array(import_node_fs3.default.readFileSync(resolved));
    };
    for (const assetPath of sceneAssetPaths(manifest)) addAsset(assetPath);
    return { manifest, assetBuffers };
  });
  import_electron2.ipcMain.on("avatar:ready", () => {
    console.log("[desktop-avatar] Renderer ready");
    if (win && !win.isDestroyed()) {
      win.webContents.send("avatar:settings", { ...settings });
      win.webContents.send("avatar:metrics", getWindowMetrics());
      pushReserveState();
      pushCycleAnchor();
    }
    syncCursorTracking();
    if (process.env.AVATAR_SMOKE_TEST === "1") {
      setTimeout(() => {
        import_electron2.app.exit(0);
      }, 500);
    }
  });
  import_electron2.ipcMain.handle("avatar:get-initial-state", () => ({
    settings: { ...settings },
    metrics: getWindowMetrics(),
    reserveState: getReserveState(),
    cycleAnchor: { ...cycleAnchor },
    captureMode
  }));
  import_electron2.ipcMain.on("avatar:save-capture-strip", (_event, pngDataUrl) => {
    if (!captureOutputPath) return;
    const base64 = pngDataUrl.replace(/^data:image\/png;base64,/, "");
    const buffer = Buffer.from(base64, "base64");
    import_node_fs3.default.mkdirSync(import_node_path3.default.dirname(captureOutputPath), { recursive: true });
    import_node_fs3.default.writeFileSync(captureOutputPath, buffer);
    console.log(`[desktop-avatar] Saved capture output to ${captureOutputPath}`);
    import_electron2.app.exit(0);
  });
}
var gotSingleInstanceLock = captureOutputPath ? true : import_electron2.app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.log("Desktop Avatar is already running. Check the system tray to quit the existing instance.");
  import_electron2.app.quit();
} else {
  import_electron2.app.whenReady().then(() => {
    if (process.platform === "darwin") {
      import_electron2.app.dock?.hide();
    }
    registerIpc();
    if (!captureOutputPath) {
      const saved = loadPreferences(import_electron2.app.getPath("userData"));
      Object.assign(settings, saved.settings);
      rebaseCycleAnchor(stageForPreset(settings.lightingPreset));
      preferredDisplayId = saved.preferredDisplayId;
      selectedDisplayId = import_electron2.screen.getAllDisplays().find((display) => display.id === preferredDisplayId)?.id;
      createTray();
    }
    createOverlayWindow();
    syncScreenReservation();
    import_electron2.screen.on("display-metrics-changed", updateDisplays);
    import_electron2.screen.on("display-added", updateDisplays);
    import_electron2.screen.on("display-removed", updateDisplays);
  });
  import_electron2.app.on("before-quit", (event) => {
    if (isQuitting || !screenReserve) return;
    event.preventDefault();
    isQuitting = true;
    void screenReserve.dispose().finally(() => {
      import_electron2.app.quit();
    });
  });
  import_electron2.app.on("window-all-closed", () => {
    import_electron2.app.quit();
  });
}
//# sourceMappingURL=main.cjs.map
