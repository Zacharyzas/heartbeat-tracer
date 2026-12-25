import type { Engine } from '../engine';
import { $, el, setText } from './dom';

/** Signal quality: five bars, one plain sentence, one thing to do about it. */
export class QualityMeter {
  readonly el = el(
    'div',
    'quality',
    `<div class="quality-bars" role="meter" aria-label="Signal quality" aria-valuemin="0" aria-valuemax="100">
       <i></i><i></i><i></i><i></i><i></i>
     </div>
     <div class="quality-text" aria-live="polite"><strong></strong><span></span></div>`,
  );
  private readonly bars = $(this.el, '.quality-bars');
  private readonly title = $(this.el, 'strong');
  private readonly hint = $(this.el, 'span');

  constructor(private readonly engine: Engine) {}

  update(): void {
    const { quality, title, hint, status } = this.engine.reading;
    const lit = Math.ceil(quality / 20);
    if (this.bars.dataset.lit !== String(lit)) {
      this.bars.dataset.lit = String(lit);
      [...this.bars.children].forEach((b, i) => b.classList.toggle('on', i < lit));
    }
    this.bars.setAttribute('aria-valuenow', String(quality));
    this.el.dataset.status = status === 'good' ? 'good' : status === 'measuring' ? 'wait' : 'fix';
    setText(this.title, title);
    setText(this.hint, hint);
  }
}
