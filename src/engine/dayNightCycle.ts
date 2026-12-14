import type { LightingPreset } from './types';

export const CYCLE_TRANSITION_STOPS = [
  60, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600, 5400,
] as const;
export const DEFAULT_CYCLE_TRANSITION_SECONDS = 600;
export const MIN_CYCLE_TRANSITION_SECONDS = CYCLE_TRANSITION_STOPS[0];
export const MAX_CYCLE_TRANSITION_SECONDS =
  CYCLE_TRANSITION_STOPS[CYCLE_TRANSITION_STOPS.length - 1];

export interface CycleAnchor {
  originMs: number;
  originStage: number;
}

export interface CycleSample {
  tint: [number, number, number];
  relief: number;
  power: number;
  smokeTone: [number, number, number];
  windowPower: number;
  windowGain: number;
  windowDayWeight: number;
  windowDuskWeight: number;
  windowNightWeight: number;
  fireplaceWeight: number;
  phasePreset: 'Day' | 'Dusk' | 'Night';
  phaseLabel: 'Dawn' | 'Day' | 'Dusk' | 'Night';
  sunX: number;
}

interface CycleKeyframe {
  tint: readonly [number, number, number];
  relief: number;
  power: number;
  smokeTone: readonly [number, number, number];
  windowPower: number;
  windowGain: number;
  windowWeights: readonly [number, number, number];
  fireplaceWeight: number;
}

type CycleKeyframeName =
  | 'Day'
  | 'GoldenHour'
  | 'Dusk'
  | 'BlueHour'
  | 'Night'
  | 'PreDawn'
  | 'Dawn'
  | 'Morning';

const KEYFRAMES: Record<CycleKeyframeName, CycleKeyframe> = {
  Day: {
    tint: [1, 1, 1],
    relief: 0.85,
    power: 0.08,
    smokeTone: [1, 1, 0.98],
    windowPower: 0,
    windowGain: 1,
    windowWeights: [1, 0, 0],
    fireplaceWeight: 0,
  },
  GoldenHour: {
    tint: [1, 0.93, 0.84],
    relief: 0.85,
    power: 0.2,
    smokeTone: [1.11, 0.97, 0.82],
    windowPower: 0.06,
    windowGain: 1.02,
    windowWeights: [0.55, 0.45, 0],
    fireplaceWeight: 0.12,
  },
  Dusk: {
    tint: [1, 0.83, 0.68],
    relief: 0.85,
    power: 0.4,
    smokeTone: [1.22, 0.92, 0.65],
    windowPower: 0.16,
    windowGain: 1.056,
    windowWeights: [0, 1, 0],
    fireplaceWeight: 0.35,
  },
  BlueHour: {
    tint: [0.76, 0.75, 0.82],
    relief: 0.85,
    power: 0.62,
    smokeTone: [0.9, 0.84, 0.94],
    windowPower: 0.33,
    windowGain: 1.24,
    windowWeights: [0, 0.45, 0.55],
    fireplaceWeight: 0.72,
  },
  Night: {
    tint: [0.55, 0.68, 0.9],
    relief: 0.85,
    power: 0.8,
    smokeTone: [0.65, 0.79, 1.15],
    windowPower: 0.48,
    windowGain: 1.46,
    windowWeights: [0, 0, 1],
    fireplaceWeight: 1,
  },
  PreDawn: {
    tint: [0.72, 0.76, 0.88],
    relief: 0.85,
    power: 0.54,
    smokeTone: [0.86, 0.85, 0.98],
    windowPower: 0.28,
    windowGain: 1.2,
    windowWeights: [0, 0.4, 0.6],
    fireplaceWeight: 0.6,
  },
  Dawn: {
    tint: [1, 0.88, 0.78],
    relief: 0.85,
    power: 0.28,
    smokeTone: [1.14, 0.94, 0.76],
    windowPower: 0.1,
    windowGain: 1.035,
    windowWeights: [0, 1, 0],
    fireplaceWeight: 0.2,
  },
  Morning: {
    tint: [1, 0.95, 0.9],
    relief: 0.85,
    power: 0.15,
    smokeTone: [1.06, 0.98, 0.89],
    windowPower: 0.03,
    windowGain: 1.01,
    windowWeights: [0.6, 0.4, 0],
    fireplaceWeight: 0.06,
  },
};

const STAGE_SEQUENCE: ReadonlyArray<CycleKeyframe> = [
  KEYFRAMES.Day,
  KEYFRAMES.GoldenHour,
  KEYFRAMES.Dusk,
  KEYFRAMES.BlueHour,
  KEYFRAMES.Night,
  KEYFRAMES.PreDawn,
  KEYFRAMES.Dawn,
  KEYFRAMES.Morning,
  KEYFRAMES.Day,
];

function gentleEase01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 * c + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * c));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function blendKeyframes(
  a: CycleKeyframe,
  b: CycleKeyframe,
  rawT: number,
  sunX: number,
  phasePreset: 'Day' | 'Dusk' | 'Night',
  phaseLabel: 'Dawn' | 'Day' | 'Dusk' | 'Night'
): CycleSample {
  const t = gentleEase01(rawT);
  return {
    tint: [
      lerp(a.tint[0], b.tint[0], t),
      lerp(a.tint[1], b.tint[1], t),
      lerp(a.tint[2], b.tint[2], t),
    ],
    relief: lerp(a.relief, b.relief, t),
    power: lerp(a.power, b.power, t),
    smokeTone: [
      lerp(a.smokeTone[0], b.smokeTone[0], t),
      lerp(a.smokeTone[1], b.smokeTone[1], t),
      lerp(a.smokeTone[2], b.smokeTone[2], t),
    ],
    windowPower: lerp(a.windowPower, b.windowPower, t),
    windowGain: lerp(a.windowGain, b.windowGain, t),
    windowDayWeight: lerp(a.windowWeights[0], b.windowWeights[0], t),
    windowDuskWeight: lerp(a.windowWeights[1], b.windowWeights[1], t),
    windowNightWeight: lerp(a.windowWeights[2], b.windowWeights[2], t),
    fireplaceWeight: lerp(a.fireplaceWeight, b.fireplaceWeight, t),
    phasePreset,
    phaseLabel,
    sunX,
  };
}

export function formatTransitionDuration(seconds: number): string {
  const clamped = Math.max(
    MIN_CYCLE_TRANSITION_SECONDS,
    Math.min(MAX_CYCLE_TRANSITION_SECONDS, Math.round(seconds))
  );
  if (clamped < 60) return `${clamped} sec`;
  if (clamped < 3600) {
    const mins = Math.round(clamped / 60);
    return `${mins} min`;
  }
  const hours = Math.round((clamped / 3600) * 10) / 10;
  return `${hours} hr`;
}

export function stageForPreset(preset: LightingPreset): number {
  if (preset === 'Dusk') return 1;
  if (preset === 'Night') return 2;
  return 0;
}

export function computeTimedStage(
  anchor: CycleAnchor,
  transitionSeconds: number,
  nowMs = Date.now()
): number {
  const stepMs = Math.max(MIN_CYCLE_TRANSITION_SECONDS, transitionSeconds) * 1000;
  const elapsed = Math.max(0, nowMs - anchor.originMs);
  return (((anchor.originStage + elapsed / stepMs) % 4) + 4) % 4;
}

function phaseForStage(stage: number): {
  phasePreset: 'Day' | 'Dusk' | 'Night';
  phaseLabel: 'Dawn' | 'Day' | 'Dusk' | 'Night';
} {
  if (stage < 0.5 || stage >= 3.5) {
    return { phasePreset: 'Day', phaseLabel: 'Day' };
  }
  if (stage < 1.5) {
    return { phasePreset: 'Dusk', phaseLabel: 'Dusk' };
  }
  if (stage < 2.5) {
    return { phasePreset: 'Night', phaseLabel: 'Night' };
  }
  return { phasePreset: 'Dusk', phaseLabel: 'Dawn' };
}

function sampleStage(stage: number): CycleSample {
  const s = ((stage % 4) + 4) % 4;
  const scaled = s * 2;
  const idx = Math.min(7, Math.floor(scaled));
  const frac = scaled - idx;
  const sunX = 0.74 * Math.sin((s * Math.PI) / 2 - 0.24);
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

export function sampleLocalCycle(date = new Date()): CycleSample {
  const h =
    date.getHours() +
    date.getMinutes() / 60 +
    date.getSeconds() / 3600 +
    date.getMilliseconds() / 3_600_000;

  let stage = 2.0;
  if (h < 4.5) {
    stage = 2.0;
  } else if (h < 6.25) {
    stage = 2.0 + (h - 4.5) / 1.75;
  } else if (h < 8.5) {
    stage = 3.0 + (h - 6.25) / 2.25;
  } else if (h < 16.0) {
    stage = 0.0;
  } else if (h < 18.25) {
    stage = (h - 16.0) / 2.25;
  } else if (h < 20.5) {
    stage = 1.0 + (h - 18.25) / 2.25;
  }

  return sampleStage(stage);
}

export function sampleCycle(
  followLocal: boolean,
  anchor: CycleAnchor,
  transitionSeconds: number,
  nowMs = Date.now()
): CycleSample {
  if (followLocal) {
    return sampleLocalCycle(new Date(nowMs));
  }
  return sampleStage(computeTimedStage(anchor, transitionSeconds, nowMs));
}
