import { expect, it } from 'vitest';
import { FlowMap } from '../src/signal/flowMap';
import { GRID } from '../src/vision/sampler';
import { beat, gauss, rng } from './sim';

it('shows strong pulse where there is one and weak pulse where there is none', () => {
  const map = new FlowMap();
  const rand = rng(8);
  const cells = new Float32Array(GRID * GRID * 3);
  const cover = new Float32Array(GRID * GRID).fill(1);
  let slowest = 0;
  for (let i = 0; i < 420; i++) {
    const t = i / 30;
    const v = 0.006 * beat(1.2 * t);
    for (let c = 0; c < cover.length; c++) {
      const k = c % GRID < GRID / 2 ? v : 0;
      cells[c * 3] = 180 * (1 - 0.43 * k) + 0.35 * gauss(rand);
      cells[c * 3 + 1] = 130 * (1 - k) + 0.35 * gauss(rand);
      cells[c * 3 + 2] = 105 * (1 - 0.69 * k) + 0.35 * gauss(rand);
    }
    map.push(t, cells, cover);
    const t0 = performance.now();
    map.update(72, cover);
    if (i > 300) slowest = Math.max(slowest, performance.now() - t0);
  }
  const mean = (lo: number, hi: number) => {
    let s = 0;
    let n = 0;
    for (let c = 0; c < cover.length; c++) {
      const x = c % GRID;
      if (x >= lo && x < hi) {
        s += map.db[c];
        n++;
      }
    }
    return s / n;
  };
  expect(mean(0, 10)).toBeGreaterThan(mean(14, 24) + 8);
  expect(slowest).toBeLessThan(25);
});
