import type { Engine } from '../engine';
import { SAMPLE_BPM, SECOND_OFFSET } from '../vision/sampleCamera';
import { $, el, setText } from './dom';

/** Always on screen in sample mode, so nobody can mistake the simulated face for a real measurement. */
export class SampleBar {
  readonly el = el(
    'aside',
    'sample',
    `<p><strong>Sample mode.</strong> This face and its pulse are simulated. The app is not told the answer: it measures it from the picture.</p>
     <label class="slider">True heart rate <input type="range" min="50" max="130" step="1" value="${SAMPLE_BPM}" /><output></output></label>
     <button type="button" class="button real">Use my camera</button>`,
  );
  private readonly range = $<HTMLInputElement>(this.el, 'input');
  private readonly out = $(this.el, 'output');

  constructor(
    private readonly engine: Engine,
    useCamera: () => void,
  ) {
    this.el.setAttribute('aria-label', 'Sample mode');
    this.range.addEventListener('input', () => this.set());
    // A new true rate deserves a new reading.
    this.range.addEventListener('change', () => [engine.pulse, ...engine.duo.people].forEach((p) => p.clear()));
    $(this.el, '.real').addEventListener('click', useCamera);
  }

  private set(): void {
    if (this.engine.sample) this.engine.sample.bpm = Number(this.range.value);
  }

  /** `two`: whether two simulated people are on screen. */
  update(two: boolean): void {
    const on = this.engine.sample !== null;
    if (on && this.el.hidden) this.range.value = String(this.engine.sample!.bpm);
    this.el.hidden = !on;
    if (!on) return;
    const v = Number(this.range.value);
    setText(this.out, two ? `${v} and ${v + SECOND_OFFSET} BPM` : `${v} BPM`);
  }
}
