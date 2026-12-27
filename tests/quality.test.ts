import { expect, it } from 'vitest';
import { Debounce } from '../src/signal/quality';

it('ignores a brief wobble but reports a lasting one', () => {
  const d = new Debounce();
  expect(d.update(0, 'moving')).toBeNull();
  expect(d.update(0.5, 'moving')).toBeNull();
  expect(d.update(0.6, null)).toBeNull();
  expect(d.update(0.7, 'moving')).toBeNull();
  expect(d.update(2, 'moving')).toBe('moving');
});
