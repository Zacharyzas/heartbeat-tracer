import type { Engine } from '../engine';
import { Waveform } from '../render/waveform';
import { powerSpectrum } from '../signal/dsp';
import { HR_HI, HR_LO, RATE } from '../signal/heartRate';
import { skinPolygons } from '../vision/regions';
import { CROP } from '../vision/sampler';
import { $, el, setText, type View } from './dom';

const STEPS = [
  {
    id: 'skin',
    title: 'Find the skin',
    text: 'A face tracker running on this device follows 478 points on your face. The app keeps the skin and ignores your eyes, brows and lips, because they move.',
    label: 'The skin being read, live',
  },
  {
    id: 'colour',
    title: 'Average the color',
    text: 'Thousands of pixels become one red, one green and one blue number, 30 times a second. Each heartbeat pushes blood into your skin, and blood soaks up green light. The dip is usually under 1%, too small to see.',
    label: 'Red, green and blue over the last 8 seconds, as % change',
  },
  {
    id: 'pulse',
    title: 'Cancel out light and movement',
    text: 'A shadow or a nod changes all three colors by about the same share. Blood changes them by different amounts. A method called POS combines the colors so the shared changes cancel and the pulse is left.',
    label: 'The pulse',
  },
  {
    id: 'rhythm',
    title: 'Find the rhythm',
    text: 'A Fourier transform splits the pulse into every possible speed and shows how strong each one is. A real heartbeat stands up as a tall peak, often with a small echo at double the speed. Noise is spread out.',
    label: 'Strength of each heart rate, from 42 to 210 BPM',
  },
  {
    id: 'answer',
    title: 'Check before answering',
    text: 'The peak has to stand out from the noise, last for several seconds, and show up in at least two areas of your face. If it doesn’t, you get a tip instead of a number.',
    label: '',
  },
];

/** The whole method, one step at a time, running on the viewer's own face. */
export class HowView implements View {
  readonly el = el(
    'section',
    'view how',
    `<div class="how-head"><h1>How it works</h1>
       <p class="how-lede">This is the real calculation, not an animation. Every picture below is being computed from your camera right now.</p>
       <div class="how-start"><button type="button" class="button primary" data-source="camera">Start camera</button>
         <button type="button" class="button" data-source="sample">Try a sample face</button><p role="status"></p></div></div>
     <ol class="how-steps">${STEPS.map(
       (s) => `<li><div><h2>${s.title}</h2><p>${s.text}</p></div>
         <figure data-id="${s.id}">${
           s.id === 'answer'
             ? '<p class="how-answer"><strong>––</strong> <span>BPM</span></p><p class="how-verdict"></p>'
             : `<canvas role="img" aria-label="${s.label}"></canvas><figcaption>${s.label}</figcaption>`
         }</figure></li>`,
     ).join('')}</ol>
     <p class="how-more">The method is called remote photoplethysmography. Read more in the <a href="https://github.com/Zacharyzas/heartbeat-tracer#how-it-works" target="_blank" rel="noopener noreferrer">project notes on GitHub</a>.</p>`,
  );
  private readonly lede = $(this.el, '.how-lede');
  private readonly cta = $(this.el, '.how-start');
  private readonly status = $(this.el, '.how-start p');
  private readonly answer = $(this.el, '.how-answer strong');
  private readonly verdict = $(this.el, '.how-verdict');
  private readonly wave: Waveform;
  private drawn = -1;

  constructor(
    private readonly engine: Engine,
    private readonly onReady: () => void,
  ) {
    this.wave = new Waveform(this.canvas('pulse'), engine.pulse);
    this.cta.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => void this.start(b.dataset.source as 'camera' | 'sample')));
  }

  private canvas(id: string): HTMLCanvasElement {
    return $<HTMLCanvasElement>(this.el, `[data-id="${id}"] canvas`);
  }

  private async start(source: 'camera' | 'sample'): Promise<void> {
    const buttons = this.cta.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    setText(this.status, 'Starting…');
    try {
      await this.engine.start(source);
      setText(this.status, '');
      this.onReady();
    } catch (err) {
      setText(this.status, (err as Error).message);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }

  show(): void {}
  hide(): void {}

  update(now: number): void {
    const { running, pulse, sample } = this.engine;
    this.cta.hidden = running;
    this.el.classList.toggle('off', !running);
    setText(
      this.lede,
      !running
        ? 'Start the camera to watch every step run on your own face.'
        : `This is the real calculation, not an animation. Every picture below is being computed right now from ${sample ? 'the sample face' : 'your camera'}.`,
    );
    if (!running) {
      if (this.drawn !== -1) {
        this.el.querySelectorAll('canvas').forEach((c) => c.getContext('2d')!.clearRect(0, 0, c.width, c.height));
        setText(this.answer, '––');
        setText(this.verdict, '');
        this.drawn = -1;
      }
      return;
    }
    this.wave.draw(now);
    const { reading } = pulse;
    setText(this.answer, reading.bpm === null ? '––' : String(Math.round(reading.bpm)));
    setText(this.verdict, reading.bpm === null ? `${reading.title}. ${reading.hint}` : 'All checks passed.');
    if (this.engine.frameId === this.drawn) return;
    this.drawn = this.engine.frameId;
    this.drawSkin();
    this.drawColour();
    if (this.engine.frameId % 6 === 0) this.drawRhythm();
  }

  /** Sizes a canvas to its box and returns a context in CSS pixels. */
  private open(id: string): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
    const c = this.canvas(id);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  private drawSkin(): void {
    const o = this.open('skin');
    const { frame, sampler } = this.engine.pulse;
    if (!o || !frame) return;
    const { ctx, w, h } = o;
    const m = frame.sample.toCrop;
    const s = Math.min(w, h);
    ctx.translate(w / 2 + s / 2, (h - s) / 2);
    ctx.scale(-s / CROP, s / CROP); // mirrored, like the camera view
    ctx.globalAlpha = 0.16;
    ctx.drawImage(sampler.cropCanvas, 0, 0);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    const { landmarks } = frame;
    for (const poly of skinPolygons(landmarks)) {
      poly.forEach((v, i) => {
        const x = m.a * v.x + m.c * v.y + m.e;
        const y = m.b * v.x + m.d * v.y + m.f;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.closePath();
    }
    ctx.clip();
    ctx.drawImage(sampler.cropCanvas, 0, 0);
  }

  private drawColour(): void {
    const o = this.open('colour');
    const { log } = this.engine.pulse;
    if (!o || log.length < 30) return;
    const { ctx, w, h } = o;
    const end = log[log.length - 1][0];
    const rows = log.slice(-300).filter((r) => r[0] > end - 8);
    const lines = [0, 1, 2].map((c) => {
      const v = rows.map((r) => r[1 + c] + r[4 + c] + r[7 + c]);
      const mean = v.reduce((a, b) => a + b, 0) / v.length || 1;
      return v.map((x) => (x / mean - 1) * 100);
    });
    const top = Math.max(0.4, ...lines.flat().map(Math.abs));
    ctx.font = "13px 'Instrument Sans Variable', sans-serif";
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    lines.forEach((line, c) => {
      const mid = (h * (c + 0.5)) / 3;
      ctx.strokeStyle = ['#ff7a5e', '#8fd08a', '#7fb2ff'][c];
      ctx.beginPath();
      line.forEach((v, i) => {
        const x = w - 4 - ((end - rows[i][0]) / 8) * (w - 4);
        const y = mid - (v / top) * (h / 6) * 0.9;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    });
    ctx.fillStyle = getComputedStyle(this.el).getPropertyValue('--muted');
    ctx.fillText(`±${top.toFixed(1)}%`, 12, 20);
  }

  private drawRhythm(): void {
    const o = this.open('rhythm');
    const { wave, reading } = this.engine.pulse;
    if (!o || !wave) return;
    const { ctx, w, h } = o;
    const { power, df } = powerSpectrum(wave.samples, RATE, 2048);
    const lo = HR_LO * 60;
    const hi = HR_HI * 60;
    const n = Math.max(24, Math.floor(w / 9));
    const at = (bpm: number) => {
      const j = bpm / 60 / df;
      const k = Math.floor(j);
      return power[k] * (1 - j + k) + power[k + 1] * (j - k);
    };
    const bars = Array.from({ length: n }, (_, i) => Math.sqrt(at(lo + ((i + 0.5) / n) * (hi - lo))));
    const top = Math.max(...bars) || 1;
    const floor = h - 22;
    const X = (bpm: number) => ((bpm - lo) / (hi - lo)) * w;
    bars.forEach((v, i) => {
      const bpm = lo + ((i + 0.5) / n) * (hi - lo);
      const hit = reading.bpm !== null && Math.abs(bpm - reading.bpm) < 7;
      ctx.fillStyle = hit ? '#ff5a3c' : 'rgba(150,130,126,.5)';
      const tall = Math.max(2, (v / top) * (floor - 26));
      ctx.fillRect((i * w) / n + 1, floor - tall, w / n - 2, tall);
    });
    ctx.fillStyle = getComputedStyle(this.el).getPropertyValue('--muted');
    ctx.font = "13px 'Instrument Sans Variable', sans-serif";
    ctx.textAlign = 'center';
    for (const v of [60, 90, 120, 150, 180]) ctx.fillText(String(v), X(v), h - 5);
    if (reading.bpm !== null) {
      ctx.fillStyle = getComputedStyle(this.el).getPropertyValue('--bone');
      ctx.font = "600 15px 'Instrument Sans Variable', sans-serif";
      ctx.fillText(`${Math.round(reading.bpm)} BPM`, Math.max(34, X(reading.bpm)), 15);
    }
  }
}
