/**
 * Follows the heart rate through noise.
 *
 * Keeps a probability for every possible BPM. Each update spreads the probabilities a little (a heart
 * only speeds up or slows down gradually), then multiplies in the evidence from the newest spectrum.
 * A real pulse keeps gathering support at one rate; noise peaks jump around and cancel out.
 */
const LO = 42;
const HI = 210;
const STEP = 1;
const N = (HI - LO) / STEP + 1;
/** Typical heart-rate change between updates, in BPM. */
const SPREAD = 1.3;
/** Chance per update that the current belief is simply wrong; keeps the tracker able to recover. */
const DOUBT = 0.01;
/** Neighbouring windows share most of their video, so each one counts only partly as new evidence. */
const EVIDENCE = 0.25;

const KERNEL = Array.from({ length: 9 }, (_, i) => Math.exp(-(((i - 4) / SPREAD) ** 2) / 2));
const KSUM = KERNEL.reduce((a, b) => a + b, 0);

export class RateTracker {
  private p = new Float64Array(N).fill(1 / N);

  reset(): void {
    this.p.fill(1 / N);
  }

  /** `evidence(bpm)` is spectral power relative to the band average (1 = no better than noise). */
  update(evidence: (bpm: number) => number, weight = 1): void {
    const next = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = 0; k < 9; k++) s += KERNEL[k] * this.p[Math.min(N - 1, Math.max(0, i + k - 4))];
      next[i] = ((1 - DOUBT) * s) / KSUM + DOUBT / N;
    }
    let sum = 0;
    for (let i = 0; i < N; i++) {
      next[i] *= Math.exp(EVIDENCE * weight * evidence(LO + i * STEP));
      sum += next[i];
    }
    for (let i = 0; i < N; i++) next[i] /= sum;
    this.p = next;
  }

  /** Most believable rate, and how much of the total belief lies within a few BPM of it. */
  best(): { bpm: number; confidence: number } {
    const { p } = this;
    let top = 0;
    for (let i = 1; i < N; i++) if (p[i] > p[top]) top = i;
    let mass = 0;
    let mean = 0;
    for (let i = Math.max(0, top - 6); i <= Math.min(N - 1, top + 6); i++) {
      mass += p[i];
      mean += p[i] * (LO + i * STEP);
    }
    return { bpm: mean / mass, confidence: mass };
  }
}
