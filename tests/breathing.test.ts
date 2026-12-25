import { expect, it } from 'vitest';
import { BreathingEstimator } from '../src/signal/breathing';
import { gauss, rng } from './sim';

function run(bpm: number, amp: number, seed: number, seconds = 45): (number | null)[] {
  const e = new BreathingEstimator();
  const rand = rng(seed);
  const out: (number | null)[] = [];
  let drift = 0;
  let last = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const t = i / 30;
    drift += 0.00025 * gauss(rand); // slow posture wander
    const chest = amp * Math.sin((2 * Math.PI * bpm * t) / 60);
    e.push(t, 0.4 * chest + drift + 0.002 * gauss(rand), chest - last + 0.0004 * gauss(rand));
    last = chest;
    if (i % 30 === 0 && t > 24) out.push(e.rate);
  }
  return out;
}

for (const bpm of [6, 10, 15, 22]) {
  it(`reads ${bpm} breaths per minute`, () => {
    const out = run(bpm, 0.012, bpm).filter((v): v is number => v !== null);
    expect(out.length).toBeGreaterThan(12);
    for (const v of out) expect(Math.abs(v - bpm)).toBeLessThan(1.5);
  });
}

it('rarely claims a rate when there is only posture drift', () => {
  let shown = 0;
  let total = 0;
  for (let s = 0; s < 40; s++) {
    const out = run(12, 0, s + 50);
    total += out.length;
    shown += out.filter((v) => v !== null).length;
  }
  expect(shown / total).toBeLessThan(0.1);
});
