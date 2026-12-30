/** Turns the heart readings from a practice talk into a track and plain findings. No DOM code, so it can be tested. */
export interface TalkPoint {
  /** Seconds since the talk began. */
  t: number;
  bpm: number;
}

/** Each point describes this much of the talk, centred on it. */
export const POINT_WINDOW_S = 15;
export const POINT_EVERY_S = 4;
/** Two neighbouring points this far apart cannot both be right. */
const JUMP_BPM = 12;
/** A smaller rise than this is within the margin of a webcam reading. */
export const REAL_RISE = 6;

/** This many readings in a row must agree before any of them is shown. */
const RUN = 3;
/** A talk needs at least this many trustworthy points before the app says anything about it. */
const ENOUGH = 4;

/** Keeps only points that belong to a run of agreeing points. Speech and nodding can fake a rhythm once, rarely three times in a row. */
export function backedUp(points: readonly TalkPoint[]): TalkPoint[] {
  const runs: TalkPoint[][] = [];
  for (const p of points) {
    const run = runs[runs.length - 1];
    const q = run?.[run.length - 1];
    if (q && p.t - q.t <= 1.2 * POINT_EVERY_S && Math.abs(p.bpm - q.bpm) <= JUMP_BPM) run.push(p);
    else runs.push([p]);
  }
  return runs.filter((r) => r.length >= RUN).flat();
}

export interface TalkSummary {
  average: number;
  peak: TalkPoint;
  /** Heart rate before the talk, or the calmest part of the talk if there was no reading before. */
  base: number;
  /** Whether `base` was measured before the talk. */
  measuredBase: boolean;
  /** When the heart rate had come at least halfway back down for good, or null if it did not. */
  settled: number | null;
  /** Share of the talk with a trustworthy reading, 0..1. */
  covered: number;
}

export function summarize(points: readonly TalkPoint[], before: number | null, length: number): TalkSummary | null {
  if (points.length < ENOUGH) return null;
  const peak = points.reduce((a, b) => (b.bpm > a.bpm ? b : a));
  const base = before ?? Math.min(...points.map((p) => p.bpm));
  const half = base + (peak.bpm - base) / 2;
  const later = points.filter((p) => p.t > peak.t);
  let settled: number | null = null;
  for (let i = later.length - 1; i >= 0 && later[i].bpm <= half; i--) settled = later[i].t;
  return {
    average: points.reduce((s, p) => s + p.bpm, 0) / points.length,
    peak,
    base,
    measuredBase: before !== null,
    settled: peak.bpm - base >= REAL_RISE ? settled : null,
    covered: Math.min(1, (points.length * POINT_EVERY_S) / Math.max(POINT_EVERY_S, length - 0.5 * POINT_WINDOW_S)),
  };
}

export const clock = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

export function findings(s: TalkSummary | null, length: number): { title: string; lines: string[] } {
  if (!s) {
    return {
      title: 'You did the talk',
      lines: ['Your heartbeat was too hard to read this time. Talking makes it harder: more light on your face and less head movement help.', 'You can still watch yourself back.'],
    };
  }
  const rise = Math.round(s.peak.bpm) - Math.round(s.base);
  if (rise < REAL_RISE) {
    return { title: 'Your heart stayed steady', lines: ['Your heart rate barely changed while you talked. Try it standing up, or in front of a friend.'] };
  }
  const from = s.measuredBase ? 'above your resting start' : 'above your calmest moment';
  const lines = [`That is ${rise} BPM ${from}. Watch what you were saying there.`];
  if (s.settled !== null) lines.push(`By ${clock(s.settled)} it had come at least halfway back down. The hardest part passes.`);
  else if (s.peak.t > length * 0.6) lines.push('It climbed towards the end. Practice your last few sentences until you know them by heart.');
  else lines.push('It stayed up for the rest of the talk. That is common, and it usually drops as you repeat the same talk.');
  return { title: `Your heart peaked around ${clock(s.peak.t)}`, lines };
}

/** How this try compares with the one before it. */
export function progress(prev: TalkSummary, next: TalkSummary): string {
  const d = Math.round(next.average) - Math.round(prev.average);
  if (d <= -2) return `Your average was ${-d} BPM lower than last time.`;
  if (d < 2) return 'Your average was about the same as last time.';
  return `Your average was ${d} BPM higher than last time. One try is not a trend, so give it another go.`;
}
