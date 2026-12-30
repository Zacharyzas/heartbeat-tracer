import { expect, it } from 'vitest';
import { change, compare, seat } from '../src/duo';

const at = (x: number, w = 100) => ({ x, y: 100, w });

it('seats two new people left to right on the mirrored screen', () => {
  expect(seat([null, null], [at(100), at(500)])).toEqual([1, 0]);
  expect(seat([null, null], [at(500), at(100)])).toEqual([0, 1]);
});

it('keeps people in their seats whatever order the tracker reports them in', () => {
  expect(seat([at(500), at(100)], [at(110), at(490)])).toEqual([1, 0]);
  expect(seat([at(500), at(100)], [at(490), at(110)])).toEqual([0, 1]);
});

it('does not move someone when their friend looks away', () => {
  expect(seat([at(500), at(100)], [at(105)])).toEqual([null, 0]);
  expect(seat([at(500), null], [at(505), at(100)])).toEqual([0, 1]);
});

it('gives a newcomer the empty seat, not the seat of someone who just looked away', () => {
  expect(seat([at(500), null], [at(100)])).toEqual([null, 0]);
});

it('ignores a face reported twice', () => {
  expect(seat([at(500), at(100)], [at(500), at(510)])).toEqual([0, null]);
  expect(seat([null, null], [])).toEqual([null, null]);
});

it('compares hearts in plain words', () => {
  expect(compare(72.4, 71.6, 'Ana', 'Ben')).toBe('Your hearts are beating at the same speed.');
  expect(compare(72, 74, 'Ana', 'Ben')).toBe('Nearly the same: 2 BPM apart.');
  expect(compare(72, 86, 'Ana', 'Ben')).toBe('Ben’s heart is 14 BPM faster.');
});

it('says what breathing together did to each heart', () => {
  expect(change('Maya', 90, 82.4)).toBe('Maya: 8 BPM slower.');
  expect(change('Maya', 80, 81)).toBe('Maya: steady.');
  expect(change('Maya', 80, null)).toContain('no clear reading');
});
