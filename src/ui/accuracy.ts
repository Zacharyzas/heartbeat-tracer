import { now, type Engine } from '../engine';
import type { Stage } from '../render/stage';
import { errorOf, signed, summarise, toMarkdown, type Trial } from '../signal/accuracy';
import { SCAN_MAX_S, SCAN_S } from '../signal/timedScan';
import { $, el, setText, type View } from './dom';
import { QualityMeter } from './meter';

const KEY = 'heartbeat-tracer.trials';
const COUNT_S = 30;
/** Looking down to type usually breaks the signal, so a recent clean reading stays usable this long. */
const FRESH_S = 60;
const SCAN_FRESH_S = 90;

function load(): Trial[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((t) => Number.isFinite(t?.reference) && Number.isFinite(t?.app)) : [];
  } catch {
    return [];
  }
}

/** Compare the app with a reference device or a hand count, and export the evidence. */
export class AccuracyView implements View {
  readonly el = el(
    'section',
    'view accuracy',
    `<div class="acc-side">
       <div class="acc-stage"></div>
       <div class="acc-live"><span>App reading</span><strong class="acc-bpm">––</strong><p class="acc-scan"></p>
         <button type="button" class="button acc-again">Measure again</button></div>
       <div class="acc-meter"></div>
       <button type="button" class="button quiet signal">Save signal data</button>
       <p class="signal-note">For troubleshooting: the last 2 minutes of color measurements as numbers. No video or images.</p>
     </div>
     <div class="acc-main">
       <h1>Accuracy test</h1>
       <p class="acc-lede">Measure your pulse another way at the same time, then log both numbers side by side.</p>
       <div class="count">
         <div class="count-text"><h2>Count by hand</h2><p class="count-note"></p></div>
         <button type="button" class="button count-go">Start 30-second count</button>
         <form class="count-form" hidden>
           <label>Beats counted <input class="count-beats" type="number" inputmode="numeric" min="15" max="110" step="1" required /></label>
           <button class="button">Use this count</button>
         </form>
       </div>
       <form class="log" novalidate>
         <label>Reference BPM <input class="ref" type="number" inputmode="numeric" min="30" max="220" step="1" /></label>
         <label>Measured with
           <select class="method">
             <option>Counted by hand</option><option>Smartwatch</option><option>Pulse oximeter</option><option>Chest strap</option><option>Other device</option>
           </select>
         </label>
         <label class="wide">Conditions (optional) <input class="conditions" type="text" maxlength="80" placeholder="Window light, resting" /></label>
         <button class="button primary">Log reading</button>
         <p class="log-note" role="status"></p>
       </form>
       <div class="results">
         <p class="empty">No readings yet. Aim for at least ten, some at rest and some after climbing stairs.</p>
         <div class="table-wrap" hidden><table>
           <thead><tr><th>Time</th><th>Reference</th><th>App</th><th>Error</th><th>Measured with</th><th>Conditions</th><th><span class="sr">Delete</span></th></tr></thead>
           <tbody></tbody>
         </table></div>
         <div class="results-foot" hidden>
           <p class="summary"></p>
           <button type="button" class="button copy">Copy markdown</button>
           <button type="button" class="button quiet save">Download .md</button>
         </div>
       </div>
     </div>`,
  );
  private trials = load();
  private countFrom: number | null = null;
  /** App average taken over exactly the seconds the user was counting. */
  private counted: number | null = null;
  private readonly meter: QualityMeter;
  private readonly live = $(this.el, '.acc-bpm');
  private readonly scanNote = $(this.el, '.acc-scan');
  private readonly again = $<HTMLButtonElement>(this.el, '.acc-again');
  private readonly countNote = $(this.el, '.count-note');
  private readonly countGo = $<HTMLButtonElement>(this.el, '.count-go');
  private readonly countForm = $<HTMLFormElement>(this.el, '.count-form');
  private readonly beats = $<HTMLInputElement>(this.el, '.count-beats');
  private readonly ref = $<HTMLInputElement>(this.el, '.ref');
  private readonly note = $(this.el, '.log-note');

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    this.meter = new QualityMeter(engine);
    $(this.el, '.acc-meter').append(this.meter.el);
    this.again.addEventListener('click', () => engine.pulse.scan.restart());
    this.countGo.addEventListener('click', () => (this.countFrom === null ? this.startCount() : this.resetCount()));
    this.countForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.ref.value = String(Math.round((Number(this.beats.value) * 60) / COUNT_S));
      $<HTMLSelectElement>(this.el, '.method').value = 'Counted by hand';
      this.countForm.hidden = true;
      this.countGo.hidden = false;
      setText(this.countNote, `${this.beats.value} beats in ${COUNT_S} s is ${this.ref.value} BPM. Now press “Log reading”.`);
    });
    $(this.el, '.log').addEventListener('submit', (e) => {
      e.preventDefault();
      this.log();
    });
    $(this.el, '.copy').addEventListener('click', () => void this.copy());
    $(this.el, '.save').addEventListener('click', () =>
      this.download(toMarkdown(this.trials), 'text/markdown', 'heartbeat-tracer-accuracy.md'),
    );
    $(this.el, '.signal').addEventListener('click', () =>
      this.download(engine.pulse.exportSignal(), 'application/json', engine.sample ? 'heartbeat-signal-sample.json' : 'heartbeat-signal.json'),
    );
    this.resetCount();
    this.render();
  }

  show(): void {
    $(this.el, '.acc-stage').append(this.stage.el);
  }

  hide(): void {
    this.resetCount();
  }

  private resetCount(): void {
    this.countFrom = this.counted = null;
    this.countForm.hidden = true;
    this.countGo.hidden = false;
    this.countGo.textContent = 'Start 30-second count';
    this.countNote.textContent = 'Find the pulse in your neck or wrist. Press start, and count beats until it says stop.';
  }

  private startCount(): void {
    this.resetCount();
    this.countFrom = now();
    this.countGo.textContent = 'Cancel';
  }

  private endCount(from: number): void {
    this.countFrom = null;
    this.counted = this.engine.pulse.averageBpm(from, from + COUNT_S, 10) ?? this.engine.pulse.measure(from, from + COUNT_S);
    this.countGo.hidden = true;
    this.countGo.textContent = 'Start 30-second count';
    this.countForm.hidden = false;
    this.beats.value = '';
    this.countNote.textContent =
      this.counted === null
        ? 'Stop. The app had no steady signal during the count, so it will use its latest clean reading instead.'
        : 'Stop. How many beats did you count?';
    this.beats.focus();
  }

  /** What would be logged right now. */
  private appReading(t: number): { bpm: number; from: string } | null {
    if (this.counted !== null) return { bpm: this.counted, from: 'averaged over your count' };
    const last = this.engine.pulse.lastGood;
    const scan = this.engine.pulse.scan.state;
    if (scan.bpm !== null && t - scan.at < SCAN_FRESH_S) {
      return { bpm: scan.bpm, from: `${Math.round(scan.elapsed)}-second reading` };
    }
    if (!last || t - last.t > FRESH_S) return null;
    const bpm = this.engine.pulse.averageBpm(last.t - 8, last.t, 1) ?? last.bpm;
    const age = Math.round(t - last.t);
    return { bpm, from: age < 3 ? 'live' : `from ${age} s ago` };
  }

  private say(text: string, bad = false): void {
    this.note.textContent = text;
    this.note.classList.toggle('error', bad);
  }

  private log(): void {
    if (this.engine.sample) {
      this.say('Sample mode can’t be logged, because this table is for real people. Press “Use my camera” first.', true);
      return;
    }
    const reference = Number(this.ref.value);
    const app = this.appReading(now());
    if (!this.ref.value || !(reference >= 30 && reference <= 220)) {
      this.say('Enter a reference between 30 and 220 BPM.', true);
      this.ref.focus();
      return;
    }
    if (!app) {
      this.say('There is no clean app reading from the last minute. Press “Measure again”, wait for a number, then log.', true);
      return;
    }
    this.trials.push({
      id: `${Date.now()}`,
      at: new Date().toISOString(),
      reference,
      method: $<HTMLSelectElement>(this.el, '.method').value,
      app: app.bpm,
      conditions: $<HTMLInputElement>(this.el, '.conditions').value,
    });
    this.store();
    this.ref.value = '';
    this.resetCount();
    this.say(`Logged ${Math.round(reference)} against ${Math.round(app.bpm)} BPM.`);
  }

  private store(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.trials));
    } catch {
      this.say('This browser is not saving data. Export your table before closing the page.', true);
    }
    this.render();
  }

  private render(): void {
    const has = this.trials.length > 0;
    $(this.el, '.empty').hidden = has;
    $(this.el, '.table-wrap').hidden = !has;
    $(this.el, '.results-foot').hidden = !has;
    const body = $(this.el, 'tbody');
    body.replaceChildren(
      ...this.trials.map((t) => {
        const tr = el('tr');
        const when = new Date(t.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        for (const v of [when, String(Math.round(t.reference)), String(Math.round(t.app)), signed(errorOf(t)), t.method, t.conditions]) {
          const td = el('td');
          td.textContent = v;
          tr.append(td);
        }
        const td = el('td');
        const del = el('button', 'button quiet', 'Delete');
        del.type = 'button';
        del.setAttribute('aria-label', `Delete reading from ${when}`);
        del.addEventListener('click', () => {
          this.trials = this.trials.filter((o) => o !== t);
          this.store();
        });
        td.append(del);
        tr.append(td);
        return tr;
      }),
    );
    const s = summarise(this.trials);
    if (s) {
      $(this.el, '.summary').innerHTML = `<strong>±${s.mae.toFixed(1)} BPM</strong> average error over ${s.count} reading${s.count === 1 ? '' : 's'}. Largest: ${s.worst}. Bias: ${signed(s.bias, 1)}.`;
    }
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(toMarkdown(this.trials));
      this.say('Markdown table copied. Paste it into your README.');
    } catch {
      this.say('Copying is blocked in this browser. Use “Download .md” instead.', true);
    }
  }

  private download(text: string, type: string, name: string): void {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  update(t: number): void {
    this.meter.update();
    const scan = this.engine.pulse.scan.state;
    if (this.countFrom !== null) {
      const left = COUNT_S - (t - this.countFrom);
      if (left <= 0) this.endCount(this.countFrom);
      else setText(this.countNote, `Counting… ${Math.ceil(left)} s left`);
    }
    const ready = this.appReading(t);
    setText(this.live, ready ? String(Math.round(ready.bpm)) : '––');
    const note = ready
      ? `Will log this (${ready.from}).`
      : scan.phase === 'running'
        ? `Measuring, ${Math.max(1, Math.ceil((scan.elapsed > SCAN_S ? SCAN_MAX_S : SCAN_S) - scan.elapsed))} s left`
        : scan.phase === 'waiting'
          ? 'Look at the camera to start.'
          : 'No recent reading. Press “Measure again”.';
    setText(this.scanNote, note);
    this.again.hidden = scan.phase === 'running' || scan.phase === 'waiting';
  }
}
