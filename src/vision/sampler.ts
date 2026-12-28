import type { RGB } from '../signal/heartRate';
import { LEFT_EYE, LIPS, OVAL, pick, RIGHT_EYE, skinPolygons, type Point } from './regions';

/** Side of the face-locked crop, in pixels. */
export const CROP = 192;
/** The crop is averaged into GRID x GRID cells. */
export const GRID = 24;
const CELL = CROP / GRID;
export const MASK = CROP / 2;

/** Maps video pixels to crop pixels: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface FaceSample {
  /** Mean colour of forehead, right side, left side. */
  regions: (RGB | null)[];
  /** GRID*GRID*3 mean colours, valid where `coverage` > 0. */
  cells: Float32Array;
  /** Share of each cell that is usable skin, 0..1. */
  coverage: Float32Array;
  toCrop: Affine;
  luma: number;
  clipped: number;
}

function context(size: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c.getContext('2d', { willReadFrequently: true })!;
}

/**
 * Reads skin colour from the video. The crop follows the face's position, size and tilt, so a given
 * cell always looks at the same patch of skin even when the head drifts.
 */
export class FaceSampler {
  private readonly crop = context(CROP);
  private readonly maskCtx = context(MASK);
  private readonly regionCtx = context(MASK);
  private pose: { x: number; y: number; size: number; angle: number } | null = null;
  private skin = new Uint8Array(MASK * MASK);
  private region = new Uint8Array(MASK * MASK);
  private readonly cells = new Float32Array(GRID * GRID * 3);
  private readonly coverage = new Float32Array(GRID * GRID);
  private frame = 0;

  /** White-on-black skin mask, for the renderer. */
  get maskCanvas(): HTMLCanvasElement {
    return this.maskCtx.canvas;
  }

  /** The face-locked picture the colors are read from, for display. */
  get cropCanvas(): HTMLCanvasElement {
    return this.crop.canvas;
  }

  reset(): void {
    this.pose = null;
    this.frame = 0;
  }

  private follow(p: Point[]): Affine {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const i of OVAL) {
      x0 = Math.min(x0, p[i].x);
      x1 = Math.max(x1, p[i].x);
      y0 = Math.min(y0, p[i].y);
      y1 = Math.max(y1, p[i].y);
    }
    const next = {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      size: Math.max(x1 - x0, y1 - y0) * 1.12,
      angle: Math.atan2(p[263].y - p[33].y, p[263].x - p[33].x),
    };
    if (!this.pose) this.pose = next;
    else {
      // Heavy smoothing when still (hides landmark jitter), light when really moving.
      const gap = (Math.hypot(next.x - this.pose.x, next.y - this.pose.y) + Math.abs(next.size - this.pose.size)) / next.size;
      const k = Math.min(1, Math.max(0.2, gap * 20));
      const o = this.pose;
      this.pose = {
        x: o.x + (next.x - o.x) * k,
        y: o.y + (next.y - o.y) * k,
        size: o.size + (next.size - o.size) * k,
        angle: o.angle + (next.angle - o.angle) * k,
      };
    }
    const { x, y, size, angle } = this.pose;
    const s = CROP / size;
    const a = s * Math.cos(angle);
    const c = s * Math.sin(angle);
    const b = -c;
    const d = a;
    return { a, b, c, d, e: CROP / 2 - a * x - c * y, f: CROP / 2 - b * x - d * y };
  }

  private paintMasks(p: Point[], m: Affine): void {
    const k = MASK / CROP;
    const q = p.map((v) => ({ x: (m.a * v.x + m.c * v.y + m.e) * k, y: (m.b * v.x + m.d * v.y + m.f) * k }));
    const fill = (ctx: CanvasRenderingContext2D, pts: Point[], colour: string) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      pts.forEach((v, i) => (i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)));
      ctx.closePath();
      ctx.fill();
    };
    fill(this.maskCtx, [{ x: 0, y: 0 }, { x: MASK, y: 0 }, { x: MASK, y: MASK }, { x: 0, y: MASK }], '#000');
    fill(this.maskCtx, pick(q, OVAL), '#fff');
    for (const hole of [RIGHT_EYE, LEFT_EYE, LIPS]) fill(this.maskCtx, pick(q, hole), '#000');

    this.regionCtx.globalCompositeOperation = 'source-over';
    fill(this.regionCtx, [{ x: 0, y: 0 }, { x: MASK, y: 0 }, { x: MASK, y: MASK }, { x: 0, y: MASK }], '#000');
    this.regionCtx.globalCompositeOperation = 'lighter';
    skinPolygons(q).forEach((poly, i) => fill(this.regionCtx, poly, ['#f00', '#0f0', '#00f'][i]));

    const skin = this.maskCtx.getImageData(0, 0, MASK, MASK).data;
    const reg = this.regionCtx.getImageData(0, 0, MASK, MASK).data;
    for (let i = 0, j = 0; i < this.skin.length; i++, j += 4) {
      this.skin[i] = skin[j] > 200 ? 1 : 0;
      this.region[i] = reg[j] > 200 ? 1 : reg[j + 1] > 200 ? 2 : reg[j + 2] > 200 ? 3 : 0;
    }
  }

  sample(video: HTMLVideoElement, landmarks: Point[]): FaceSample {
    const m = this.follow(landmarks);
    // The crop is locked to the face, so the masks only need an occasional refresh.
    if (this.frame++ % 3 === 0) this.paintMasks(landmarks, m);

    const ctx = this.crop;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, CROP, CROP);
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    // Average all the camera's pixels when shrinking, instead of skipping some.
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
    const px = ctx.getImageData(0, 0, CROP, CROP).data;

    const { cells, coverage } = this;
    cells.fill(0);
    coverage.fill(0);
    const sum = new Float64Array(16);
    let clipped = 0;
    let seen = 0;
    for (let y = 0; y < CROP; y++) {
      const my = (y >> 1) * MASK;
      const cy = Math.floor(y / CELL) * GRID;
      for (let x = 0; x < CROP; x++) {
        const mi = my + (x >> 1);
        if (!this.skin[mi]) continue;
        const i = (y * CROP + x) * 4;
        const r = px[i];
        const g = px[i + 1];
        const b = px[i + 2];
        seen++;
        // Glare carries no pulse: the channel is pinned at its maximum.
        if (r > 253 || g > 253 || b > 253) {
          clipped++;
          continue;
        }
        const c = cy + Math.floor(x / CELL);
        cells[c * 3] += r;
        cells[c * 3 + 1] += g;
        cells[c * 3 + 2] += b;
        coverage[c]++;
        const k = this.region[mi] * 4;
        if (k) {
          sum[k] += r;
          sum[k + 1] += g;
          sum[k + 2] += b;
          sum[k + 3]++;
        }
      }
    }

    let luma = 0;
    let total = 0;
    for (let c = 0; c < coverage.length; c++) {
      const n = coverage[c];
      if (!n) continue;
      luma += 0.299 * cells[c * 3] + 0.587 * cells[c * 3 + 1] + 0.114 * cells[c * 3 + 2];
      total += n;
      cells[c * 3] /= n;
      cells[c * 3 + 1] /= n;
      cells[c * 3 + 2] /= n;
      coverage[c] = n / (CELL * CELL);
    }

    const regions = [1, 2, 3].map((k): RGB | null => {
      const n = sum[k * 4 + 3];
      return n > 60 ? [sum[k * 4] / n, sum[k * 4 + 1] / n, sum[k * 4 + 2] / n] : null;
    });
    return { regions, cells, coverage, toCrop: m, luma: total ? luma / total : 0, clipped: seen ? clipped / seen : 0 };
  }
}
