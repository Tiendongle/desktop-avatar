import type { AngleLimit } from './types';

export interface TwoBoneIKLimits {
  root: AngleLimit;
  mid: AngleLimit;
}

export interface TwoBoneIKResult {
  worldRootDeg: number;
  localRootDeg: number;
  localMidDeg: number;
}

const RAD_TO_DEG = 180 / Math.PI;

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeDeg(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
}

/**
 * Solves a 2-bone IK chain in screen-space rig coordinates (+x right, +y down,
 * clockwise positive angles, limb bones binding straight down along +y).
 */
export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  targetX: number,
  targetY: number,
  len1: number,
  len2: number,
  bendDirection: number,
  parentWorldDeg: number,
  limits?: TwoBoneIKLimits
): TwoBoneIKResult {
  const dx = targetX - rootX;
  const dy = targetY - rootY;

  const minReach = Math.abs(len1 - len2) + 0.001;
  const maxReach = len1 + len2 - 0.001;
  const rawDist = Math.hypot(dx, dy);
  const dist = clamp(rawDist, minReach, maxReach);

  // Clockwise angle from +y axis to vector (dx, dy)
  const targetAngle = Math.atan2(-dx, dy);

  const cosAlpha = clamp(
    (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
    -1,
    1
  );
  const cosBeta = clamp(
    (len1 * len1 + len2 * len2 - dist * dist) / (2 * len1 * len2),
    -1,
    1
  );

  const alpha = Math.acos(cosAlpha);
  const beta = Math.acos(cosBeta);
  const bendSign = bendDirection >= 0 ? 1 : -1;

  let localMidDeg = normalizeDeg(bendSign * (Math.PI - beta) * RAD_TO_DEG);
  let worldRootDeg = normalizeDeg((targetAngle - bendSign * alpha) * RAD_TO_DEG);
  let localRootDeg = normalizeDeg(worldRootDeg - parentWorldDeg);

  if (limits) {
    localRootDeg = clamp(localRootDeg, limits.root.minDeg, limits.root.maxDeg);
    localMidDeg = clamp(localMidDeg, limits.mid.minDeg, limits.mid.maxDeg);
    worldRootDeg = normalizeDeg(parentWorldDeg + localRootDeg);
  }

  return {
    worldRootDeg,
    localRootDeg,
    localMidDeg,
  };
}
