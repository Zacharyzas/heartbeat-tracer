import { compare } from '../duo';
import type { Engine } from '../engine';
import type { PulseReader } from '../pulseReader';
import { PERSON_COLOURS, type Stage } from '../render/stage';
import { Waveform } from '../render/waveform';
import { SCAN_MAX_S, SCAN_S } from '../signal/timedScan';
import { $, el, setText, type View } from './dom';

const NAMES = ['Person 1', 'Person 2'];

/** One person's half of the readout. */
class Card {
  readonly el: HTMLElement;
  private readonly number: HTMLElement;
  private readonly unit: HTMLElement;
  private readonly note: HTMLElement;
  private readonly live: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly input: HTMLInputElement;

  constructor(
    private readonly person: PulseReader,
    private readonly fallback: string,
  ) {
    this.el = el(
      'section',
      'heart',
      `<input class="heart-name" type="text" maxlength="16" autocomplete="off" spellcheck="false" />
       <p class="heart-bpm"><strong></strong> <span></span></p>
       <div class="scan-bar" aria-hidden="true"><i></i></div>
       <p class="heart-note" aria-live="polite"></p>
       <p class="heart-live"></p>`,
    );
    this.input = $<HTMLInputElement>(this.el, '.heart-name');
    this.input.value = fallback;
    this.input.setAttribute('aria-label', `Name of ${fallback.toLowerCase()}`);
    this.input.addEventListener('focus', () => this.input.select());
    this.input.addEventListener('keydown', (e) => e.key === 'Enter' && this.input.blur());
    this.number = $(this.el, '.heart-bpm strong');
    this.unit = $(this.el, '.heart-bpm span');
    this.note = $(this.el, '.heart-note');
    this.live = $(this.el, '.heart-live');
    this.bar = $(this.el, '.scan-bar i');
  }

  get name(): string {
    return this.input.value.trim() || this.fallback;
  }

  update(now: number): void {
    const { phase, elapsed, bpm } = this.person.scan.state;
    const { reading } = this.person;
    const running = phase === 'running';
    const total = elapsed > SCAN_S ? SCAN_MAX_S : SCAN_S;
    this.el.dataset.scan = phase;
    this.el.style.setProperty('--beat', this.person.beatLevel(now).toFixed(3));
    setText(this.number, running ? String(Math.max(1, Math.ceil(total - elapsed))) : bpm === null ? '––' : String(Math.round(bpm)));
    setText(this.unit, running ? 'seconds left' : 'BPM');
    const away = reading.status === 'no-face';
    setText(
      this.note,
      {
        waiting: 'Waiting for a face',
        running: away ? 'Look back at the camera to continue.' : ['too-dark', 'too-bright', 'off-frame', 'turned'].includes(reading.status) ? `${reading.title}. ${reading.hint}` : 'Measuring',
        done: 'Heart rate',
        failed: 'No clear pulse this time. More light on your faces helps.',
      }[phase],
    );
    setText(this.live, phase === 'waiting' ? '' : `Live: ${reading.bpm === null ? '––' : Math.round(reading.bpm)}`);
    this.bar.style.transform = `scaleX(${running ? Math.min(1, elapsed / total).toFixed(3) : phase === 'waiting' ? 0 : 1})`;
  }
}

/** Two friends, one webcam, both heartbeats. */
export class DuoView implements View {
  readonly el = el(
    'section',
    'view duo',
    `<div class="duo-head"><h1>Two Hearts</h1><p class="duo-line" role="status"></p>
       <button type="button" class="button primary duo-again">Measure again</button></div>
     <div class="duo-stage"></div>
     <div class="duo-cards"></div>
     <figure class="trace duo-trace"><figcaption>Both pulses</figcaption></figure>`,
  );
  private readonly cards: Card[];
  private readonly waves: Waveform[];
  private readonly line = $(this.el, '.duo-line');
  private readonly again = $<HTMLButtonElement>(this.el, '.duo-again');

  constructor(
    private readonly engine: Engine,
    private readonly stage: Stage,
  ) {
    const { people } = engine.duo;
    this.cards = people.map((p, i) => new Card(p, NAMES[i]));
    this.cards.forEach((c, i) => c.el.style.setProperty('--person', `rgb(${PERSON_COLOURS[i]})`));
    $(this.el, '.duo-cards').append(...this.cards.map((c) => c.el));
    this.waves = people.map((p, i) => {
      const canvas = el('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Pulse waveform, ${NAMES[i].toLowerCase()}`);
      $(this.el, '.duo-trace').append(canvas);
      return new Waveform(canvas, p, PERSON_COLOURS[i]);
    });
    this.again.addEventListener('click', () => people.forEach((p) => p.scan.restart()));
  }

  show(): void {
    $(this.el, '.duo-stage').append(this.stage.el);
    this.stage.mode = 'duo';
    this.engine.setDuo(true);
  }

  hide(): void {
    this.stage.mode = 'live';
    this.engine.setDuo(false);
  }

  update(now: number): void {
    this.cards.forEach((c) => c.update(now));
    this.waves.forEach((w) => w.draw(now));
    const [a, b] = this.engine.duo.people.map((p) => p.scan.state);
    const over = (p: string) => p === 'done' || p === 'failed';
    this.again.hidden = !(over(a.phase) || over(b.phase));
    const text =
      a.bpm !== null && b.bpm !== null
        ? compare(a.bpm, b.bpm, this.cards[0].name, this.cards[1].name)
        : a.phase === 'waiting' || b.phase === 'waiting'
          ? 'Sit side by side so the camera can see both faces.'
          : a.phase === 'running' || b.phase === 'running'
            ? 'Measuring. Sit comfortably, small movements are fine.'
            : 'One pulse was too faint to compare. Move closer or add light, then measure again.';
    setText(this.line, text);
  }
}
