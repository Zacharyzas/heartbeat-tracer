import { GRID } from '../vision/sampler';
import { bandpassAt } from './dsp';

const CELLS = GRID * GRID;
const KERNEL = [1, 3, 4, 3, 1];
/** Peak colour swing on screen, in 0..255 levels, at strength 1. */
const TARGET = 21;
const MAX_GAIN = 400;

/** Coverage-weighted blur, so background never bleeds into skin cells. */
export function blurCells(cells: Float32Array, coverage: Float32Array, out: Float32Array): void {
  const tmp = new Float32Array(CELLS * 4);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const o = (y * GRID + x) * 4;
      for (let k = -2; k <= 2; k++) {
        const xx = x + k;
        if (xx < 0 || xx >= GRID) continue;
        const i = y * GRID + xx;
        const w = coverage[i] * KERNEL[k + 2];
        tmp[o] += cells[i * 3] * w;
        tmp[o + 1] += cells[i * 3 + 1] * w;
        tmp[o + 2] += cells[i * 3 + 2] * w;
        tmp[o + 3] += w;
      }
    }
  }
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let w = 0;
      for (let k = -2; k <= 2; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= GRID) continue;
        const i = (yy * GRID + x) * 4;
        const f = KERNEL[k + 2];
        r += tmp[i] * f;
        g += tmp[i + 1] * f;
        b += tmp[i + 2] * f;
        w += tmp[i + 3] * f;
      }
      const o = (y * GRID + x) * 3;
      out[o] = w > 0 ? r / w : NaN;
      out[o + 1] = w > 0 ? g / w : NaN;
      out[o + 2] = w > 0 ? b / w : NaN;
    }
  }
}

/**
 * Eulerian colour magnification (after Wu et al., SIGGRAPH 2012), on a face-locked grid:
 * blur in space, bandpass each cell in time around the measured heart rate, multiply, add back.
 */
export class Magnifier {
  /** RGBA bytes: colour offset stored as 128 + 2 * levels. */
  readonly bytes = new Uint8Array(CELLS * 4).fill(128);
  /** How many times the real change is being multiplied right now. */
  gain = 0;
  private readonly blurred = new Float32Array(CELLS * 3);
  private readonly z1 = new Float32Array(CELLS * 3);
  private readonly z2 = new Float32Array(CELLS * 3);
  private readonly base = new Float32Array(CELLS * 3).fill(NaN);
  private readonly delta = new Float32Array(CELLS * 3);
  private freq = 1.2;
  private rms = 0;
  private presence = 0;
  private last = 0;
  private dt = 1 / 30;

  reset(): void {
    this.base.fill(NaN);
    this.z1.fill(0);
    this.z2.fill(0);
    this.rms = 0;
    this.presence = 0;
    this.gain = 0;
    this.bytes.fill(128);
  }

  /** Pass bpm = null when there is no trustworthy pulse: the effect fades out rather than amplifying noise. */
  push(t: number, cells: Float32Array, coverage: Float32Array, bpm: number | null, strength: number): void {
    const step = t - this.last;
    this.last = t;
    if (step > 0.5) this.reset();
    else if (step > 0) this.dt += (step - this.dt) * 0.05;
    if (bpm !== null) this.freq += (bpm / 60 - this.freq) * 0.1;
    this.presence += ((bpm === null ? 0 : 1) - this.presence) * 0.05;

    blurCells(cells, coverage, this.blurred);
    const f = bandpassAt(this.freq, 1 / this.dt, 1.1);
    const { blurred, base, z1, z2, delta } = this;
    for (let i = 0; i < delta.length; i++) {
      const v = blurred[i];
      if (Number.isNaN(v)) {
        base[i] = NaN;
        delta[i] = z1[i] = z2[i] = 0;
        continue;
      }
      if (Number.isNaN(base[i])) base[i] = v;
      base[i] += (v - base[i]) * 0.02;
      const x = v - base[i];
      const y = f.b0 * x + z1[i];
      z1[i] = -f.a1 * y + z2[i];
      z2[i] = f.b2 * x - f.a2 * y;
      delta[i] = y;
    }

    let sum = 0;
    let n = 0;
    for (let c = 0; c < CELLS; c++) {
      const i = c * 3;
      // Keep a quarter of the brightness change: enough depth, without amplifying flicker.
      const luma = 0.75 * (0.299 * delta[i] + 0.587 * delta[i + 1] + 0.114 * delta[i + 2]);
      delta[i] -= luma;
      delta[i + 1] -= luma;
      delta[i + 2] -= luma;
      if (coverage[c] > 0.5) {
        sum += Math.max(delta[i] ** 2, delta[i + 1] ** 2, delta[i + 2] ** 2);
        n++;
      }
    }
    const rms = n ? Math.sqrt(sum / n) : 0;
    this.rms = this.rms ? this.rms + (rms - this.rms) * 0.03 : rms;
    // Darker skin has a smaller absolute change, so gain adapts until the flush is equally visible.
    this.gain = Math.min(MAX_GAIN, TARGET / 1.4 / Math.max(this.rms, 1e-3)) * strength;
    const k = this.gain * this.presence;
    for (let c = 0; c < CELLS; c++) {
      for (let j = 0; j < 3; j++) {
        const v = 55 * Math.tanh((delta[c * 3 + j] * k) / 55); // soft limit on motion spikes
        this.bytes[c * 4 + j] = Math.round(128 + 2 * v);
      }
    }
  }
}
