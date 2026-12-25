import { GRID } from '../vision/sampler';
import { powerSpectrum, resample } from './dsp';
import { MIN_WINDOW_S, pulseSnr, RATE, WINDOW_S } from './heartRate';
import { pos } from './pos';

const CELLS = GRID * GRID;
/** Every cell is refreshed about this often; work is spread across frames to keep the picture smooth. */
const REFRESH_FRAMES = 40;
const FLOOR_DB = -6;

/** Pulse strength (signal-to-noise at the measured heart rate) for each small patch of the face. */
export class FlowMap {
  /** RGBA bytes: R = strength 0..255, A = whether the cell holds a value. */
  readonly bytes = new Uint8Array(CELLS * 4);
  /** dB per cell, NaN where unknown. */
  readonly db = new Float32Array(CELLS).fill(NaN);
  private times: number[] = [];
  private frames: Float32Array[] = [];
  private cursor = 0;
  private top = 6;

  reset(): void {
    this.times = [];
    this.frames = [];
    this.db.fill(NaN);
    this.bytes.fill(0);
  }

  get ready(): boolean {
    return this.times.length > 2 && this.times[this.times.length - 1] - this.times[0] >= MIN_WINDOW_S;
  }

  push(t: number, cells: Float32Array, coverage: Float32Array): void {
    const last = this.frames[this.frames.length - 1];
    // Average each cell with its neighbours: overlapping patches give less noise and a smooth map.
    const out = new Float32Array(CELLS * 3);
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const o = (y * GRID + x) * 3;
        let r = 0;
        let g = 0;
        let b = 0;
        let w = 0;
        if (coverage[y * GRID + x] > 0) {
          for (let yy = Math.max(0, y - 1); yy <= Math.min(GRID - 1, y + 1); yy++) {
            for (let xx = Math.max(0, x - 1); xx <= Math.min(GRID - 1, x + 1); xx++) {
              const i = yy * GRID + xx;
              const c = coverage[i];
              r += cells[i * 3] * c;
              g += cells[i * 3 + 1] * c;
              b += cells[i * 3 + 2] * c;
              w += c;
            }
          }
        }
        if (w > 0) {
          out[o] = r / w;
          out[o + 1] = g / w;
          out[o + 2] = b / w;
        } else if (last) {
          out[o] = last[o];
          out[o + 1] = last[o + 1];
          out[o + 2] = last[o + 2];
        }
      }
    }
    this.times.push(t);
    this.frames.push(out);
    while (this.times.length > 2 && this.times[1] < t - WINDOW_S) {
      this.times.shift();
      this.frames.shift();
    }
  }

  /** Recompute a few cells. Call once per frame while the map is on screen. */
  update(bpm: number, coverage: Float32Array): void {
    if (!this.ready) return;
    const tEnd = this.times[this.times.length - 1];
    const n = Math.floor((tEnd - this.times[0]) * RATE);
    let budget = Math.ceil(CELLS / 2 / REFRESH_FRAMES);
    for (let tries = 0; tries < CELLS && budget > 0; tries++) {
      this.cursor = (this.cursor + 233) % CELLS; // 233 is coprime with 576, so this visits every cell in scattered order
      const c = this.cursor;
      if (coverage[c] < 0.35) {
        this.db[c] = NaN;
        continue;
      }
      budget--;
      const chan = [0, 1, 2].map((k) => resample(this.times, this.frames.map((f) => f[c * 3 + k]), tEnd, n, RATE));
      const spec = powerSpectrum(pos(chan[0], chan[1], chan[2], RATE), RATE, 1024);
      const snr = Math.max(-12, Math.min(20, pulseSnr(spec, bpm / 60)));
      this.db[c] = Number.isNaN(this.db[c]) ? snr : this.db[c] + 0.5 * (snr - this.db[c]);
    }
    this.paint();
  }

  private paint(): void {
    const known = Array.from(this.db).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
    if (!known.length) return;
    // The colour scale tops out at this face's strongest patches, but never pretends noise is strong.
    const p95 = known[Math.floor(known.length * 0.95)];
    this.top += (Math.max(4, p95) - this.top) * 0.05;
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        let sum = 0;
        let w = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(GRID - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(GRID - 1, x + 1); xx++) {
            const v = this.db[yy * GRID + xx];
            if (Number.isNaN(v)) continue;
            const k = yy === y && xx === x ? 3 : 1;
            sum += v * k;
            w += k;
          }
        }
        const o = (y * GRID + x) * 4;
        const f = w ? (sum / w - FLOOR_DB) / (this.top - FLOOR_DB) : 0;
        this.bytes[o] = Math.round(255 * Math.min(1, Math.max(0, f)));
        this.bytes[o + 3] = w ? 255 : 0;
      }
    }
  }
}
