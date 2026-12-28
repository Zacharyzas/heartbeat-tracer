import type { Engine } from '../engine';
import type { Stage, StageMode } from '../render/stage';
import { Waveform } from '../render/waveform';
import { SCAN_MAX_S, SCAN_S } from '../signal/timedScan';
import { $, el, setText, type View } from './dom';
import { QualityMeter } from './meter';

const MODES: { id: StageMode; label: string }[] = [
  { id: 'live', label: 'Camera' },
  { id: 'mirror', label: 'Pulse Mirror' },
  { id: 'map', label: 'Blood flow' },
];

export class MonitorView implements View {
  readonly el = el(
    'section',
    'view monitor',
    `<div class="monitor-top">
       <div class="monitor-left">
         <div class="monitor-stage"><p class="stage-note" hidden></p></div>
         <div class="controls">
           <div class="segmented" role="group" aria-label="Camera view">${MODES.map(
             (m) => `<button type="button" data-mode="${m.id}">${m.label}</button>`,
           ).join('')}</div>
           <div class="mode-panel" data-for="mirror">
             <label class="slider">Strength <input type="range" class="strength" min="0.25" max="2" step="0.05" value="1" /></label>
             <label class="check"><input type="checkbox" class="compare" /> Compare</label>
             <output class="gain"></output>
           </div>
           <div class="mode-panel" data-for="map">
             <span>Pulse strength</span>
             <span class="legend"><span>Weak</span><i></i><span>Strong</span></span>
             <output class="map-note"></output>
           </div>
         </div>
       </div>
       <div class="readout">
         <h1 class="readout-label">Heart rate</h1>
         <div class="bpm" aria-live="off"><span class="bpm-number">––</span><span class="bpm-unit">BPM</span></div>
         <div class="scan">
           <div class="scan-bar" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100"><i></i></div>
           <p class="scan-note" aria-live="polite"></p>
           <button type="button" class="button primary again">Measure again</button>
         </div>
         <div class="live"><h2>Live</h2><p><span class="live-number">––</span> BPM</p><div class="quality-slot"></div></div>
         <div class="breaths"><h2>Breathing</h2><p><span class="breaths-number"></span> <span class="breaths-note"></span></p></div>
       </div>
     </div>
     <figure class="trace"><figcaption>Pulse</figcaption><canvas aria-label="Live pulse waveform" role="img"></canvas></figure>`,
  );
  private shown: number | null = null;
  private mode: StageMode = 'live';
  private readonly number = $(this.el, '.bpm-number');
  private readonly bpm = $(this.el, '.bpm');
  private readonly label = $(this.el, '.readout-label');
  private readonly unit = $(this.el, '.bpm-unit');
  private readonly bar = $(this.el, '.scan-bar');
  private readonly scanNote = $(this.el, '.scan-note');
  private readonly again = $<HTMLButtonElement>(this.el, '.again');
  private readonly live = $(this.el, '.live-number');
  private readonly slot = $(this.el, '.monitor-stage');
  private readonly note = $(this.el, '.stage-note');
  private readonly breaths = $(this.el, '.breaths-number');
  private readonly breathsNote = $(this.el, '.breaths-note');
  private readonly gain = $(this.el, '.gain');
  private readonly mapNote = $(this.el, '.map-note');
  private readonly compare = $<HTMLInputElement>(this.el, '.compare');
  private readonly meter: QualityMeter;
  private readonly wave: Waveform;

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    this.meter = new QualityMeter(engine);
    $(this.el, '.quality-slot').append(this.meter.el);
    this.wave = new Waveform($(this.el, '.trace canvas'), engine.pulse);
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => this.setMode(b.dataset.mode as StageMode)),
    );
    $<HTMLInputElement>(this.el, '.strength').addEventListener('input', (e) => {
      engine.strength = Number((e.target as HTMLInputElement).value);
    });
    this.again.addEventListener('click', () => engine.pulse.scan.restart());
    this.compare.addEventListener('change', () => this.setMode(this.mode));
    this.setMode('live');
  }

  private setMode(mode: StageMode): void {
    this.mode = mode;
    this.stage.mode = mode;
    this.engine.mapping = mode === 'map';
    this.stage.split = mode === 'mirror' && this.compare.checked ? 0.5 : 0;
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode)),
    );
    this.el.querySelectorAll<HTMLElement>('[data-for]').forEach((p) => (p.hidden = p.dataset.for !== mode));
  }

  show(): void {
    this.slot.prepend(this.stage.el);
    this.setMode(this.mode);
  }

  hide(): void {
    this.stage.mode = 'live';
    this.stage.split = 0;
    this.engine.mapping = false;
  }

  update(now: number): void {
    const { reading } = this.engine;
    // Change the digits only when the value has clearly moved, so 71.5 does not flicker between 71 and 72.
    if (reading.bpm === null) this.shown = null;
    else if (this.shown === null || Math.abs(reading.bpm - this.shown) > 0.8) this.shown = Math.round(reading.bpm);
    setText(this.live, this.shown === null ? '––' : String(this.shown));
    this.showScan();
    setText(this.breaths, reading.breaths === null ? '' : String(Math.round(reading.breaths)));
    setText(this.breathsNote, reading.breaths === null ? reading.breathNote : 'breaths per minute');
    this.bpm.style.setProperty('--beat', this.engine.pulse.beatLevel(now).toFixed(3));
    const blocked = ['no-face', 'off-frame', 'too-dark', 'too-far'].includes(reading.status);
    this.note.hidden = !blocked;
    if (blocked) setText(this.note, reading.title);
    if (this.mode === 'mirror') {
      const text = reading.bpm === null ? 'Waiting for a clean pulse' : `Amplified ${Math.round(this.engine.magnifier.gain)}×`;
      setText(this.gain, text);
    }
    if (this.mode === 'map') setText(this.mapNote, reading.bpm === null ? 'Waiting for a clean pulse' : '');
    this.meter.update();
    this.wave.draw(now);
  }

  /** The big readout: a countdown while recording, then one number that stays. */
  private showScan(): void {
    const { phase, elapsed, bpm } = this.engine.pulse.scan.state;
    const { reading } = this.engine;
    const extra = elapsed > SCAN_S;
    const total = extra ? SCAN_MAX_S : SCAN_S;
    const running = phase === 'running';
    this.el.dataset.scan = phase;
    const lost = running && reading.status === 'no-face';
    setText(this.number, running ? String(Math.max(1, Math.ceil(total - elapsed))) : bpm === null ? '––' : String(Math.round(bpm)));
    setText(this.unit, running ? 'seconds left' : 'BPM');
    setText(this.label, phase === 'done' ? 'Your heart rate' : running ? 'Measuring' : 'Heart rate');
    const note = {
      waiting: 'Look at the camera to start a 30-second reading.',
      running: lost
        ? 'Look back at the camera to continue.'
        : extra
          ? 'Your pulse is faint, so this needs a little longer.'
          : 'Sit comfortably. Small movements are fine.',
      done: `Measured over ${Math.round(elapsed)} seconds.`,
      failed: 'No clear pulse this time. Face a window or lamp, or press Screen light, then try again.',
    }[phase];
    setText(this.scanNote, note);
    const share = running ? Math.min(1, elapsed / total) : phase === 'waiting' ? 0 : 1;
    (this.bar.firstElementChild as HTMLElement).style.transform = `scaleX(${share.toFixed(3)})`;
    this.bar.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    this.again.hidden = phase !== 'done' && phase !== 'failed';
  }
}
