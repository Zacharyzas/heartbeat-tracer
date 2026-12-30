import { now, type Engine } from '../engine';
import { HeartRing } from '../render/heartRing';
import type { Stage } from '../render/stage';
import { breathAt, SESSION_S, verdict, type Nerves } from '../signal/session';
import { Baseline } from './baseline';
import { saveCard } from './card';
import { $, el, setText, type View } from './dom';
import { QualityMeter } from './meter';

type Step = 'intro' | 'before' | 'breathe' | 'after' | 'feel' | 'result';
const AFTER_WINDOW_S = 12;
/** The live line changes this rarely, so it informs without inviting anyone to stare at a number. */
const LIVE_EVERY_S = 5;

const scale = (name: string) =>
  `<div class="nerves" data-scale="${name}" role="group"><div class="nerves-row">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" aria-pressed="false">${n}</button>`).join('')}</div><p><span>Calm</span><span>Very nervous</span></p></div>`;

/** A few minutes of guided breathing in which every heartbeat draws a spike on a ring. */
export class CalmView implements View {
  readonly el = el(
    'section',
    'view calm',
    `<div class="calm-main">
       <canvas class="orb" role="img" aria-label="A ring that fills with one spike for every heartbeat"></canvas>
       <div class="calm-text">
         <h1></h1><p class="calm-sub"></p>
         ${scale('felt')}
         <div class="calm-length segmented" role="group" aria-label="Session length">${[1, 2, 3].map((m) => `<button type="button" data-min="${m}">${m} min</button>`).join('')}</div>
         <p class="calm-live"></p>
         ${scale('feel')}
         <div class="calm-result" hidden>
           <div><span>Before</span><strong class="before"></strong></div>
           <svg viewBox="0 0 64 24" aria-hidden="true"><path d="M2 12h58M50 3l10 9-10 9"/></svg>
           <div><span>After</span><strong class="after"></strong></div>
         </div>
         <p class="calm-felt" hidden></p>
         <div class="calm-actions">
           <button type="button" class="button primary go">Begin</button>
           <button type="button" class="button save" hidden>Save my ring</button>
           <button type="button" class="button quiet alt"></button>
         </div>
         <p class="calm-out" hidden>Before you go in, say it out loud: <strong>“I’m excited.”</strong> In lab studies, people who did that before a speech performed better than people who told themselves to calm down.</p>
         <p class="calm-help" hidden>If nerves get in your way most days, tell someone you trust, like a parent, a teacher or a school counselor.</p>
       </div>
     </div>
     <aside class="calm-side"><div class="calm-stage"></div><div class="calm-meter"></div></aside>`,
  );
  private step: Step = 'intro';
  private since = 0;
  private before: number | null = null;
  private after: number | null = null;
  private felt: Nerves = null;
  private feel: Nerves = null;
  private length = SESSION_S;
  private nextLive = 0;
  private readonly ring = new HeartRing();
  private readonly baseline: Baseline;
  private readonly title = $(this.el, 'h1');
  private readonly sub = $(this.el, '.calm-sub');
  private readonly live = $(this.el, '.calm-live');
  private readonly go = $<HTMLButtonElement>(this.el, '.go');
  private readonly save = $<HTMLButtonElement>(this.el, '.save');
  private readonly alt = $<HTMLButtonElement>(this.el, '.alt');
  private readonly orb = $<HTMLCanvasElement>(this.el, '.orb');
  private readonly meter: QualityMeter;

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    this.meter = new QualityMeter(engine);
    this.baseline = new Baseline(engine);
    $(this.el, '.calm-meter').append(this.meter.el);
    this.go.addEventListener('click', () => this.enter(this.step === 'result' ? 'intro' : 'before'));
    this.save.addEventListener('click', () => void saveCard(this.ring, { before: this.before, after: this.after, simulated: engine.sample !== null }));
    this.alt.addEventListener('click', () => {
      if (this.step === 'before') this.enter('breathe');
      else if (this.step === 'feel') this.enter('result');
      else if (this.step === 'result') location.hash = '#practice';
      else this.enter('intro');
    });
    this.el.querySelectorAll<HTMLElement>('[data-min]').forEach((b) => b.addEventListener('click', () => this.setLength(Number(b.dataset.min))));
    $(this.el, '[data-scale=felt]').setAttribute('aria-label', 'How nervous are you right now?');
    $(this.el, '[data-scale=feel]').setAttribute('aria-label', 'How nervous are you now?');
    this.el.querySelectorAll<HTMLElement>('[data-n]').forEach((b) =>
      b.addEventListener('click', () => {
        const n = Number(b.dataset.n);
        if (this.step === 'feel') {
          this.feel = n;
          this.enter('result');
        } else this.setFelt(n);
      }),
    );
    this.setLength(1);
  }

  private setLength(minutes: number): void {
    this.length = minutes * SESSION_S;
    this.el.querySelectorAll<HTMLElement>('[data-min]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.min) === minutes)));
  }

  private setFelt(n: Nerves): void {
    this.felt = n;
    this.el.querySelectorAll<HTMLElement>('[data-scale=felt] [data-n]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.n) === n)));
  }

  show(): void {
    $(this.el, '.calm-stage').append(this.stage.el);
    this.enter('intro');
  }

  hide(): void {
    this.engine.sample?.play(null);
  }

  private enter(step: Step): void {
    this.step = step;
    this.since = now();
    this.el.dataset.step = step;
    const { sample } = this.engine;
    this.go.hidden = step !== 'intro' && step !== 'result';
    this.alt.hidden = step === 'intro' || step === 'before' || step === 'after';
    this.save.hidden = step !== 'result' || !this.ring.beats;
    for (const [sel, when] of [['[data-scale=felt]', 'intro'], ['.calm-length', 'intro'], ['.calm-live', 'breathe'], ['[data-scale=feel]', 'feel'], ['.calm-result', 'result'], ['.calm-out', 'result'], ['.calm-help', 'result'], ['.calm-felt', 'result']]) {
      $(this.el, sel).hidden = step !== when;
    }
    if (step === 'intro') {
      this.before = this.after = this.feel = null;
      this.setFelt(null);
      this.title.textContent = 'Calm Before the Test';
      this.sub.textContent = 'How nervous are you right now?';
      this.go.textContent = 'Begin';
    }
    if (step === 'before') {
      // The simulated student starts out nervous, and calms down on a script once the breathing starts.
      sample?.play(() => 98);
      this.baseline.begin(this.since);
      this.title.textContent = 'Just sit for a moment';
      this.alt.textContent = 'Start without a reading';
    }
    if (step === 'breathe') {
      const { length } = this;
      sample?.play((s) => 98 - 20 * Math.min(1, s / (length * 0.85)));
      this.ring.begin(this.since, length, this.before);
      this.nextLive = this.since + 8;
      this.live.textContent = '';
      this.sub.textContent = '';
      this.alt.textContent = 'End early';
    }
    if (step === 'after') {
      this.title.textContent = 'Stay as you are';
      this.sub.textContent = 'Taking your final reading.';
    }
    if (step === 'feel') {
      this.title.textContent = 'How do you feel?';
      this.sub.textContent = 'How nervous are you now?';
      this.alt.textContent = 'Skip';
    }
    if (step === 'result') this.showResult();
  }

  private showResult(): void {
    const v = verdict(this.before, this.after, this.felt, this.feel);
    this.title.textContent = v.title;
    this.sub.textContent = v.text;
    const show = (n: number | null) => (n === null ? '––' : String(Math.round(n)));
    $(this.el, '.before').textContent = show(this.before);
    $(this.el, '.after').textContent = show(this.after);
    const felt = $(this.el, '.calm-felt');
    felt.hidden = this.felt === null || this.feel === null;
    felt.textContent = `Nerves, by your own rating: ${this.felt} before, ${this.feel} after`;
    this.go.textContent = 'Go again';
    this.alt.textContent = 'Practice a talk';
    this.go.focus({ preventScroll: true });
  }

  update(t: number): void {
    this.meter.update();
    const elapsed = t - this.since;
    const { pulse } = this.engine;
    let size = 1.02 + 0.02 * Math.sin(t * 0.8);

    if (this.step === 'before') {
      setText(this.sub, this.baseline.advice ?? 'Reading your starting heart rate. This takes up to 30 seconds.');
      this.alt.hidden = elapsed < 20;
      this.before = this.baseline.poll(t);
      if (this.before !== null) this.enter('breathe');
    } else if (this.step === 'breathe') {
      this.ring.collect(t, pulse);
      const b = breathAt(elapsed);
      size = 0.66 + 0.34 * b.size; // never smaller than the words inside it
      setText(this.title, b.phase === 'in' ? 'Breathe in' : 'Breathe out');
      setText(this.sub, String(b.count));
      this.showLive(t);
      if (elapsed >= this.length) {
        this.after = pulse.averageBpm(t - AFTER_WINDOW_S, t, 12) ?? pulse.measure(t - 30, t);
        // Only ask for extra stillness if there is something to compare it with.
        this.enter(this.after === null && this.before !== null ? 'after' : 'feel');
      }
    } else if (this.step === 'after') {
      this.ring.collect(t, pulse);
      const v = pulse.averageBpm(this.since, t, 8);
      if (v !== null || elapsed > 20) {
        this.after = v;
        this.enter('feel');
      }
    } else if (this.step === 'feel') this.ring.collect(t, pulse);
    this.drawOrb(size);
  }

  private showLive(t: number): void {
    if (t < this.nextLive) return;
    this.nextLive = t + LIVE_EVERY_S;
    const { bpm } = this.engine.pulse.reading;
    const down = bpm === null || this.before === null ? 0 : Math.round(this.before) - Math.round(bpm);
    setText(this.live, bpm === null ? '' : `${Math.round(bpm)} BPM${down >= 2 ? `, ${down} lower than when you started` : ''}`);
  }

  /** Nested trace lines that open and close like lungs, inside the heartbeat ring. */
  private drawOrb(size: number): void {
    const c = this.orb;
    const s = Math.min(c.clientWidth, c.clientHeight);
    if (!s) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(s * dpr)) c.width = c.height = Math.round(s * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, s, s);
    const m = s / 2;
    const R = m * 0.84;
    const active = this.step === 'breathe';
    if (this.step !== 'result') {
      const glow = ctx.createRadialGradient(m, m, 0, m, m, R * size);
      glow.addColorStop(0, 'rgba(134,201,207,.04)');
      glow.addColorStop(1, `rgba(134,201,207,${active ? 0.28 * size - 0.04 : 0.07})`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(m, m, R * 0.92 * size, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 7; i++) {
        const f = 1 - (i / 7) ** 1.4 * 0.36;
        ctx.strokeStyle = `rgba(134,201,207,${(active ? 0.85 : 0.35) * (1 - i / 7) ** 1.7})`;
        ctx.lineWidth = i ? 1.2 : 2.5;
        ctx.beginPath();
        ctx.arc(m, m, R * 0.92 * size * f, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (this.step !== 'intro' && this.step !== 'before') this.ring.draw(ctx, m, m, R, m * 0.14, Math.max(1.4, s / 330));
  }
}
