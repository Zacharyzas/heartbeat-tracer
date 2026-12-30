import { expect, it } from 'vitest';
import { backedUp, clock, findings, progress, summarize, type TalkPoint } from '../src/signal/talk';

const track = (...bpm: number[]): TalkPoint[] => bpm.map((v, i) => ({ t: 8 + i * 4, bpm: v }));

it('drops lone readings that nothing backs up', () => {
  const kept = backedUp([...track(80, 84, 150, 88, 90), { t: 80, bpm: 85 }]);
  expect(kept.map((p) => p.bpm)).toEqual([80, 84, 88, 90].filter((v) => v !== 150));
});

it('finds the peak and when the heart settled', () => {
  const s = summarize(track(84, 96, 108, 104, 92, 88, 86), 80, 40)!;
  expect(s.peak).toEqual({ t: 16, bpm: 108 });
  expect(s.settled).toBe(24);
  const f = findings(s, 40);
  expect(f.title).toContain('0:16');
  expect(f.lines[0]).toContain('28 BPM above your resting start');
  expect(f.lines[1]).toContain('0:24');
});

it('does not claim a rise that a webcam cannot see', () => {
  const s = summarize(track(80, 82, 84, 81), 80, 24)!;
  expect(findings(s, 24).title).toContain('steady');
  expect(s.settled).toBeNull();
});

it('says so when the talk could not be read', () => {
  expect(summarize(track(80, 82), 80, 60)).toBeNull();
  expect(findings(null, 60).lines[0]).toContain('too hard to read');
});

it('compares tries honestly', () => {
  const a = summarize(track(100, 102, 104), 80, 30)!;
  const b = summarize(track(92, 94, 96), 80, 30)!;
  expect(progress(a, b)).toContain('8 BPM lower');
  expect(progress(b, a)).toContain('8 BPM higher');
  expect(progress(a, a)).toContain('about the same');
  expect(clock(65.9)).toBe('1:05');
});
