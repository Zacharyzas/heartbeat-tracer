import { now, type Engine } from '../engine';
import type { Stage } from '../render/stage';
import { breathAt, SESSION_S, verdict } from '../signal/session';
import { $, el, setText, type View } from './dom';
import { QualityMeter } from './meter';

type Step = 'intro' | 'before' | 'breathe' | 'after' | 'result';
const BASELINE_READINGS = 14; // about 7 s of good signal
/** Without a live reading, the recording itself is checked at these moments. */
const BASELINE_CHECKS = [15, 20, 30];
const AFTER_WINDOW_S = 12;

/** One minute of guided breathing with a before/after heart rate. */
export class CalmView implements View {
  readonly el = el(
    'section',
    'view calm',
    `<div class="calm-main">
       <canvas class="orb" aria-hidden="true"></canvas>
       <div class="calm-text">
         <h1></h1><p class="calm-sub"></p>
         <div class="calm-result" hidden>
           <div><span>Before</span><strong class="before"></strong></div>
           <svg viewBox="0 0 64 24" aria-hidden="true"><path d="M2 12h58M50 3l10 9-10 9"/></svg>
           <div><span>After</span><strong class="after"></strong></div>
         </div>
         <figure class="calm-chart" hidden><svg role="img" aria-label="Heart rate during the session"></svg><figcaption></figcaption></figure>
         <div class="calm-actions">
           <button type="button" class="button primary go">Begin</button>
           <button type="button" class="button quiet alt"></button>
         </div>
       </div>
     </div>
     <aside class="calm-side"><div class="calm-stage"></div><div class="calm-meter"></div></aside>`,
  );
  private step: Step = 'intro';
  private since = 0;
  private before: number | null = null;
  private after: number | null = null;
  private started = 0;
  private check = 0;
  private readonly title = $(this.el, 'h1');
  private readonly sub = $(this.el, '.calm-sub');
  private readonly go = $<HTMLButtonElement>(this.el, '.go');
  private readonly alt = $<HTMLButtonElement>(this.el, '.alt');
  private readonly orb = $<HTMLCanvasElement>(this.el, '.orb');
  private readonly meter: QualityMeter;

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    this.meter = new QualityMeter(engine);
    $(this.el, '.calm-meter').append(this.meter.el);
    this.go.addEventListener('click', () => this.enter('before'));
    this.alt.addEventListener('click', () => {
      if (this.step === 'before') this.enter('breathe');
      else if (this.step === 'result') location.hash = '#monitor';
      else this.enter('intro');
    });
  }

  show(): void {
    $(this.el, '.calm-stage').append(this.stage.el);
    this.enter('intro');
  }

  hide(): void {}

  private enter(step: Step): void {
    this.step = step;
    this.since = now();
    this.el.dataset.step = step;
    this.go.hidden = step !== 'intro' && step !== 'result';
    this.alt.hidden = step === 'intro' || step === 'before' || step === 'after';
    $(this.el, '.calm-result').hidden = step !== 'result';
    $(this.el, '.calm-chart').hidden = true;
    if (step === 'intro') {
      this.title.textContent = 'Calm Before the Test';
      this.sub.textContent = 'One minute of slow breathing before an exam or a presentation. You’ll see your heart rate from before and after.';
      this.go.textContent = 'Begin';
    }
    if (step === 'before') {
      this.before = this.after = null;
      this.check = 0;
      this.title.textContent = 'Just sit for a moment';
      this.alt.textContent = 'Start without a reading';
    }
    if (step === 'breathe') {
      this.started = this.since;
      this.sub.textContent = '';
      this.alt.textContent = 'End early';
    }
    if (step === 'after') {
      this.title.textContent = 'Stay as you are';
      this.sub.textContent = 'Taking your final reading.';
    }
    if (step === 'result') this.showResult();
  }

  private showResult(): void {
    const v = verdict(this.before, this.after);
    this.title.textContent = v.title;
    this.sub.textContent = v.text;
    const show = (n: number | null) => (n === null ? '––' : String(Math.round(n)));
    $(this.el, '.before').textContent = show(this.before);
    $(this.el, '.after').textContent = show(this.after);
    this.go.textContent = 'Go again';
    this.alt.textContent = 'Back to monitor';
    this.drawChart();
    this.go.focus({ preventScroll: true });
  }

  /** Heart rate over the minute. Gaps stay gaps. */
  private drawChart(): void {
    const pts = this.engine.pulse.readingsSince(this.started).map((g) => ({ x: g.t - this.started, y: g.bpm })).filter((p) => p.x <= SESSION_S);
    const fig = $(this.el, '.calm-chart');
    fig.hidden = pts.length < 20;
    if (fig.hidden) return;
    const lo = Math.floor(Math.min(...pts.map((p) => p.y)) / 5) * 5 - 2;
    const hi = Math.ceil(Math.max(...pts.map((p) => p.y)) / 5) * 5 + 2;
    const W = 560;
    const H = 130;
    const X = (x: number) => 34 + (x / SESSION_S) * (W - 40);
    const Y = (y: number) => 8 + ((hi - y) / (hi - lo)) * (H - 16);
    let d = '';
    pts.forEach((p, i) => (d += `${i && p.x - pts[i - 1].x < 2 ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`));
    const ticks = [lo + 2, hi - 2]
      .map((v) => `<line x1="34" x2="${W - 6}" y1="${Y(v)}" y2="${Y(v)}"/><text x="26" y="${Y(v) + 4}" text-anchor="end">${v}</text>`)
      .join('');
    const svg = $(fig, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `${ticks}<path d="${d}"/>`;
    $(fig, 'figcaption').textContent = 'Heart rate (BPM) over the minute';
  }

  update(t: number): void {
    this.meter.update();
    const elapsed = t - this.since;
    // Idle: wide open around the text, barely moving.
    let size = 1 + 0.03 * Math.sin(t * 0.8);
    let progress = 0;

    if (this.step === 'before') {
      const got = this.engine.pulse.readingsSince(this.since);
      const { reading } = this.engine;
      setText(this.sub, ['no-face', 'off-frame', 'too-dark', 'too-far'].includes(reading.status) ? `${reading.title}. ${reading.hint}` : 'Reading your starting heart rate. This takes up to 30 seconds.');
      this.alt.hidden = elapsed < 20;
      if (got.length >= BASELINE_READINGS) {
        this.before = this.engine.pulse.averageBpm(this.since, t);
        this.enter('breathe');
      } else if (elapsed >= BASELINE_CHECKS[this.check]) {
        this.check++;
        this.before = this.engine.pulse.measure(this.since, t);
        if (this.before !== null) this.enter('breathe');
      }
    } else if (this.step === 'breathe') {
      const b = breathAt(elapsed);
      size = 0.66 + 0.34 * b.size; // never smaller than the words inside it
      progress = Math.min(1, elapsed / SESSION_S);
      setText(this.title, b.phase === 'in' ? 'Breathe in' : 'Breathe out');
      setText(this.sub, String(b.count));
      if (elapsed >= SESSION_S) this.finish(t);
    } else if (this.step === 'after') {
      progress = 1;
      const v = this.engine.pulse.averageBpm(this.since, t, 8);
      if (v !== null || elapsed > 20) {
        this.after = v;
        this.enter('result');
      }
    }
    if (this.step !== 'result') this.drawOrb(size, progress);
  }

  private finish(t: number): void {
    this.after = this.engine.pulse.averageBpm(t - AFTER_WINDOW_S, t, 12) ?? this.engine.pulse.measure(t - 30, t);
    // Only ask for extra stillness if there is something to compare it with.
    this.enter(this.after === null && this.before !== null ? 'after' : 'result');
  }

  /** Nested trace lines that open and close like lungs, inside a ring that fills over the minute. */
  private drawOrb(size: number, progress: number): void {
    const c = this.orb;
    const s = Math.min(c.clientWidth, c.clientHeight);
    if (!s) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(s * dpr)) c.width = c.height = Math.round(s * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, s, s);
    const m = s / 2;
    const R = m - 8;
    const glow = ctx.createRadialGradient(m, m, 0, m, m, R * size);
    glow.addColorStop(0, 'rgba(134,201,207,.05)');
    glow.addColorStop(1, `rgba(134,201,207,${this.step === 'breathe' ? 0.3 * size - 0.04 : 0.08})`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(m, m, R * 0.9 * size, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 9; i++) {
      const f = 1 - (i / 9) ** 1.4 * 0.42;
      ctx.strokeStyle = `rgba(134,201,207,${(this.step === 'breathe' ? 0.9 : 0.4) * (1 - i / 9) ** 1.6})`;
      ctx.lineWidth = i ? 1.2 : 2.5;
      ctx.beginPath();
      ctx.arc(m, m, R * 0.9 * size * f, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.step === 'breathe' || this.step === 'after') {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3a2a30';
      ctx.beginPath();
      ctx.arc(m, m, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#ff9a82';
      ctx.beginPath();
      ctx.arc(m, m, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
    }
  }
}
