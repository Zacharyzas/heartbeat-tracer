import { bandpass, bandPower, powerSpectrum, resample, type Spectrum } from './dsp';
import { pos } from './pos';
import { RateTracker } from './tracker';

export const RATE = 30;
export const HR_LO = 0.7;
export const HR_HI = 3.5;
export const WINDOW_S = 10;
/** Shortest stretch of clean video we are willing to estimate from. */
export const MIN_WINDOW_S = 4;
/** Half-width of a spectral line for a Hann window of this length. */
const LINE_HZ = 0.2;

/** Belief needed to start showing a number, and the lower level at which we stop. */
const SHOW = 0.99;
const HIDE = 0.6;
/** Average signal-to-noise the pulse must also have: a tracker alone would always follow something. */
const SHOW_DB = -1.5;
const HIDE_DB = -3.5;
/** At least two face regions must keep supporting the rate by this factor over the band average. */
const MIN_AGREE = 1.6;
/** The belief must last this many estimates (half-seconds) before the first number appears. */
const PATIENCE = 10;
/** An unmistakable pulse, backed by several regions, is shown much sooner. */
const CLEAR = { confidence: 0.995, db: 2, agree: 2.5, patience: 2 };

export type RGB = readonly [number, number, number];

/** Power in the pulse line and its first harmonic, relative to everything else in the band. */
export function pulseSnr(spec: Spectrum, f: number): number {
  const total = bandPower(spec, HR_LO, HR_HI);
  let signal = bandPower(spec, Math.max(HR_LO, f - LINE_HZ), Math.min(HR_HI, f + LINE_HZ));
  if (2 * f + LINE_HZ < HR_HI) signal += bandPower(spec, 2 * f - LINE_HZ / 2, 2 * f + LINE_HZ / 2);
  const noise = Math.max(total - signal, total * 1e-4);
  return noise > 0 ? 10 * Math.log10(signal / noise) : -20;
}

export interface HeartReading {
  /** Seconds of usable video in the buffer (0..WINDOW_S). */
  filled: number;
  snr: number;
  /** What the tracker is following, shown or not. For tuning and diagnostics. */
  trace?: { bpm: number; confidence: number; agree: number };
  /** null whenever the evidence is not good enough. */
  bpm: number | null;
}

export interface Wave {
  samples: Float64Array;
  /** Time of the last sample, seconds. */
  tEnd: number;
}

/**
 * Turns per-region mean skin colour into a heart rate.
 * Regions are processed separately and blended by how clean each one is, so a shadowed cheek or a
 * fringe over the forehead does not spoil the other regions.
 */
export class HeartRateEstimator {
  private times: number[] = [];
  private regions: number[][][];
  private readonly tracker = new RateTracker();
  private locked = false;
  private streak = 0;
  private clearStreak = 0;
  private meanSnr: number | null = null;
  private agree = 1;
  private steps = 0;
  private smooth: number | null = null;
  private weights: number[];
  private readonly count: number;

  constructor(regionCount = 3) {
    this.count = regionCount;
    this.weights = new Array(regionCount).fill(1 / regionCount);
    this.regions = this.emptyRegions();
  }

  private emptyRegions(): number[][][] {
    return Array.from({ length: this.count }, () => [[], [], []]);
  }

  reset(): void {
    this.times = [];
    this.regions = this.emptyRegions();
    this.tracker.reset();
    this.locked = false;
    this.streak = this.clearStreak = 0;
    this.meanSnr = null;
    this.agree = 1;
    this.steps = 0;
    this.smooth = null;
  }

  get filled(): number {
    const n = this.times.length;
    return n < 2 ? 0 : Math.min(WINDOW_S, this.times[n - 1] - this.times[0]);
  }

  push(t: number, colours: readonly (RGB | null)[]): void {
    this.times.push(t);
    for (let k = 0; k < this.count; k++) {
      const chan = this.regions[k];
      for (let c = 0; c < 3; c++) {
        const last = chan[c].length ? chan[c][chan[c].length - 1] : 0;
        chan[c].push(colours[k]?.[c] ?? last);
      }
    }
    let drop = 0;
    while (this.times.length - drop > 2 && this.times[drop + 1] < t - WINDOW_S) drop++;
    if (drop) {
      this.times.splice(0, drop);
      for (const chan of this.regions) for (const c of chan) c.splice(0, drop);
    }
  }

  private regionPulse(k: number, n: number, tEnd: number): Float64Array {
    const [r, g, b] = this.regions[k].map((c) => resample(this.times, c, tEnd, n, RATE));
    return bandpass(pos(r, g, b, RATE, true), HR_LO, HR_HI, RATE);
  }

  private pulses(): { list: Float64Array[]; tEnd: number } | null {
    const n = Math.floor(this.filled * RATE);
    if (n < 2 * RATE) return null;
    const tEnd = this.times[this.times.length - 1];
    return { list: this.regions.map((_, k) => this.regionPulse(k, n, tEnd)), tEnd };
  }

  private blend(list: Float64Array[]): Float64Array {
    const out = new Float64Array(list[0].length);
    list.forEach((p, k) => {
      let rms = 0;
      for (const v of p) rms += v * v;
      const w = this.weights[k] / (Math.sqrt(rms / p.length) || 1);
      for (let i = 0; i < p.length; i++) out[i] += p[i] * w;
    });
    return out;
  }

  /** Blended, filtered pulse for the current window. */
  wave(): Wave | null {
    const p = this.pulses();
    return p && { samples: this.blend(p.list), tEnd: p.tEnd };
  }

  /** Call about twice a second. */
  estimate(): HeartReading {
    const filled = this.filled;
    const p = filled < MIN_WINDOW_S ? null : this.pulses();
    if (!p) return { filled, snr: -20, bpm: null };

    const own = p.list.map((x) => relative(powerSpectrum(x, RATE)));
    const both = powerSpectrum(this.blend(p.list), RATE);
    const joint = relative(both);
    // Noise differs between forehead and cheeks, the heart does not: agreement counts extra.
    this.tracker.update((bpm) => {
      const i = Math.round(bpm / 60 / both.df);
      return 0.6 * joint[i] + (0.4 * own.reduce((s, r) => s + r[i], 0)) / own.length;
    });
    const { bpm, confidence } = this.tracker.best();

    // Trust each region by how clearly it shows the rate we are following.
    const at = Math.round(bpm / 60 / both.df);
    const w = own.map((r) => Math.max(0.3, r[at]));
    const sum = w.reduce((a, b) => a + b, 0);
    this.weights = this.weights.map((old, k) => old * 0.85 + (w[k] / sum) * 0.15);

    const snr = pulseSnr(both, bpm / 60);
    this.meanSnr = this.meanSnr === null ? snr : this.meanSnr + 0.15 * (snr - this.meanSnr);

    // Middle region's support: high only if at least two of the three regions back this rate.
    const support = own.map((r) => r[at]).sort((a, b) => a - b)[own.length >> 1];
    this.agree = this.steps++ === 0 ? support : this.agree + 0.15 * (support - this.agree);
    const trace = { bpm, confidence, agree: this.agree };

    const sure = confidence >= SHOW && this.meanSnr >= SHOW_DB;
    this.streak = sure ? this.streak + 1 : 0;
    const clear = confidence >= CLEAR.confidence && this.meanSnr >= CLEAR.db && this.agree >= CLEAR.agree;
    this.clearStreak = clear ? this.clearStreak + 1 : 0;
    this.locked = this.locked ? confidence >= HIDE && this.meanSnr >= HIDE_DB && this.agree >= MIN_AGREE : this.streak >= PATIENCE || this.clearStreak >= CLEAR.patience;
    if (!this.locked) {
      this.smooth = null;
      return { filled, snr: this.meanSnr, trace, bpm: null };
    }
    this.smooth = this.smooth === null ? bpm : this.smooth + 0.3 * (bpm - this.smooth);
    return { filled, snr: this.meanSnr, trace, bpm: this.smooth };
  }
}

/** Power divided by the average over the heart-rate band. */
function relative(s: Spectrum): Float64Array {
  const lo = Math.ceil(HR_LO / s.df);
  const hi = Math.floor(HR_HI / s.df);
  const mean = bandPower(s, HR_LO, HR_HI) / (hi - lo + 1) || 1;
  return s.power.map((v) => v / mean);
}
