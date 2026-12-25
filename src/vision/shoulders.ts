import type { Point } from './regions';

const W = 72;
const H = 40;

/**
 * Measures how far the shoulders move up or down between frames, using the brightness gradient
 * inside a fixed window under the chin (a one-axis Lucas-Kanade step). No second AI model needed.
 */
export class ShoulderTracker {
  private readonly ctx: CanvasRenderingContext2D;
  private prev: Float32Array | null = null;
  private box: { x: number; y: number; w: number; h: number; faceW: number; chin: Point } | null = null;

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.ctx = c.getContext('2d', { willReadFrequently: true })!;
  }

  reset(): void {
    this.prev = null;
    this.box = null;
  }

  /** Vertical step since the previous frame in face widths, positive = down. 0 if shoulders are out of view. */
  step(video: HTMLVideoElement, landmarks: Point[]): number {
    const chin = landmarks[152];
    const faceW = Math.hypot(landmarks[454].x - landmarks[234].x, landmarks[454].y - landmarks[234].y);
    const old = this.box;
    // The window stays put while you sit still, and moves only if you do.
    if (!old || Math.hypot(chin.x - old.chin.x, chin.y - old.chin.y) > 0.25 * faceW) {
      const y = chin.y + 0.12 * faceW;
      const x = Math.max(0, chin.x - 1.3 * faceW);
      const w = Math.min(video.videoWidth, chin.x + 1.3 * faceW) - x;
      const h = Math.min(video.videoHeight - y, faceW);
      this.prev = null;
      this.box = { x, y, w, h, faceW, chin };
      return 0;
    }
    if (old.h < 0.15 * old.faceW || old.w <= 0) return 0;

    this.ctx.drawImage(video, old.x, old.y, old.w, old.h, 0, 0, W, H);
    const px = this.ctx.getImageData(0, 0, W, H).data;
    const cur = new Float32Array(W * H);
    for (let i = 0; i < cur.length; i++) cur[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    const prev = this.prev;
    this.prev = cur;
    if (!prev) return 0;

    let num = 0;
    let den = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const gy = (cur[i + W] - cur[i - W] + prev[i + W] - prev[i - W]) / 4;
        num += gy * (cur[i] - prev[i]);
        den += gy * gy;
      }
    }
    if (den < W * H * 0.2) return 0; // plain shirt on plain wall: nothing to track
    const rows = -num / den;
    return Math.abs(rows) > 2 ? 0 : (rows * old.h) / H / old.faceW;
  }
}
