import type { Engine } from '../engine';
import { HeroFace } from '../render/heroFace';
import { $, el, type View } from './dom';

const DOORS = [
  { page: 'calm', title: 'I have a test', text: 'Breathe for a minute or two and watch your heart slow down.', icon: '<rect x="10" y="6" width="28" height="36" rx="3"/><path d="M17 16h14M17 24h14M17 32h7"/>' },
  { page: 'practice', title: 'I have a presentation', text: 'Practice in front of a room, then see which part made your heart race.', icon: '<path d="M8 8h32v20H8zM24 28v12M16 40h16"/><path d="M14 19h5l3-6 4 10 3-4h5"/>' },
];
const TIPS = [
  ['Face the light', 'A window or lamp in front of you, not behind.'],
  ['Sit comfortably', 'Small movements are fine.'],
  ['Stay in the picture', 'Your whole face should be in view.'],
];

export class WelcomeView implements View {
  readonly el = el(
    'section',
    'view welcome',
    `<div class="welcome-copy">
       <h1>Nervous?<br />Watch your heart slow down.</h1>
       <p class="lede">For the minutes before a test or a presentation. Your webcam reads your heartbeat from your face, and we help you settle it. No watch, no sign-up, no cost.</p>
       <div class="doors">${DOORS.map(
         (d) => `<button type="button" class="door" data-page="${d.page}"><svg viewBox="0 0 48 48" aria-hidden="true">${d.icon}</svg><span><strong>${d.title}</strong><span>${d.text}</span></span></button>`,
       ).join('')}</div>
       <p class="start-note" role="status">Your video is processed on this device and never uploaded.</p>
       <p class="welcome-more"><button type="button" class="button try">No webcam? Try a sample face</button> <button type="button" class="link friend" data-page="duo">Here with a friend?</button> <a href="#how">How does it work?</a></p>
     </div>
     <canvas class="hero" aria-hidden="true"></canvas>
     <div class="why">
       <p class="why-stat"><strong>55%</strong> of 15-year-olds say they feel very anxious before a test, <em>even when they are well prepared.</em> <cite><a href="https://www.oecd.org/education/is-too-much-testing-bad-for-student-performance-and-well-being_2109a667-en" target="_blank" rel="noreferrer">OECD, PISA 2015</a></cite></p>
       <ul class="tips">${TIPS.map(([t, d]) => `<li><strong>${t}</strong> ${d}</li>`).join('')}</ul>
     </div>`,
  );
  private readonly hero = new HeroFace($(this.el, '.hero'));
  private readonly doors = [...this.el.querySelectorAll<HTMLButtonElement>('[data-page]')];
  private readonly sample = $<HTMLButtonElement>(this.el, '.try');
  private readonly note = $(this.el, '.start-note');

  /** `onReady` gets the page to open once the camera is on. */
  constructor(
    private readonly engine: Engine,
    private readonly onReady: (page?: string) => void,
  ) {
    for (const d of this.doors) d.addEventListener('click', () => void this.start(engine.sample ? 'sample' : 'camera', d.dataset.page));
    this.sample.addEventListener('click', () => void this.start('sample', 'calm'));
  }

  async start(source: 'camera' | 'sample' = 'camera', page?: string): Promise<void> {
    if (this.engine.running) {
      if (source === 'camera' || this.engine.sample) return this.onReady(page);
      this.engine.stop();
    }
    this.busy(true);
    this.say(source === 'camera' ? 'Allow the camera when your browser asks.' : 'Drawing a simulated face.');
    try {
      await this.engine.start(source);
      this.onReady(page);
      this.say('Your video is processed on this device and never uploaded.');
    } catch (err) {
      this.say((err as Error).message, true);
    } finally {
      this.busy(false);
    }
  }

  private busy(on: boolean): void {
    for (const b of [...this.doors, this.sample]) b.disabled = on;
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
