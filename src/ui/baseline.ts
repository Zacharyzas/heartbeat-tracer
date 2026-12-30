import type { Engine } from '../engine';

const READINGS = 14; // about 7 s of good signal
/** Without a live reading, the recording itself is checked at these moments. */
const CHECKS = [10, 15, 20, 30];

/** Waits for a trustworthy resting heart rate at the start of a session. */
export class Baseline {
  private since = 0;
  private check = 0;

  constructor(private readonly engine: Engine) {}

  begin(t: number): void {
    this.since = t;
    this.check = 0;
  }

  /** The heart rate once it is known, else null. */
  poll(t: number): number | null {
    const { pulse } = this.engine;
    if (pulse.readingsSince(this.since).length >= READINGS) return pulse.averageBpm(this.since, t);
    if (t - this.since < CHECKS[this.check]) return null;
    this.check++;
    return pulse.measure(this.since, t);
  }

  /** What to tell the person while they wait. */
  get advice(): string | null {
    const { reading } = this.engine;
    return ['no-face', 'off-frame', 'too-dark', 'too-far'].includes(reading.status) ? `${reading.title}. ${reading.hint}` : null;
  }
}
