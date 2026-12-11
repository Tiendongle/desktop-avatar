import * as PIXI from 'pixi.js';
import { SceneLighting } from './engine/sceneLighting';
import { SceneRenderer } from './engine/sceneRenderer';
import { FlatTerrainSampler } from './engine/terrainProfile';
import { SkeletonRig } from './rig/skeletonRig';
import type { AvatarAPI, AvatarSettings, WindowMetrics } from './rig/types';
import { WalkController } from './rig/walkController';

declare global {
  interface Window {
    avatarAPI: AvatarAPI;
  }
}

function renderStripCell(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  avatarX: number,
  index: number,
  label: string
): void {
  const cellW = 260;
  const cellH = 260;
  const labelH = 32;
  const col = index % 6;
  const row = Math.floor(index / 6);
  const cellX = 5 + col * 270;
  const cellY = 10 + row * 305;

  ctx.fillStyle = '#1E222A';
  ctx.fillRect(cellX, cellY, cellW, cellH);

  // Taskbar ground baseline
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cellX, cellY + cellH - 2);
  ctx.lineTo(cellX + cellW, cellY + cellH - 2);
  ctx.stroke();

  const sx = Math.max(0, Math.min(sourceCanvas.width - cellW, Math.round(avatarX - cellW / 2)));
  const sy = Math.max(0, sourceCanvas.height - cellH);
  ctx.drawImage(sourceCanvas, sx, sy, cellW, cellH, cellX, cellY, cellW, cellH);

  // Small edge ticks for ground baseline reference
  ctx.fillStyle = '#4ADE80';
  ctx.fillRect(cellX, cellY + cellH - 3, 14, 2);
  ctx.fillRect(cellX + cellW - 14, cellY + cellH - 3, 14, 2);

  ctx.fillStyle = '#14171D';
  ctx.fillRect(cellX, cellY + cellH, cellW, labelH);

  ctx.fillStyle = '#E5E7EB';
  ctx.font = '13px Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cellX + 10, cellY + cellH + labelH / 2);
}

function captureWalkStrip(
  app: PIXI.Application,
  rig: SkeletonRig,
  controller: WalkController,
  sceneRenderer: SceneRenderer,
  flatTerrain: FlatTerrainSampler,
  debugGraphics: PIXI.Graphics
): void {
  const dt = 1 / 60;
  sceneRenderer.setEnvironmentVisible(false);
  sceneRenderer.setDebugVisible(false);
  controller.setTerrain(flatTerrain);
  controller.setDisplayHeight(180);
  controller.setPaused(false);
  controller.x = Math.max(260, Math.min(app.canvas.width - 260, 340));
  controller.facing = 1;
  controller.clearFootAnchors();
  controller.setWalkDestination(app.canvas.width - 80);
  debugGraphics.visible = false;

  // Warm up walk cycle & secondary spring physics
  for (let i = 0; i < 90; i++) {
    controller.update(dt);
  }

  // Advance until phase wraps near 0 rad
  const twoPi = Math.PI * 2;
  let prevMod = ((controller.getPhase() % twoPi) + twoPi) % twoPi;
  for (let i = 0; i < 300; i++) {
    controller.update(dt);
    const curMod = ((controller.getPhase() % twoPi) + twoPi) % twoPi;
    if (curMod < prevMod || curMod < 0.08) {
      break;
    }
    prevMod = curMod;
  }

  const sheet = document.createElement('canvas');
  sheet.width = 1620;
  sheet.height = 620;
  const ctx = sheet.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for capture strip');
  }

  ctx.fillStyle = '#11141A';
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  const startPhase = controller.getPhase();
  const targetDegs = [0, 45, 90, 135, 180, 225, 270, 315];

  for (let i = 0; i < targetDegs.length; i++) {
    const targetPhase = startPhase + (targetDegs[i] * Math.PI) / 180;
    for (let step = 0; step < 300 && controller.getPhase() < targetPhase; step++) {
      controller.update(dt);
      if (controller.x > app.canvas.width - 260) {
        controller.x = 340;
        controller.clearFootAnchors();
        controller.setWalkDestination(app.canvas.width - 80);
      }
    }
    app.renderer.render(app.stage);
    const idxStr = String(i + 1).padStart(2, '0');
    renderStripCell(ctx, app.canvas, controller.x, i, `${idxStr}: Walk ${targetDegs[i]}°`);
  }

  // Frame 09: Walk IK Debug overlay on current contact pose
  debugGraphics.visible = true;
  rig.drawDebug(debugGraphics, controller.debugTargets);
  app.renderer.render(app.stage);
  renderStripCell(ctx, app.canvas, controller.x, 8, '09: Walk IK Debug');

  // Frame 10: Idle pose after settling
  debugGraphics.visible = false;
  controller.setPaused(true);
  for (let i = 0; i < 75; i++) {
    controller.update(dt);
  }
  app.renderer.render(app.stage);
  renderStripCell(ctx, app.canvas, controller.x, 9, '10: Idle');

  // Frame 11: Curiosity Inspect pose
  controller.setInspectMode();
  for (let i = 0; i < 100; i++) {
    controller.update(dt);
  }
  app.renderer.render(app.stage);
  renderStripCell(ctx, app.canvas, controller.x, 10, '11: Inspect');

  // Frame 12: Inspect IK Debug overlay
  debugGraphics.visible = true;
  rig.drawDebug(debugGraphics, controller.debugTargets);
  app.renderer.render(app.stage);
  renderStripCell(ctx, app.canvas, controller.x, 11, '12: Inspect Debug');

  window.avatarAPI.saveCaptureStrip(sheet.toDataURL('image/png'));
}

function drawSceneCloseupCell(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  focusScreenX: number,
  stripHeightPx: number,
  index: number,
  label: string
): void {
  const cellW = 310;
  const cellH = 330;
  const labelH = 32;
  const cellX = 11 + index * 322;
  const cellY = 286;

  ctx.fillStyle = '#1E222A';
  ctx.fillRect(cellX, cellY, cellW, cellH);

  // Taskbar baseline
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cellX, cellY + cellH - 2);
  ctx.lineTo(cellX + cellW, cellY + cellH - 2);
  ctx.stroke();

  const cropH = Math.min(sourceCanvas.height, Math.max(150, Math.round(stripHeightPx + 42)));
  const cropW = Math.min(sourceCanvas.width, Math.round((cropH * cellW) / cellH));
  const sx = clampInt(Math.round(focusScreenX - cropW * 0.5), 0, sourceCanvas.width - cropW);
  const sy = Math.max(0, sourceCanvas.height - cropH);

  ctx.drawImage(sourceCanvas, sx, sy, cropW, cropH, cellX, cellY, cellW, cellH);

  ctx.fillStyle = '#14171D';
  ctx.fillRect(cellX, cellY + cellH, cellW, labelH);

  ctx.fillStyle = '#E5E7EB';
  ctx.font = '13px Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cellX + 10, cellY + cellH + labelH / 2);
}

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function captureSceneShowcase(
  app: PIXI.Application,
  rig: SkeletonRig,
  controller: WalkController,
  sceneRenderer: SceneRenderer,
  debugGraphics: PIXI.Graphics
): void {
  const dt = 1 / 60;
  const vp = sceneRenderer.getViewport();
  const canonicalToScreenX = (cx: number): number => vp.offsetX + cx * vp.scale;
  const stripPx = sceneRenderer.manifest.canonicalSize.height * vp.scale;

  sceneRenderer.setEnvironmentVisible(true);
  sceneRenderer.setWaterAnimated(true);
  sceneRenderer.setDebugVisible(false);
  debugGraphics.visible = false;

  controller.setTerrain(sceneRenderer.terrain);
  controller.setDisplayHeight(96);
  controller.setPaused(false);
  controller.x = canonicalToScreenX(360);
  controller.facing = 1;
  controller.clearFootAnchors();
  controller.setWalkDestination(canonicalToScreenX(860));

  const sheet = document.createElement('canvas');
  sheet.width = 1620;
  sheet.height = 660;
  const ctx = sheet.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for scene showcase capture');
  }

  ctx.fillStyle = '#11141A';
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  const stepBoth = (): void => {
    sceneRenderer.update(dt, false);
    controller.update(dt);
  };
  const renderFrame = (): void => {
    sceneRenderer.renderEffects(app.renderer);
    app.renderer.render(app.stage);
  };

  // Warm up on left bank
  for (let i = 0; i < 45; i++) {
    stepBoth();
  }

  const walkUntilScreenX = (targetScreenX: number, maxSteps = 900): void => {
    for (let s = 0; s < maxSteps && controller.x < targetScreenX; s++) {
      stepBoth();
    }
  };

  // Panel 1: Left bank approach
  walkUntilScreenX(canonicalToScreenX(455));
  renderFrame();
  drawSceneCloseupCell(ctx, app.canvas, controller.x, stripPx, 0, '01: Left Bank (96px)');

  // Panel 2: Climbing left arch (slope-adaptive boot + foot-lock)
  walkUntilScreenX(canonicalToScreenX(525));
  renderFrame();
  drawSceneCloseupCell(ctx, app.canvas, controller.x, stripPx, 1, '02: Climb Left Arch');

  // Panel 3: Bridge crest behind front railing + Top full-width banner
  walkUntilScreenX(canonicalToScreenX(600));
  renderFrame();
  drawSceneCloseupCell(ctx, app.canvas, controller.x, stripPx, 2, '03: Crest + Railing Occlusion');

  // Top full-width panorama banner
  const bannerX = 10;
  const bannerY = 10;
  const bannerW = 1600;
  const bannerH = 230;
  ctx.fillStyle = '#1E222A';
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);

  const srcStripH = app.canvas.height;
  const drawScale = Math.min(bannerW / app.canvas.width, bannerH / srcStripH);
  const drawW = app.canvas.width * drawScale;
  const drawH = srcStripH * drawScale;
  const dstX = bannerX + (bannerW - drawW) * 0.5;
  const dstY = bannerY + bannerH - drawH;
  ctx.drawImage(
    app.canvas,
    0,
    app.canvas.height - srcStripH,
    app.canvas.width,
    srcStripH,
    dstX,
    dstY,
    drawW,
    drawH
  );
  ctx.fillStyle = '#14171D';
  ctx.fillRect(bannerX, bannerY + bannerH, bannerW, 32);
  ctx.fillStyle = '#E5E7EB';
  ctx.font = '13px Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `00: Full Desktop Strip (${app.canvas.width}x${app.canvas.height}, 96px Avatar, GPU River Shader)`,
    bannerX + 12,
    bannerY + bannerH + 16
  );

  // Panel 4: Descending right arch
  walkUntilScreenX(canonicalToScreenX(708));
  renderFrame();
  drawSceneCloseupCell(ctx, app.canvas, controller.x, stripPx, 3, '04: Descend Right Arch');

  // Panel 5: Walk back onto crest with IK & Terrain Debug overlay enabled
  controller.setWalkDestination(canonicalToScreenX(560));
  for (let s = 0; s < 900 && controller.x > canonicalToScreenX(602); s++) {
    stepBoth();
  }
  debugGraphics.visible = true;
  sceneRenderer.setDebugVisible(true);
  rig.drawDebug(debugGraphics, controller.debugTargets);
  renderFrame();
  drawSceneCloseupCell(ctx, app.canvas, controller.x, stripPx, 4, '05: IK & Terrain Spline');

  window.avatarAPI.saveCaptureStrip(sheet.toDataURL('image/png'));
}

async function bootstrap(): Promise<void> {
  const [{ manifest, partBuffers, normalBuffers }, sceneBundle, initialState] = await Promise.all([
    window.avatarAPI.loadRigData(),
    window.avatarAPI.loadSceneData('river-crossing'),
    window.avatarAPI.getInitialState(),
  ]);

  const isCapture = initialState.captureMode !== 'none';
  const app = new PIXI.Application();
  await app.init({
    preference: 'webgl',
    backgroundAlpha: 0,
    antialias: true,
    resolution: isCapture ? 1 : initialState.metrics.scaleFactor,
    autoDensity: !isCapture,
    preserveDrawingBuffer: isCapture,
    resizeTo: window,
  });

  document.body.appendChild(app.canvas);

  const lighting = new SceneLighting(sceneBundle.manifest);
  const [rig, sceneRenderer] = await Promise.all([
    SkeletonRig.load(manifest, partBuffers, normalBuffers, lighting),
    SceneRenderer.load(sceneBundle, lighting),
  ]);
  console.log(
    `Loaded ${Object.keys(manifest.parts).length} rig textures & scene '${sceneBundle.manifest.id}'`
  );

  const flatTerrain = new FlatTerrainSampler();
  const controller = new WalkController(
    rig,
    initialState.settings.showEnvironment ? sceneRenderer.terrain : flatTerrain
  );

  const debugGraphics = new PIXI.Graphics();
  debugGraphics.visible = initialState.settings.debugSkeleton;
  rig.bodyContainer.addChild(debugGraphics);

  // Sandwich avatar inside sceneRenderer's 2.5D actor slot (behind front railing & foreground reeds)
  sceneRenderer.actorContainer.addChild(rig.container);
  app.stage.addChild(sceneRenderer.root);

  let currentSettings: AvatarSettings = { ...initialState.settings };
  let currentMetrics: WindowMetrics = { ...initialState.metrics };
  const lantern = sceneRenderer.lantern;
  let lanternPickupRequested = false;

  const lanternReach = (): number => Math.max(16, currentSettings.displayHeight * 0.28);

  const walkToLantern = (): void => {
    if (!lantern || lantern.carried || currentSettings.paused) return;
    const direction = lantern.screenX >= controller.x ? 1 : -1;
    controller.setWalkDestination(lantern.screenX - direction * lanternReach() * 0.65);
  };

  const setLanternDown = (): void => {
    sceneRenderer.putLanternDown(controller.x + controller.facing * lanternReach());
    controller.setCarryingLantern(false);
  };

  const updateLantern = (): void => {
    if (!lantern || !currentSettings.showEnvironment) return;
    const grounded = controller.state === 'walking' || controller.state === 'idle' || controller.state === 'inspecting';
    if (lanternPickupRequested && grounded && Math.abs(controller.x - lantern.screenX) <= lanternReach()) {
      lanternPickupRequested = false;
      lantern.pickUp(sceneRenderer.actorContainer);
      controller.setCarryingLantern(true);
    }
    if (lantern.carried) {
      const grip = rig.getFrontHandGrip();
      lantern.holdAtHand(grip.x, grip.y, currentSettings.displayHeight);
    }
  };

  const syncTerrainLayout = (): void => {
    sceneRenderer.resize(
      currentMetrics.width, currentMetrics.height, currentSettings.displayHeight, app.renderer.resolution
    );
    flatTerrain.setMetrics(
      currentMetrics.width,
      currentMetrics.height,
      currentSettings.displayHeight
    );
    controller.setMetrics(currentMetrics.width, currentMetrics.height);
  };

  const applySettings = (next: AvatarSettings): void => {
    const prevEnv = currentSettings.showEnvironment;
    const wasPaused = currentSettings.paused;
    currentSettings = { ...next };
    controller.setPaused(next.paused);
    controller.setDisplayHeight(next.displayHeight);
    if (!next.showEnvironment) {
      lanternPickupRequested = false;
      if (lantern?.carried) setLanternDown();
    }
    sceneRenderer.setEnvironmentVisible(next.showEnvironment);
    sceneRenderer.setWaterAnimated(next.animatedWater);
    sceneRenderer.setLighting(next.lightingPreset, next.lanternLight);
    sceneRenderer.setCottage(next.cottageSeason, next.cottageVisible, next.chimneySmoke);
    if (!next.lightFollowsMouse) sceneRenderer.setLightDirection();
    if (prevEnv !== next.showEnvironment) {
      controller.setTerrain(next.showEnvironment ? sceneRenderer.terrain : flatTerrain);
    }
    debugGraphics.visible = next.debugSkeleton;
    sceneRenderer.setDebugVisible(next.debugSkeleton);
    syncTerrainLayout();
    if (wasPaused && !next.paused && lanternPickupRequested) walkToLantern();
  };

  const applyMetrics = (metrics: WindowMetrics): void => {
    if (app.renderer.resolution !== metrics.scaleFactor) {
      app.renderer.resize(metrics.width, metrics.height, metrics.scaleFactor);
    }
    currentMetrics = { ...metrics };
    syncTerrainLayout();
    if (lanternPickupRequested) walkToLantern();
  };

  syncTerrainLayout();
  applySettings(initialState.settings);

  if (initialState.captureMode === 'walk') {
    captureWalkStrip(app, rig, controller, sceneRenderer, flatTerrain, debugGraphics);
    return;
  }
  if (initialState.captureMode === 'scene') {
    captureSceneShowcase(app, rig, controller, sceneRenderer, debugGraphics);
    return;
  }

  window.avatarAPI.onSettingsChange(applySettings);
  window.avatarAPI.onWindowMetrics(applyMetrics);
  window.avatarAPI.onLightDirection(x => {
    if (currentSettings.lightFollowsMouse) sceneRenderer.setLightDirection(x);
  });

  // Cached click-through flag so we only send IPC when the state flips
  let isIgnoringMouse = true;
  window.avatarAPI.setIgnoreMouseEvents(true);

  const setMouseIgnored = (ignore: boolean): void => {
    if (isIgnoringMouse === ignore) return;
    isIgnoringMouse = ignore;
    window.avatarAPI.setIgnoreMouseEvents(ignore);
  };

  const testInteractiveHit = (clientX: number, clientY: number): 'lantern' | 'avatar' | 'ground' | null => {
    if (currentSettings.showEnvironment && lantern?.hitTest(clientX, clientY)) {
      return 'lantern';
    }
    if (rig.hitTest(clientX, clientY)) {
      return 'avatar';
    }
    if (
      currentSettings.showEnvironment &&
      currentSettings.clickGroundToWalk &&
      sceneRenderer.hitTestWalkable(clientX, clientY)
    ) {
      return 'ground';
    }
    return null;
  };

  let pointerDown = false;
  let dragged = false;
  let downX = 0;
  let downY = 0;
  let lastDragTime = performance.now();

  window.addEventListener('pointermove', (e: PointerEvent) => {
    if (pointerDown) {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (!dragged && dist > 6) {
        dragged = true;
        controller.startDrag(downX, downY);
        lastDragTime = performance.now();
      }
      if (dragged) {
        const now = performance.now();
        const dt = (now - lastDragTime) / 1000;
        lastDragTime = now;
        controller.moveDrag(e.clientX, e.clientY, dt);
      }
      return;
    }

    const hitKind = testInteractiveHit(e.clientX, e.clientY);
    document.body.style.cursor = hitKind === 'avatar' ? 'grab' : hitKind ? 'pointer' : 'default';
    setMouseIgnored(hitKind === null);
  });

  window.addEventListener('pointerdown', (e: PointerEvent) => {
    const hitKind = testInteractiveHit(e.clientX, e.clientY);
    if (!hitKind) return;

    if (e.button === 2) {
      window.avatarAPI.showContextMenu();
      return;
    }

    if (e.button === 0) {
      if (hitKind === 'lantern' && lantern) {
        if (lantern.carried) {
          setLanternDown();
        } else {
          lanternPickupRequested = true;
          if (Math.abs(controller.x - lantern.screenX) > lanternReach()) walkToLantern();
        }
        return;
      }
      lanternPickupRequested = false;
      if (hitKind === 'ground') {
        controller.setWalkDestination(e.clientX);
        return;
      }
      pointerDown = true;
      dragged = false;
      downX = e.clientX;
      downY = e.clientY;
      setMouseIgnored(false);
    }
  });

  const finishPointer = (e?: PointerEvent): void => {
    if (!pointerDown) return;
    pointerDown = false;

    if (dragged) {
      dragged = false;
      controller.endDrag();
    } else {
      controller.triggerHop();
    }

    if (e) {
      const hitKind = testInteractiveHit(e.clientX, e.clientY);
      document.body.style.cursor = hitKind === 'avatar' ? 'grab' : hitKind ? 'pointer' : 'default';
      setMouseIgnored(hitKind === null);
    } else {
      document.body.style.cursor = 'default';
      setMouseIgnored(true);
    }
  };

  window.addEventListener('pointerup', finishPointer);
  window.addEventListener('pointercancel', () => finishPointer());
  window.addEventListener('blur', () => finishPointer());
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  let notifiedReady = false;
  app.ticker.add((ticker) => {
    let remainingDt = Math.min(0.15, ticker.deltaMS / 1000);
    while (remainingDt > 1e-6) {
      const step = Math.min(0.025, remainingDt);
      sceneRenderer.update(step, currentSettings.paused);
      controller.update(step);
      remainingDt -= step;
    }
    if (debugGraphics.visible) {
      rig.drawDebug(debugGraphics, controller.debugTargets);
    }
    updateLantern();
    sceneRenderer.renderEffects(app.renderer);
    if (!notifiedReady) {
      notifiedReady = true;
      window.avatarAPI.notifyReady();
    }
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start desktop avatar:', err);
});
