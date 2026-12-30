/**
 * Sample mode: a drawn face whose skin really does change color with a made-up pulse. It replaces the
 * camera and nothing else, so everything after it is the same measurement a real face gets.
 */
export const SAMPLE_BPM = 72;
/** The second simulated person's heart, relative to the first. */
export const SECOND_OFFSET = 14;
const W = 854;
const H = 480;
const BACKDROP = '#485058';
const FACE = 420;
const TALL = 480;

const blob = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) =>
  Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);

function relief(x: number, y: number): number {
  const jaw = y > 0 ? 1 - 0.3 * y * y : 1;
  const r = (x / (0.7 * jaw)) ** 2 + (y / 0.95) ** 2;
  if (r >= 1) return -1;
  let z = Math.sqrt(1 - r) * 0.7;
  z += 0.3 * blob(x, y, 0, 0.12, 0.09, 0.26) + 0.16 * blob(x, y, 0, 0.29, 0.13, 0.07);
  z += 0.06 * (blob(x, y, -0.27, -0.21, 0.19, 0.05) + blob(x, y, 0.27, -0.21, 0.19, 0.05));
  z -= 0.1 * (blob(x, y, -0.27, -0.08, 0.15, 0.075) + blob(x, y, 0.27, -0.08, 0.15, 0.075));
  return z + 0.05 * blob(x, y, 0, 0.485, 0.17, 0.035) + 0.05 * blob(x, y, 0, 0.58, 0.14, 0.04);
}

type Colour = [number, number, number];
interface Look {
  skin: Colour;
  hair: Colour;
  shirt: Colour;
}
const LOOKS: Look[] = [
  { skin: [205, 155, 130], hair: [48, 34, 28], shirt: [60, 78, 110] },
  { skin: [158, 108, 82], hair: [26, 20, 20], shirt: [122, 70, 58] },
];

const NOISE = Float32Array.from({ length: 1 << 18 }, () => Math.sqrt(-2 * Math.log(Math.random() + 1e-9)) * Math.cos(6.28318 * Math.random()));

/** One simulated person, drawn with a transparent background. */
class SampleFace {
  readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private readonly base = new Float32Array(FACE * TALL * 3);
  /** How strongly the pulse shows in each pixel. */
  private readonly skin = new Float32Array(FACE * TALL);
  private phase = Math.random();

  constructor(look: Look) {
    this.canvas.width = FACE;
    this.canvas.height = TALL;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(FACE, TALL);
    for (let py = 0; py < TALL; py++) for (let px = 0; px < FACE; px++) this.paint(px, py, look);
  }

  private paint(px: number, py: number, look: Look): void {
    const s = 165;
    const x = (px - FACE / 2) / s;
    const y = (py - 215) / s;
    let c: number[] | null = null;
    let k = 0;
    if (Math.abs(x) < 0.4 && y > 0.6 && y < 1.4) c = look.skin.map((v) => v * 0.72);
    if (y > 1.15 + 0.35 * Math.min(1.3, Math.abs(x)) ** 2) c = look.shirt.map((v) => v + ((py >> 3) % 2 ? 14 : 0));
    if ((x / 0.8) ** 2 + ((y + 0.12) / 1.04) ** 2 < 1 && y < 0.2) c = look.hair;
    if (relief(x, y) >= 0) {
      const e = 0.01;
      const zx = (relief(x + e, y) - relief(x - e, y)) / (2 * e);
      const zy = (relief(x, y + e) - relief(x, y - e)) / (2 * e);
      const light = 0.42 + 0.62 * Math.max(0, (zx * 0.15 + zy * 0.35 + 0.92) / Math.hypot(zx, zy, 1));
      let f = look.skin.map((v) => v * light);
      k = 1;
      const mix = (o: Colour, a: number) => {
        f = f.map((v, q) => v * (1 - a) + o[q] * a);
        k *= 1 - a;
      };
      for (const ex of [-0.27, 0.27]) {
        const q = ((x - ex) / 0.13) ** 2 + ((y + 0.08) / 0.058) ** 2;
        if (q < 1) {
          mix([232, 228, 224], 1);
          const iris = Math.hypot(x - ex, y + 0.08);
          if (iris < 0.055) mix([70, 45, 30], 1);
          if (iris < 0.026) mix([10, 8, 8], 1);
        } else if (q < 1.5) mix([60, 38, 32], 0.75);
        if (Math.abs(x - ex) < 0.18 && Math.abs(y + 0.25 - 0.6 * (x - ex) ** 2) < 0.028) mix(look.hair, 0.85);
      }
      if ((x / 0.21) ** 2 + ((y - 0.53) / 0.075) ** 2 < 1) mix([170, 85, 82], 0.8);
      if (Math.abs(y - 0.53) < 0.008 && Math.abs(x) < 0.2) mix([80, 35, 35], 0.8);
      for (const nx of [-0.06, 0.06]) if (((x - nx) / 0.035) ** 2 + ((y - 0.345) / 0.018) ** 2 < 1) mix([60, 30, 25], 0.8);
      c = f;
      if (y < -0.72 + 0.1 * x * x) {
        c = look.hair;
        k = 0;
      }
    }
    const i = py * FACE + px;
    if (c) this.base.set(c, i * 3);
    this.img.data[i * 4 + 3] = c ? 255 : 0;
    this.skin[i] = k;
  }

  draw(dt: number, bpm: number): void {
    this.phase += (bpm / 60) * dt;
    const p = 2 * Math.PI * this.phase;
    const beat = 0.005 * (Math.cos(p) + 0.35 * Math.cos(2 * p - 0.9));
    const { base, skin, img } = this;
    let q = (Math.random() * NOISE.length) | 0;
    for (let k = 0, i = 0, j = 0; k < skin.length; k++, i += 3, j += 4) {
      if (!img.data[j + 3]) continue;
      // Blood absorbs green most, blue less and red least.
      const a = beat * skin[k];
      const grain = 2.5;
      img.data[j] = base[i] * (1 - 0.43 * a) + grain * NOISE[q++ & (NOISE.length - 1)] + 0.5;
      img.data[j + 1] = base[i + 1] * (1 - a) + grain * NOISE[q++ & (NOISE.length - 1)] + 0.5;
      img.data[j + 2] = base[i + 2] * (1 - 0.69 * a) + grain * NOISE[q++ & (NOISE.length - 1)] + 0.5;
    }
    this.ctx.putImageData(img, 0, 0);
  }
}

export class SampleCamera {
  /** Heart rate of the first simulated person. The second is SECOND_OFFSET faster. */
  bpm = SAMPLE_BPM;
  /** Moves the simulated heart rate over time (seconds since it was set), for sessions where a heart should change. */
  private script: ((s: number) => number) | null = null;
  private scriptFrom = 0;
  /** Moves the mouth, for a simulated talk. */
  talking = false;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly faces = [new SampleFace(LOOKS[0])];
  private count = 1;
  private last = performance.now();
  private timer = 0;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
  }

  open(): MediaStream {
    this.draw();
    this.timer = window.setInterval(() => this.draw(), 1000 / 30);
    return this.canvas.captureStream(30);
  }

  close(): void {
    clearInterval(this.timer);
  }

  play(script: ((s: number) => number) | null): void {
    this.script = script;
    this.scriptFrom = performance.now() / 1000;
  }

  /** One person or two. */
  show(count: 1 | 2): void {
    this.count = count;
    if (count === 2) this.faces[1] ??= new SampleFace(LOOKS[1]);
  }

  get scripted(): boolean {
    return this.script !== null;
  }

  rateOf(person: number): number {
    return this.bpm + person * SECOND_OFFSET;
  }

  private draw(): void {
    const now = performance.now();
    const dt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    const t = now / 1000;
    if (this.script) this.bpm = Math.min(130, Math.max(50, this.script(t - this.scriptFrom)));
    const { ctx } = this;
    ctx.fillStyle = BACKDROP;
    ctx.fillRect(0, 0, W, H);
    const w = (f: number, p: number) => Math.sin(2 * Math.PI * f * t + p);
    for (let i = 0; i < this.count; i++) {
      this.faces[i].draw(dt, this.rateOf(i));
      // Sitting people sway a little and rise as they breathe in.
      const x = 4 * w(0.07, i) + 2 * w(0.23, 2 + i);
      const y = 1.5 * w(0.31, 3 + i) + 2.5 * w(0.23, i);
      const k = this.count === 2 ? 0.86 : 1;
      const mid = this.count === 2 ? W * (i ? 0.27 : 0.73) : W / 2;
      ctx.drawImage(this.faces[i].canvas, mid - (FACE * k) / 2 + x, H - TALL * k + 6 + y, FACE * k, TALL * k);
      if (this.talking && i === 0) {
        const open = Math.max(0, 0.5 + 0.4 * w(2.7, 0) + 0.4 * w(4.3, 1)) * Math.max(0, Math.min(1, 1.2 + 1.6 * w(0.19, 0)));
        ctx.fillStyle = 'rgb(58,24,26)';
        ctx.beginPath();
        ctx.ellipse(mid + x, H - TALL * k + 6 + y + 303 * k, 25 * k, 1 + 9 * k * open, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
