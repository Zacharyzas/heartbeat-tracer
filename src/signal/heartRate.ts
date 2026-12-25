import { bandpass, bandPower, findPeak, median, powerSpectrum, resample, type Spectrum } from './dsp';
import { pos } from './pos';

export const RATE = 30;
export const HR_LO = 0.7;
export const HR_HI = 3.5;
export const WINDOW_S = 10;
/** Shortest stretch of clean video we are willing to estimate from. */
export const MIN_WINDOW_S = 8;
/** Half-width of a spectral line for a Hann window of this length. */
const LINE_HZ = 0.2;

/** A pulse must beat the rest of the band by this much, and stay put, before we show a number. */
export const LOCK_SNR_DB = 2.5;
const HOLD_SNR_DB = 0.5;
const HISTORY = 7;
const AGREE_BPM = 7;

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
  private raw: number[] = [];
  private locked = false;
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
    this.raw = [];
    this.locked = false;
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
    return bandpass(pos(r, g, b, RATE), HR_LO, HR_HI, RATE);
  }

  /** Blended, filtered pulse for the current window. */
  wave(updateWeights = false): Wave | null {
    const n = Math.floor(this.filled * RATE);
    if (n < 2 * RATE) return null;
    const tEnd = this.times[this.times.length - 1];
    const pulses: Float64Array[] = [];
    for (let k = 0; k < this.count; k++) pulses.push(this.regionPulse(k, n, tEnd));

    if (updateWeights) {
      const w = pulses.map((p) => {
        const spec = powerSpectrum(p, RATE);
        const peak = findPeak(spec, HR_LO, HR_HI);
        return peak ? 10 ** (pulseSnr(spec, peak.freq) / 10) + 0.05 : 0;
      });
      const sum = w.reduce((a, b) => a + b, 0) || 1;
      this.weights = this.weights.map((old, k) => old * 0.6 + (w[k] / sum) * 0.4);
    }

    const out = new Float64Array(n);
    pulses.forEach((p, k) => {
      let rms = 0;
      for (let i = 0; i < n; i++) rms += p[i] * p[i];
      rms = Math.sqrt(rms / n) || 1;
      const w = this.weights[k] / rms;
      for (let i = 0; i < n; i++) out[i] += p[i] * w;
    });
    return { samples: out, tEnd };
  }

  /** Call about twice a second. */
  estimate(): HeartReading {
    const filled = this.filled;
    if (filled < MIN_WINDOW_S) return { filled, snr: -20, bpm: null };
    const wave = this.wave(true);
    if (!wave) return { filled, snr: -20, bpm: null };

    const spec = powerSpectrum(wave.samples, RATE);
    let peak = findPeak(spec, HR_LO, HR_HI);
    if (!peak) return { filled, snr: -20, bpm: null };

    // Once locked, prefer a nearly-as-strong peak close to where the heart was a moment ago.
    if (this.locked && this.smooth !== null) {
      const f = this.smooth / 60;
      const near = findPeak(spec, Math.max(HR_LO, f - 0.2), Math.min(HR_HI, f + 0.2));
      if (near && near.power > 0.6 * peak.power) peak = near;
    }

    const snr = pulseSnr(spec, peak.freq);
    this.raw.push(peak.freq * 60);
    if (this.raw.length > HISTORY) this.raw.shift();

    const mid = median(this.raw);
    const agree = this.raw.filter((v) => Math.abs(v - mid) <= AGREE_BPM).length;
    const steady = this.raw.length >= 5 && agree >= this.raw.length - 1;
    this.locked = steady && snr >= (this.locked ? HOLD_SNR_DB : LOCK_SNR_DB);

    if (!this.locked) {
      this.smooth = null;
      return { filled, snr, bpm: null };
    }
    this.smooth = this.smooth === null ? mid : this.smooth + 0.35 * (mid - this.smooth);
    return { filled, snr, bpm: this.smooth };
  }
}
