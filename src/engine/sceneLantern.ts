import * as PIXI from 'pixi.js';
import { placeSceneQuad, type litLayer, type SceneLighting } from './sceneLighting';
import type { SceneTerrainProfile } from './terrainProfile';
import type { SceneLayerDef, ViewportTransform } from './types';

export class SceneLantern {
  private readonly handLayer = new PIXI.Container();
  private groundSlot: { parent: PIXI.Container; index: number } | undefined;
  private readonly width: number;
  private readonly height: number;
  private x: number;
  private y: number;
  private scale = 1;
  private placedByFern = false;
  private viewport: Pick<ViewportTransform, 'offsetX' | 'offsetY' | 'scale'> = { offsetX: 0, offsetY: 0, scale: 1 };

  constructor(readonly mesh: ReturnType<typeof litLayer>, private readonly layer: SceneLayerDef,
    private readonly lighting: SceneLighting, private readonly gripUV: readonly [number, number],
    private readonly emitter: { offsetX: number; offsetY: number }) {
    this.width = layer.width ?? mesh.texture.width;
    this.height = layer.height ?? mesh.texture.height;
    this.x = layer.offsetX ?? 0;
    this.y = layer.offsetY ?? 0;
  }

  get carried(): boolean {
    return this.groundSlot !== undefined;
  }

  get screenX(): number {
    return this.viewport.offsetX + (this.x + this.width * this.scale * 0.5) * this.viewport.scale;
  }

  setViewport(viewport: ViewportTransform, terrain: SceneTerrainProfile, groundExtension: number): void {
    this.viewport = viewport;
    this.handLayer.position.set(viewport.offsetX, viewport.offsetY);
    this.handLayer.scale.set(viewport.scale);
    if (this.carried) return;

    const homeX = (this.layer.offsetX ?? 0) + this.width / 2;
    const targetX = this.placedByFern ? this.x + this.width / 2
      : homeX + groundExtension * (this.layer.meadowPlacement?.extensionOffset ?? 0);
    const { minX, maxX } = terrain.getWalkBounds();
    const clampedX = Math.max(terrain.screenToCanonicalX(minX), Math.min(terrain.screenToCanonicalX(maxX), targetX));
    if (this.placedByFern && targetX === clampedX) return;

    const y = terrain.sampleCanonicalY(clampedX) - this.height;
    const homeInset = this.placedByFern ? 0
      : (this.layer.offsetY ?? 0) + this.height - terrain.sampleCanonicalY(homeX);
    this.place(clampedX - this.width / 2, y + homeInset, 1);
  }

  hitTest(screenX: number, screenY: number): boolean {
    const { offsetX, offsetY, scale } = this.viewport;
    const padding = 3;
    const x = (screenX - offsetX) / scale - this.x;
    const y = (screenY - offsetY) / scale - this.y;
    return x >= -padding && x <= this.width * this.scale + padding &&
      y >= -padding && y <= this.height * this.scale + padding;
  }

  pickUp(actorLayer: PIXI.Container): void {
    const parent = this.mesh.parent;
    if (this.carried || !parent) return;
    this.groundSlot = { parent, index: parent.getChildIndex(this.mesh) };
    actorLayer.addChild(this.handLayer);
    this.handLayer.addChild(this.mesh);
  }

  holdAtHand(screenX: number, screenY: number, fernHeight: number): void {
    if (!this.carried) return;
    const { offsetX, offsetY, scale } = this.viewport;
    const carryScale = Math.min(1, fernHeight * 0.38 / (this.height * scale));
    this.place(
      (screenX - offsetX) / scale - this.gripUV[0] * this.width * carryScale,
      (screenY - offsetY) / scale - this.gripUV[1] * this.height * carryScale,
      carryScale
    );
  }

  setDown(centerX: number, groundY: number): void {
    if (!this.groundSlot) return;
    const { parent, index } = this.groundSlot;
    parent.addChildAt(this.mesh, Math.min(index, parent.children.length));
    this.handLayer.removeFromParent();
    this.groundSlot = undefined;
    this.placedByFern = true;
    this.place(centerX - this.width * 0.5, groundY - this.height, 1);
  }

  private place(x: number, y: number, scale: number): void {
    if (this.x === x && this.y === y && this.scale === scale) return;
    this.x = x;
    this.y = y;
    this.scale = scale;
    placeSceneQuad(this.mesh.geometry, x, y, this.width * scale, this.height * scale);
    this.lighting.placeLocalLight(x + this.emitter.offsetX * scale, y + this.emitter.offsetY * scale);
  }
}
