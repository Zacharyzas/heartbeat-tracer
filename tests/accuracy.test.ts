import { expect, it } from 'vitest';
import { summarise, toMarkdown, type Trial } from '../src/signal/accuracy';

const trial = (reference: number, app: number, conditions = ''): Trial => ({
  id: String(reference), at: '2027-01-05T10:00:00', reference, app, method: 'Counted by hand', conditions,
});

it('summarises errors', () => {
  expect(summarise([])).toBeNull();
  expect(summarise([trial(70, 72.4), trial(80, 77), trial(60, 60)])).toMatchObject({ count: 3, worst: 3, mae: 5 / 3, bias: -1 / 3 });
});

it('exports a valid markdown table even with awkward notes', () => {
  const md = toMarkdown([trial(70, 72, 'lamp | window\nnight')]);
  const [head, rule, row] = md.split('\n');
  const cols = (s: string) => s.split(/(?<!\\)\|/).length;
  expect(cols(row)).toBe(cols(head));
  expect(cols(rule)).toBe(cols(head));
  expect(row).toContain('2027-01-05 10:00');
  expect(row).toContain('+2');
  expect(md).toContain('Mean absolute error: **2.0 BPM**');
});
