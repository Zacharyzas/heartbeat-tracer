import { scan, type Scan } from './scan';

/** Normal length of a reading. */
export const SCAN_S = 30;
/** Faint pulses get this long before the app gives up. */
export const SCAN_MAX_S = 45;
/** Moments at which a scan may finish. Few on purpose: every extra look is another chance to be fooled. */
const CHECKS = [10, 15, 20, SCAN_S, 37, SCAN_MAX_S];
/** Lead a pulse needs over its best rival, by recording length. Short recordings must be much clearer. */
const NEEDED: [number, number][] = [[10, 8], [15, 6.3], [20, 4.6], [30, 2.5], [37, 1.85], [45, 1.6]];
/** Losing the face for longer than this starts the recording over. */
const MAX_GAP_S = 3;
/** Share of the color change that must look like blood rather than camera color noise. */
const BLOOD = 0.6;
/** A locked live reading at the same rate is extra evidence, so less lead is needed. */
const SAME_BPM = 5;
const LIVE_DISCOUNT = 0.6;
/** ...but not this early, when both have seen the same few seconds of video. */
const DISCOUNT_FROM_S = 14.5;
/** A live reading held this long during the recording is an answer by itself. */
const LIVE_HELD_S = 10;

/** One row per frame: time; red, green, blue for each of the three skin regions; brightness; head motion. */
export type Row = readonly number[];
const MOTION = 11;

/** Lead required for a recording of this length, or Infinity if it is too short to judge. */
export function needed(seconds: number): number {
  if (seconds < NEEDED[0][0] - 0.5) return Infinity;
  for (let i = 1; i < NEEDED.length; i++) {
    const [t1, v1] = NEEDED[i];
    const [t0, v0] = NEEDED[i - 1];
    if (seconds <= t1) return v0 + ((v1 - v0) * Math.max(0, seconds - t0)) / (t1 - t0);
  }
  return NEEDED[NEEDED.length - 1][1];
}

interface Look {
  found: Scan;
  /** Lead a pulse needs in a recording of this length. */
  limit: number;
  seconds: number;
}

function look(rows: readonly Row[], from: number, to: number): Look | null {
  let used = rows.filter((r) => r[0] >= from && r[0] <= to);
  for (let i = used.length - 1; i > 0; i--) {
    if (used[i][0] - used[i - 1][0] > MAX_GAP_S) {
      used = used.slice(i);
      break;
    }
  }
  if (used.length < 100) return null;
  const seconds = used[used.length - 1][0] - used[0][0];
  const limit = needed(seconds);
  if (limit === Infinity) return null;
  const regions = [0, 1, 2].map((k) =>
    [0, 1, 2].map((c) => {
      const at = 1 + k * 3 + c;
      // A region hidden for a moment is logged as 0: keep its last colour.
      let last = used.find((r) => r[at] > 0)?.[at] ?? 1;
      return used.map((r) => (last = r[at] > 0 ? r[at] : last));
    }),
  );
  const s = scan(used.map((r) => r[0]), regions, used.map((r) => r[MOTION] ?? 0));
  return s && { found: s, limit, seconds };
}

/** Whether the color changes in this stretch are the kind blood makes. A second opinion on a live reading. */
export function looksLikeBlood(rows: readonly Row[], from: number, to: number): boolean {
  const l = look(rows, from, to);
  return l !== null && (l.found.blood >= BLOOD || l.found.lead >= 2 * l.limit);
}

/** Heart rate over a finished stretch of recording, or null if the pulse is not clear enough. */
export function measure(rows: readonly Row[], from: number, to: number, live: number | null = null): number | null {
  const l = look(rows, from, to);
  if (!l) return null;
  const { found: s, limit, seconds } = l;
  // An overwhelming rhythm stands on its own; anything less must also have the color of blood.
  if (s.lead >= 2 * limit) return s.bpm;
  const agrees = live !== null && seconds >= DISCOUNT_FROM_S && Math.abs(live - s.bpm) <= SAME_BPM;
  return s.blood >= BLOOD && s.lead >= limit * (agrees ? LIVE_DISCOUNT : 1) ? s.bpm : null;
}

export interface ScanState {
  phase: 'waiting' | 'running' | 'done' | 'failed';
  /** Seconds recorded so far. */
  elapsed: number;
  bpm: number | null;
  /** When the scan ended. */
  at: number;
}

/** "Hold on for 30 seconds, then get one number." */
export class TimedScan {
  state: ScanState = { phase: 'waiting', elapsed: 0, bpm: null, at: 0 };
  private from = 0;
  private last = 0;
  private check = 0;
  private liveSeconds = 0;
  private liveSum = 0;

  /** Begins again as soon as a face is in view. */
  restart(): void {
    this.state = { phase: 'waiting', elapsed: 0, bpm: null, at: 0 };
  }

  /** Call on every frame that has a face. */
  step(t: number, rows: readonly Row[], live: number | null): void {
    const { phase } = this.state;
    if (phase === 'done' || phase === 'failed') return;
    if (phase === 'waiting' || t - this.last > MAX_GAP_S) {
      this.from = t;
      this.check = 0;
      this.liveSeconds = this.liveSum = 0;
    } else if (live !== null) {
      this.liveSeconds += t - this.last;
      this.liveSum += live * (t - this.last);
    }
    this.last = t;
    const elapsed = t - this.from;
    this.state = { phase: 'running', elapsed, bpm: null, at: 0 };
    if (elapsed < CHECKS[this.check]) return;
    this.check++;
    const held = live !== null && this.liveSeconds >= LIVE_HELD_S ? this.liveSum / this.liveSeconds : null;
    const bpm = measure(rows, this.from, t, live) ?? held;
    if (bpm !== null) this.state = { phase: 'done', elapsed, bpm, at: t };
    else if (this.check === CHECKS.length) this.state = { phase: 'failed', elapsed, bpm: null, at: t };
  }
}
