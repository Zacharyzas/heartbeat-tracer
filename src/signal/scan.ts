import { bandpass, powerSpectrum, resample } from './dsp';
import { HR_HI, HR_LO, RATE } from './heartRate';
import { pos } from './pos';

const LO = 42;
const HI = 200;
const N = HI - LO + 1;
const WINDOW = 10 * RATE;
const SIZE = 2048;
const J_LO = Math.ceil((HR_LO / RATE) * SIZE);
const J_HI = Math.floor((HR_HI / RATE) * SIZE);
/** Cost of the heart rate changing by 1 BPM between steps one second apart. */
const DRIFT_COST = 0.12;
const MAX_STEP = 4;
/** Head travel within a second, in face widths, at which a moment counts for half. */
const CALM = 0.07;

export interface Scan {
  /** Average heart rate over the recording. */
  bpm: number;
  /** How far the pulse stands above the band average, along its whole path. */
  strength: number;
  /** Lead over the best rival rate. */
  lead: number;
  /**
   * How blood-like the color change is, 0..1. Blood dims green far more than red and leaves the
   * yellow-blue balance alone. Camera color noise has no such preference.
   */
  blood: number;
}

/**
 * Heart rate from a finished recording. Unlike the live reading, which must decide at every moment,
 * this looks for the one path through time that has the most support over the entire recording,
 * so faint pulses that never win any single moment can still win overall.
 *
 * regions[k][c][i] = colour channel c of face region k at times[i].
 * motion[i] = head travel at times[i], in face widths. Moments of movement count for less.
 */
export function scan(times: number[], regions: number[][][], motion?: number[], evenness = 1): Scan | null {
  const span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
  const n = Math.floor(span * RATE);
  if (n < 0.8 * WINDOW) return null;
  const tEnd = times[times.length - 1];
  const trust = motion && resample(times, motion.map(calm), tEnd, n, RATE);
  const greenRed = new Float64Array(n);
  const yellowBlue = new Float64Array(n);
  const pulses = regions.map((chan) => {
    const [r, g, b] = chan.map((c) => resample(times, c, tEnd, n, RATE));
    const [nr, ng, nb] = [r, g, b].map((c) => {
      const mean = c.reduce((a, v) => a + v, 0) / n || 1;
      return c.map((v) => v / mean);
    });
    for (let i = 0; i < n; i++) {
      greenRed[i] += (ng[i] - nr[i]) / Math.SQRT2;
      yellowBlue[i] += (nr[i] + ng[i] - 2 * nb[i]) / Math.sqrt(6);
    }
    const p = bandpass(pos(r, g, b, RATE, evenness, trust), 0.45, 4.5, RATE);
    let rms = 0;
    for (const v of p) rms += v * v;
    rms = Math.sqrt(rms / n) || 1;
    return p.map((v) => v / rms);
  });
  const joint = new Float64Array(n);
  for (const p of pulses) for (let i = 0; i < n; i++) joint[i] += p[i];

  const len = Math.min(WINDOW, n);
  // Raw spectra first: [joint, ...regions] for each one-second step.
  const raw: Float64Array[][] = [];
  for (let from = 0; from + len <= n; from += RATE) {
    raw.push([joint, ...pulses].map((x) => powerSpectrum(x.subarray(from, from + len), RATE, SIZE).power));
  }
  // Camera noise is stronger at slow rates. Level that slope, or noise would pass for a slow pulse.
  const floors = raw[0].map((_, s) => background(raw.map((r) => r[s])));
  const steps = raw.map((spectra) => {
    const level = spectra.map((p, s) => {
      const out = new Float64Array(p.length);
      let sum = 0;
      for (let j = J_LO; j <= J_HI; j++) sum += out[j] = p[j] / floors[s][j];
      const mean = sum / (J_HI - J_LO + 1) || 1;
      return out.map((v) => v / mean);
    });
    return Float64Array.from({ length: N }, (_, i) => {
      const at = ((LO + i) / 60 / RATE) * SIZE;
      const j = Math.floor(at);
      const read = (x: Float64Array) => x[j] * (1 - at + j) + x[j + 1] * (at - j);
      return 0.6 * read(level[0]) + (0.4 * level.slice(1).reduce((s, x) => s + read(x), 0)) / pulses.length;
    });
  });

  const best = follow(steps, () => true);
  const rival = follow(steps, (i) => Math.abs(LO + i - best.bpm) > 10);
  return { bpm: best.bpm, strength: best.score, lead: best.score - rival.score, blood: bloodShare(greenRed, yellowBlue, len, best.path) };
}

/** How far to trust a moment: 1 while sitting normally, falling quickly once the head really moves. */
const calm = (motion: number): number => 1 / (1 + (motion / CALM) ** 4);

/** Share of the color change at the heart rate that runs along the green-red axis. */
function bloodShare(greenRed: Float64Array, yellowBlue: Float64Array, len: number, path: number[]): number {
  let a = 0;
  let b = 0;
  const [x, y] = [greenRed, yellowBlue].map((v) => bandpass(v, 0.45, 4.5, RATE));
  path.forEach((bpm, step) => {
    const from = step * RATE;
    const j = Math.round((bpm / 60 / RATE) * SIZE);
    const at = (v: Float64Array) => {
      const p = powerSpectrum(v.subarray(from, from + len), RATE, SIZE).power;
      return p[j - 2] + p[j] + p[j + 2];
    };
    a += at(x);
    b += at(y);
  });
  return a / (a + b || 1);
}

/** Noise level per frequency: a power law fitted to the average spectrum, leaving out its tallest peak. */
function background(spectra: Float64Array[]): Float64Array {
  const avg = new Float64Array(spectra[0].length);
  for (const p of spectra) for (let j = J_LO; j <= J_HI; j++) avg[j] += p[j];
  let skip = -1;
  let slope = 0;
  let base = 0;
  for (let pass = 0; pass < 3; pass++) {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let j = J_LO; j <= J_HI; j++) {
      if (skip >= 0 && Math.abs(j - skip) < (0.25 / RATE) * SIZE) continue;
      const x = Math.log(j);
      const y = Math.log(avg[j] + 1e-12);
      n++;
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
    }
    slope = Math.min(0, (n * sxy - sx * sy) / (n * sxx - sx * sx));
    base = (sy - slope * sx) / n;
    let top = -Infinity;
    for (let j = J_LO; j <= J_HI; j++) {
      const over = Math.log(avg[j] + 1e-12) - base - slope * Math.log(j);
      if (over > top) {
        top = over;
        skip = j;
      }
    }
  }
  return avg.map((_, j) => (j ? Math.exp(base + slope * Math.log(j)) : 1));
}

/** Best-supported path through time (Viterbi), limited to allowed rates. */
function follow(steps: Float64Array[], allowed: (i: number) => boolean): { bpm: number; score: number; path: number[] } {
  const back: Int16Array[] = [];
  let score = Float64Array.from(steps[0], (v, i) => (allowed(i) ? v : -1e9));
  let sum = Float64Array.from({ length: N }, (_, i) => LO + i);
  for (let t = 1; t < steps.length; t++) {
    const nextScore = new Float64Array(N).fill(-1e9);
    const nextSum = new Float64Array(N);
    const cameFrom = new Int16Array(N);
    for (let i = 0; i < N; i++) {
      if (!allowed(i)) continue;
      let from = i;
      let top = -Infinity;
      for (let j = Math.max(0, i - MAX_STEP); j <= Math.min(N - 1, i + MAX_STEP); j++) {
        const v = score[j] - DRIFT_COST * Math.abs(i - j);
        if (v > top) {
          top = v;
          from = j;
        }
      }
      nextScore[i] = top + steps[t][i];
      nextSum[i] = sum[from] + LO + i;
      cameFrom[i] = from;
    }
    score = nextScore;
    sum = nextSum;
    back.push(cameFrom);
  }
  let at = 0;
  for (let i = 1; i < N; i++) if (score[i] > score[at]) at = i;
  const path = [at];
  for (let t = back.length - 1; t >= 0; t--) path.unshift(back[t][path[0]]);
  return { bpm: sum[at] / steps.length, score: score[at] / steps.length, path: path.map((i) => LO + i) };
}
