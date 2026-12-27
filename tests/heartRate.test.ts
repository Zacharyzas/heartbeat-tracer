import { describe, expect, it } from 'vitest';
import { bandpass, findPeak, powerSpectrum } from '../src/signal/dsp';
import { HeartRateEstimator } from '../src/signal/heartRate';
import { gauss, rng, score, SKINS, skinSampler, type Person, type Score } from './sim';

function run(sample: (t: number, k: number) => [number, number, number], seconds: number, seed = 9) {
  const est = new HeartRateEstimator(3);
  const rand = rng(seed);
  const shown: (number | null)[] = [];
  let t = 0;
  let next = 0;
  while (t < seconds) {
    est.push(t, [sample(t, 0), sample(t, 1), sample(t, 2)]);
    if (t >= next) {
      shown.push(est.estimate().bpm);
      next += 0.5;
    }
    t += 1 / 30 + (rand() - 0.5) * 0.012; // webcams do not tick evenly
  }
  return shown;
}

describe('dsp', () => {
  it('finds a sine frequency to within 0.3 BPM', () => {
    const x = Float64Array.from({ length: 300 }, (_, i) => Math.sin((2 * Math.PI * 1.234 * i) / 30));
    const p = findPeak(powerSpectrum(x, 30), 0.7, 3.5)!;
    expect(Math.abs(p.freq * 60 - 74.04)).toBeLessThan(0.3);
  });
  it('bandpass keeps the pulse and removes slow drift', () => {
    const x = Float64Array.from({ length: 300 }, (_, i) => Math.sin((2 * Math.PI * 1.2 * i) / 30) + 20 * Math.sin((2 * Math.PI * 0.05 * i) / 30));
    const y = bandpass(x, 0.7, 3.5, 30);
    const peak = Math.max(...y.slice(60, 240));
    expect(peak).toBeGreaterThan(0.75);
    expect(peak).toBeLessThan(1.3);
  });
});

describe('heart rate', () => {
  for (const [name, skin] of Object.entries(SKINS)) {
    for (const bpm of [48, 72, 110, 165]) {
      it(`${name} skin at ${bpm} BPM`, () => {
        const s = [1, 2, 3].map((seed) => skinSampler({ bpm, skin, noise: 0.08, sway: 0.004, seed: seed * 77 + bpm }));
        const shown = run((t, k) => s[k](t), 25).filter((v): v is number => v !== null);
        expect(shown.length).toBeGreaterThan(20);
        for (const v of shown) expect(Math.abs(v - bpm)).toBeLessThan(4);
      });
    }
  }

  it('stays silent on pure noise at least 98% of the time', () => {
    let total = 0;
    let shown = 0;
    for (let seed = 0; seed < 40; seed++) {
      const rand = rng(seed + 100);
      const out = run(() => [170 + 0.3 * gauss(rand), 120 + 0.3 * gauss(rand), 100 + 0.3 * gauss(rand)], 30, seed);
      const ready = out.slice(20);
      total += ready.length;
      shown += ready.filter((v) => v !== null).length;
    }
    console.log(`false readings on noise: ${shown}/${total}`);
    expect(shown / total).toBeLessThan(0.02);
  });
});

describe('people who move like people', () => {
  const average = (c: Omit<Person, 'seed' | 'bpm'>) => {
    const all = Array.from({ length: 60 }, (_, s) => score(new HeartRateEstimator(3), { ...c, seed: s * 97 + 21, bpm: 52 + ((s * 37) % 80) }));
    const mean = (k: keyof Score) => all.reduce((a, v) => a + v[k], 0) / all.length;
    return { shown: mean('shown'), drops: mean('drops'), error: mean('error') };
  };
  const skin = { ...SKINS.medium, amp: 0.003 };

  it('holds a reading in an average room', () => {
    const r = average({ skin, move: 1, noise: 0.35 });
    expect(r.shown).toBeGreaterThan(0.7);
    expect(r.drops).toBeLessThan(0.7);
    expect(r.error).toBeLessThan(3);
  }, 30000);
  it('survives shifting in the chair', () => {
    const r = average({ skin, move: 1, noise: 0.3, shiftEvery: 9 });
    expect(r.shown).toBeGreaterThan(0.8);
    expect(r.drops).toBeLessThan(0.5);
  }, 30000);
  it('stays quiet when there is no pulse to find', () => {
    expect(average({ skin, move: 1, noise: 0.35, pulse: false }).shown).toBeLessThan(0.03);
  }, 30000);
  it('is not fooled by color noise that hits the whole face at once', () => {
    expect(average({ skin, move: 1.5, noise: 0.08, shared: 0.25, pulse: false }).shown).toBeLessThan(0.05);
  }, 30000);
  it('finds a clear pulse within 10 seconds', () => {
    const est = new HeartRateEstimator(3);
    const s = [1, 2, 3].map((seed) => skinSampler({ bpm: 72, skin: SKINS.medium, noise: 0.08, sway: 0.004, seed }));
    let first = Infinity;
    for (let i = 0; i < 600 && first === Infinity; i++) {
      const t = i / 30;
      est.push(t, s.map((f) => f(t)));
      if (i % 15 === 0 && est.estimate().bpm !== null) first = t;
    }
    expect(first).toBeLessThan(10);
  });
});
