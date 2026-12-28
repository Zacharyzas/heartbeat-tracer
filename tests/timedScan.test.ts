import { describe, expect, it } from 'vitest';
import { measure, needed, TimedScan, type Row } from '../src/signal/timedScan';
import { pos } from '../src/signal/pos';
import { person, SKINS, type Person } from './sim';

const faint = { ...SKINS.medium, amp: 0.0025 };
const bpmOf = (s: number) => 50 + ((s * 37) % 90);

function run(p: Omit<Person, 'seed' | 'bpm'>, seed: number) {
  const { times, colours, truth, motion } = person({ ...p, seed: seed * 577 + 3, bpm: bpmOf(seed) });
  const rows: Row[] = [];
  const scan = new TimedScan();
  for (let i = 0; i < times.length && scan.state.phase !== 'done' && scan.state.phase !== 'failed'; i++) {
    rows.push([times[i], ...colours[i].flat(), 0, motion[i]]);
    scan.step(times[i], rows, null);
  }
  const real = truth.slice(0, rows.length).reduce((a, b) => a + b, 0) / rows.length;
  return { ...scan.state, error: scan.state.bpm === null ? 0 : Math.abs(scan.state.bpm - real) };
}
const many = (p: Omit<Person, 'seed' | 'bpm'>, n: number) => Array.from({ length: n }, (_, s) => run(p, s + 1));
const share = (r: { phase: string }[]) => r.filter((v) => v.phase === 'done').length / r.length;

describe('30-second reading', () => {
  it('finishes early when the pulse is clear, and is right', () => {
    const r = many({ skin: SKINS.medium, move: 1, noise: 0.2 }, 12);
    expect(share(r)).toBeGreaterThan(0.9);
    expect(Math.max(...r.map((v) => v.error))).toBeLessThan(4);
    expect(r.filter((v) => v.elapsed < 21).length).toBeGreaterThan(8);
    expect(r.filter((v) => v.elapsed < 11).length).toBeGreaterThan(3);
  }, 30000);

  it('finds faint pulses from people who are far away and moving', () => {
    const r = many({ skin: faint, move: 2.5, noise: 0.45, shiftEvery: 8 }, 40);
    expect(share(r)).toBeGreaterThan(0.3);
    expect(r.filter((v) => v.error > 6).length).toBeLessThan(3);
  }, 30000);

  it('rarely gives a number when there is no pulse', () => {
    const r = [
      ...many({ skin: faint, move: 1, noise: 0.35, pulse: false }, 40),
      ...many({ skin: faint, move: 2.5, noise: 0.4, shiftEvery: 8, pulse: false }, 40),
      ...many({ skin: faint, move: 1.5, noise: 0.08, shared: 0.25, pulse: false }, 40),
    ];
    expect(share(r)).toBeLessThan(0.025);
  }, 60000);

  it('never gives up while a live reading is holding steady', () => {
    const s = new TimedScan();
    for (let t = 0; t <= 31; t += 0.1) s.step(t, [], t > 12 ? 71 : null);
    expect(s.state.phase).toBe('done');
    expect(s.state.bpm).toBeCloseTo(71);
  });

  it('starts over after the face is gone for a while, but not after a blink', () => {
    const s = new TimedScan();
    s.step(0, [], null);
    s.step(5, [], null);
    expect(s.state.elapsed).toBe(0);
    s.step(7, [], null);
    expect(s.state.elapsed).toBe(2);
  });

  it('refuses short recordings and asks more of shorter ones', () => {
    expect(measure([], 0, 30)).toBeNull();
    expect(needed(8)).toBe(Infinity);
    expect(needed(15)).toBeGreaterThan(needed(30));
    expect(needed(30)).toBeGreaterThan(needed(45));
  });
});

it('turns down moments when the head was moving', () => {
  const n = 600;
  const wave = Float64Array.from({ length: n }, (_, i) => 1 + 0.01 * Math.sin((2 * Math.PI * 1.2 * i) / 30));
  const still = new Float64Array(n).fill(170);
  const trust = Float64Array.from({ length: n }, (_, i) => (i < 300 ? 1 : 0.1));
  const out = pos(still, wave.map((v) => v * 120), still, 30, 1, trust);
  const size = (from: number) => Math.hypot(...out.subarray(from, from + 150));
  expect(size(400)).toBeLessThan(0.2 * size(100));
});
