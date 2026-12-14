import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeTimedStage,
  MAX_CYCLE_TRANSITION_SECONDS,
  MIN_CYCLE_TRANSITION_SECONDS,
  stageForPreset,
  type CycleAnchor,
} from '../src/engine/dayNightCycle';
import { cottageSeasons, sceneAssetPaths, type SceneManifest } from '../src/engine/types';
import type {
  AvatarSettings,
  CaptureMode,
  DisplayOption,
  ReserveState,
  RigManifest,
  SettingsAnchor,
  SettingsPanelAssets,
  SettingsPanelState,
  WindowMetrics,
} from '../src/rig/types';
import { avatarSizes, defaultAvatarSettings, lightingPresets, loadPreferences, savePreferences } from './preferences';
import { ScreenReserveManager } from './screenReserve';

const STRIP_HEIGHT = 280;
const MIN_RESERVE_HEIGHT = 40;
const MAX_AVATAR_HEIGHT = Math.max(...avatarSizes.map(size => size.height));
const SETTINGS_WIDTH = 446;
const SETTINGS_BASE_HEIGHT = 768;
const captureStripPath = process.env.AVATAR_CAPTURE_STRIP || '';
const captureScenePath = process.env.AVATAR_CAPTURE_SCENE || '';
const captureOutputPath = captureScenePath || captureStripPath;
const captureMode: CaptureMode = captureScenePath
  ? 'scene'
  : captureStripPath
    ? 'walk'
    : 'none';

const settings: AvatarSettings = { ...defaultAvatarSettings };

let win: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let lightTimer: ReturnType<typeof setInterval> | undefined;
let selectedDisplayId: number | undefined;
let preferredDisplayId: number | undefined;
let activePreviewHeight: number | null = null;
let fullscreenActive = false;
let lastSettingsAnchor: SettingsAnchor | null = null;
let currentNotchOffsetX: number | null = null;
let cachedPanelAssets: SettingsPanelAssets | null = null;
let isQuitting = false;
let cycleAnchor: CycleAnchor = { originMs: Date.now(), originStage: 0 };

const screenReserve = (!captureOutputPath && process.env.AVATAR_SMOKE_TEST !== '1')
  ? new ScreenReserveManager({
      onReservedRect: () => {
        repositionOverlay();
        pushReserveState();
        pushSettingsPanelState();
      },
      onFullscreenChange: (active) => {
        fullscreenActive = active;
        syncOverlayVisibility();
      },
    })
  : null;

function saveCurrentPreferences(): void {
  if (!captureOutputPath) savePreferences(app.getPath('userData'), { settings, preferredDisplayId });
}

function getOverlayDisplay(): Electron.Display {
  return screen.getAllDisplays().find(display => display.id === selectedDisplayId)
    ?? screen.getPrimaryDisplay();
}

function getUnreservedWorkArea(display = getOverlayDisplay()): Electron.Rectangle {
  if (process.platform === 'darwin') {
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
    height: Math.max(100, bottom - top),
  };
}

function getMaxReserveHeight(display = getOverlayDisplay()): number {
  const area = getUnreservedWorkArea(display);
  return Math.max(120, Math.round(area.height * 0.4));
}

function getAutoReserveHeight(display = getOverlayDisplay()): number {
  const area = getUnreservedWorkArea(display);
  const raw = settings.showEnvironment
    ? Math.round(120 * Math.min(area.width / 1240, 1.85))
    : settings.displayHeight + 12;
  return Math.max(MIN_RESERVE_HEIGHT, Math.min(getMaxReserveHeight(display), raw));
}

function getEffectiveReserveHeight(display = getOverlayDisplay()): number {
  const target = settings.reserveScreenHeight ?? getAutoReserveHeight(display);
  return Math.max(MIN_RESERVE_HEIGHT, Math.min(getMaxReserveHeight(display), target));
}

function syncScreenReservation(): void {
  if (!screenReserve || captureOutputPath || process.env.AVATAR_SMOKE_TEST === '1') return;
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

function syncOverlayVisibility(): void {
  if (!win || win.isDestroyed()) return;
  if (settings.hideOnFullscreen && fullscreenActive) {
    if (win.isVisible()) win.hide();
  } else if (!win.isVisible()) {
    win.showInactive();
    applyAlwaysOnTop(win, settings.alwaysOnTop);
  }
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: !settings.hideOnFullscreen });
  }
}

function getReserveState(display = getOverlayDisplay()): ReserveState {
  return {
    active: settings.reserveScreenSpace && Boolean(screenReserve?.isSupported()),
    reservedHeight: getEffectiveReserveHeight(display),
  };
}

function pushReserveState(display = getOverlayDisplay()): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('avatar:reserve-state', getReserveState(display));
  }
}

function pushCycleAnchor(): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('avatar:cycle-anchor', { ...cycleAnchor });
  }
}

function rebaseCycleAnchor(nextStage?: number): void {
  cycleAnchor = {
    originMs: Date.now(),
    originStage: nextStage ?? computeTimedStage(cycleAnchor, settings.dayNightTransitionSeconds),
  };
}

function syncCursorTracking(): void {
  clearInterval(lightTimer);
  const target = win;
  if (!target || target.isDestroyed() || captureOutputPath) return;

  const needMouseLight =
    settings.lightFollowsMouse &&
    settings.showEnvironment &&
    (settings.dayNightCycle || settings.lightingPreset !== 'Off');
  const needHoverFade = settings.reserveScreenSpace && settings.fadeOverflowOnHover && Boolean(screenReserve?.isSupported());
  if (!needMouseLight && !needHoverFade) {
    target.webContents.send('avatar:cursor', { x: 0, y: 0, inside: false });
    return;
  }

  const area = getUnreservedWorkArea(getOverlayDisplay());
  let lastX: number;
  let lastCursorX = Number.NaN;
  let lastCursorY = Number.NaN;
  let lastInside = false;

  const update = () => {
    if (target.isDestroyed()) return;
    // The cursor and work area are both in desktop DIPs, even for a click-through window.
    const cursor = screen.getCursorScreenPoint();
    if (needMouseLight) {
      const x = Math.max(-1, Math.min(1, 2 * (cursor.x - area.x) / area.width - 1));
      if (lastX !== x) {
        lastX = x;
        target.webContents.send('avatar:light-direction', x);
      }
    }
    if (needHoverFade) {
      const bounds = target.getBounds();
      const localX = Math.round(cursor.x - bounds.x);
      const localY = Math.round(cursor.y - bounds.y);
      const inside =
        cursor.x >= bounds.x - 160 &&
        cursor.x <= bounds.x + bounds.width + 160 &&
        cursor.y >= bounds.y - 160 &&
        cursor.y <= bounds.y + bounds.height;
      if (localX !== lastCursorX || localY !== lastCursorY || inside !== lastInside) {
        lastCursorX = localX;
        lastCursorY = localY;
        lastInside = inside;
        target.webContents.send('avatar:cursor', { x: localX, y: localY, inside });
      }
    }
  };
  update();
  lightTimer = setInterval(update, needHoverFade ? 1000 / 60 : 1000 / 30);
}

function getRigDir(): string {
  return path.join(app.getAppPath(), 'assets', 'rig');
}

function getScenesDir(): string {
  return path.join(app.getAppPath(), 'assets', 'scenes');
}

function getUiDir(): string {
  return path.join(app.getAppPath(), 'assets', 'ui');
}

function readPngDataUrl(filePath: string): string {
  try {
    const buf = fs.readFileSync(filePath);
    return `data:image/png;base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

function getSettingsPanelAssets(): SettingsPanelAssets {
  if (cachedPanelAssets) return cachedPanelAssets;
  const rigDir = getRigDir();
  const uiDir = getUiDir();
  cachedPanelAssets = {
    parchmentGrain: readPngDataUrl(path.join(uiDir, 'parchment-grain.png')),
    popoverFrame: readPngDataUrl(path.join(uiDir, 'popover-frame.png')),
    popoverMask: readPngDataUrl(path.join(uiDir, 'popover-mask.png')),
    fernPortrait: readPngDataUrl(path.join(uiDir, 'fern-portrait.png')),
    bridgeVignette: readPngDataUrl(path.join(uiDir, 'bridge-vignette.png')),
    woodDivider: readPngDataUrl(path.join(uiDir, 'wood-divider.png')),
    woodPillLight: readPngDataUrl(path.join(uiDir, 'wood-pill-light.png')),
    woodPillMoss: readPngDataUrl(path.join(uiDir, 'wood-pill-moss.png')),
    leafPillLight: readPngDataUrl(path.join(uiDir, 'leaf-pill-light.png')),
    leafPillMoss: readPngDataUrl(path.join(uiDir, 'leaf-pill-moss.png')),
    sliderAcorn: readPngDataUrl(path.join(uiDir, 'slider-acorn.png')),
    seasonSpring: readPngDataUrl(path.join(uiDir, 'season-spring.png')),
    seasonSummer: readPngDataUrl(path.join(uiDir, 'season-summer.png')),
    seasonAutumn: readPngDataUrl(path.join(uiDir, 'season-autumn.png')),
    seasonWinter: readPngDataUrl(path.join(uiDir, 'season-winter.png')),
    fernHead: readPngDataUrl(path.join(rigDir, 'parts', 'head_face_hair.png')),
  };
  return cachedPanelAssets;
}

function getSortedDisplays(): DisplayOption[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen
    .getAllDisplays()
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id)
    .map(display => ({
      id: display.id,
      label: display.label || '',
      width: display.size.width,
      height: display.size.height,
      isPrimary: display.id === primaryId,
    }));
}

function buildSettingsPanelState(): SettingsPanelState {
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
    cycleAnchor: { ...cycleAnchor },
  };
}

function pushSettingsPanelState(): void {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send('settings:state', buildSettingsPanelState());
  }
}

function closeSettingsPopover(): void {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.close();
  }
}

function openSettingsPopover(anchor?: SettingsAnchor): void {
  if (captureOutputPath || process.env.AVATAR_SMOKE_TEST === '1') return;

  if (settingsWin && !settingsWin.isDestroyed()) {
    closeSettingsPopover();
    return;
  }

  lastSettingsAnchor = anchor ?? null;
  const display = anchor
    ? screen.getDisplayNearestPoint({ x: Math.round(anchor.x), y: Math.round(anchor.y) })
    : getOverlayDisplay();
  const area = getUnreservedWorkArea(display);
  const width = Math.min(SETTINGS_WIDTH, Math.max(300, area.width - 16));
  const height = Math.min(SETTINGS_BASE_HEIGHT, Math.max(380, area.height - 16));

  let rawX: number;
  let rawY: number;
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

  settingsWin = new BrowserWindow({
    x: winX,
    y: winY,
    width,
    height,
    transparent: true,
    backgroundColor: '#00000000',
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
      preload: path.join(__dirname, 'settingsPreload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.platform === 'darwin') {
    settingsWin.setAlwaysOnTop(true, 'floating');
  } else {
    settingsWin.setAlwaysOnTop(true, 'screen-saver');
  }

  settingsWin.once('ready-to-show', () => {
    if (!settingsWin || settingsWin.isDestroyed()) return;
    settingsWin.show();
    settingsWin.focus();
  });

  settingsWin.on('closed', () => {
    settingsWin = null;
    lastSettingsAnchor = null;
    currentNotchOffsetX = null;
    activePreviewHeight = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('avatar:reserve-preview', null);
      repositionOverlay();
    }
  });

  settingsWin.loadFile(path.join(__dirname, 'settingsPanel.html'));
}

function getOverlayBounds(display = getOverlayDisplay()): Electron.Rectangle {
  const area = getUnreservedWorkArea(display);
  if (captureOutputPath) {
    // Keep compact strip bounds for deterministic automated capture output.
    const cottageHeight = settings.showEnvironment && settings.cottageVisible
      ? Math.ceil(settings.displayHeight * (settings.chimneySmoke ? 4.2 : 2.0) + 72) : 0;
    const height = Math.min(Math.max(STRIP_HEIGHT, cottageHeight), area.height);
    return {
      x: area.x,
      y: area.y + area.height - height,
      width: area.width,
      height,
    };
  }

  // Keep a steady transparent overlay height in live mode so toggling features or dragging
  // the reserved-height slider never resizes the WebGL BrowserWindow (preventing swapchain flashes).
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
    height,
  };
}

function getWindowMetrics(display = getOverlayDisplay()): WindowMetrics {
  const { width, height } = win && !win.isDestroyed() ? win.getBounds() : getOverlayBounds(display);
  return { width, height, scaleFactor: display.scaleFactor };
}

function applyAlwaysOnTop(targetWin: BrowserWindow, enabled: boolean): void {
  if (!enabled) {
    targetWin.setAlwaysOnTop(false);
    return;
  }
  if (process.platform === 'darwin') {
    targetWin.setAlwaysOnTop(true, 'floating');
  } else {
    targetWin.setAlwaysOnTop(true, 'screen-saver');
  }
}

function broadcastSettings(): void {
  saveCurrentPreferences();
  if (win && !win.isDestroyed()) {
    win.webContents.send('avatar:settings', { ...settings });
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

function repositionOverlay(): void {
  if (!win || win.isDestroyed()) return;
  const display = getOverlayDisplay();
  const nextBounds = getOverlayBounds(display);
  const current = win.getBounds();
  if (current.x !== nextBounds.x || current.y !== nextBounds.y ||
      current.width !== nextBounds.width || current.height !== nextBounds.height) {
    win.setBounds(nextBounds);
  }
  win.webContents.send('avatar:metrics', getWindowMetrics(display));
  pushReserveState(display);
  syncCursorTracking();
}

function updateDisplays(): void {
  if (!screen.getAllDisplays().some(display => display.id === selectedDisplayId)) {
    selectedDisplayId = undefined;
  }
  syncScreenReservation();
  repositionOverlay();
  refreshTrayMenu();
  pushSettingsPanelState();
}

function buildContextMenu(): Menu {
  const displays = screen.getAllDisplays().sort((a, b) =>
    a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y || a.id - b.id);
  const primaryId = screen.getPrimaryDisplay().id;
  const activeId = getOverlayDisplay().id;
  const monitorMenu: Electron.MenuItemConstructorOptions[] = displays.length > 1 ? [{
    label: 'Monitor',
    submenu: displays.map((display, index) => {
      const name = display.label ? ` · ${display.label}` : '';
      const primary = display.id === primaryId ? ' · Primary' : '';
      return {
        label: `Monitor ${index + 1}${name} (${display.size.width} × ${display.size.height})${primary}`,
        type: 'radio',
        checked: display.id === activeId,
        click: () => {
          selectedDisplayId = display.id;
          preferredDisplayId = display.id;
          saveCurrentPreferences();
          updateDisplays();
        },
      };
    }),
  }] : [];

  return Menu.buildFromTemplate([
    {
      label: 'Settings…',
      click: () => {
        openSettingsPopover();
      },
    },
    {
      label: settings.paused ? 'Resume Walking' : 'Pause Walking',
      click: () => {
        settings.paused = !settings.paused;
        broadcastSettings();
      },
    },
    { type: 'separator' },
    ...monitorMenu,
    {
      label: 'Size',
      submenu: avatarSizes.map(({ name, height }) => ({
        label: `${name} (${height}px)`,
        type: 'radio' as const,
        checked: settings.displayHeight === height,
        click: () => {
          settings.displayHeight = height;
          broadcastSettings();
        },
      })),
    },
    {
      label: 'Environment',
      submenu: [
        {
          label: 'Show River Crossing',
          type: 'checkbox',
          checked: settings.showEnvironment,
          click: (item) => {
            settings.showEnvironment = item.checked;
            broadcastSettings();
          },
        },
        {
          label: 'Lighting',
          submenu: [
            {
              label: 'Day & Night Cycle',
              type: 'checkbox' as const,
              checked: settings.dayNightCycle,
              click: (item: Electron.MenuItem) => {
                if (item.checked && !settings.dayNightCycle) {
                  rebaseCycleAnchor(stageForPreset(settings.lightingPreset));
                }
                settings.dayNightCycle = item.checked;
                broadcastSettings();
              },
            },
            {
              label: 'Follow Local Time',
              type: 'checkbox' as const,
              enabled: settings.dayNightCycle,
              checked: settings.dayNightFollowLocal,
              click: (item: Electron.MenuItem) => {
                settings.dayNightFollowLocal = item.checked;
                broadcastSettings();
              },
            },
            { type: 'separator' as const },
            ...lightingPresets.map(preset => ({
              label: preset,
              type: 'radio' as const,
              checked: !settings.dayNightCycle && settings.lightingPreset === preset,
              click: () => {
                settings.dayNightCycle = false;
                settings.lightingPreset = preset;
                broadcastSettings();
              },
            })),
          ],
        },
        {
          label: 'Light Follows Mouse',
          type: 'checkbox',
          enabled: settings.showEnvironment && (settings.dayNightCycle || settings.lightingPreset !== 'Off'),
          checked: settings.lightFollowsMouse,
          click: item => {
            settings.lightFollowsMouse = item.checked;
            broadcastSettings();
          },
        },
        {
          label: 'Lantern Light',
          type: 'checkbox',
          enabled: settings.dayNightCycle || settings.lightingPreset !== 'Off',
          checked: settings.lanternLight,
          click: item => {
            settings.lanternLight = item.checked;
            broadcastSettings();
          },
        },
        {
          label: 'Animated Water',
          type: 'checkbox',
          checked: settings.animatedWater,
          click: (item) => {
            settings.animatedWater = item.checked;
            broadcastSettings();
          },
        },
        {
          label: 'Cottage',
          submenu: [
            {
              label: 'Show Cottage',
              type: 'checkbox',
              checked: settings.cottageVisible,
              click: item => { settings.cottageVisible = item.checked; broadcastSettings(); },
            },
            {
              label: 'Chimney Smoke',
              type: 'checkbox',
              enabled: settings.cottageVisible,
              checked: settings.chimneySmoke,
              click: item => { settings.chimneySmoke = item.checked; broadcastSettings(); },
            },
            { type: 'separator' },
            ...cottageSeasons.map(season => ({
              label: season[0].toUpperCase() + season.slice(1),
              type: 'radio' as const,
              checked: settings.cottageSeason === season,
              click: () => { settings.cottageSeason = season; broadcastSettings(); },
            })),
          ],
        },
        {
          label: 'Click Ground to Walk',
          type: 'checkbox',
          checked: settings.clickGroundToWalk,
          click: (item) => {
            settings.clickGroundToWalk = item.checked;
            broadcastSettings();
          },
        },
      ],
    },
    {
      label: 'Debug IK & Terrain',
      type: 'checkbox',
      checked: settings.debugSkeleton,
      click: (item) => {
        settings.debugSkeleton = item.checked;
        broadcastSettings();
      },
    },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: settings.alwaysOnTop,
      click: (item) => {
        settings.alwaysOnTop = item.checked;
        if (win && !win.isDestroyed()) {
          applyAlwaysOnTop(win, settings.alwaysOnTop);
        }
        broadcastSettings();
      },
    },
    {
      label: 'Hide in Fullscreen Apps',
      type: 'checkbox',
      checked: settings.hideOnFullscreen,
      click: (item) => {
        settings.hideOnFullscreen = item.checked;
        broadcastSettings();
      },
    },
    {
      label: 'Reserve Screen Space',
      type: 'checkbox',
      enabled: Boolean(screenReserve?.isSupported()),
      checked: settings.reserveScreenSpace,
      click: (item) => {
        settings.reserveScreenSpace = item.checked;
        broadcastSettings();
      },
    },
    {
      label: 'Fade Overflow on Hover',
      type: 'checkbox',
      enabled: settings.reserveScreenSpace && Boolean(screenReserve?.isSupported()),
      checked: settings.fadeOverflowOnHover,
      click: (item) => {
        settings.fadeOverflowOnHover = item.checked;
        broadcastSettings();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.quit();
      },
    },
  ]);
}

function refreshTrayMenu(): void {
  if (tray) {
    tray.setContextMenu(buildContextMenu());
  }
}

function createTray(): void {
  const iconPath = path.join(getRigDir(), 'parts', 'head_face_hair.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 22, height: 22 });
  tray = new Tray(icon);
  tray.setToolTip('Desktop Avatar');
  tray.setContextMenu(buildContextMenu());
  tray.on('click', () => openSettingsPopover());
}

function createOverlayWindow(): void {
  const bounds = getOverlayBounds();

  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    backgroundColor: '#00000000',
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
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: !settings.hideOnFullscreen });
  }
  applyAlwaysOnTop(win, settings.alwaysOnTop);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.on('closed', () => {
    clearInterval(lightTimer);
    closeSettingsPopover();
  });

  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const prefix = `[renderer:${level}]`;
    const loc = sourceId ? ` (${sourceId}:${line})` : '';
    if (level >= 2) {
      console.error(`${prefix} ${message}${loc}`);
    } else {
      console.log(`${prefix} ${message}${loc}`);
    }
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[desktop-avatar] Render process gone:', details.reason, details.exitCode);
  });

  win.webContents.on('did-finish-load', () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('avatar:settings', { ...settings });
    win.webContents.send('avatar:metrics', getWindowMetrics());
    pushReserveState();
    pushCycleAnchor();
  });

  win.loadFile(path.join(__dirname, 'index.html'));
}

function registerIpc(): void {
  ipcMain.on('avatar:set-ignore-mouse', (_event, ignore: boolean) => {
    if (!win || win.isDestroyed()) return;
    if (ignore) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else {
      win.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('avatar:show-context-menu', () => {
    if (!win || win.isDestroyed()) return;
    buildContextMenu().popup({ window: win });
  });

  ipcMain.on('avatar:open-settings', (_event, anchor?: SettingsAnchor) => {
    openSettingsPopover(anchor);
  });

  ipcMain.handle('settings:get-state', () => buildSettingsPanelState());
  ipcMain.handle('settings:get-assets', () => getSettingsPanelAssets());

  ipcMain.on('settings:update', (_event, patch: Partial<AvatarSettings>) => {
    if (!patch || typeof patch !== 'object') return;
    if (typeof patch.paused === 'boolean') settings.paused = patch.paused;
    if (typeof patch.displayHeight === 'number' && avatarSizes.some(s => s.height === patch.displayHeight)) {
      settings.displayHeight = patch.displayHeight;
    }
    if (typeof patch.debugSkeleton === 'boolean') settings.debugSkeleton = patch.debugSkeleton;
    if (typeof patch.alwaysOnTop === 'boolean') settings.alwaysOnTop = patch.alwaysOnTop;
    if (typeof patch.showEnvironment === 'boolean') settings.showEnvironment = patch.showEnvironment;
    if (typeof patch.animatedWater === 'boolean') settings.animatedWater = patch.animatedWater;
    if (typeof patch.lightingPreset === 'string' && lightingPresets.includes(patch.lightingPreset)) {
      settings.lightingPreset = patch.lightingPreset;
      if (patch.dayNightCycle === undefined) {
        settings.dayNightCycle = false;
      }
    }
    if (typeof patch.dayNightCycle === 'boolean') {
      if (patch.dayNightCycle && !settings.dayNightCycle) {
        rebaseCycleAnchor(stageForPreset(settings.lightingPreset));
      }
      settings.dayNightCycle = patch.dayNightCycle;
    }
    if (typeof patch.dayNightFollowLocal === 'boolean') {
      settings.dayNightFollowLocal = patch.dayNightFollowLocal;
    }
    if (typeof patch.dayNightTransitionSeconds === 'number' && Number.isFinite(patch.dayNightTransitionSeconds)) {
      const clampedSecs = Math.max(
        MIN_CYCLE_TRANSITION_SECONDS,
        Math.min(MAX_CYCLE_TRANSITION_SECONDS, Math.round(patch.dayNightTransitionSeconds))
      );
      if (settings.dayNightCycle && !settings.dayNightFollowLocal && clampedSecs !== settings.dayNightTransitionSeconds) {
        rebaseCycleAnchor();
      }
      settings.dayNightTransitionSeconds = clampedSecs;
    }
    if (typeof patch.lightFollowsMouse === 'boolean') settings.lightFollowsMouse = patch.lightFollowsMouse;
    if (typeof patch.lanternLight === 'boolean') settings.lanternLight = patch.lanternLight;
    if (typeof patch.cottageVisible === 'boolean') settings.cottageVisible = patch.cottageVisible;
    if (typeof patch.cottageSeason === 'string' && cottageSeasons.includes(patch.cottageSeason)) {
      settings.cottageSeason = patch.cottageSeason;
    }
    if (typeof patch.chimneySmoke === 'boolean') settings.chimneySmoke = patch.chimneySmoke;
    if (typeof patch.clickGroundToWalk === 'boolean') settings.clickGroundToWalk = patch.clickGroundToWalk;
    if (typeof patch.reserveScreenSpace === 'boolean') settings.reserveScreenSpace = patch.reserveScreenSpace;
    if (patch.reserveScreenHeight === null) {
      settings.reserveScreenHeight = null;
    } else if (typeof patch.reserveScreenHeight === 'number' && Number.isFinite(patch.reserveScreenHeight)) {
      settings.reserveScreenHeight = Math.max(
        MIN_RESERVE_HEIGHT,
        Math.min(getMaxReserveHeight(), Math.round(patch.reserveScreenHeight))
      );
    }
    if (typeof patch.hideOnFullscreen === 'boolean') settings.hideOnFullscreen = patch.hideOnFullscreen;
    if (typeof patch.fadeOverflowOnHover === 'boolean') settings.fadeOverflowOnHover = patch.fadeOverflowOnHover;
    broadcastSettings();
  });

  ipcMain.on('settings:select-display', (_event, displayId: number) => {
    if (!screen.getAllDisplays().some(d => d.id === displayId)) return;
    selectedDisplayId = displayId;
    preferredDisplayId = displayId;
    saveCurrentPreferences();
    updateDisplays();
  });

  ipcMain.on('settings:preview-reserve-height', (_event, height: number | null) => {
    if (!win || win.isDestroyed()) return;
    if (height === null) {
      activePreviewHeight = null;
      repositionOverlay();
      win.webContents.send('avatar:reserve-preview', null);
      return;
    }
    const clamped = Math.max(MIN_RESERVE_HEIGHT, Math.min(getMaxReserveHeight(), Math.round(height)));
    activePreviewHeight = clamped;
    repositionOverlay();
    win.webContents.send('avatar:reserve-preview', {
      active: true,
      height: clamped,
      isAuto: settings.reserveScreenHeight === null && clamped === getAutoReserveHeight(),
      enabled: settings.reserveScreenSpace,
    });
  });

  ipcMain.on('settings:close', () => {
    closeSettingsPopover();
  });

  ipcMain.on('settings:quit', () => {
    app.quit();
  });

  ipcMain.handle('avatar:load-rig-data', () => {
    const rigDir = getRigDir();
    const manifestPath = path.join(rigDir, 'rig.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RigManifest;
    const partBuffers: Record<string, Uint8Array> = {};
    const normalBuffers: Record<string, Uint8Array> = {};
    for (const [partName, partDef] of Object.entries(manifest.parts)) {
      const partPath = path.join(rigDir, partDef.path);
      partBuffers[partName] = new Uint8Array(fs.readFileSync(partPath));
      if (partDef.normalPath) {
        normalBuffers[partName] = new Uint8Array(fs.readFileSync(path.join(rigDir, partDef.normalPath)));
      }
    }
    return { manifest, partBuffers, normalBuffers };
  });

  ipcMain.handle('avatar:load-scene-data', (_event, sceneId = 'river-crossing') => {
    if (!/^[a-zA-Z0-9_-]+$/.test(sceneId)) {
      throw new Error(`Invalid sceneId: ${sceneId}`);
    }
    const sceneDir = path.join(getScenesDir(), sceneId);
    const manifestPath = path.join(sceneDir, 'scene.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SceneManifest;
    const assetBuffers: Record<string, Uint8Array> = {};
    const addAsset = (relPath: string): void => {
      if (assetBuffers[relPath]) return;
      const resolved = path.resolve(sceneDir, relPath);
      if (!resolved.startsWith(sceneDir + path.sep)) {
        throw new Error(`Scene asset escapes directory: ${relPath}`);
      }
      assetBuffers[relPath] = new Uint8Array(fs.readFileSync(resolved));
    };
    for (const assetPath of sceneAssetPaths(manifest)) addAsset(assetPath);
    return { manifest, assetBuffers };
  });

  ipcMain.on('avatar:ready', () => {
    console.log('[desktop-avatar] Renderer ready');
    if (win && !win.isDestroyed()) {
      win.webContents.send('avatar:settings', { ...settings });
      win.webContents.send('avatar:metrics', getWindowMetrics());
      pushReserveState();
      pushCycleAnchor();
    }
    syncCursorTracking();
    if (process.env.AVATAR_SMOKE_TEST === '1') {
      setTimeout(() => {
        app.exit(0);
      }, 500);
    }
  });

  ipcMain.handle('avatar:get-initial-state', () => ({
    settings: { ...settings },
    metrics: getWindowMetrics(),
    reserveState: getReserveState(),
    cycleAnchor: { ...cycleAnchor },
    captureMode,
  }));

  ipcMain.on('avatar:save-capture-strip', (_event, pngDataUrl: string) => {
    if (!captureOutputPath) return;
    const base64 = pngDataUrl.replace(/^data:image\/png;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');
    fs.mkdirSync(path.dirname(captureOutputPath), { recursive: true });
    fs.writeFileSync(captureOutputPath, buffer);
    console.log(`[desktop-avatar] Saved capture output to ${captureOutputPath}`);
    app.exit(0);
  });
}

const gotSingleInstanceLock = captureOutputPath ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.log('Desktop Avatar is already running. Check the system tray to quit the existing instance.');
  app.quit();
} else {
  app.whenReady().then(() => {
    if (process.platform === 'darwin') {
      app.dock?.hide();
    }

    registerIpc();
    if (!captureOutputPath) {
      const saved = loadPreferences(app.getPath('userData'));
      Object.assign(settings, saved.settings);
      rebaseCycleAnchor(stageForPreset(settings.lightingPreset));
      preferredDisplayId = saved.preferredDisplayId;
      selectedDisplayId = screen.getAllDisplays().find(display => display.id === preferredDisplayId)?.id;
      createTray();
    }
    createOverlayWindow();
    syncScreenReservation();

    screen.on('display-metrics-changed', updateDisplays);
    screen.on('display-added', updateDisplays);
    screen.on('display-removed', updateDisplays);
  });

  app.on('before-quit', (event) => {
    if (isQuitting || !screenReserve) return;
    event.preventDefault();
    isQuitting = true;
    void screenReserve.dispose().finally(() => {
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
