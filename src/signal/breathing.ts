import { bandPower, detrend, findPeak, median, powerSpectrum, resample } from './dsp';

const RATE = 10;
const LO = 0.08;
const HI = 0.5;
const WINDOW_S = 30;
export const MIN_BREATH_S = 15;
const LOCK_DB = 3;

export interface BreathSource {
  rate: number;
  snr: number;
}

/** One slow vertical-motion signal (in face widths) -> breaths per minute. */
export function breathRate(times: number[], values: number[]): BreathSource | null {
  const span = times[times.length - 1] - times[0];
  if (!(span >= MIN_BREATH_S)) return null;
  const n = Math.floor(span * RATE);
  const x = detrend(resample(times, values, times[times.length - 1], n, RATE));
  const spec = powerSpectrum(x, RATE, 4096);
  // Posture drift grows towards low frequencies; weighting by frequency stops it posing as slow breathing.
  for (let i = 0; i < spec.power.length; i++) spec.power[i] *= i * spec.df;
  const peak = findPeak(spec, LO, HI);
  if (!peak) return null;
  const line = 1.6 / span;
  const signal = bandPower(spec, Math.max(0.03, peak.freq - line), peak.freq + line);
  const total = bandPower(spec, 0.03, 0.8);
  return { rate: peak.freq * 60, snr: 10 * Math.log10(signal / Math.max(total - signal, total * 1e-4)) };
}

/** Breathing rate from whichever of two motions is clearer: the face bobbing or the shoulders rising. */
export class BreathingEstimator {
  private times: number[] = [];
  private face: number[] = [];
  private chest: number[] = [];
  private bucket = { t: 0, n: 0, face: 0, chest: 0 };
  private chestPos = 0;
  private recent: number[] = [];
  private next = 0;
  private smooth: number | null = null;
  /** Breaths per minute, or null when it is not clear. */
  rate: number | null = null;

  reset(): void {
    this.times = [];
    this.face = [];
    this.chest = [];
    this.bucket = { t: 0, n: 0, face: 0, chest: 0 };
    this.recent = [];
    this.smooth = this.rate = null;
  }

  get filled(): number {
    return this.times.length ? this.times[this.times.length - 1] - this.times[0] : 0;
  }

  /** faceY: height of the face; chestStep: how far the shoulders moved since the last frame. */
  push(t: number, faceY: number, chestStep: number): void {
    this.chestPos += chestStep;
    const b = this.bucket;
    if (b.n && t - b.t >= 1 / RATE) {
      this.times.push(b.t);
      this.face.push(b.face / b.n);
      this.chest.push(b.chest / b.n);
      b.n = b.face = b.chest = 0;
      while (this.times[0] < t - WINDOW_S) {
        this.times.shift();
        this.face.shift();
        this.chest.shift();
      }
    }
    if (!b.n) b.t = t;
    b.n++;
    b.face += faceY;
    b.chest += this.chestPos;
    if (t >= this.next) {
      this.next = t + 1;
      this.estimate();
    }
  }

  private estimate(): void {
    const found = [breathRate(this.times, this.chest), breathRate(this.times, this.face)].filter((v) => v !== null);
    if (!found.length) {
      this.rate = null;
      return;
    }
    const best = found.reduce((a, b) => (b.snr > a.snr ? b : a));
    this.recent.push(best.rate);
    if (this.recent.length > 5) this.recent.shift();
    const mid = median(this.recent);
    const steady = this.recent.length >= 4 && this.recent.filter((v) => Math.abs(v - mid) < 2).length >= this.recent.length - 1;
    if (!steady || best.snr < (this.rate === null ? LOCK_DB : LOCK_DB - 1.5)) {
      this.rate = this.smooth = null;
      return;
    }
    this.smooth = this.smooth === null ? mid : this.smooth + 0.4 * (mid - this.smooth);
    this.rate = this.smooth;
  }
}
