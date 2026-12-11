import * as PIXI from 'pixi.js';
import { sceneQuad, type SceneLighting } from '../engine/sceneLighting';
import { normalizeDeg, solveTwoBoneIK } from './ikSolver';
import { litRigMesh } from './rigLighting';
import type { BoneDef, RigManifest, SlotDef } from './types';

const DEG_TO_RAD = Math.PI / 180;
const SCARF_MESH_ROWS = 12;

// Rig-space boot sole contact points relative to the ankle pivot ([0.32, 0.50], defaultScale 0.78)
const BOOT_SOLE_POINTS: ReadonlyArray<readonly [number, number]> = [
  [-75, 119], // rear heel corner
  [-65, 122], // heel contact lug
  [72, 134],  // flat forefoot / mid-sole lug
  [159, 122], // ball / front sole curve
  [179, 113], // toe tip lug
];

interface ScarfMeshMetrics {
  geometry: PIXI.MeshGeometry;
  left: number;
  right: number;
  top: number;
  bottom: number;
  rootV: number;
}

interface PartTextures {
  diffuse: PIXI.Texture;
  normal?: PIXI.ImageSource;
}

function decodePartBitmap(bytes: Uint8Array, options?: ImageBitmapOptions): Promise<ImageBitmap> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return createImageBitmap(new Blob([copy], { type: 'image/png' }), options);
}

export interface BoneRuntime {
  def: BoneDef;
  localX: number;
  localY: number;
  localRotDeg: number;
  worldX: number;
  worldY: number;
  worldRotDeg: number;
}

interface SpringState {
  angleDeg: number;
  velocityDeg: number;
}

export interface IKTargetPoint {
  x: number;
  y: number;
  label: string;
}

export class SkeletonRig {
  public readonly container = new PIXI.Container();
  public readonly bodyContainer = new PIXI.Container();
  public readonly manifest: RigManifest;
  public readonly bones = new Map<string, BoneRuntime>();
  private readonly boneOrder: BoneRuntime[] = [];
  private readonly slotSprites: Array<{ def: SlotDef; sprite: PIXI.Container }> = [];
  private readonly springs = new Map<string, SpringState>();
  private readonly contactShadow = new PIXI.Graphics();
  private scarfMesh: ScarfMeshMetrics | null = null;

  private constructor(
    manifest: RigManifest,
    textures: Record<string, PartTextures>,
    lighting?: SceneLighting
  ) {
    this.manifest = manifest;

    this.contactShadow.ellipse(0, -2, 210, 38);
    this.contactShadow.fill({ color: 0x1b1512, alpha: 0.12 });
    this.contactShadow.ellipse(0, -2, 145, 24);
    this.contactShadow.fill({ color: 0x1b1512, alpha: 0.18 });
    this.container.addChild(this.contactShadow);
    this.container.addChild(this.bodyContainer);

    for (const def of manifest.bones) {
      const runtime: BoneRuntime = {
        def,
        localX: def.x,
        localY: def.y,
        localRotDeg: def.restRotation,
        worldX: 0,
        worldY: 0,
        worldRotDeg: 0,
      };
      this.bones.set(def.name, runtime);
      this.boneOrder.push(runtime);
    }

    const sortedSlots = [...manifest.slots].sort((a, b) => a.zIndex - b.zIndex);
    for (const slot of sortedSlots) {
      const part = manifest.parts[slot.part];
      const { diffuse: texture, normal } = textures[slot.part];

      if (slot.name === 'scarf_tails') {
        const left = -part.width * part.pivot[0] * part.defaultScale;
        const right = part.width * (1 - part.pivot[0]) * part.defaultScale;
        const top = -part.height * part.pivot[1] * part.defaultScale;
        const bottom = part.height * (1 - part.pivot[1]) * part.defaultScale;
        const vertCount = (SCARF_MESH_ROWS + 1) * 2;
        const positions = new Float32Array(vertCount * 2);
        const uvs = new Float32Array(vertCount * 2);
        const indices = new Uint32Array(SCARF_MESH_ROWS * 6);

        for (let i = 0; i <= SCARF_MESH_ROWS; i++) {
          const v = i / SCARF_MESH_ROWS;
          const y = top + (bottom - top) * v;
          const base = i * 4;
          positions[base] = left;
          positions[base + 1] = y;
          positions[base + 2] = right;
          positions[base + 3] = y;
          uvs[base] = 0;
          uvs[base + 1] = v;
          uvs[base + 2] = 1;
          uvs[base + 3] = v;

          if (i < SCARF_MESH_ROWS) {
            const k = i * 2;
            const idxBase = i * 6;
            indices[idxBase] = k;
            indices[idxBase + 1] = k + 1;
            indices[idxBase + 2] = k + 2;
            indices[idxBase + 3] = k + 1;
            indices[idxBase + 4] = k + 3;
            indices[idxBase + 5] = k + 2;
          }
        }

        const geometry = new PIXI.MeshGeometry({ positions, uvs, indices });
        const mesh = normal && lighting ? litRigMesh(geometry, texture, normal, lighting)
          : new PIXI.Mesh({ geometry, texture });
        if (slot.tint) {
          mesh.tint = parseInt(slot.tint.slice(1), 16);
        }
        this.bodyContainer.addChild(mesh);
        this.slotSprites.push({ def: slot, sprite: mesh });
        this.scarfMesh = {
          geometry,
          left,
          right,
          top,
          bottom,
          rootV: part.pivot[1],
        };
        continue;
      }

      const sprite = normal && lighting
        ? litRigMesh(sceneQuad(-texture.width * part.pivot[0], -texture.height * part.pivot[1],
          texture.width, texture.height), texture, normal, lighting)
        : new PIXI.Sprite(texture);
      if (sprite instanceof PIXI.Sprite) sprite.anchor.set(part.pivot[0], part.pivot[1]);
      sprite.scale.set(part.defaultScale, part.defaultScale);
      if (slot.tint) {
        sprite.tint = parseInt(slot.tint.slice(1), 16);
      }
      this.bodyContainer.addChild(sprite);
      this.slotSprites.push({ def: slot, sprite });
    }

    for (const key of Object.keys(manifest.secondaryPhysics)) {
      this.springs.set(key, { angleDeg: 0, velocityDeg: 0 });
    }

    this.updateForwardKinematics();
    this.syncSprites();
  }

  public static async load(
    manifest: RigManifest,
    partBuffers: Record<string, Uint8Array>,
    normalBuffers: Record<string, Uint8Array> = {},
    lighting?: SceneLighting
  ): Promise<SkeletonRig> {
    const entries = Object.entries(manifest.parts);
    const loadedTextures = await Promise.all(
      entries.map(async ([partName, part]): Promise<readonly [string, PartTextures]> => {
        const bytes = partBuffers[partName];
        if (!bytes) {
          throw new Error(`Missing PNG buffer for rig part: ${partName}`);
        }
        const diffuse = PIXI.Texture.from(await decodePartBitmap(bytes));
        if (diffuse.width <= 0 || diffuse.height <= 0) {
          throw new Error(`Decoded empty texture for rig part: ${partName}`);
        }
        if (!lighting || !part.normalPath) return [partName, { diffuse }];
        const normalBytes = normalBuffers[partName];
        if (!normalBytes) throw new Error(`Missing normal map for rig part: ${partName}`);
        const normal = await decodePartBitmap(normalBytes, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        if (normal.width !== diffuse.width || normal.height !== diffuse.height) {
          throw new Error(`Normal map must match rig part dimensions: ${partName}`);
        }
        return [partName, { diffuse, normal: new PIXI.ImageSource({ resource: normal, alphaMode: 'no-premultiply-alpha' }) }];
      })
    );

    return new SkeletonRig(manifest, Object.fromEntries(loadedTextures), lighting);
  }

  public resetToRestPose(): void {
    for (const bone of this.boneOrder) {
      bone.localX = bone.def.x;
      bone.localY = bone.def.y;
      bone.localRotDeg = bone.def.restRotation;
    }
  }

  public getBone(name: string): BoneRuntime {
    const b = this.bones.get(name);
    if (!b) {
      throw new Error(`Unknown bone: ${name}`);
    }
    return b;
  }

  public updateForwardKinematics(): void {
    for (const bone of this.boneOrder) {
      if (!bone.def.parent) {
        bone.worldX = bone.localX;
        bone.worldY = bone.localY;
        bone.worldRotDeg = bone.localRotDeg;
        continue;
      }

      const parent = this.getBone(bone.def.parent);
      const rad = parent.worldRotDeg * DEG_TO_RAD;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      bone.worldX = parent.worldX + bone.localX * cos - bone.localY * sin;
      bone.worldY = parent.worldY + bone.localX * sin + bone.localY * cos;
      bone.worldRotDeg = parent.worldRotDeg + bone.localRotDeg;
    }
  }

  public solveIKChain(
    chainName: string,
    targetRigX: number,
    targetRigY: number
  ): void {
    const chain = this.manifest.ikChains[chainName];
    if (!chain) {
      throw new Error(`Unknown IK chain: ${chainName}`);
    }

    this.updateForwardKinematics();

    const rootBone = this.getBone(chain.rootBone);
    const midBone = this.getBone(chain.midBone);
    const parentWorldDeg = rootBone.def.parent
      ? this.getBone(rootBone.def.parent).worldRotDeg
      : 0;

    const solved = solveTwoBoneIK(
      rootBone.worldX,
      rootBone.worldY,
      targetRigX,
      targetRigY,
      rootBone.def.length,
      midBone.def.length,
      chain.bendDirection,
      parentWorldDeg,
      chain.limits
    );

    rootBone.localRotDeg = solved.localRootDeg;
    midBone.localRotDeg = solved.localMidDeg;

    this.updateForwardKinematics();
  }

  public setWorldRotation(boneName: string, targetWorldDeg: number): void {
    const bone = this.getBone(boneName);
    const parentWorldDeg = bone.def.parent
      ? this.getBone(bone.def.parent).worldRotDeg
      : 0;
    bone.localRotDeg = normalizeDeg(targetWorldDeg - parentWorldDeg);
  }

  public stepSecondaryPhysics(
    dt: number,
    accelRigX: number,
    accelRigY: number
  ): void {
    const safeDt = Math.min(dt, 0.05);
    for (const [key, cfg] of Object.entries(this.manifest.secondaryPhysics)) {
      const spring = this.springs.get(key);
      if (!spring) continue;

      // Inertial impulse opposes acceleration; vertical jounce adds gentle bounce
      const externalForce = -accelRigX * 0.48 + accelRigY * 0.42;
      const springAccel =
        -cfg.stiffness * spring.angleDeg -
        cfg.damping * spring.velocityDeg +
        externalForce;

      spring.velocityDeg += springAccel * safeDt;
      spring.angleDeg += spring.velocityDeg * safeDt;

      if (spring.angleDeg > cfg.maxAngleDeg) {
        spring.angleDeg = cfg.maxAngleDeg;
        spring.velocityDeg *= -0.25;
      } else if (spring.angleDeg < -cfg.maxAngleDeg) {
        spring.angleDeg = -cfg.maxAngleDeg;
        spring.velocityDeg *= -0.25;
      }

      const bone = this.getBone(cfg.bone);
      bone.localRotDeg += spring.angleDeg;
    }
  }

  public syncSprites(): void {
    for (const { def, sprite } of this.slotSprites) {
      const bone = this.getBone(def.bone);
      sprite.position.set(bone.worldX, bone.worldY);
      sprite.rotation = bone.worldRotDeg * DEG_TO_RAD;
    }
  }

  public getFrontHandGrip(): PIXI.Point {
    const hand = this.getBone('hand_front');
    const angle = hand.worldRotDeg * DEG_TO_RAD;
    const gripOffset = hand.def.length * 0.62;
    return this.bodyContainer.toGlobal({
      x: hand.worldX + Math.cos(angle) * gripOffset,
      y: hand.worldY + Math.sin(angle) * gripOffset,
    });
  }

  public updateScarfWave(
    waveClock: number,
    amplitudeRig: number,
    windBiasRig: number
  ): void {
    if (!this.scarfMesh) return;
    const { geometry, left, right, top, bottom, rootV } = this.scarfMesh;
    const posBuffer = geometry.getBuffer('aPosition');
    const data = posBuffer.data as Float32Array;
    const freeSpan = Math.max(1e-4, 1 - rootV);

    for (let i = 0; i <= SCARF_MESH_ROWS; i++) {
      const v = i / SCARF_MESH_ROWS;
      const flex = Math.max(0, (v - rootV) / freeSpan);
      const bend = flex * flex;
      const dx = bend * (amplitudeRig * Math.sin(waveClock - v * 3.4) + windBiasRig);
      const dy = -Math.abs(dx) * 0.08;
      const y = top + (bottom - top) * v + dy;
      const base = i * 4;
      data[base] = left + dx;
      data[base + 1] = y;
      data[base + 2] = right + dx;
      data[base + 3] = y;
    }

    posBuffer.update();
  }

  public updateContactShadow(
    groundGapRig: number,
    footSpreadRig: number,
    crouchFrac: number,
    slopeRad = 0
  ): void {
    const gap = Math.max(0, groundGapRig);
    const scaleX =
      (1 + Math.min(footSpreadRig, 360) / 720 + crouchFrac * 0.14) *
      Math.max(0.55, 1 - gap / 900);
    const scaleY = Math.max(0.65, 1 - gap / 900);
    this.contactShadow.position.set(0, gap);
    this.contactShadow.rotation = slopeRad;
    this.contactShadow.scale.set(scaleX, scaleY);
    this.contactShadow.alpha = Math.max(0, 1 - gap / 550) * (1 + crouchFrac * 0.15);
  }

  public getBootRollOffsetRigX(bootWorldDeg: number): number {
    if (Math.abs(bootWorldDeg) < 1e-4) {
      return 0;
    }
    const rad = bootWorldDeg * DEG_TO_RAD;
    const [qx, qy] = bootWorldDeg < 0 ? [-68, 122] : [159, 122];
    return qx * (1 - Math.cos(rad)) + qy * Math.sin(rad);
  }

  public getBootSoleDepthRigY(bootWorldDeg: number): number {
    const rad = bootWorldDeg * DEG_TO_RAD;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    let maxDepth = 0;
    for (const [qx, qy] of BOOT_SOLE_POINTS) {
      const depth = qx * sin + qy * cos;
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return maxDepth;
  }

  public getBootSoleTerrainDepthRigY(
    bootWorldDeg: number,
    footScreenX: number,
    facing: 1 | -1,
    rigScale: number,
    getSurfaceY: (screenX: number) => number
  ): number {
    const rad = bootWorldDeg * DEG_TO_RAD;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const surfaceAtFoot = getSurfaceY(footScreenX);
    let maxDepth = -Infinity;
    for (const [qx, qy] of BOOT_SOLE_POINTS) {
      const dxRig = qx * cos - qy * sin;
      const dyRig = qx * sin + qy * cos;
      const sampleSurfaceY = getSurfaceY(footScreenX + facing * dxRig * rigScale);
      const depth = dyRig - (sampleSurfaceY - surfaceAtFoot) / rigScale;
      if (depth > maxDepth) {
        maxDepth = depth;
      }
    }
    return Number.isFinite(maxDepth) ? maxDepth : this.getBootSoleDepthRigY(bootWorldDeg);
  }

  public getBootSoleOffsetRigY(): number {
    return this.getBootSoleDepthRigY(0);
  }

  public setDisplayHeight(displayHeight: number): number {
    const baseScale = this.manifest.meta.coordinateSystem.rigToDisplayScale;
    const ratio = displayHeight / this.manifest.meta.defaultDisplayHeight;
    const scale = baseScale * ratio;
    const facingSign = this.container.scale.x < 0 ? -1 : 1;
    this.container.scale.set(facingSign * scale, scale);
    return scale;
  }

  public setFacing(facing: 1 | -1): void {
    const absScale = Math.abs(this.container.scale.x) || 1;
    this.container.scale.set(facing * absScale, Math.abs(this.container.scale.y) || absScale);
  }

  public setFacingScale(signedFactor: number): void {
    const absScale = Math.abs(this.container.scale.y) || Math.abs(this.container.scale.x) || 1;
    const sign = signedFactor >= 0 ? 1 : -1;
    const widthFactor = Math.max(0.06, Math.abs(signedFactor));
    this.container.scale.set(sign * widthFactor * absScale, absScale);
  }

  public hitTest(clientX: number, clientY: number, padding = 10): boolean {
    const bounds = this.bodyContainer.getBounds();
    return (
      clientX >= bounds.x - padding &&
      clientX <= bounds.x + bounds.width + padding &&
      clientY >= bounds.y - padding &&
      clientY <= bounds.y + bounds.height + padding
    );
  }

  public drawDebug(
    graphics: PIXI.Graphics,
    ikTargets: IKTargetPoint[]
  ): void {
    graphics.clear();

    // Bone segments & joint dots (drawn in rig local space, matching container transform)
    for (const bone of this.boneOrder) {
      if (bone.def.length > 0) {
        const rad = bone.worldRotDeg * DEG_TO_RAD;
        const tipX = bone.worldX - bone.def.length * Math.sin(rad);
        const tipY = bone.worldY + bone.def.length * Math.cos(rad);
        graphics.moveTo(bone.worldX, bone.worldY);
        graphics.lineTo(tipX, tipY);
        graphics.stroke({ width: 12, color: 0x00e5ff, alpha: 0.9 });
      }
      graphics.circle(bone.worldX, bone.worldY, 18);
      graphics.fill({ color: 0xffeb3b, alpha: 0.95 });
    }

    for (const target of ikTargets) {
      const s = 26;
      graphics.moveTo(target.x - s, target.y);
      graphics.lineTo(target.x + s, target.y);
      graphics.moveTo(target.x, target.y - s);
      graphics.lineTo(target.x, target.y + s);
      graphics.stroke({ width: 10, color: 0xff4081, alpha: 0.95 });
      graphics.circle(target.x, target.y, 16);
      graphics.stroke({ width: 8, color: 0xff4081, alpha: 0.95 });
    }

    // Ground baseline at y = 0 in rig space
    graphics.moveTo(-260, 0);
    graphics.lineTo(260, 0);
    graphics.stroke({ width: 8, color: 0x76ff03, alpha: 0.8 });
  }
}
