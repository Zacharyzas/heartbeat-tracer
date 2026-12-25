import type { Engine } from '../engine';
import type { Stage } from '../render/stage';
import { Waveform } from '../render/waveform';
import { $, el, setText, type View } from './dom';
import { QualityMeter } from './meter';

export class MonitorView implements View {
  readonly el = el(
    'section',
    'view monitor',
    `<div class="monitor-top">
       <div class="monitor-stage"><p class="stage-note" hidden></p></div>
       <div class="readout">
         <h1 class="readout-label">Heart rate</h1>
         <div class="bpm" aria-live="off"><span class="bpm-number">––</span><span class="bpm-unit">BPM</span></div>
         <div class="quality-slot"></div>
       </div>
     </div>
     <figure class="trace"><figcaption>Pulse</figcaption><canvas aria-label="Live pulse waveform" role="img"></canvas></figure>`,
  );
  private readonly number = $(this.el, '.bpm-number');
  private readonly bpm = $(this.el, '.bpm');
  private readonly slot = $(this.el, '.monitor-stage');
  private readonly note = $(this.el, '.stage-note');
  private readonly meter: QualityMeter;
  private readonly wave: Waveform;

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    this.meter = new QualityMeter(engine);
    $(this.el, '.quality-slot').append(this.meter.el);
    this.wave = new Waveform($(this.el, '.trace canvas'), engine);
  }

  show(): void {
    this.slot.prepend(this.stage.el);
  }

  hide(): void {}

  update(now: number): void {
    const { reading } = this.engine;
    setText(this.number, reading.bpm === null ? '––' : String(Math.round(reading.bpm)));
    this.bpm.classList.toggle('empty', reading.bpm === null);
    this.bpm.style.setProperty('--beat', this.engine.beatLevel(now).toFixed(3));
    const blocked = !['good', 'measuring', 'weak'].includes(reading.status);
    this.note.hidden = !blocked;
    if (blocked) setText(this.note, reading.title);
    this.meter.update();
    this.wave.draw(now);
  }
}
