import type { Engine } from '../engine';
import { SAMPLE_BPM, SECOND_OFFSET } from '../vision/sampleCamera';
import { $, el, setText } from './dom';

/** Always on screen in sample mode, so nobody can mistake the simulated face for a real measurement. */
export class SampleBar {
  readonly el = el(
    'aside',
    'sample',
    `<p><strong>Sample mode.</strong> <span></span></p>
     <label class="slider">True heart rate <input type="range" min="50" max="130" step="1" value="${SAMPLE_BPM}" /><output></output></label>
     <button type="button" class="button real">Use my camera</button>`,
  );
  private readonly range = $<HTMLInputElement>(this.el, 'input');
  private readonly text = $(this.el, 'p span');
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
    if (!this.engine.sample) return;
    this.engine.sample.play(null); // the person at the slider is in charge now
    this.engine.sample.bpm = Number(this.range.value);
  }

  /** `two`: whether two simulated people are on screen. */
  update(two: boolean): void {
    const on = this.engine.sample !== null;
    this.el.hidden = !on;
    if (!on) return;
    setText(
      this.text,
      this.engine.sample!.scripted
        ? 'This student is simulated and their heart follows a script. The app still has to measure it from the picture.'
        : 'This face and its pulse are simulated. The app is not told the answer: it measures it from the picture.',
    );
    this.range.value = String(Math.round(this.engine.sample!.bpm));
    const v = Number(this.range.value);
    setText(this.out, two ? `${v} and ${v + SECOND_OFFSET} BPM` : `${v} BPM`);
  }
}
