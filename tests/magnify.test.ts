import { expect, it } from 'vitest';
import { Magnifier } from '../src/signal/magnify';
import { GRID } from '../src/vision/sampler';
import { beat, gauss, rng } from './sim';

function play(amp: number, bpm: number | null) {
  const m = new Magnifier();
  const rand = rng(4);
  const cells = new Float32Array(GRID * GRID * 3);
  const cover = new Float32Array(GRID * GRID).fill(1);
  const mid = (GRID * (GRID / 2) + GRID / 2) * 4;
  const trace: { t: number; blood: number; red: number; green: number }[] = [];
  for (let i = 0; i < 600; i++) {
    const t = 1 + i / 30;
    const blood = beat(t * 1.2);
    for (let c = 0; c < cover.length; c++) {
      cells[c * 3] = 180 * (1 - 0.43 * amp * blood) + 0.3 * gauss(rand);
      cells[c * 3 + 1] = 130 * (1 - amp * blood) + 0.3 * gauss(rand);
      cells[c * 3 + 2] = 105 * (1 - 0.69 * amp * blood) + 0.3 * gauss(rand);
    }
    m.push(t, cells, cover, bpm, 1);
    if (i > 420) trace.push({ t, blood, red: m.bytes[mid] - 128, green: m.bytes[mid + 1] - 128 });
  }
  return trace;
}

it('turns the face redder, clearly and in step, as blood arrives', () => {
  for (const amp of [0.006, 0.0022]) {
    const tr = play(amp, 72);
    const flush = tr.map((v) => v.red - v.green);
    const dot = tr.reduce((s, v, i) => s + v.blood * flush[i], 0);
    const corr = dot / Math.sqrt(tr.reduce((s, v) => s + v.blood ** 2, 0) * flush.reduce((s, v) => s + v * v, 0));
    expect(corr).toBeGreaterThan(0.85);
    expect(Math.max(...flush)).toBeGreaterThan(32);
  }
});

it('shows nothing without a trusted heart rate', () => {
  expect(Math.max(...play(0.006, null).map((v) => Math.abs(v.red)))).toBeLessThanOrEqual(1);
});
