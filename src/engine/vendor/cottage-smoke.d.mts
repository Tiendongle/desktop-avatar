export interface SmokeParticle {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  variant: number;
  alpha: number;
}

export const defaults: { max: number };

export class ChimneySmoke {
  reset(): void;
  update(dt: number): SmokeParticle[];
}

export function makeSmokeTextures(): HTMLCanvasElement[];
