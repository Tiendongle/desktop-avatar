import { app, BrowserWindow, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { cottageSeasons, sceneAssetPaths, type SceneManifest } from '../src/engine/types';
import type { AvatarSettings, CaptureMode, RigManifest, WindowMetrics } from '../src/rig/types';
import { avatarSizes, defaultAvatarSettings, lightingPresets, loadPreferences, savePreferences } from './preferences';

const STRIP_HEIGHT = 280;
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
let tray: Tray | null = null;
let lightTimer: ReturnType<typeof setInterval> | undefined;
let selectedDisplayId: number | undefined;
let preferredDisplayId: number | undefined;

function saveCurrentPreferences(): void {
  if (!captureOutputPath) savePreferences(app.getPath('userData'), { settings, preferredDisplayId });
}

function getOverlayDisplay(): Electron.Display {
  return screen.getAllDisplays().find(display => display.id === selectedDisplayId)
    ?? screen.getPrimaryDisplay();
}

function syncMouseLight(): void {
  clearInterval(lightTimer);
  const target = win;
  if (!target || target.isDestroyed() || captureOutputPath || !settings.lightFollowsMouse ||
      !settings.showEnvironment || settings.lightingPreset === 'Off') return;

  const { workArea: area } = getOverlayDisplay();
  let lastX: number;
  const update = () => {
    // The cursor and work area are both in desktop DIPs, even for a click-through window.
    const { x: cursorX } = screen.getCursorScreenPoint();
    const x = Math.max(-1, Math.min(1, 2 * (cursorX - area.x) / area.width - 1));
    if (lastX === x) return;
    lastX = x;
    target.webContents.send('avatar:light-direction', x);
  };
  update();
  lightTimer = setInterval(update, 1000 / 30);
}

function getRigDir(): string {
  return path.join(app.getAppPath(), 'assets', 'rig');
}

function getScenesDir(): string {
  return path.join(app.getAppPath(), 'assets', 'scenes');
}

function getOverlayBounds({ workArea } = getOverlayDisplay()): Electron.Rectangle {
  // Reserve space for the roof and plume while keeping the scene at the same desktop baseline.
  const cottageHeight = settings.showEnvironment && settings.cottageVisible
    ? Math.ceil(settings.displayHeight * (settings.chimneySmoke ? 4.2 : 2.0) + 72) : 0;
  const height = Math.min(Math.max(STRIP_HEIGHT, cottageHeight), workArea.height);
  return {
    x: workArea.x,
    y: workArea.y + workArea.height - height,
    width: workArea.width,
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
    if (win.getBounds().height !== getOverlayBounds().height) repositionOverlay();
  }
  syncMouseLight();
  refreshTrayMenu();
}

function repositionOverlay(): void {
  if (!win || win.isDestroyed()) return;
  const display = getOverlayDisplay();
  win.setBounds(getOverlayBounds(display));
  win.webContents.send('avatar:metrics', getWindowMetrics(display));
  syncMouseLight();
}

function updateDisplays(): void {
  if (!screen.getAllDisplays().some(display => display.id === selectedDisplayId)) {
    selectedDisplayId = undefined;
  }
  repositionOverlay();
  refreshTrayMenu();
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
          submenu: lightingPresets.map(preset => ({
            label: preset,
            type: 'radio' as const,
            checked: settings.lightingPreset === preset,
            click: () => {
              settings.lightingPreset = preset;
              broadcastSettings();
            },
          })),
        },
        {
          label: 'Light Follows Mouse',
          type: 'checkbox',
          enabled: settings.showEnvironment && settings.lightingPreset !== 'Off',
          checked: settings.lightFollowsMouse,
          click: item => {
            settings.lightFollowsMouse = item.checked;
            broadcastSettings();
          },
        },
        {
          label: 'Lantern Light',
          type: 'checkbox',
          enabled: settings.lightingPreset !== 'Off',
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
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  applyAlwaysOnTop(win, settings.alwaysOnTop);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.on('closed', () => clearInterval(lightTimer));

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
    }
    syncMouseLight();
    if (process.env.AVATAR_SMOKE_TEST === '1') {
      setTimeout(() => {
        app.exit(0);
      }, 500);
    }
  });

  ipcMain.handle('avatar:get-initial-state', () => ({
    settings: { ...settings },
    metrics: getWindowMetrics(),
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
      preferredDisplayId = saved.preferredDisplayId;
      selectedDisplayId = screen.getAllDisplays().find(display => display.id === preferredDisplayId)?.id;
      createTray();
    }
    createOverlayWindow();

    screen.on('display-metrics-changed', updateDisplays);
    screen.on('display-added', updateDisplays);
    screen.on('display-removed', updateDisplays);
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
