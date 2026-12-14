"use strict";
(() => {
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
  function gentleEase01(t) {
    const c = Math.max(0, Math.min(1, t));
    return 0.5 * c + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * c));
  }
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function blendKeyframes(a, b, rawT, sunX, phasePreset, phaseLabel) {
    const t = gentleEase01(rawT);
    return {
      tint: [
        lerp(a.tint[0], b.tint[0], t),
        lerp(a.tint[1], b.tint[1], t),
        lerp(a.tint[2], b.tint[2], t)
      ],
      relief: lerp(a.relief, b.relief, t),
      power: lerp(a.power, b.power, t),
      smokeTone: [
        lerp(a.smokeTone[0], b.smokeTone[0], t),
        lerp(a.smokeTone[1], b.smokeTone[1], t),
        lerp(a.smokeTone[2], b.smokeTone[2], t)
      ],
      windowPower: lerp(a.windowPower, b.windowPower, t),
      windowGain: lerp(a.windowGain, b.windowGain, t),
      windowDayWeight: lerp(a.windowWeights[0], b.windowWeights[0], t),
      windowDuskWeight: lerp(a.windowWeights[1], b.windowWeights[1], t),
      windowNightWeight: lerp(a.windowWeights[2], b.windowWeights[2], t),
      fireplaceWeight: lerp(a.fireplaceWeight, b.fireplaceWeight, t),
      phasePreset,
      phaseLabel,
      sunX
    };
  }
  function formatTransitionDuration(seconds) {
    const clamped = Math.max(
      MIN_CYCLE_TRANSITION_SECONDS,
      Math.min(MAX_CYCLE_TRANSITION_SECONDS, Math.round(seconds))
    );
    if (clamped < 60) return `${clamped} sec`;
    if (clamped < 3600) {
      const mins = Math.round(clamped / 60);
      return `${mins} min`;
    }
    const hours = Math.round(clamped / 3600 * 10) / 10;
    return `${hours} hr`;
  }
  function computeTimedStage(anchor, transitionSeconds, nowMs = Date.now()) {
    const stepMs = Math.max(MIN_CYCLE_TRANSITION_SECONDS, transitionSeconds) * 1e3;
    const elapsed = Math.max(0, nowMs - anchor.originMs);
    return ((anchor.originStage + elapsed / stepMs) % 4 + 4) % 4;
  }
  function phaseForStage(stage) {
    if (stage < 0.5 || stage >= 3.5) {
      return { phasePreset: "Day", phaseLabel: "Day" };
    }
    if (stage < 1.5) {
      return { phasePreset: "Dusk", phaseLabel: "Dusk" };
    }
    if (stage < 2.5) {
      return { phasePreset: "Night", phaseLabel: "Night" };
    }
    return { phasePreset: "Dusk", phaseLabel: "Dawn" };
  }
  function sampleStage(stage) {
    const s = (stage % 4 + 4) % 4;
    const scaled = s * 2;
    const idx = Math.min(7, Math.floor(scaled));
    const frac = scaled - idx;
    const sunX = 0.74 * Math.sin(s * Math.PI / 2 - 0.24);
    const { phasePreset, phaseLabel } = phaseForStage(s);
    return blendKeyframes(
      STAGE_SEQUENCE[idx],
      STAGE_SEQUENCE[idx + 1],
      frac,
      sunX,
      phasePreset,
      phaseLabel
    );
  }
  function sampleLocalCycle(date = /* @__PURE__ */ new Date()) {
    const h = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 + date.getMilliseconds() / 36e5;
    let stage = 2;
    if (h < 4.5) {
      stage = 2;
    } else if (h < 6.25) {
      stage = 2 + (h - 4.5) / 1.75;
    } else if (h < 8.5) {
      stage = 3 + (h - 6.25) / 2.25;
    } else if (h < 16) {
      stage = 0;
    } else if (h < 18.25) {
      stage = (h - 16) / 2.25;
    } else if (h < 20.5) {
      stage = 1 + (h - 18.25) / 2.25;
    }
    return sampleStage(stage);
  }
  function sampleCycle(followLocal, anchor, transitionSeconds, nowMs = Date.now()) {
    if (followLocal) {
      return sampleLocalCycle(new Date(nowMs));
    }
    return sampleStage(computeTimedStage(anchor, transitionSeconds, nowMs));
  }

  // src/settingsPanel.ts
  var pauseSvg = `<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="1.5" width="3" height="9" rx="1"/><rect x="7" y="1.5" width="3" height="9" rx="1"/></svg>`;
  var playSvg = `<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><path d="M3 1.8l7.5 4.2L3 10.2V1.8z"/></svg>`;
  function getTagline(paused, phase) {
    if (paused) return "Resting peacefully for a moment.";
    if (phase === "Night") return "Lanterns glow in the grove.";
    if (phase === "Dusk") return "Golden dusk over the brook.";
    if (phase === "Dawn") return "Soft dawn breaks over the grove.";
    return "Lovely day for a little walk.";
  }
  function closestStopIndex(seconds) {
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
  async function init() {
    const [initialState, assets] = await Promise.all([
      window.settingsAPI.getState(),
      window.settingsAPI.getAssets()
    ]);
    const popoverEl = document.getElementById("popover");
    const taglineEl = document.getElementById("tagline");
    const pauseBtn = document.getElementById("pause-btn");
    const pauseIcon = document.getElementById("pause-icon");
    const pauseLabel = document.getElementById("pause-label");
    const closeBtn = document.getElementById("close-btn");
    const doneBtn = document.getElementById("done-btn");
    const quitBtn = document.getElementById("quit-btn");
    const sizeButtons = Array.from(document.querySelectorAll("#size-group [data-size]"));
    const lightingButtons = Array.from(document.querySelectorAll("#lighting-group [data-lighting]"));
    const seasonButtons = Array.from(document.querySelectorAll("#season-group [data-season]"));
    const toggleClickWalk = document.getElementById("toggle-click-walk");
    const rowClickWalk = document.getElementById("row-click-walk");
    const toggleDebug = document.getElementById("toggle-debug");
    const toggleEnv = document.getElementById("toggle-env");
    const toggleWater = document.getElementById("toggle-water");
    const rowWater = document.getElementById("row-water");
    const toggleMouseLight = document.getElementById("toggle-mouse-light");
    const rowMouseLight = document.getElementById("row-mouse-light");
    const toggleLantern = document.getElementById("toggle-lantern");
    const rowLantern = document.getElementById("row-lantern");
    const toggleCycle = document.getElementById("toggle-cycle");
    const cycleControlsEl = document.getElementById("cycle-controls");
    const toggleCycleLocal = document.getElementById("toggle-cycle-local");
    const cycleStatusPill = document.getElementById("cycle-status-pill");
    const cycleSliderBlock = document.getElementById("cycle-slider-block");
    const cycleDurationSlider = document.getElementById("cycle-duration-slider");
    const cycleDurationReadout = document.getElementById("cycle-duration-readout");
    const toggleCottage = document.getElementById("toggle-cottage");
    const rowCottage = document.getElementById("row-cottage");
    const toggleSmoke = document.getElementById("toggle-smoke");
    const rowSmoke = document.getElementById("row-smoke");
    const desktopExpandBtn = document.getElementById("desktop-expand-btn");
    const desktopExtraEl = document.getElementById("desktop-extra");
    const monitorRow = document.getElementById("monitor-row");
    const monitorSelect = document.getElementById("monitor-select");
    const toggleAot = document.getElementById("toggle-aot");
    const toggleFullscreen = document.getElementById("toggle-fullscreen");
    const toggleReserve = document.getElementById("toggle-reserve");
    const rowReserve = document.getElementById("row-reserve");
    const toggleHoverFade = document.getElementById("toggle-hover-fade");
    const rowHoverFade = document.getElementById("row-hover-fade");
    const reserveSliderBlock = document.getElementById("reserve-slider-block");
    const reserveSlider = document.getElementById("reserve-slider");
    const reserveReadout = document.getElementById("reserve-readout");
    const reserveAutoBtn = document.getElementById("reserve-auto-btn");
    const reserveNote = document.getElementById("reserve-note");
    const applyAssets = (pack) => {
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty("--parchment-url", `url("${pack.parchmentGrain}")`);
      rootStyle.setProperty("--popover-mask-url", `url("${pack.popoverMask}")`);
      rootStyle.setProperty("--wood-pill-light-url", `url("${pack.woodPillLight}")`);
      rootStyle.setProperty("--wood-pill-moss-url", `url("${pack.woodPillMoss}")`);
      rootStyle.setProperty("--leaf-pill-light-url", `url("${pack.leafPillLight}")`);
      rootStyle.setProperty("--leaf-pill-moss-url", `url("${pack.leafPillMoss}")`);
      rootStyle.setProperty("--slider-acorn-url", `url("${pack.sliderAcorn}")`);
      document.getElementById("popover-frame").src = pack.popoverFrame;
      document.getElementById("fern-portrait").src = pack.fernPortrait || pack.fernHead;
      document.getElementById("bridge-vignette").src = pack.bridgeVignette;
      document.getElementById("lighting-twig").src = pack.woodDivider;
      document.getElementById("thumb-spring").src = pack.seasonSpring;
      document.getElementById("thumb-summer").src = pack.seasonSummer;
      document.getElementById("thumb-autumn").src = pack.seasonAutumn;
      document.getElementById("thumb-winter").src = pack.seasonWinter;
    };
    let state = initialState;
    let draggingSlider = false;
    let draggingCycleSlider = false;
    let previewClearTimer;
    const updateRangeFill = (input, value, min, max) => {
      const span = Math.max(1, max - min);
      const pct = Math.max(0, Math.min(100, (value - min) / span * 100));
      input.style.setProperty("--slider-pct", `${pct.toFixed(2)}%`);
    };
    const renderSliderReadout = (height) => {
      reserveReadout.textContent = `${height} px`;
    };
    const syncCycleLiveUi = () => {
      const { settings } = state;
      if (!settings.dayNightCycle) return;
      const sample = sampleCycle(
        settings.dayNightFollowLocal,
        state.cycleAnchor,
        settings.dayNightTransitionSeconds
      );
      const theme = sample.phasePreset === "Night" ? "night" : sample.phasePreset === "Dusk" ? "dusk" : "day";
      popoverEl.dataset.theme = theme;
      taglineEl.textContent = getTagline(settings.paused, sample.phaseLabel);
      for (const btn of lightingButtons) {
        btn.classList.toggle("is-active", btn.dataset.lighting === sample.phasePreset);
      }
      if (settings.dayNightFollowLocal) {
        const timeStr = (/* @__PURE__ */ new Date()).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        cycleStatusPill.textContent = `${timeStr} \xB7 ${sample.phaseLabel}`;
      } else {
        cycleStatusPill.textContent = sample.phaseLabel;
      }
    };
    const renderState = (next) => {
      state = next;
      const { settings } = next;
      const theme = settings.lightingPreset === "Night" ? "night" : settings.lightingPreset === "Dusk" ? "dusk" : "day";
      popoverEl.dataset.theme = theme;
      taglineEl.textContent = getTagline(settings.paused, settings.lightingPreset);
      pauseBtn.classList.toggle("wood-btn--moss", settings.paused);
      pauseIcon.innerHTML = settings.paused ? playSvg : pauseSvg;
      pauseLabel.textContent = settings.paused ? "Resume" : "Pause";
      for (const btn of sizeButtons) {
        btn.classList.toggle("is-active", Number(btn.dataset.size) === settings.displayHeight);
      }
      toggleClickWalk.checked = settings.clickGroundToWalk;
      toggleClickWalk.disabled = !settings.showEnvironment;
      rowClickWalk.classList.toggle("is-disabled", !settings.showEnvironment);
      toggleDebug.checked = settings.debugSkeleton;
      toggleEnv.checked = settings.showEnvironment;
      toggleWater.checked = settings.animatedWater;
      toggleWater.disabled = !settings.showEnvironment;
      rowWater.classList.toggle("is-disabled", !settings.showEnvironment);
      for (const btn of lightingButtons) {
        btn.classList.toggle("is-active", !settings.dayNightCycle && btn.dataset.lighting === settings.lightingPreset);
      }
      const lightingActive = settings.dayNightCycle || settings.lightingPreset !== "Off";
      const mouseLightEnabled = settings.showEnvironment && lightingActive;
      toggleMouseLight.checked = settings.lightFollowsMouse;
      toggleMouseLight.disabled = !mouseLightEnabled;
      rowMouseLight.classList.toggle("is-disabled", !mouseLightEnabled);
      toggleLantern.checked = settings.lanternLight;
      toggleLantern.disabled = !lightingActive;
      rowLantern.classList.toggle("is-disabled", !lightingActive);
      toggleCycle.checked = settings.dayNightCycle;
      popoverEl.classList.toggle("is-cycling", settings.dayNightCycle);
      cycleControlsEl.hidden = !settings.dayNightCycle;
      toggleCycleLocal.checked = settings.dayNightFollowLocal;
      cycleDurationSlider.max = String(CYCLE_TRANSITION_STOPS.length - 1);
      cycleDurationSlider.disabled = settings.dayNightFollowLocal;
      cycleSliderBlock.classList.toggle("is-disabled", settings.dayNightFollowLocal);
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
      rowCottage.classList.toggle("is-disabled", !cottageSectionEnabled);
      const smokeEnabled = cottageSectionEnabled && settings.cottageVisible;
      toggleSmoke.checked = settings.chimneySmoke;
      toggleSmoke.disabled = !smokeEnabled;
      rowSmoke.classList.toggle("is-disabled", !smokeEnabled);
      for (const btn of seasonButtons) {
        btn.classList.toggle("is-active", btn.dataset.season === settings.cottageSeason);
        btn.disabled = !cottageSectionEnabled;
      }
      if (next.displays.length > 1) {
        monitorRow.hidden = false;
        monitorSelect.innerHTML = "";
        next.displays.forEach((display, idx) => {
          const option = document.createElement("option");
          option.value = String(display.id);
          const name = display.label ? ` \xB7 ${display.label}` : "";
          const primary = display.isPrimary ? " \xB7 Primary" : "";
          option.textContent = `Monitor ${idx + 1}${name} (${display.width}\xD7${display.height})${primary}`;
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
      rowReserve.classList.toggle("is-disabled", !next.reserveSupported);
      const hoverFadeEnabled = next.reserveSupported && settings.reserveScreenSpace;
      toggleHoverFade.checked = settings.fadeOverflowOnHover;
      toggleHoverFade.disabled = !hoverFadeEnabled;
      rowHoverFade.classList.toggle("is-disabled", !hoverFadeEnabled);
      reserveSlider.min = String(next.minReserveHeight);
      reserveSlider.max = String(next.maxReserveHeight);
      reserveSlider.disabled = !next.reserveSupported;
      reserveSliderBlock.classList.toggle("is-disabled", !next.reserveSupported);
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
        reserveNote.textContent = next.platform === "darwin" ? "Compile mac-window-guard on macOS to enable screen reservation." : "Screen space reservation is not supported on this platform.";
      } else if (next.platform === "darwin") {
        reserveNote.hidden = false;
        reserveNote.textContent = "Requires Accessibility access in macOS System Settings.";
      } else {
        reserveNote.hidden = true;
      }
    };
    applyAssets(assets);
    renderState(initialState);
    window.settingsAPI.onStateChange(renderState);
    setInterval(syncCycleLiveUi, 500);
    desktopExpandBtn.addEventListener("click", () => {
      const nextExpanded = desktopExtraEl.hidden;
      desktopExtraEl.hidden = !nextExpanded;
      desktopExpandBtn.classList.toggle("is-expanded", nextExpanded);
      desktopExpandBtn.setAttribute("aria-expanded", String(nextExpanded));
      if (nextExpanded) {
        desktopExtraEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    pauseBtn.addEventListener("click", () => {
      window.settingsAPI.updateSettings({ paused: !state.settings.paused });
    });
    closeBtn.addEventListener("click", () => window.settingsAPI.close());
    doneBtn.addEventListener("click", () => window.settingsAPI.close());
    quitBtn.addEventListener("click", () => window.settingsAPI.quitApp());
    for (const btn of sizeButtons) {
      btn.addEventListener("click", () => {
        const displayHeight = Number(btn.dataset.size);
        if (Number.isFinite(displayHeight)) {
          window.settingsAPI.updateSettings({ displayHeight });
        }
      });
    }
    for (const btn of lightingButtons) {
      btn.addEventListener("click", () => {
        const preset = btn.dataset.lighting;
        if (preset) {
          window.settingsAPI.updateSettings({ lightingPreset: preset, dayNightCycle: false });
        }
      });
    }
    for (const btn of seasonButtons) {
      btn.addEventListener("click", () => {
        const season = btn.dataset.season;
        if (season) {
          window.settingsAPI.updateSettings({ cottageSeason: season });
        }
      });
    }
    toggleClickWalk.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ clickGroundToWalk: toggleClickWalk.checked });
    });
    toggleDebug.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ debugSkeleton: toggleDebug.checked });
    });
    toggleEnv.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ showEnvironment: toggleEnv.checked });
    });
    toggleWater.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ animatedWater: toggleWater.checked });
    });
    toggleMouseLight.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ lightFollowsMouse: toggleMouseLight.checked });
    });
    toggleLantern.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ lanternLight: toggleLantern.checked });
    });
    toggleCycle.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ dayNightCycle: toggleCycle.checked });
    });
    toggleCycleLocal.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ dayNightFollowLocal: toggleCycleLocal.checked });
    });
    cycleDurationSlider.addEventListener("input", () => {
      draggingCycleSlider = true;
      const idx = Math.max(0, Math.min(CYCLE_TRANSITION_STOPS.length - 1, Math.round(Number(cycleDurationSlider.value))));
      updateRangeFill(cycleDurationSlider, idx, 0, CYCLE_TRANSITION_STOPS.length - 1);
      cycleDurationReadout.textContent = formatTransitionDuration(CYCLE_TRANSITION_STOPS[idx]);
    });
    cycleDurationSlider.addEventListener("change", () => {
      draggingCycleSlider = false;
      const idx = Math.max(0, Math.min(CYCLE_TRANSITION_STOPS.length - 1, Math.round(Number(cycleDurationSlider.value))));
      window.settingsAPI.updateSettings({
        dayNightTransitionSeconds: CYCLE_TRANSITION_STOPS[idx],
        dayNightFollowLocal: false
      });
    });
    toggleCottage.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ cottageVisible: toggleCottage.checked });
    });
    toggleSmoke.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ chimneySmoke: toggleSmoke.checked });
    });
    monitorSelect.addEventListener("change", () => {
      const id = Number(monitorSelect.value);
      if (Number.isSafeInteger(id)) {
        window.settingsAPI.selectDisplay(id);
      }
    });
    toggleAot.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ alwaysOnTop: toggleAot.checked });
    });
    toggleFullscreen.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ hideOnFullscreen: toggleFullscreen.checked });
    });
    toggleReserve.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ reserveScreenSpace: toggleReserve.checked });
    });
    toggleHoverFade.addEventListener("change", () => {
      window.settingsAPI.updateSettings({ fadeOverflowOnHover: toggleHoverFade.checked });
    });
    reserveAutoBtn.addEventListener("click", () => {
      clearTimeout(previewClearTimer);
      window.settingsAPI.updateSettings({
        reserveScreenSpace: true,
        reserveScreenHeight: null
      });
      window.settingsAPI.previewReserveHeight(state.autoReserveHeight);
      previewClearTimer = setTimeout(() => {
        window.settingsAPI.previewReserveHeight(null);
      }, 650);
    });
    reserveSlider.addEventListener("input", () => {
      draggingSlider = true;
      clearTimeout(previewClearTimer);
      const val = Math.round(Number(reserveSlider.value));
      updateRangeFill(reserveSlider, val, state.minReserveHeight, state.maxReserveHeight);
      renderSliderReadout(val);
      window.settingsAPI.previewReserveHeight(val);
    });
    reserveSlider.addEventListener("change", () => {
      draggingSlider = false;
      const val = Math.round(Number(reserveSlider.value));
      window.settingsAPI.updateSettings({
        reserveScreenSpace: true,
        reserveScreenHeight: val
      });
      clearTimeout(previewClearTimer);
      previewClearTimer = setTimeout(() => {
        window.settingsAPI.previewReserveHeight(null);
      }, 650);
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        window.settingsAPI.close();
      }
    });
  }
  init().catch((err) => {
    console.error("Failed to initialize settings panel:", err);
  });
})();
//# sourceMappingURL=settingsPanel.js.map
