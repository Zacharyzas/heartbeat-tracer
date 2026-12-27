import type { Engine } from '../engine';
import type { Stage, StageMode } from '../render/stage';
import { Waveform } from '../render/waveform';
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
         <div class="quality-slot"></div>
         <div class="breaths"><h2>Breathing</h2><p><span class="breaths-number"></span> <span class="breaths-note"></span></p></div>
       </div>
     </div>
     <figure class="trace"><figcaption>Pulse</figcaption><canvas aria-label="Live pulse waveform" role="img"></canvas></figure>`,
  );
  private shown: number | null = null;
  private mode: StageMode = 'live';
  private readonly number = $(this.el, '.bpm-number');
  private readonly bpm = $(this.el, '.bpm');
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
    this.wave = new Waveform($(this.el, '.trace canvas'), engine);
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => this.setMode(b.dataset.mode as StageMode)),
    );
    $<HTMLInputElement>(this.el, '.strength').addEventListener('input', (e) => {
      engine.strength = Number((e.target as HTMLInputElement).value);
    });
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
    setText(this.number, this.shown === null ? '––' : String(this.shown));
    setText(this.breaths, reading.breaths === null ? '' : String(Math.round(reading.breaths)));
    setText(this.breathsNote, reading.breaths === null ? reading.breathNote : 'breaths per minute');
    this.bpm.classList.toggle('empty', reading.bpm === null);
    this.bpm.style.setProperty('--beat', this.engine.beatLevel(now).toFixed(3));
    const blocked = !['good', 'measuring', 'weak'].includes(reading.status);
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
}
