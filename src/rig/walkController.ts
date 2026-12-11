import { FlatTerrainSampler } from '../engine/terrainProfile';
import type { TerrainSampler } from '../engine/types';
import { clamp } from './ikSolver';
import type { IKTargetPoint, SkeletonRig } from './skeletonRig';

export type AvatarState = 'walking' | 'idle' | 'inspecting' | 'dragging' | 'falling' | 'hopping';

const STRIDE_HALF_RIG = 195;
const STANCE_RATIO = 0.62;
const SWING_RATIO = 0.38;
const LIFT_HEIGHT_RIG = 128;
const MARGIN_PX = 72;
const BASE_WALK_SPEED_PX = 62;
const GRAVITY_PX = 1650;
const MAX_LEG_REACH_RIG = 471.5;
const SOFTMAX_K_RIG = 5.2;
const IDLE_FRONT_FOOT_X = 44;
const IDLE_BACK_FOOT_X = -44;
const INSPECT_DROP_RIG = 152;
const INSPECT_BACK_RIG = -40;
const RAD_TO_DEG = 180 / Math.PI;

const INSPECT_KEYS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0.22],
  [0.08, 0.04, 0.08, 0.30],
  [0.18, 0.10, 0.15, 0.85],
  [0.32, 0.23, 0.23, 1.12],
  [0.53, 0.55, 0.39, 1.30],
  [0.78, 0.89, 0.49, 1.43],
  [1, 1, 0.55, 1.48],
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function approach(value: number, target: number, duration: number, dt: number): number {
  return value + (target - value) * (1 - Math.exp((-dt * 4) / duration));
}

function softMax(a: number, b: number, k = SOFTMAX_K_RIG): number {
  return Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b) / k)) * k;
}

function blendAngleDeg(fromDeg: number, toDeg: number, t: number): number {
  const delta = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  return fromDeg + delta * t;
}

function sampleInspectPose(t: number): [number, number, number] {
  const clamped = clamp(t, 0, 1);
  let j = 1;
  while (j < INSPECT_KEYS.length - 1 && clamped > INSPECT_KEYS[j][0]) {
    j++;
  }
  const a = INSPECT_KEYS[j - 1];
  const b = INSPECT_KEYS[j];
  const span = Math.max(1e-6, b[0] - a[0]);
  const u = smoothstep((clamped - a[0]) / span);
  return [
    lerp(a[1], b[1], u),
    lerp(a[2], b[2], u),
    lerp(a[3], b[3], u),
  ];
}

interface FootSample {
  x: number;
  lift: number;
  bootWorldDeg: number;
}

function sampleWalkFoot(phaseRad: number): FootSample {
  const twoPi = Math.PI * 2;
  const p = (((phaseRad % twoPi) + twoPi) % twoPi) / twoPi; // normalized [0, 1)

  if (p < STANCE_RATIO) {
    // Stance phase (0.62): constant ground-matched backward slide + flat mid-stance plateau
    // Clockwise-positive angles: -deg = toe UP (heel strike), +deg = toe DOWN (push-off)
    const x = lerp(STRIDE_HALF_RIG, -STRIDE_HALF_RIG, p / STANCE_RATIO);
    let bootWorldDeg = 0;

    if (p < 0.13) {
      bootWorldDeg = -18 * (1 - smoothstep(p / 0.13));
    } else if (p > 0.43) {
      bootWorldDeg = 24 * smoothstep((p - 0.43) / 0.19);
    }

    return { x, lift: 0, bootWorldDeg };
  }

  // Swing phase (0.38): C1 Hermite curve matching stance velocity at liftoff & touchdown
  const u = (p - STANCE_RATIO) / SWING_RATIO;
  const hermiteOffset =
    ((2 * STRIDE_HALF_RIG * SWING_RATIO) / STANCE_RATIO) * u * (1 - u) * (1 - 2 * u);
  const x = lerp(-STRIDE_HALF_RIG, STRIDE_HALF_RIG, smoothstep(u)) - hermiteOffset;
  const lift = LIFT_HEIGHT_RIG * Math.pow(Math.sin(Math.PI * u), 2);
  const bootWorldDeg = lerp(24, -18, smoothstep(u));

  return { x, lift, bootWorldDeg };
}

export class WalkController {
  public state: AvatarState = 'walking';
  public x = 320;
  public y = 280;
  public facing: 1 | -1 = 1;
  public vx = 0;
  public vy = 0;
  public paused = false;

  private canvasWidth = 1280;
  private groundY = 280;
  private displayHeight = 96;
  private rigScale = 0.068;
  private terrain: TerrainSampler = new FlatTerrainSampler();

  private targetX = 720;
  private phase = 0;
  private idleTime = 0;
  private stateTimer = 7.5;
  private walkBlend = 1;
  private inspectBlend = 0;
  private airborneBlend = 0;
  private landingSquash = 0;
  private prevVx = 0;
  private prevVy = 0;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private visualFacing = 1;
  private turnImpulseX = 0;
  private scarfWaveClock = 0;
  private pendingInspect = false;
  private carryingLantern = false;
  private lanternCarryBlend = 0;
  private footAnchors: [number | null, number | null] = [null, null];
  private anchorFacing: 1 | -1 = 1;

  public readonly debugTargets: IKTargetPoint[] = [];

  constructor(private readonly rig: SkeletonRig, terrain?: TerrainSampler) {
    if (terrain) {
      this.terrain = terrain;
    }
    this.rigScale = this.rig.setDisplayHeight(this.displayHeight);
  }

  public clearFootAnchors(): void {
    this.footAnchors[0] = null;
    this.footAnchors[1] = null;
  }

  public setTerrain(terrain: TerrainSampler): void {
    this.terrain = terrain;
    this.clearFootAnchors();
    const bounds = this.terrain.getWalkBounds();
    this.x = clamp(this.x, bounds.minX, bounds.maxX);
    this.targetX = clamp(this.targetX, bounds.minX, bounds.maxX);
    if (this.state !== 'dragging' && this.state !== 'falling' && this.state !== 'hopping') {
      this.y = this.terrain.getSurfaceY(this.x);
    }
  }

  private setFacingDirection(next: 1 | -1): void {
    if (this.facing !== next) {
      this.facing = next;
      this.clearFootAnchors();
      this.anchorFacing = next;
      this.turnImpulseX = 950;
    }
  }

  public setWalkDestination(targetX: number): void {
    const bounds = this.terrain.getWalkBounds();
    this.targetX = clamp(targetX, bounds.minX, bounds.maxX);
    const delta = this.targetX - this.x;
    if (Math.abs(delta) > 1) {
      this.setFacingDirection(delta > 0 ? 1 : -1);
    }
    this.pendingInspect = false;
    this.state = 'walking';
  }

  public setInspectMode(): void {
    this.pendingInspect = false;
    this.state = 'inspecting';
    this.stateTimer = 4;
  }

  public setCarryingLantern(carrying: boolean): void {
    this.carryingLantern = carrying;
  }

  private pickNextDestination(): void {
    const { minX, maxX } = this.terrain.getWalkBounds();
    const span = maxX - minX;
    if (span <= 8) {
      this.setWalkDestination(minX);
      return;
    }

    const minTravel = Math.min(180, span * 0.4);
    const pois = this.terrain.getPointsOfInterest();
    if (pois.length > 0 && Math.random() < 0.65) {
      const distantPois = pois.filter((p) => Math.abs(p.x - this.x) >= Math.min(minTravel, span * 0.32));
      const pool = distantPois.length > 0 ? distantPois : pois;
      let totalWeight = 0;
      for (const poi of pool) totalWeight += Math.max(0.05, poi.weight);
      let pick = Math.random() * totalWeight;
      let chosen = pool[pool.length - 1];
      for (const poi of pool) {
        pick -= Math.max(0.05, poi.weight);
        if (pick <= 0) {
          chosen = poi;
          break;
        }
      }
      this.setWalkDestination(chosen.x);
      return;
    }

    const mid = (minX + maxX) * 0.5;
    let nextX: number;

    if (this.x < minX + span * 0.25) {
      nextX = lerp(Math.min(maxX, this.x + minTravel), maxX, Math.random());
    } else if (this.x > maxX - span * 0.25) {
      nextX = lerp(minX, Math.max(minX, this.x - minTravel), Math.random());
    } else if (Math.random() < 0.65) {
      nextX = this.x < mid
        ? lerp(Math.min(maxX, this.x + minTravel), maxX, Math.random())
        : lerp(minX, Math.max(minX, this.x - minTravel), Math.random());
    } else {
      const candidate = lerp(minX, maxX, Math.random());
      if (Math.abs(candidate - this.x) < minTravel) {
        nextX = candidate >= this.x
          ? clamp(this.x + minTravel, minX, maxX)
          : clamp(this.x - minTravel, minX, maxX);
      } else {
        nextX = candidate;
      }
    }

    this.setWalkDestination(nextX);
  }

  public setMetrics(width: number, height: number): void {
    this.canvasWidth = Math.max(240, width);
    this.groundY = height;
    this.clearFootAnchors();
    if (this.terrain instanceof FlatTerrainSampler) {
      this.terrain.setMetrics(this.canvasWidth, this.groundY, this.displayHeight);
    }
    const { minX, maxX } = this.terrain.getWalkBounds();
    this.x = clamp(this.x, minX, maxX);
    this.targetX = clamp(this.targetX, minX, maxX);
    if (this.state !== 'dragging' && this.state !== 'falling' && this.state !== 'hopping') {
      this.y = this.terrain.getSurfaceY(this.x);
    }
  }

  public setDisplayHeight(displayHeight: number): void {
    this.displayHeight = displayHeight;
    this.rigScale = this.rig.setDisplayHeight(displayHeight);
    if (this.terrain instanceof FlatTerrainSampler) {
      this.terrain.setMetrics(this.canvasWidth, this.groundY, this.displayHeight);
    }
  }

  public getPhase(): number {
    return this.phase;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.pendingInspect = false;
    if (paused && (this.state === 'walking' || this.state === 'inspecting')) {
      this.state = 'idle';
    } else if (!paused && this.state === 'idle') {
      this.pickNextDestination();
    }
  }

  public triggerHop(): void {
    if (this.state === 'dragging') return;
    this.pendingInspect = false;
    this.clearFootAnchors();
    this.state = 'hopping';
    this.vy = -340;
    this.vx = this.paused ? 0 : this.facing * 26;
  }

  public startDrag(pointerX: number, pointerY: number): void {
    this.pendingInspect = false;
    this.clearFootAnchors();
    this.state = 'dragging';
    this.dragOffsetX = this.x - pointerX;
    this.dragOffsetY = this.y - pointerY;
    this.vx = 0;
    this.vy = 0;
  }

  public moveDrag(pointerX: number, pointerY: number, dt: number): void {
    if (this.state !== 'dragging') return;
    const bounds = this.terrain.getWalkBounds();
    const nextX = clamp(pointerX + this.dragOffsetX, Math.min(40, bounds.minX), Math.max(this.canvasWidth - 40, bounds.maxX));
    const surfaceHere = this.terrain.getSurfaceY(nextX);
    const minY = Math.min(70, surfaceHere - 20);
    const nextY = clamp(pointerY + this.dragOffsetY, minY, surfaceHere);
    const safeDt = Math.max(dt, 0.008);
    this.vx = (nextX - this.x) / safeDt;
    this.vy = (nextY - this.y) / safeDt;
    if (Math.abs(this.vx) > 25) {
      this.setFacingDirection(this.vx > 0 ? 1 : -1);
    }
    this.x = nextX;
    this.y = nextY;
  }

  public endDrag(): void {
    if (this.state !== 'dragging') return;
    const surfaceHere = this.terrain.getSurfaceY(this.x);
    if (this.y < surfaceHere - 2) {
      this.state = 'falling';
      this.vx = clamp(this.vx * 0.35, -240, 240);
      this.vy = clamp(this.vy * 0.25, -200, 200);
    } else {
      this.y = surfaceHere;
      this.vx = 0;
      this.vy = 0;
      this.landingSquash = 0.65;
      if (this.paused) {
        this.state = 'idle';
      } else {
        this.pickNextDestination();
      }
    }
  }

  public update(dt: number): void {
    const safeDt = Math.min(dt, 0.04);
    this.idleTime += safeDt;

    const speedScale = Math.pow(this.displayHeight / 180, 0.85);
    const walkSpeedPx = BASE_WALK_SPEED_PX * speedScale;
    const cycleDistRig = (2 * STRIDE_HALF_RIG) / STANCE_RATIO;
    const stopRampPx = Math.max(24, 56 * (this.displayHeight / 180));
    const bounds = this.terrain.getWalkBounds();
    const prevX = this.x;

    this.scarfWaveClock += safeDt * lerp(2.2, 6.8, this.walkBlend);

    if (this.state === 'walking') {
      if (this.paused) {
        this.state = 'idle';
      } else {
        const remaining = Math.abs(this.targetX - this.x);
        const dir: 1 | -1 = this.targetX >= this.x ? 1 : -1;
        this.setFacingDirection(dir);

        const walkGoal = remaining < stopRampPx ? clamp(remaining / stopRampPx, 0, 1) : 1;
        this.walkBlend = approach(this.walkBlend, walkGoal, 0.55, safeDt);

        const cadenceFactor = lerp(0.55, 1.0, this.walkBlend);
        const deltaCycles =
          ((walkSpeedPx * cadenceFactor) / (cycleDistRig * this.rigScale)) * safeDt;
        const desiredMovePx = deltaCycles * cycleDistRig * this.walkBlend * this.rigScale;
        if (remaining <= 0.6 || (remaining < 10 && this.walkBlend < 0.04)) {
          this.x = clamp(this.targetX, bounds.minX, bounds.maxX);
          this.state = 'idle';
          this.pendingInspect = Math.random() < 0.45;
          this.stateTimer = this.pendingInspect ? 0 : 2.2 + Math.random() * 2.6;
        } else {
          const movePx = Math.min(desiredMovePx, remaining);
          this.x = clamp(this.x + dir * movePx, bounds.minX, bounds.maxX);
          const actualDeltaCycles =
            this.walkBlend > 0.02 ? movePx / (cycleDistRig * this.walkBlend * this.rigScale) : 0;
          this.phase += actualDeltaCycles * Math.PI * 2;
        }
      }
      this.y = this.terrain.getSurfaceY(this.x);
      this.inspectBlend = approach(this.inspectBlend, 0, 0.45, safeDt);
      this.vx = (this.x - prevX) / Math.max(safeDt, 0.008);
    } else if (this.state === 'idle' || this.state === 'inspecting') {
      this.walkBlend = approach(this.walkBlend, 0, 0.55, safeDt);
      if (this.walkBlend > 0.01) {
        const cadenceFactor = lerp(0.55, 1.0, this.walkBlend);
        const deltaCycles =
          ((walkSpeedPx * cadenceFactor) / (cycleDistRig * this.rigScale)) * safeDt;
        const desiredMovePx = deltaCycles * cycleDistRig * this.walkBlend * this.rigScale;
        const nextX = clamp(
          this.x + this.facing * desiredMovePx,
          bounds.minX,
          bounds.maxX
        );
        const movedPx = Math.abs(nextX - this.x);
        this.x = nextX;
        const actualDeltaCycles =
          this.walkBlend > 0.02 ? movedPx / (cycleDistRig * this.walkBlend * this.rigScale) : 0;
        this.phase += actualDeltaCycles * Math.PI * 2;
      }
      this.y = this.terrain.getSurfaceY(this.x);
      this.vx = (this.x - prevX) / Math.max(safeDt, 0.008);

      const inspectGoal = this.state === 'inspecting' && this.walkBlend < 0.18 ? 1 : 0;
      this.inspectBlend = approach(this.inspectBlend, inspectGoal, 0.65, safeDt);

      if (!this.paused) {
        if (this.pendingInspect) {
          if (this.walkBlend <= 0.03 && this.inspectBlend <= 0.03) {
            this.pendingInspect = false;
            this.state = 'inspecting';
            this.stateTimer = 3.0 + Math.random() * 2.5;
          }
        } else {
          this.stateTimer -= safeDt;
          if (this.stateTimer <= 0) {
            if (this.state === 'inspecting') {
              // Settle cleanly back to upright idle before walking or turning
              this.state = 'idle';
              this.stateTimer = 0.8 + Math.random() * 1.4;
            } else if (this.walkBlend <= 0.03 && this.inspectBlend <= 0.03) {
              if (Math.random() < 0.4) {
                this.state = 'inspecting';
                this.stateTimer = 3.0 + Math.random() * 2.5;
              } else {
                this.pickNextDestination();
              }
            }
          }
        }
      }
    } else if (this.state === 'falling' || this.state === 'hopping') {
      this.clearFootAnchors();
      this.vy += GRAVITY_PX * safeDt;
      this.x = clamp(this.x + this.vx * safeDt, bounds.minX, bounds.maxX);
      this.y += this.vy * safeDt;
      this.walkBlend = approach(this.walkBlend, 0, 0.25, safeDt);
      this.inspectBlend = approach(this.inspectBlend, 0, 0.25, safeDt);

      const surfaceHere = this.terrain.getSurfaceY(this.x);
      if (this.y >= surfaceHere) {
        this.y = surfaceHere;
        this.vy = 0;
        this.vx = 0;
        this.landingSquash = 1.0;
        if (this.paused) {
          this.state = 'idle';
        } else {
          this.pickNextDestination();
        }
      }
    } else if (this.state === 'dragging') {
      this.clearFootAnchors();
      this.walkBlend = approach(this.walkBlend, 0, 0.25, safeDt);
      this.inspectBlend = approach(this.inspectBlend, 0, 0.25, safeDt);
    }

    const isAirborne =
      this.state === 'dragging' || this.state === 'falling' || this.state === 'hopping';
    this.airborneBlend = approach(this.airborneBlend, isAirborne ? 1 : 0, 0.22, safeDt);
    this.lanternCarryBlend = approach(this.lanternCarryBlend, this.carryingLantern ? 1 : 0, 0.18, safeDt);

    if (this.landingSquash > 0) {
      this.landingSquash = Math.max(0, this.landingSquash - safeDt * 4.5);
    }

    // Smooth horizontal turnaround flip
    const facingDiff = this.facing - this.visualFacing;
    if (Math.abs(facingDiff) > 0.001) {
      const step = Math.min(Math.abs(facingDiff), safeDt * 10);
      this.visualFacing += Math.sign(facingDiff) * step;
    } else {
      this.visualFacing = this.facing;
    }
    this.turnImpulseX = lerp(this.turnImpulseX, 0, Math.min(1, safeDt * 8));

    const rawAccelX = (this.vx - this.prevVx) / Math.max(safeDt, 0.008);
    const rawAccelY = (this.vy - this.prevVy) / Math.max(safeDt, 0.008);
    this.prevVx = this.vx;
    this.prevVy = this.vy;

    // Convert screen-space acceleration into facing-relative rig space
    const accelRigX = clamp((rawAccelX * this.facing) / this.rigScale, -2200, 2200);
    const accelRigY = clamp(rawAccelY / this.rigScale, -2200, 2200);

    this.applyPose(safeDt, accelRigX, accelRigY);
  }

  private applyPose(dt: number, accelRigX: number, accelRigY: number): void {
    this.rig.resetToRestPose();
    this.rig.setFacingScale(this.visualFacing);
    this.rig.container.position.set(this.x, this.y);

    const pelvis = this.rig.getBone('pelvis');
    const torso = this.rig.getBone('torso');
    const head = this.rig.getBone('head');
    const frontThigh = this.rig.getBone('leg_front_thigh');
    const backThigh = this.rig.getBone('leg_back_thigh');

    if (this.anchorFacing !== this.facing) {
      this.clearFootAnchors();
      this.anchorFacing = this.facing;
    }

    const surfaceAtBodyX = this.terrain.getSurfaceY(this.x);
    const twoPi = Math.PI * 2;
    const resolveGroundedFoot = (
      phaseRad: number,
      anchorIdx: 0 | 1,
      idleFootRigX: number
    ): {
      groundX: number;
      groundY: number;
      bootDeg: number;
    } => {
      const p = (((phaseRad % twoPi) + twoPi) % twoPi) / twoPi;
      const walkSample = sampleWalkFoot(phaseRad);
      let footRigX = lerp(idleFootRigX, walkSample.x, this.walkBlend);
      let footScreenX = this.x + this.facing * footRigX * this.rigScale;

      if (this.walkBlend < 0.15 || this.airborneBlend > 0.1) {
        this.footAnchors[anchorIdx] = null;
      } else if (p < STANCE_RATIO) {
        if (this.footAnchors[anchorIdx] === null) {
          this.footAnchors[anchorIdx] = footScreenX;
        }
        const weight = smoothstep((this.walkBlend - 0.15) / 0.65);
        const lockedX = this.footAnchors[anchorIdx]!;
        footScreenX = lerp(footScreenX, lockedX, weight);
        footRigX = clamp(
          (footScreenX - this.x) / (this.facing * this.rigScale),
          -STRIDE_HALF_RIG * 1.45,
          STRIDE_HALF_RIG * 1.45
        );
        footScreenX = this.x + this.facing * footRigX * this.rigScale;
      } else {
        this.footAnchors[anchorIdx] = null;
      }

      const footSlopeRad = this.terrain.getSlopeRad(footScreenX, this.facing);
      const slopeBootDeg =
        footSlopeRad *
        RAD_TO_DEG *
        (1 - 0.65 * clamp(walkSample.lift / LIFT_HEIGHT_RIG, 0, 1)) *
        (1 - this.airborneBlend);
      const bootDeg = walkSample.bootWorldDeg * this.walkBlend + slopeBootDeg;
      const groundX = footRigX + this.rig.getBootRollOffsetRigX(bootDeg);
      const surfaceDeltaRigY = (this.terrain.getSurfaceY(footScreenX) - surfaceAtBodyX) / this.rigScale;
      const soleDepthRigY = this.rig.getBootSoleTerrainDepthRigY(
        bootDeg,
        footScreenX,
        this.facing,
        this.rigScale,
        (sx) => this.terrain.getSurfaceY(sx)
      );
      const groundY = -soleDepthRigY - walkSample.lift * this.walkBlend + surfaceDeltaRigY;

      return { groundX, groundY, bootDeg };
    };

    const frontFoot = resolveGroundedFoot(this.phase, 0, IDLE_FRONT_FOOT_X);
    const backFoot = resolveGroundedFoot(this.phase + Math.PI, 1, IDLE_BACK_FOOT_X);
    const frontGroundBootDeg = frontFoot.bootDeg;
    const frontGroundX = frontFoot.groundX;
    const frontGroundY = frontFoot.groundY;
    const backGroundBootDeg = backFoot.bootDeg;
    const backGroundX = backFoot.groundX;
    const backGroundY = backFoot.groundY;

    // Airborne dangle blend
    const swingLag = clamp((-this.vx * this.facing) / 450, -0.8, 0.8) * 60;
    const dangle = Math.sin(this.idleTime * 8) * 16;
    const restAnkleY = -this.rig.getBootSoleOffsetRigY();
    const frontAirX = -22 + swingLag + dangle;
    const frontAirY = restAnkleY + 18;
    const backAirX = 34 + swingLag - dangle;
    const backAirY = restAnkleY + 12;

    const frontTargetX = lerp(frontGroundX, frontAirX, this.airborneBlend);
    const frontTargetY = lerp(frontGroundY, frontAirY, this.airborneBlend);
    const frontBootDeg = lerp(frontGroundBootDeg, 18, this.airborneBlend);

    const backTargetX = lerp(backGroundX, backAirX, this.airborneBlend);
    const backTargetY = lerp(backGroundY, backAirY, this.airborneBlend);
    const backBootDeg = lerp(backGroundBootDeg, 14, this.airborneBlend);

    // Idle breathing + curiosity inspect pose
    const breath = Math.sin(this.idleTime * 2.2);
    const weightShift = Math.sin(this.idleTime * 0.9);
    // Double-frequency vault: absorbs contact (+10 down) and vaults smoothly over mid-stance (-10 up)
    const walkPelvisBob = 10 * Math.cos(2 * this.phase - 0.63);
    const idlePelvisBob = Math.sin(this.idleTime * 2.0) * 4.0;
    const squashY = Math.sin(this.landingSquash * Math.PI) * 28;

    const inspectActive = this.inspectBlend * (1 - this.airborneBlend);
    const [crouchFrac, inspectLeanRad, inspectArmBendRad] = sampleInspectPose(inspectActive);

    pelvis.localX +=
      weightShift * 4.5 * (1 - this.walkBlend) * (1 - crouchFrac) +
      INSPECT_BACK_RIG * crouchFrac;
    const desiredPelvisY =
      pelvis.localY +
      lerp(idlePelvisBob, walkPelvisBob, this.walkBlend) * (1 - crouchFrac) +
      INSPECT_DROP_RIG * crouchFrac +
      squashY;

    // Smooth hip ceiling (softMax) keeps both stance legs inside safe IK reach without popping
    const frontDx = frontGroundX - (pelvis.localX + frontThigh.def.x);
    const backDx = backGroundX - (pelvis.localX + backThigh.def.x);
    const frontCeil =
      frontGroundY -
      frontThigh.def.y -
      Math.sqrt(Math.max(0, MAX_LEG_REACH_RIG * MAX_LEG_REACH_RIG - frontDx * frontDx));
    const backCeil =
      backGroundY -
      backThigh.def.y -
      Math.sqrt(Math.max(0, MAX_LEG_REACH_RIG * MAX_LEG_REACH_RIG - backDx * backDx));
    const ceiling = softMax(frontCeil, backCeil, SOFTMAX_K_RIG);
    const groundedPelvisY = softMax(desiredPelvisY, ceiling, SOFTMAX_K_RIG);
    pelvis.localY = lerp(groundedPelvisY, desiredPelvisY, this.airborneBlend);

    // Torso pitch & head stabilization (clockwise degrees)
    const hipCompression = Math.max(0, pelvis.localY - pelvis.def.y);
    const inspectLeanDeg = inspectLeanRad * RAD_TO_DEG * 0.85;
    const walkTorsoDeg = 1.8 + Math.sin(this.phase * 2 - 0.5) * 0.8;
    torso.localRotDeg +=
      lerp(breath * 1.1 - weightShift * 0.9, walkTorsoDeg, this.walkBlend) * (1 - crouchFrac) +
      inspectLeanDeg;
    head.localRotDeg +=
      lerp(
        Math.sin(this.idleTime * 0.7) * 2.8,
        -1.2 - hipCompression * 0.015 + Math.sin(this.idleTime * 4.2) * 1.8,
        this.walkBlend
      ) *
        (1 - crouchFrac) +
      24 * inspectActive;

    if (this.state === 'hopping') {
      head.localRotDeg -= 7;
      torso.localRotDeg -= 4;
    }

    this.rig.solveIKChain('leg_front_ik', frontTargetX, frontTargetY);
    this.rig.solveIKChain('leg_back_ik', backTargetX, backTargetY);
    this.rig.setWorldRotation('boot_front', frontBootDeg);
    this.rig.setWorldRotation('boot_back', backBootDeg);

    // Phase-lagged FK pendulum arms (CCW reference angles negated to CW rig degrees)
    this.rig.updateForwardKinematics();
    const armConfigs: ReadonlyArray<{
      isBack: boolean;
      t: number;
      upperName: string;
      forearmName: string;
      handName: string;
    }> = [
      {
        isBack: false,
        t: this.phase,
        upperName: 'arm_front_upper',
        forearmName: 'arm_front_forearm',
        handName: 'hand_front',
      },
      {
        isBack: true,
        t: this.phase + Math.PI,
        upperName: 'arm_back_upper',
        forearmName: 'arm_back_forearm',
        handName: 'hand_back',
      },
    ];

    for (const cfg of armConfigs) {
      const walkUpperDeg = (cfg.isBack ? -2 : 2) + (cfg.isBack ? 29 : 27) * Math.cos(cfg.t);
      const idleUpperDeg =
        (cfg.isBack ? -10 : -4) + 3.0 * Math.sin(this.idleTime * 2.0 + (cfg.isBack ? 1 : 0));
      const baseUpperDeg = lerp(idleUpperDeg, walkUpperDeg, this.walkBlend);

      const walkForearmDeg = -(10 + 44 * (0.5 - 0.5 * Math.cos(cfg.t - 0.6)));
      const idleForearmDeg = -16;
      const baseForearmDeg = lerp(idleForearmDeg, walkForearmDeg, this.walkBlend);

      const inspectUpperDeg =
        -(0.12 + crouchFrac * 0.27 + (cfg.isBack ? -0.08 : 0.04)) * RAD_TO_DEG;
      const inspectForearmDeg = -(inspectArmBendRad * 0.72) * RAD_TO_DEG;

      let upperWorldDeg = blendAngleDeg(baseUpperDeg, inspectUpperDeg, inspectActive);
      let forearmLocalDeg = blendAngleDeg(baseForearmDeg, inspectForearmDeg, inspectActive);

      if (this.airborneBlend > 0.001) {
        const airFlail = Math.sin(this.idleTime * 7 + (cfg.isBack ? Math.PI : 0)) * 12;
        const airUpperDeg = (cfg.isBack ? -26 : -18) + airFlail;
        const airForearmDeg = -32;
        upperWorldDeg = blendAngleDeg(upperWorldDeg, airUpperDeg, this.airborneBlend);
        forearmLocalDeg = blendAngleDeg(forearmLocalDeg, airForearmDeg, this.airborneBlend);
      }

      const carry = cfg.isBack ? 0 : this.lanternCarryBlend;
      const carrySway = Math.cos(cfg.t) * this.walkBlend * 5;
      upperWorldDeg = blendAngleDeg(upperWorldDeg, -25 + carrySway, carry);
      forearmLocalDeg = blendAngleDeg(forearmLocalDeg, -28, carry);
      this.rig.setWorldRotation(cfg.upperName, upperWorldDeg);
      const forearmBone = this.rig.getBone(cfg.forearmName);
      forearmBone.localRotDeg = forearmLocalDeg;
      const handBone = this.rig.getBone(cfg.handName);
      const baseHandDeg = cfg.isBack ? 70 : 74;
      const wristLagDeg =
        -12 *
        Math.sin(cfg.t - 0.85) *
        this.walkBlend *
        (1 - inspectActive) *
        (1 - this.airborneBlend);
      handBone.localRotDeg = blendAngleDeg(baseHandDeg + wristLagDeg, 65, carry);
    }

    // Secondary spring-damper physics (beanie_hat, backpack, satchel, scarf_tails)
    const walkImpulseX =
      this.walkBlend * Math.cos(this.phase * 2 - 0.5) * 180 + this.turnImpulseX * 0.65;
    const walkImpulseY =
      this.walkBlend * Math.sin(this.phase * 2 - 0.63) * 260;
    this.rig.stepSecondaryPhysics(
      dt,
      accelRigX + walkImpulseX,
      accelRigY + walkImpulseY
    );

    const ambientWind = Math.sin(this.idleTime * 0.9) * 8 + Math.sin(this.idleTime * 2.1) * 4;
    const slipstream = -this.walkBlend * 14;
    const dragLag = clamp((-this.vx * this.facing) / 35, -24, 24) * this.airborneBlend;
    this.rig.updateScarfWave(
      this.scarfWaveClock,
      lerp(9, 24, this.walkBlend) + this.airborneBlend * 12,
      ambientWind + slipstream + dragLag
    );

    const groundGapRig = Math.max(0, (surfaceAtBodyX - this.y) / this.rigScale);
    const bodySlopeRad = this.terrain.getSlopeRad(this.x, this.facing);
    this.rig.updateContactShadow(
      groundGapRig,
      Math.abs(frontTargetX - backTargetX),
      crouchFrac,
      bodySlopeRad
    );

    this.rig.updateForwardKinematics();
    this.rig.syncSprites();

    this.debugTargets.length = 0;
    this.debugTargets.push(
      { x: frontTargetX, y: frontTargetY, label: 'foot_f' },
      { x: backTargetX, y: backTargetY, label: 'foot_b' }
    );
  }
}
