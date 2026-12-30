import { relief } from './heroFace';

const ROWS = 40;
const COLS = 56;
/** x and y of the face centre as a share of the picture; size as a share of its height; how far they look around. */
const SEATS: [number, number, number, number][] = [
  [0.14, 0.3, 0.3, 0.9], [0.37, 0.27, 0.3, 0.4], [0.62, 0.28, 0.3, 0.6], [0.86, 0.3, 0.3, 1],
  [0.02, 0.62, 0.44, 0.7], [0.26, 0.6, 0.44, 0.3], [0.5, 0.63, 0.46, 0.25], [0.75, 0.6, 0.44, 0.5], [0.99, 0.62, 0.44, 0.8],
];

/** Phones are tall and narrow: three people fill the room. */
const NARROW: typeof SEATS = [[0.24, 0.3, 0.34, 0.8], [0.76, 0.3, 0.34, 0.6], [0.4, 0.66, 0.46, 0.3]];

/** A room full of faces made of trace lines, all looking at the speaker. */
export class Audience {
  private readonly map: Float32Array[] = [];
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private ink = '214,196,186';

  constructor(private readonly canvas: HTMLCanvasElement) {
    for (let r = 0; r < ROWS; r++) {
      const y = -1.05 + (2.1 * r) / (ROWS - 1);
      this.map.push(Float32Array.from({ length: COLS + 1 }, (_, c) => relief(-0.85 + (1.7 * c) / COLS, y)));
    }
  }

  draw(now: number): void {
    const { canvas } = this;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.ink = document.body.classList.contains('lit') ? '70,50,48' : '214,196,186';
    ctx.fillStyle = getComputedStyle(canvas).backgroundColor;
    const narrow = w < h * 1.2;
    (narrow ? NARROW : SEATS).forEach(([x, y, size, restless], i, all) =>
      this.face(ctx, x * w, y * h, (size * h) / 2, restless, this.still ? i : now + i * 7.3, y > 0.5 || all.length < 4 ? 0.85 : 0.42),
    );
  }

  private face(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, restless: number, t: number, bright: number): void {
    // Mostly they look straight ahead. Now and then someone glances away.
    const glance = Math.max(0, Math.sin(t * 0.23) - 0.8) * 5 * Math.sin(t * 0.05 + x);
    const turn = 0.08 * Math.sin(t * 0.4) + 0.4 * restless * glance;
    const nod = 0.02 * Math.sin(t * 0.9) * s;
    ctx.lineWidth = 1.1;
    for (let r = 0; r < ROWS; r++) {
      const v = r / (ROWS - 1);
      const row = this.map[r];
      ctx.beginPath();
      let open = false;
      for (let c = 0; c <= COLS; c++) {
        const z = row[c];
        // Only the face itself: the flat floor around it would hide the neighbours.
        if (z <= 0) {
          open = false;
          continue;
        }
        const px = x + (-0.85 + (1.7 * c) / COLS + z * turn) * s;
        const py = y + (v - 0.5) * 2.1 * s - z * s * 0.3 + nod;
        if (open) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
        open = true;
      }
      ctx.fill();
      ctx.strokeStyle = `rgba(${this.ink},${bright * Math.sin(Math.PI * Math.min(0.97, Math.max(0.03, v))) ** 0.6})`;
      ctx.stroke();
    }
    // Open eyes on you, with a blink every few seconds.
    const blink = Math.min(1, Math.abs(((t * 0.23) % 1) - 0.5) * 60);
    for (const side of [-1, 1]) {
      const ex = x + (side * 0.27 + 0.36 * turn) * s;
      const ey = y - 0.15 * s + nod;
      ctx.beginPath();
      ctx.ellipse(ex, ey, 0.105 * s, Math.max(0.008, 0.05 * blink) * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(${this.ink},${bright})`;
      ctx.stroke();
      if (blink < 0.5) continue;
      ctx.beginPath();
      ctx.arc(ex + 0.06 * turn * s, ey, 0.034 * s, 0, Math.PI * 2);
      ctx.save();
      ctx.fillStyle = `rgba(${this.ink},${bright})`;
      ctx.fill();
      ctx.restore();
    }
  }
}
