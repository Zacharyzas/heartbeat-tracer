import { expect, it } from 'vitest';
import { breathAt, SESSION_S, verdict } from '../src/signal/session';

it('breathes in for 4 s and out for 6 s without jumps, ending empty', () => {
  expect(breathAt(0)).toMatchObject({ phase: 'in', size: 0, count: 4 });
  expect(breathAt(3.99).size).toBeGreaterThan(0.99);
  expect(breathAt(4)).toMatchObject({ phase: 'out', count: 6 });
  expect(breathAt(SESSION_S).size).toBeCloseTo(0);
  for (let t = 0; t < 60; t += 1 / 60) expect(Math.abs(breathAt(t).size - breathAt(t + 1 / 60).size)).toBeLessThan(0.02);
});

it('describes the result honestly', () => {
  expect(verdict(82.4, 75.2).title).toContain('slowed by 7');
  expect(verdict(75, 76).title).toContain('steady');
  expect(verdict(70, 78).title).toContain('rose by 8');
  expect(verdict(70, null).text).toContain('no clean ending reading');
  expect(verdict(null, null).text).toContain('no clean reading');
  expect(verdict(82, 75, 4, 2).text).toContain('less nervous');
  expect(verdict(82, 75, 2, 4).text).not.toContain('less nervous');
  expect(verdict(75, 75, 4, 2).title).toContain('less nervous');
});
