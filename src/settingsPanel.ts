import {
  CYCLE_TRANSITION_STOPS,
  formatTransitionDuration,
  sampleCycle,
} from './engine/dayNightCycle';
import type { SettingsPanelAPI, SettingsPanelAssets, SettingsPanelState } from './rig/types';

declare global {
  interface Window {
    settingsAPI: SettingsPanelAPI;
  }
}

const pauseSvg = `<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="1.5" width="3" height="9" rx="1"/><rect x="7" y="1.5" width="3" height="9" rx="1"/></svg>`;
const playSvg = `<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><path d="M3 1.8l7.5 4.2L3 10.2V1.8z"/></svg>`;

function getTagline(paused: boolean, phase: 'Off' | 'Dawn' | 'Day' | 'Dusk' | 'Night'): string {
  if (paused) return 'Resting peacefully for a moment.';
  if (phase === 'Night') return 'Lanterns glow in the grove.';
  if (phase === 'Dusk') return 'Golden dusk over the brook.';
  if (phase === 'Dawn') return 'Soft dawn breaks over the grove.';
  return 'Lovely day for a little walk.';
}

function closestStopIndex(seconds: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < CYCLE_TRANSITION_STOPS.length; i++) {
    const dist = Math.abs(CYCLE_TRANSITION_STOPS[i] - seconds);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

async function init(): Promise<void> {
  const [initialState, assets] = await Promise.all([
    window.settingsAPI.getState(),
    window.settingsAPI.getAssets(),
  ]);

  const popoverEl = document.getElementById('popover') as HTMLDivElement;
  const taglineEl = document.getElementById('tagline') as HTMLParagraphElement;
  const pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement;
  const pauseIcon = document.getElementById('pause-icon') as HTMLSpanElement;
  const pauseLabel = document.getElementById('pause-label') as HTMLSpanElement;
  const closeBtn = document.getElementById('close-btn') as HTMLButtonElement;
  const doneBtn = document.getElementById('done-btn') as HTMLButtonElement;
  const quitBtn = document.getElementById('quit-btn') as HTMLButtonElement;

  const sizeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#size-group [data-size]'));
  const lightingButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#lighting-group [data-lighting]'));
  const seasonButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#season-group [data-season]'));

  const toggleClickWalk = document.getElementById('toggle-click-walk') as HTMLInputElement;
  const rowClickWalk = document.getElementById('row-click-walk') as HTMLLabelElement;
  const toggleDebug = document.getElementById('toggle-debug') as HTMLInputElement;
  const toggleEnv = document.getElementById('toggle-env') as HTMLInputElement;
  const toggleWater = document.getElementById('toggle-water') as HTMLInputElement;
  const rowWater = document.getElementById('row-water') as HTMLLabelElement;
  const toggleMouseLight = document.getElementById('toggle-mouse-light') as HTMLInputElement;
  const rowMouseLight = document.getElementById('row-mouse-light') as HTMLLabelElement;
  const toggleLantern = document.getElementById('toggle-lantern') as HTMLInputElement;
  const rowLantern = document.getElementById('row-lantern') as HTMLLabelElement;
  const toggleCycle = document.getElementById('toggle-cycle') as HTMLInputElement;
  const cycleControlsEl = document.getElementById('cycle-controls') as HTMLDivElement;
  const toggleCycleLocal = document.getElementById('toggle-cycle-local') as HTMLInputElement;
  const cycleStatusPill = document.getElementById('cycle-status-pill') as HTMLSpanElement;
  const cycleSliderBlock = document.getElementById('cycle-slider-block') as HTMLDivElement;
  const cycleDurationSlider = document.getElementById('cycle-duration-slider') as HTMLInputElement;
  const cycleDurationReadout = document.getElementById('cycle-duration-readout') as HTMLSpanElement;
  const toggleCottage = document.getElementById('toggle-cottage') as HTMLInputElement;
  const rowCottage = document.getElementById('row-cottage') as HTMLLabelElement;
  const toggleSmoke = document.getElementById('toggle-smoke') as HTMLInputElement;
  const rowSmoke = document.getElementById('row-smoke') as HTMLLabelElement;

  const desktopExpandBtn = document.getElementById('desktop-expand-btn') as HTMLButtonElement;
  const desktopExtraEl = document.getElementById('desktop-extra') as HTMLDivElement;
  const monitorRow = document.getElementById('monitor-row') as HTMLDivElement;
  const monitorSelect = document.getElementById('monitor-select') as HTMLSelectElement;
  const toggleAot = document.getElementById('toggle-aot') as HTMLInputElement;
  const toggleFullscreen = document.getElementById('toggle-fullscreen') as HTMLInputElement;
  const toggleReserve = document.getElementById('toggle-reserve') as HTMLInputElement;
  const rowReserve = document.getElementById('row-reserve') as HTMLLabelElement;
  const toggleHoverFade = document.getElementById('toggle-hover-fade') as HTMLInputElement;
  const rowHoverFade = document.getElementById('row-hover-fade') as HTMLLabelElement;
  const reserveSliderBlock = document.getElementById('reserve-slider-block') as HTMLDivElement;
  const reserveSlider = document.getElementById('reserve-slider') as HTMLInputElement;
  const reserveReadout = document.getElementById('reserve-readout') as HTMLSpanElement;
  const reserveAutoBtn = document.getElementById('reserve-auto-btn') as HTMLButtonElement;
  const reserveNote = document.getElementById('reserve-note') as HTMLParagraphElement;

  const applyAssets = (pack: SettingsPanelAssets): void => {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--parchment-url', `url("${pack.parchmentGrain}")`);
    rootStyle.setProperty('--popover-mask-url', `url("${pack.popoverMask}")`);
    rootStyle.setProperty('--wood-pill-light-url', `url("${pack.woodPillLight}")`);
    rootStyle.setProperty('--wood-pill-moss-url', `url("${pack.woodPillMoss}")`);
    rootStyle.setProperty('--leaf-pill-light-url', `url("${pack.leafPillLight}")`);
    rootStyle.setProperty('--leaf-pill-moss-url', `url("${pack.leafPillMoss}")`);
    rootStyle.setProperty('--slider-acorn-url', `url("${pack.sliderAcorn}")`);

    (document.getElementById('popover-frame') as HTMLImageElement).src = pack.popoverFrame;
    (document.getElementById('fern-portrait') as HTMLImageElement).src = pack.fernPortrait || pack.fernHead;
    (document.getElementById('bridge-vignette') as HTMLImageElement).src = pack.bridgeVignette;
    (document.getElementById('lighting-twig') as HTMLImageElement).src = pack.woodDivider;
    (document.getElementById('thumb-spring') as HTMLImageElement).src = pack.seasonSpring;
    (document.getElementById('thumb-summer') as HTMLImageElement).src = pack.seasonSummer;
    (document.getElementById('thumb-autumn') as HTMLImageElement).src = pack.seasonAutumn;
    (document.getElementById('thumb-winter') as HTMLImageElement).src = pack.seasonWinter;
  };

  let state: SettingsPanelState = initialState;
  let draggingSlider = false;
  let draggingCycleSlider = false;
  let previewClearTimer: ReturnType<typeof setTimeout> | undefined;

  const updateRangeFill = (input: HTMLInputElement, value: number, min: number, max: number): void => {
    const span = Math.max(1, max - min);
    const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
    input.style.setProperty('--slider-pct', `${pct.toFixed(2)}%`);
  };

  const renderSliderReadout = (height: number): void => {
    reserveReadout.textContent = `${height} px`;
  };

  const syncCycleLiveUi = (): void => {
    const { settings } = state;
    if (!settings.dayNightCycle) return;
    const sample = sampleCycle(
      settings.dayNightFollowLocal,
      state.cycleAnchor,
      settings.dayNightTransitionSeconds
    );
    const theme = sample.phasePreset === 'Night'
      ? 'night'
      : sample.phasePreset === 'Dusk'
        ? 'dusk'
        : 'day';
    popoverEl.dataset.theme = theme;
    taglineEl.textContent = getTagline(settings.paused, sample.phaseLabel);

    for (const btn of lightingButtons) {
      btn.classList.toggle('is-active', btn.dataset.lighting === sample.phasePreset);
    }

    if (settings.dayNightFollowLocal) {
      const timeStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      cycleStatusPill.textContent = `${timeStr} · ${sample.phaseLabel}`;
    } else {
      cycleStatusPill.textContent = sample.phaseLabel;
    }
  };

  const renderState = (next: SettingsPanelState): void => {
    state = next;
    const { settings } = next;

    const theme = settings.lightingPreset === 'Night'
      ? 'night'
      : settings.lightingPreset === 'Dusk'
        ? 'dusk'
        : 'day';
    popoverEl.dataset.theme = theme;
    taglineEl.textContent = getTagline(settings.paused, settings.lightingPreset);

    pauseBtn.classList.toggle('wood-btn--moss', settings.paused);
    pauseIcon.innerHTML = settings.paused ? playSvg : pauseSvg;
    pauseLabel.textContent = settings.paused ? 'Resume' : 'Pause';

    for (const btn of sizeButtons) {
      btn.classList.toggle('is-active', Number(btn.dataset.size) === settings.displayHeight);
    }

    toggleClickWalk.checked = settings.clickGroundToWalk;
    toggleClickWalk.disabled = !settings.showEnvironment;
    rowClickWalk.classList.toggle('is-disabled', !settings.showEnvironment);
    toggleDebug.checked = settings.debugSkeleton;

    toggleEnv.checked = settings.showEnvironment;
    toggleWater.checked = settings.animatedWater;
    toggleWater.disabled = !settings.showEnvironment;
    rowWater.classList.toggle('is-disabled', !settings.showEnvironment);

    for (const btn of lightingButtons) {
      btn.classList.toggle('is-active', !settings.dayNightCycle && btn.dataset.lighting === settings.lightingPreset);
    }

    const lightingActive = settings.dayNightCycle || settings.lightingPreset !== 'Off';
    const mouseLightEnabled = settings.showEnvironment && lightingActive;
    toggleMouseLight.checked = settings.lightFollowsMouse;
    toggleMouseLight.disabled = !mouseLightEnabled;
    rowMouseLight.classList.toggle('is-disabled', !mouseLightEnabled);

    toggleLantern.checked = settings.lanternLight;
    toggleLantern.disabled = !lightingActive;
    rowLantern.classList.toggle('is-disabled', !lightingActive);

    toggleCycle.checked = settings.dayNightCycle;
    popoverEl.classList.toggle('is-cycling', settings.dayNightCycle);
    cycleControlsEl.hidden = !settings.dayNightCycle;
    toggleCycleLocal.checked = settings.dayNightFollowLocal;
    cycleDurationSlider.max = String(CYCLE_TRANSITION_STOPS.length - 1);
    cycleDurationSlider.disabled = settings.dayNightFollowLocal;
    cycleSliderBlock.classList.toggle('is-disabled', settings.dayNightFollowLocal);
    if (!draggingCycleSlider) {
      const stopIdx = closestStopIndex(settings.dayNightTransitionSeconds);
      cycleDurationSlider.value = String(stopIdx);
      updateRangeFill(cycleDurationSlider, stopIdx, 0, CYCLE_TRANSITION_STOPS.length - 1);
      cycleDurationReadout.textContent = formatTransitionDuration(CYCLE_TRANSITION_STOPS[stopIdx]);
    }
    syncCycleLiveUi();

    const cottageSectionEnabled = settings.showEnvironment;
    toggleCottage.checked = settings.cottageVisible;
    toggleCottage.disabled = !cottageSectionEnabled;
    rowCottage.classList.toggle('is-disabled', !cottageSectionEnabled);

    const smokeEnabled = cottageSectionEnabled && settings.cottageVisible;
    toggleSmoke.checked = settings.chimneySmoke;
    toggleSmoke.disabled = !smokeEnabled;
    rowSmoke.classList.toggle('is-disabled', !smokeEnabled);

    for (const btn of seasonButtons) {
      btn.classList.toggle('is-active', btn.dataset.season === settings.cottageSeason);
      btn.disabled = !cottageSectionEnabled;
    }

    if (next.displays.length > 1) {
      monitorRow.hidden = false;
      monitorSelect.innerHTML = '';
      next.displays.forEach((display, idx) => {
        const option = document.createElement('option');
        option.value = String(display.id);
        const name = display.label ? ` · ${display.label}` : '';
        const primary = display.isPrimary ? ' · Primary' : '';
        option.textContent = `Monitor ${idx + 1}${name} (${display.width}×${display.height})${primary}`;
        option.selected = display.id === next.activeDisplayId;
        monitorSelect.appendChild(option);
      });
    } else {
      monitorRow.hidden = true;
    }

    toggleAot.checked = settings.alwaysOnTop;
    toggleFullscreen.checked = settings.hideOnFullscreen;

    toggleReserve.checked = settings.reserveScreenSpace;
    toggleReserve.disabled = !next.reserveSupported;
    rowReserve.classList.toggle('is-disabled', !next.reserveSupported);

    const hoverFadeEnabled = next.reserveSupported && settings.reserveScreenSpace;
    toggleHoverFade.checked = settings.fadeOverflowOnHover;
    toggleHoverFade.disabled = !hoverFadeEnabled;
    rowHoverFade.classList.toggle('is-disabled', !hoverFadeEnabled);

    reserveSlider.min = String(next.minReserveHeight);
    reserveSlider.max = String(next.maxReserveHeight);
    reserveSlider.disabled = !next.reserveSupported;
    reserveSliderBlock.classList.toggle('is-disabled', !next.reserveSupported);
    reserveAutoBtn.disabled = !next.reserveSupported || settings.reserveScreenHeight === null;

    if (!draggingSlider) {
      const effectiveHeight = Math.max(
        next.minReserveHeight,
        Math.min(next.maxReserveHeight, settings.reserveScreenHeight ?? next.autoReserveHeight)
      );
      reserveSlider.value = String(effectiveHeight);
      updateRangeFill(reserveSlider, effectiveHeight, next.minReserveHeight, next.maxReserveHeight);
      renderSliderReadout(effectiveHeight);
    }

    if (!next.reserveSupported) {
      reserveNote.hidden = false;
      reserveNote.textContent = next.platform === 'darwin'
        ? 'Compile mac-window-guard on macOS to enable screen reservation.'
        : 'Screen space reservation is not supported on this platform.';
    } else if (next.platform === 'darwin') {
      reserveNote.hidden = false;
      reserveNote.textContent = 'Requires Accessibility access in macOS System Settings.';
    } else {
      reserveNote.hidden = true;
    }
  };

  applyAssets(assets);
  renderState(initialState);

  window.settingsAPI.onStateChange(renderState);
  setInterval(syncCycleLiveUi, 500);

  desktopExpandBtn.addEventListener('click', () => {
    const nextExpanded = desktopExtraEl.hidden;
    desktopExtraEl.hidden = !nextExpanded;
    desktopExpandBtn.classList.toggle('is-expanded', nextExpanded);
    desktopExpandBtn.setAttribute('aria-expanded', String(nextExpanded));
    if (nextExpanded) {
      desktopExtraEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  pauseBtn.addEventListener('click', () => {
    window.settingsAPI.updateSettings({ paused: !state.settings.paused });
  });
  closeBtn.addEventListener('click', () => window.settingsAPI.close());
  doneBtn.addEventListener('click', () => window.settingsAPI.close());
  quitBtn.addEventListener('click', () => window.settingsAPI.quitApp());

  for (const btn of sizeButtons) {
    btn.addEventListener('click', () => {
      const displayHeight = Number(btn.dataset.size);
      if (Number.isFinite(displayHeight)) {
        window.settingsAPI.updateSettings({ displayHeight });
      }
    });
  }

  for (const btn of lightingButtons) {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.lighting as SettingsPanelState['settings']['lightingPreset'] | undefined;
      if (preset) {
        window.settingsAPI.updateSettings({ lightingPreset: preset, dayNightCycle: false });
      }
    });
  }

  for (const btn of seasonButtons) {
    btn.addEventListener('click', () => {
      const season = btn.dataset.season as SettingsPanelState['settings']['cottageSeason'] | undefined;
      if (season) {
        window.settingsAPI.updateSettings({ cottageSeason: season });
      }
    });
  }

  toggleClickWalk.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ clickGroundToWalk: toggleClickWalk.checked });
  });
  toggleDebug.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ debugSkeleton: toggleDebug.checked });
  });
  toggleEnv.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ showEnvironment: toggleEnv.checked });
  });
  toggleWater.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ animatedWater: toggleWater.checked });
  });
  toggleMouseLight.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ lightFollowsMouse: toggleMouseLight.checked });
  });
  toggleLantern.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ lanternLight: toggleLantern.checked });
  });
  toggleCycle.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ dayNightCycle: toggleCycle.checked });
  });
  toggleCycleLocal.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ dayNightFollowLocal: toggleCycleLocal.checked });
  });
  cycleDurationSlider.addEventListener('input', () => {
    draggingCycleSlider = true;
    const idx = Math.max(0, Math.min(CYCLE_TRANSITION_STOPS.length - 1, Math.round(Number(cycleDurationSlider.value))));
    updateRangeFill(cycleDurationSlider, idx, 0, CYCLE_TRANSITION_STOPS.length - 1);
    cycleDurationReadout.textContent = formatTransitionDuration(CYCLE_TRANSITION_STOPS[idx]);
  });
  cycleDurationSlider.addEventListener('change', () => {
    draggingCycleSlider = false;
    const idx = Math.max(0, Math.min(CYCLE_TRANSITION_STOPS.length - 1, Math.round(Number(cycleDurationSlider.value))));
    window.settingsAPI.updateSettings({
      dayNightTransitionSeconds: CYCLE_TRANSITION_STOPS[idx],
      dayNightFollowLocal: false,
    });
  });
  toggleCottage.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ cottageVisible: toggleCottage.checked });
  });
  toggleSmoke.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ chimneySmoke: toggleSmoke.checked });
  });
  monitorSelect.addEventListener('change', () => {
    const id = Number(monitorSelect.value);
    if (Number.isSafeInteger(id)) {
      window.settingsAPI.selectDisplay(id);
    }
  });
  toggleAot.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ alwaysOnTop: toggleAot.checked });
  });
  toggleFullscreen.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ hideOnFullscreen: toggleFullscreen.checked });
  });
  toggleReserve.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ reserveScreenSpace: toggleReserve.checked });
  });
  toggleHoverFade.addEventListener('change', () => {
    window.settingsAPI.updateSettings({ fadeOverflowOnHover: toggleHoverFade.checked });
  });

  reserveAutoBtn.addEventListener('click', () => {
    clearTimeout(previewClearTimer);
    window.settingsAPI.updateSettings({
      reserveScreenSpace: true,
      reserveScreenHeight: null,
    });
    window.settingsAPI.previewReserveHeight(state.autoReserveHeight);
    previewClearTimer = setTimeout(() => {
      window.settingsAPI.previewReserveHeight(null);
    }, 650);
  });

  reserveSlider.addEventListener('input', () => {
    draggingSlider = true;
    clearTimeout(previewClearTimer);
    const val = Math.round(Number(reserveSlider.value));
    updateRangeFill(reserveSlider, val, state.minReserveHeight, state.maxReserveHeight);
    renderSliderReadout(val);
    window.settingsAPI.previewReserveHeight(val);
  });

  reserveSlider.addEventListener('change', () => {
    draggingSlider = false;
    const val = Math.round(Number(reserveSlider.value));
    window.settingsAPI.updateSettings({
      reserveScreenSpace: true,
      reserveScreenHeight: val,
    });
    clearTimeout(previewClearTimer);
    previewClearTimer = setTimeout(() => {
      window.settingsAPI.previewReserveHeight(null);
    }, 650);
  });

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      window.settingsAPI.close();
    }
  });
}

init().catch((err) => {
  console.error('Failed to initialize settings panel:', err);
});
