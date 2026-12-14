import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CYCLE_TRANSITION_SECONDS,
  MAX_CYCLE_TRANSITION_SECONDS,
  MIN_CYCLE_TRANSITION_SECONDS,
} from '../src/engine/dayNightCycle';
import { cottageSeasons } from '../src/engine/types';
import type { AvatarSettings } from '../src/rig/types';

const filename = 'avatar-settings.json';

export const avatarSizes = [
  { name: 'Tiny', height: 72 },
  { name: 'Compact', height: 96 },
  { name: 'Medium', height: 128 },
  { name: 'Large', height: 168 },
];

export const lightingPresets = ['Off', 'Day', 'Dusk', 'Night'] as const;

export const defaultAvatarSettings: Readonly<AvatarSettings> = {
  paused: false,
  displayHeight: 96,
  debugSkeleton: false,
  alwaysOnTop: true,
  showEnvironment: true,
  animatedWater: true,
  lightingPreset: 'Day',
  lightFollowsMouse: true,
  lanternLight: true,
  cottageVisible: true,
  cottageSeason: 'summer',
  chimneySmoke: true,
  clickGroundToWalk: false,
  reserveScreenSpace: false,
  reserveScreenHeight: null,
  hideOnFullscreen: true,
  fadeOverflowOnHover: true,
  dayNightCycle: false,
  dayNightFollowLocal: false,
  dayNightTransitionSeconds: DEFAULT_CYCLE_TRANSITION_SECONDS,
};

interface Preferences {
  settings: AvatarSettings;
  preferredDisplayId?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadPreferences(userData: string): Preferences {
  const settings: AvatarSettings = { ...defaultAvatarSettings };
  try {
    const saved: unknown = JSON.parse(fs.readFileSync(path.join(userData, filename), 'utf8'));
    if (!isRecord(saved)) return { settings };
    const values = saved.settings;
    if (isRecord(values)) {
      for (const key of Object.keys(settings) as Array<keyof AvatarSettings>) {
        const value = values[key];
        if (key === 'displayHeight') {
          const size = avatarSizes.find(size => size.height === value);
          if (size) settings.displayHeight = size.height;
        } else if (key === 'lightingPreset') {
          settings.lightingPreset = lightingPresets.find(preset => preset === value) ?? settings.lightingPreset;
        } else if (key === 'cottageSeason') {
          settings.cottageSeason = cottageSeasons.find(season => season === value) ?? settings.cottageSeason;
        } else if (key === 'reserveScreenHeight') {
          if (value === null) {
            settings.reserveScreenHeight = null;
          } else if (typeof value === 'number' && Number.isFinite(value)) {
            settings.reserveScreenHeight = Math.max(40, Math.min(2000, Math.round(value)));
          }
        } else if (key === 'dayNightTransitionSeconds') {
          if (typeof value === 'number' && Number.isFinite(value)) {
            settings.dayNightTransitionSeconds = Math.max(
              MIN_CYCLE_TRANSITION_SECONDS,
              Math.min(MAX_CYCLE_TRANSITION_SECONDS, Math.round(value))
            );
          }
        } else if (typeof value === 'boolean') {
          settings[key] = value;
        }
      }
    }
    const id = saved.preferredDisplayId;
    return { settings, preferredDisplayId: typeof id === 'number' && Number.isSafeInteger(id) ? id : undefined };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('[desktop-avatar] Could not load preferences:', error);
    }
    return { settings };
  }
}

export function savePreferences(userData: string, preferences: Preferences): void {
  const target = path.join(userData, filename);
  const temporary = target + '.tmp';
  try {
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(preferences, null, 2) + '\n', 'utf8');
    fs.renameSync(temporary, target);
  } catch (error) {
    console.warn('[desktop-avatar] Could not save preferences:', error);
  }
}
