import { now, type Engine } from '../engine';
import { Audience } from '../render/audience';
import type { Stage } from '../render/stage';
import { backedUp, clock, findings, POINT_EVERY_S, POINT_WINDOW_S, progress, summarize, type TalkPoint, type TalkSummary } from '../signal/talk';
import { TalkRecorder } from '../vision/recorder';
import { Baseline } from './baseline';
import { $, el, setText, type View } from './dom';
import { QualityMeter } from './meter';

type Step = 'intro' | 'settle' | 'ready' | 'talk' | 'wait' | 'replay';
const READY_S = 3;
const MIN_TALK_S = 10;
const IDEAS = [
  'Explain your favorite game to someone who has never played it.',
  'Convince the class that school should start an hour later.',
  'Teach us something you learned this week.',
  'Describe a place you would take a friend to, and why.',
  'Argue for the best food in the cafeteria.',
];

/** Practice a talk in front of a drawn audience, then watch it back beside your own heartbeat. */
export class PracticeView implements View {
  readonly el = el(
    'section',
    'view practice',
    `<canvas class="room" aria-hidden="true"></canvas>
     <div class="practice-intro">
       <h1>Practice your talk</h1>
       <p class="practice-lede">Give it to this room. Then watch it back and see the exact part that made your heart race, so you know what to practice.</p>
       <div class="segmented" role="group" aria-label="Length of the talk">${[1, 2, 3].map((m) => `<button type="button" data-min="${m}">${m} min</button>`).join('')}</div>
       <label class="check"><input type="checkbox" class="voice" /> Record my voice too</label>
       <p class="practice-note" role="status"></p>
       <button type="button" class="button primary begin">I’m ready</button>
       <p class="idea">No talk yet? <span></span> <button type="button" class="button quiet another">Another idea</button></p>
     </div>
     <div class="practice-wait"><p class="practice-big"></p><p class="practice-sub" role="status"></p><button type="button" class="button quiet skip">Start without a reading</button></div>
     <div class="practice-hud"><p class="practice-time"></p><p class="practice-heart"></p><button type="button" class="button primary finish">I’m done</button></div>
     <aside class="practice-side"><div class="practice-stage"></div><div class="practice-meter"></div></aside>
     <div class="replay">
       <div class="replay-video"><video playsinline controls></video><p class="replay-heart"><strong>––</strong> BPM</p></div>
       <div class="replay-text"><h1></h1><div class="replay-lines"></div>
         <div class="replay-actions"><button type="button" class="button primary jump">Watch that moment</button><button type="button" class="button retry">Try it again</button><a class="button quiet" href="#calm">Calm down first</a></div>
         <p class="replay-private">This recording is only in this tab’s memory. It is deleted when you leave this page.</p></div>
       <figure class="replay-chart"><figcaption></figcaption><svg role="img"></svg></figure>
     </div>`,
  );
  private step: Step = 'intro';
  private since = 0;
  private limit = 60;
  private before: number | null = null;
  private raw: TalkPoint[] = [];
  private points: TalkPoint[] = [];
  private nextPoint = 0;
  private length = 0;
  private tries: TalkSummary[] = [];
  private simulated = false;
  private visit = 0;
  private readonly recorder = new TalkRecorder();
  private readonly audience = new Audience($<HTMLCanvasElement>(this.el, '.room'));
  private readonly baseline: Baseline;
  private readonly meter: QualityMeter;
  private readonly voice = $<HTMLInputElement>(this.el, '.voice');
  private readonly note = $(this.el, '.practice-note');
  private readonly big = $(this.el, '.practice-big');
  private readonly sub = $(this.el, '.practice-sub');
  private readonly skip = $<HTMLButtonElement>(this.el, '.skip');
  private readonly begin = $<HTMLButtonElement>(this.el, '.begin');
  private readonly time = $(this.el, '.practice-time');
  private readonly heart = $(this.el, '.practice-heart');
  private readonly video = $<HTMLVideoElement>(this.el, '.replay video');
  private readonly replayHeart = $(this.el, '.replay-heart strong');
  private readonly svg = $<SVGSVGElement>(this.el, '.replay-chart svg');
  private readonly jump = $<HTMLButtonElement>(this.el, '.jump');

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    this.baseline = new Baseline(engine);
    this.meter = new QualityMeter(engine);
    $(this.el, '.practice-meter').append(this.meter.el);
    let idea = Math.floor(Math.random() * IDEAS.length);
    const showIdea = () => ($(this.el, '.idea span').textContent = `Try this: ${IDEAS[idea++ % IDEAS.length]}`);
    showIdea();
    $(this.el, '.another').addEventListener('click', showIdea);
    this.el.querySelectorAll<HTMLElement>('[data-min]').forEach((b) => b.addEventListener('click', () => this.setLimit(Number(b.dataset.min))));
    this.setLimit(1);
    this.begin.addEventListener('click', () => void this.prepare());
    this.skip.addEventListener('click', () => this.enter('ready'));
    $(this.el, '.finish').addEventListener('click', () => void this.finish());
    $(this.el, '.retry').addEventListener('click', () => this.enter('intro'));
    this.jump.addEventListener('click', () => {
      const peak = this.tries[this.tries.length - 1]?.peak.t ?? 0;
      this.seek(Math.max(0, peak - 5));
      void this.video.play();
    });
    this.svg.addEventListener('click', (e) => {
      const box = this.svg.getBoundingClientRect();
      this.seek((((e.clientX - box.left) / box.width) * CHART.w - CHART.left) / (CHART.w - CHART.left - CHART.right) * this.length);
    });
  }

  private setLimit(minutes: number): void {
    this.limit = minutes * 60;
    this.el.querySelectorAll<HTMLElement>('[data-min]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.min) === minutes)));
  }

  show(): void {
    this.visit++;
    $(this.el, '.practice-stage').append(this.stage.el);
    const simulated = this.engine.sample !== null;
    if (simulated !== this.simulated) this.tries = [];
    this.simulated = simulated;
    this.voice.checked = false;
    this.voice.parentElement!.hidden = simulated;
    this.enter('intro');
  }

  hide(): void {
    this.visit++;
    this.quietSample();
    this.clearReplay();
    this.recorder.discard(true);
  }

  private quietSample(): void {
    const { sample } = this.engine;
    if (!sample) return;
    sample.play(null);
    sample.talking = false;
  }

  private clearReplay(): void {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  /** The microphone question comes first, so it never interrupts the talk. */
  private async prepare(): Promise<void> {
    const { visit } = this;
    if (this.voice.checked) {
      this.begin.disabled = true;
      this.note.textContent = 'Allow the microphone when your browser asks.';
      const ok = await this.recorder.openMic();
      this.begin.disabled = false;
      if (visit !== this.visit) return this.recorder.discard(true);
      if (!ok) {
        this.voice.checked = false;
        this.note.textContent = 'The microphone is not available. Press “I’m ready” to record without sound.';
        return;
      }
    }
    this.enter('settle');
  }

  private enter(step: Step): void {
    this.step = step;
    this.since = now();
    this.el.dataset.step = step;
    const { sample } = this.engine;
    if (step === 'intro') {
      this.clearReplay();
      this.recorder.discard(true);
      this.quietSample();
      this.note.textContent = '';
    }
    if (step === 'settle') {
      this.before = null;
      sample?.play(() => 80);
      this.baseline.begin(this.since);
      this.big.textContent = 'Take a breath';
    }
    if (step === 'talk') {
      this.raw = [];
      this.nextPoint = POINT_EVERY_S;
      if (sample) {
        // A simulated student: a jump early on, then settling.
        sample.play((s) => 80 + 28 * Math.min(1, s / 14) * (s < 22 ? 1 : Math.max(0.3, 1 - (s - 22) / 32)));
        sample.talking = true;
      }
      const stream = this.engine.video.srcObject as MediaStream | null;
      if (stream) this.recorder.start(stream);
    }
    if (step === 'wait') {
      this.big.textContent = 'Nice work';
      this.sub.textContent = 'Putting your replay together.';
    }
    this.skip.hidden = true;
  }

  private async finish(): Promise<void> {
    if (this.step !== 'talk') return;
    const { visit } = this;
    this.length = Math.min(this.limit, now() - this.since);
    this.enter('wait');
    this.quietSample();
    const url = await this.recorder.stop();
    if (visit !== this.visit) return;
    this.points = backedUp(this.raw);
    const s = summarize(this.points, this.before, this.length);
    const prev = this.tries[this.tries.length - 1];
    if (s) this.tries.push(s);
    this.enter('replay');

    const f = findings(s, this.length);
    $(this.el, '.replay h1').textContent = f.title;
    const lines = [...f.lines];
    if (s && prev) lines.push(progress(prev, s));
    if (s && s.covered < 0.6) lines.push(`Your heartbeat was readable for ${Math.round(s.covered * 100)}% of the talk. Gaps in the line are moments it was not.`);
    $(this.el, '.replay-lines').replaceChildren(...lines.map((l) => el('p', '', l)));
    $(this.el, '.replay-video').hidden = $(this.el, '.replay-private').hidden = !url;
    this.jump.hidden = !url || !s;
    $(this.el, '.replay-chart').hidden = !this.points.length;
    this.drawChart(s);
    if (!url) return;
    this.video.src = url;
    // Fresh recordings do not know their own length until they have been read to the end once.
    this.video.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(this.video.duration)) return;
      this.video.addEventListener('durationchange', () => (this.video.currentTime = 0), { once: true });
      this.video.currentTime = 1e7;
    }, { once: true });
  }

  private seek(t: number): void {
    this.video.currentTime = Math.min(this.length, Math.max(0, t));
  }

  private x(t: number): number {
    return CHART.left + (t / Math.max(1, this.length)) * (CHART.w - CHART.left - CHART.right);
  }

  /** Heart rate across the talk. Gaps stay gaps. */
  private drawChart(s: TalkSummary | null): void {
    if (!this.points.length) return;
    const values = [...this.points.map((p) => p.bpm), ...(this.before === null ? [] : [this.before])];
    const lo = Math.floor(Math.min(...values) / 10) * 10 - 5;
    const hi = Math.ceil(Math.max(...values) / 10) * 10 + 5;
    const { w, h, left, right } = CHART;
    const Y = (v: number) => 24 + ((hi - v) / (hi - lo)) * (h - 52);
    let d = '';
    this.points.forEach((p, i) => (d += `${i && p.t - this.points[i - 1].t < 1.5 * POINT_EVERY_S ? 'L' : 'M'}${this.x(p.t).toFixed(1)} ${Y(p.bpm).toFixed(1)}`));
    const grid = [lo + 5, hi - 5].map((v) => `<line x1="${left}" x2="${w - right}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${left - 10}" y="${Y(v) + 5}" text-anchor="end">${v}</text>`).join('');
    const every = this.length > 100 ? 30 : this.length > 45 ? 15 : 10;
    let marks = '';
    for (let t = 0; t <= this.length + 0.5; t += every) marks += `<text x="${this.x(t)}" y="${h - 4}" text-anchor="middle">${clock(t)}</text>`;
    const rest = this.before === null ? '' : `<line class="rest" x1="${left}" x2="${w - right}" y1="${Y(this.before)}" y2="${Y(this.before)}"/>`;
    const peak = s ? `<circle cx="${this.x(s.peak.t)}" cy="${Y(s.peak.bpm)}" r="7"/><text class="peak" x="${Math.min(w - 60, Math.max(left + 30, this.x(s.peak.t)))}" y="${Y(s.peak.bpm) - 14}" text-anchor="middle">${Math.round(s.peak.bpm)} BPM</text>` : '';
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.svg.innerHTML = `${grid}${rest}${marks}<path d="${d}"/>${peak}<line class="head" y1="14" y2="${h - 24}"/>`;
    this.svg.setAttribute('aria-label', s ? `Heart rate during the talk. Highest ${Math.round(s.peak.bpm)} BPM at ${clock(s.peak.t)}.` : 'Heart rate during the talk');
    $(this.el, '.replay-chart figcaption').textContent = `Heart rate during your talk (BPM)${this.before === null ? '' : `. Dashed line: ${Math.round(this.before)} BPM before you started`}`;
  }

  update(t: number): void {
    const elapsed = t - this.since;
    if (this.step !== 'replay') this.audience.draw(t);
    this.meter.update();
    if (this.step === 'settle') {
      setText(this.sub, this.baseline.advice ?? 'Sit or stand still while your starting heart rate is read. This takes up to 30 seconds.');
      this.skip.hidden = elapsed < 15;
      this.before = this.baseline.poll(t);
      if (this.before !== null) this.enter('ready');
      else if (elapsed > 32) this.enter('ready');
    } else if (this.step === 'ready') {
      setText(this.big, String(Math.max(1, Math.ceil(READY_S - elapsed))));
      setText(this.sub, this.before === null ? 'No clear starting reading, so we’ll go without one.' : `Starting heart rate: ${Math.round(this.before)} BPM`);
      if (elapsed >= READY_S) this.enter('talk');
    } else if (this.step === 'talk') {
      setText(this.time, clock(this.limit - elapsed + 0.99));
      const { bpm } = this.engine.pulse.reading;
      setText(this.heart, bpm === null ? 'Heart rate: listening' : `Heart rate: ${Math.round(bpm)}`);
      $<HTMLButtonElement>(this.el, '.finish').disabled = elapsed < MIN_TALK_S;
      this.takePoint(elapsed);
      if (elapsed >= this.limit) void this.finish();
    } else if (this.step === 'replay') this.followVideo();
  }

  /** Reads the heart rate around one moment, once enough of the talk after it has been seen. */
  private takePoint(elapsed: number): void {
    if (elapsed < this.nextPoint + POINT_WINDOW_S / 2) return;
    const at = this.nextPoint;
    this.nextPoint += POINT_EVERY_S;
    const { pulse } = this.engine;
    const mid = this.since + at;
    // The live number describes the last 10 seconds, so the one shown 5 seconds later belongs to this moment.
    const bpm = pulse.averageBpm(mid + 3, mid + 7, 4) ?? pulse.measure(mid - POINT_WINDOW_S / 2, mid + POINT_WINDOW_S / 2);
    if (bpm !== null) this.raw.push({ t: at, bpm });
  }

  private followVideo(): void {
    const head = this.svg.querySelector('.head');
    const t = Math.min(this.length, this.video.currentTime || 0);
    if (head) {
      const x = this.x(t).toFixed(1);
      head.setAttribute('x1', x);
      head.setAttribute('x2', x);
    }
    const i = this.points.findIndex((p) => p.t >= t);
    const a = this.points[Math.max(0, i - 1)];
    const b = this.points[i];
    let bpm: number | null = null;
    if (a && b && b.t - a.t < 1.5 * POINT_EVERY_S) bpm = b.t === a.t ? (Math.abs(b.t - t) <= POINT_EVERY_S ? b.bpm : null) : a.bpm + ((b.bpm - a.bpm) * (t - a.t)) / (b.t - a.t);
    setText(this.replayHeart, bpm === null ? '––' : String(Math.round(bpm)));
  }
}

const CHART = { w: 1200, h: 220, left: 52, right: 24 };
