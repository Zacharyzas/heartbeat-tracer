import type { Conditions } from '../signal/quality';
import { OVAL, type Point } from './regions';
import type { FaceSample } from './sampler';

/** Facts about the whole picture rather than one face. */
export interface Room {
  /** Mean brightness of the whole frame 0..255 */
  luma: number;
  fps: number;
}

/** Judges one face's framing, lighting and movement. */
export class PoseWatch {
  private nose: { t: number; x: number; y: number; w: number }[] = [];

  reset(): void {
    this.nose = [];
  }

  check(t: number, p: Point[], s: FaceSample, w: number, h: number, room: Room): Conditions {
    const faceW = Math.hypot(p[454].x - p[234].x, p[454].y - p[234].y) || 1;
    // Bridge of the nose: rigid, so talking or smiling does not count as head motion.
    this.nose.push({ t, x: p[168].x, y: p[168].y, w: faceW });
    while (this.nose[0].t < t - 1) this.nose.shift();
    const range = (v: number[]) => Math.max(...v) - Math.min(...v);
    const travel = Math.hypot(range(this.nose.map((n) => n.x)), range(this.nose.map((n) => n.y)));
    const out = OVAL.filter((i) => p[i].x < 0 || p[i].x > w || p[i].y < 0 || p[i].y > h).length;
    const dx = (p[454].x - p[234].x) / faceW;
    const dy = (p[454].y - p[234].y) / faceW;
    const along = ((p[1].x - p[234].x) * dx + (p[1].y - p[234].y) * dy) / faceW;
    return {
      face: true,
      luma: s.luma,
      clipped: s.clipped,
      frameLuma: room.luma,
      size: faceW / h,
      offFrame: out > 3,
      yaw: Math.abs(along - 0.5),
      motion: (travel + range(this.nose.map((n) => n.w))) / faceW,
      fps: room.fps,
    };
  }
}
