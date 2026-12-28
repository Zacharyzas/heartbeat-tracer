import type { Engine } from '../engine';
import { HeroFace } from '../render/heroFace';
import { $, el, type View } from './dom';

const STEPS = [
  {
    title: 'Sit comfortably',
    text: 'Small movements are fine. Rest your back if you can.',
    icon: '<circle cx="24" cy="14" r="7"/><path d="M10 41c0-10 6-16 14-16s14 6 14 16"/><path d="M5 12v6M43 12v6"/>',
  },
  {
    title: 'Face the light',
    text: 'A window or lamp in front of you, not behind.',
    icon: '<circle cx="13" cy="24" r="6"/><path d="M13 10v3M13 35v3M3.5 14.5l2 2M3.5 33.5l2-2M22.500 14.500l-2 2M22.500 33.500l-2-2"/><path d="M42 11c-7 0-11 5-11 11l-3 5h3v5c0 2 1 3 3 3h2v5"/>',
  },
  {
    title: 'Stay in the picture',
    text: 'Sit where you normally would. Your whole face should be in view.',
    icon: '<path d="M5 14v22h4V14z"/><circle cx="38" cy="18" r="6"/><path d="M30 39c0-7 3-11 8-11s7 3 7 8"/><path d="M14 25h13M17 22l-3 3 3 3M24 22l3 3-3 3"/>',
  },
];

export class WelcomeView implements View {
  readonly el = el(
    'section',
    'view welcome',
    `<div class="welcome-copy">
       <h1>See your heartbeat in your face</h1>
       <p class="lede">Your skin changes color very slightly every time your heart beats. You can’t see it, but your webcam can.</p>
       <div class="start-row"><button class="button primary start" type="button">Start camera</button>
         <button class="button try" type="button">Try a sample face</button></div>
       <p class="start-note" role="status">Your video is processed on this device and never uploaded.</p>
       <p class="how-link"><a href="#how">How does it work?</a></p>
     </div>
     <canvas class="hero" aria-hidden="true"></canvas>
     <ul class="steps">${STEPS.map(
       (s) => `<li><svg viewBox="0 0 48 48" aria-hidden="true">${s.icon}</svg><div><h2>${s.title}</h2><p>${s.text}</p></div></li>`,
     ).join('')}</ul>`,
  );
  private readonly hero = new HeroFace($(this.el, '.hero'));
  private readonly button = $<HTMLButtonElement>(this.el, '.start');
  private readonly sample = $<HTMLButtonElement>(this.el, '.try');
  private readonly note = $(this.el, '.start-note');

  constructor(
    private readonly engine: Engine,
    private readonly onReady: () => void,
  ) {
    this.button.addEventListener('click', () => void this.start());
    this.sample.addEventListener('click', () => void this.start('sample'));
  }

  async start(source: 'camera' | 'sample' = 'camera'): Promise<void> {
    const pressed = source === 'camera' ? this.button : this.sample;
    const label = pressed.textContent;
    this.button.disabled = this.sample.disabled = true;
    pressed.textContent = 'Starting…';
    this.say(source === 'camera' ? 'Allow the camera when your browser asks.' : 'Drawing a simulated face.');
    try {
      await this.engine.start(source);
      this.onReady();
      this.say('Your video is processed on this device and never uploaded.');
    } catch (err) {
      this.say((err as Error).message, true);
    } finally {
      this.button.disabled = this.sample.disabled = false;
      pressed.textContent = label;
    }
  }

  say(text: string, error = false): void {
    this.note.textContent = text;
    this.note.classList.toggle('error', error);
  }

  show(): void {}
  hide(): void {}
  update(now: number): void {
    this.hero.draw(now);
  }
}
