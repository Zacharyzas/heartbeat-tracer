/** Landing illustration: a face drawn entirely out of trace lines, with a pulse travelling through it. */
const blob = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) =>
  Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);

export function relief(x: number, y: number): number {
  const jaw = y > 0 ? 1 - 0.3 * y * y : 1;
  const r = (x / (0.66 * jaw)) ** 2 + (y / 0.95) ** 2;
  if (r >= 1.25) return 0;
  const head = Math.sqrt(Math.max(0, 1 - r)) * 0.62;
  let z = head;
  z += 0.34 * blob(x, y, 0, 0.12, 0.085, 0.26) + 0.2 * blob(x, y, 0, 0.29, 0.13, 0.07);
  z += 0.11 * (blob(x, y, -0.27, -0.21, 0.19, 0.05) + blob(x, y, 0.27, -0.21, 0.19, 0.05));
  z -= 0.3 * (blob(x, y, -0.27, -0.08, 0.16, 0.08) + blob(x, y, 0.27, -0.08, 0.16, 0.08));
  z += 0.15 * (blob(x, y, -0.27, -0.08, 0.085, 0.04) + blob(x, y, 0.27, -0.08, 0.085, 0.04));
  z += 0.17 * blob(x, y, 0, 0.485, 0.17, 0.035) + 0.17 * blob(x, y, 0, 0.58, 0.14, 0.04);
  z -= 0.2 * blob(x, y, 0, 0.532, 0.19, 0.016);
  z += 0.1 * blob(x, y, 0, 0.8, 0.14, 0.08);
  z += 0.07 * (blob(x, y, -0.36, 0.2, 0.14, 0.16) + blob(x, y, 0.36, 0.2, 0.14, 0.16));
  return Math.max(0, z);
}

const ROWS = 62;
const COLS = 150;

export class HeroFace {
  private readonly map: Float32Array[] = [];
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly canvas: HTMLCanvasElement) {
    for (let r = 0; r < ROWS; r++) {
      const y = -1.12 + (2.24 * r) / (ROWS - 1);
      this.map.push(Float32Array.from({ length: COLS + 1 }, (_, c) => relief(-1.25 + (2.5 * c) / COLS, y)));
    }
  }

  draw(now: number): void {
    const { canvas } = this;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const s = Math.min(w / 2.5, h / 2.5);
    const t = this.still ? 0.2 : now;
    const phase = (t * 66) / 60;
    const turn = this.still ? 0.12 : Math.sin(t * 0.35) * 0.16;

    ctx.lineWidth = 1.3;
    for (let r = 0; r < ROWS; r++) {
      const row = this.map[r];
      const v = r / (ROWS - 1);
      // Blood arrives from the neck, so the wave travels upwards.
      const p = (((phase - (1 - v) * 0.35) % 1) + 1) % 1;
      const flush = Math.exp(-p * 4.5) * Math.min(1, p * 14);
      const base = h / 2 + (v - 0.5) * 2.24 * s + 0.12 * s;
      ctx.beginPath();
      for (let c = 0; c <= COLS; c++) {
        const z = row[c];
        const px = w / 2 + (-1.25 + (2.5 * c) / COLS + z * turn) * s;
        const py = base - z * s * (0.3 + 0.022 * flush);
        if (c) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      // Fill with the page colour so nearer lines hide the ones behind.
      ctx.fillStyle = '#130c0f';
      ctx.fill();
      const edge = Math.sin(Math.PI * v) ** 0.6;
      const g = ctx.createLinearGradient(w / 2 - 1.25 * s, 0, w / 2 + 1.25 * s, 0);
      const tone = `${Math.round(214 + 41 * flush)},${Math.round(196 - 96 * flush)},${Math.round(186 - 114 * flush)}`;
      g.addColorStop(0, `rgba(${tone},0)`);
      g.addColorStop(0.24, `rgba(${tone},${(0.5 + 0.4 * flush) * edge})`);
      g.addColorStop(0.5, `rgba(${tone},${(0.8 + 0.2 * flush) * edge})`);
      g.addColorStop(0.76, `rgba(${tone},${(0.5 + 0.4 * flush) * edge})`);
      g.addColorStop(1, `rgba(${tone},0)`);
      ctx.strokeStyle = g;
      ctx.stroke();
    }
  }
}
