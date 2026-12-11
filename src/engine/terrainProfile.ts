import * as PIXI from 'pixi.js';
import type {
  DeckLandingSeatDef,
  PointOfInterestDef,
  ResolvedPOI,
  TerrainSampler,
  TerrainSplineDef,
  ViewportTransform,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

interface GroundReflection {
  leftEdge: number;
  rightEdge: number;
  leftSpan: number;
  rightSpan: number;
}

export class FlatTerrainSampler implements TerrainSampler {
  private canvasWidth = 1280;
  private groundY = 280;
  private marginPx = 56;

  public setMetrics(width: number, height: number, displayHeight: number): void {
    this.canvasWidth = Math.max(240, width);
    this.groundY = height;
    this.marginPx = Math.max(36, Math.round(displayHeight * 0.42));
  }

  public getSurfaceY(_screenX: number): number {
    return this.groundY;
  }

  public getSlopeRad(_screenX: number, _facing: 1 | -1): number {
    return 0;
  }

  public getWalkBounds(): { minX: number; maxX: number } {
    const minX = this.marginPx;
    const maxX = Math.max(minX, this.canvasWidth - this.marginPx);
    return { minX, maxX };
  }

  public getPointsOfInterest(): ReadonlyArray<ResolvedPOI> {
    return [];
  }
}

export class SceneTerrainProfile implements TerrainSampler {
  private readonly points: Array<[number, number]>;
  private readonly slopes: number[];
  private readonly canonicalWalkBounds: [number, number];
  private readonly canonicalPOIs: PointOfInterestDef[];
  private readonly landingSeat: DeckLandingSeatDef | null;
  private groundExtension = 0;

  private viewport: ViewportTransform = {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    width: 1240,
    height: 120,
  };

  constructor(
    terrainDef: TerrainSplineDef,
    pointsOfInterest: PointOfInterestDef[],
    landingSeat: DeckLandingSeatDef | null = null,
    private readonly groundReflection?: GroundReflection
  ) {
    this.points = terrainDef.points.map(([x, y]) => [x, y]);
    this.canonicalWalkBounds = [...terrainDef.walkBounds] as [number, number];
    this.canonicalPOIs = pointsOfInterest.map((p) => ({ ...p }));
    this.landingSeat = landingSeat ? { ...landingSeat } : null;

    // Monotone cubic Hermite slopes (Fritsch-Carlson harmonic mean)
    this.slopes = this.points.map((pt, i) => {
      if (i === 0 || i === this.points.length - 1) return 0;
      const prev = this.points[i - 1];
      const next = this.points[i + 1];
      const l = (pt[1] - prev[1]) / Math.max(1e-6, pt[0] - prev[0]);
      const r = (next[1] - pt[1]) / Math.max(1e-6, next[0] - pt[0]);
      return l * r <= 0 ? 0 : (2 * l * r) / (l + r);
    });
  }

  public setViewport(viewport: ViewportTransform, groundExtension = 0): void {
    this.viewport = { ...viewport };
    this.groundExtension = groundExtension;
  }

  public screenToCanonicalX(screenX: number): number {
    const scale = Math.max(1e-4, this.viewport.scale);
    return (screenX - this.viewport.offsetX) / scale;
  }

  public canonicalToScreen(canonicalX: number, canonicalY: number): { x: number; y: number } {
    return {
      x: this.viewport.offsetX + canonicalX * this.viewport.scale,
      y: this.viewport.offsetY + canonicalY * this.viewport.scale,
    };
  }

  public sampleCanonicalY(canonicalX: number): number {
    const pts = this.points;
    if (pts.length === 0) return 0;
    canonicalX = this.reflectGroundX(canonicalX);
    if (canonicalX <= pts[0][0]) return pts[0][1] + this.getLandingSeatOffset(canonicalX);
    if (canonicalX >= pts[pts.length - 1][0]) {
      return pts[pts.length - 1][1] + this.getLandingSeatOffset(canonicalX);
    }

    let j = 1;
    while (j < pts.length - 1 && canonicalX > pts[j][0]) {
      j++;
    }
    const a = pts[j - 1];
    const b = pts[j];
    const h = Math.max(1e-6, b[0] - a[0]);
    const u = clamp((canonicalX - a[0]) / h, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;

    const baseY =
      (2 * u3 - 3 * u2 + 1) * a[1] +
      (u3 - 2 * u2 + u) * h * this.slopes[j - 1] +
      (-2 * u3 + 3 * u2) * b[1] +
      (u3 - u2) * h * this.slopes[j];

    return baseY + this.getLandingSeatOffset(canonicalX);
  }

  private reflectGroundX(x: number): number {
    if (!this.groundReflection) return x;
    const { leftEdge, rightEdge, leftSpan, rightSpan } = this.groundReflection;
    if (x >= leftEdge && x <= rightEdge) return x;
    const onLeft = x < leftEdge;
    const edge = onLeft ? leftEdge : rightEdge;
    const span = onLeft ? leftSpan : rightSpan;
    if (span <= 0) return edge;

    // Match the mirrored UV sampling in the ground layer shader.
    const phase = Math.abs(x - edge) % (2 * span);
    const inward = Math.min(phase, 2 * span - phase);
    return edge + (onLeft ? inward : -inward);
  }

  private getLandingSeatOffset(canonicalX: number): number {
    if (!this.landingSeat || this.landingSeat.offsetY === 0) return 0;
    const w = 1 - smoothstep((canonicalX - this.landingSeat.startX) / Math.max(1, this.landingSeat.spanX));
    return this.landingSeat.offsetY * w;
  }

  public getSurfaceY(screenX: number): number {
    const cx = this.screenToCanonicalX(screenX);
    const cy = this.sampleCanonicalY(cx);
    return this.viewport.offsetY + cy * this.viewport.scale;
  }

  public getSlopeRad(screenX: number, facing: 1 | -1): number {
    const eps = Math.max(1, 2 * this.viewport.scale);
    const yLeft = this.getSurfaceY(screenX - eps);
    const yRight = this.getSurfaceY(screenX + eps);
    return Math.atan2(facing * (yRight - yLeft), 2 * eps);
  }

  public getWalkBounds(): { minX: number; maxX: number } {
    const rawMin = this.viewport.offsetX + (this.canonicalWalkBounds[0] - this.groundExtension) * this.viewport.scale;
    const rawMax = this.viewport.offsetX + (this.canonicalWalkBounds[1] + this.groundExtension) * this.viewport.scale;
    const minX = clamp(rawMin, 16, Math.max(16, this.viewport.width - 16));
    const maxX = clamp(rawMax, minX, Math.max(minX, this.viewport.width - 16));
    return { minX, maxX };
  }

  public getPointsOfInterest(): ReadonlyArray<ResolvedPOI> {
    const bounds = this.getWalkBounds();
    return this.canonicalPOIs.map((poi) => ({
      id: poi.id,
      x: clamp(this.viewport.offsetX + this.getPointX(poi) * this.viewport.scale, bounds.minX, bounds.maxX),
      kind: poi.kind,
      weight: poi.weight,
    }));
  }

  private getPointX(poi: PointOfInterestDef): number {
    return poi.x + this.groundExtension * (poi.extensionOffset ?? 0);
  }

  public drawDebugGuide(graphics: PIXI.Graphics): void {
    graphics.clear();
    if (this.points.length === 0) return;

    const minX = this.points[0][0] - this.groundExtension;
    const maxX = this.points[this.points.length - 1][0] + this.groundExtension;
    const step = 4;

    graphics.moveTo(minX, this.sampleCanonicalY(minX));
    for (let x = minX + step; x <= maxX; x += step) {
      graphics.lineTo(x, this.sampleCanonicalY(x));
    }
    graphics.lineTo(maxX, this.sampleCanonicalY(maxX));
    graphics.stroke({ width: 1.5, color: 0xffca65, alpha: 0.92 });

    for (const poi of this.canonicalPOIs) {
      const x = this.getPointX(poi);
      graphics.circle(x, this.sampleCanonicalY(x), 2.5);
      graphics.fill({ color: 0x38bdf8, alpha: 0.9 });
    }
  }
}
