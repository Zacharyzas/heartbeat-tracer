import { HeartRateEstimator, type Wave } from './signal/heartRate';
import { COPY, Debounce, findBlocker, findProblem, LURCH, qualityScore, type Conditions, type Status } from './signal/quality';
import { looksLikeBlood, measure, TimedScan } from './signal/timedScan';
import { PoseWatch, type Room } from './vision/pose';
import type { Point } from './vision/regions';
import { FaceSampler, type FaceSample } from './vision/sampler';

export interface PulseReading {
  status: Status;
  title: string;
  hint: string;
  /** 0..100 */
  quality: number;
  /** Only ever a number while the signal is good. */
  bpm: number | null;
}

export interface Frame {
  t: number;
  landmarks: Point[];
  sample: FaceSample;
}

export interface TimedBpm {
  t: number;
  bpm: number;
}

/** What happened to the measurement in the latest frame. */
export type StepResult = 'ok' | 'missed' | 'lost' | 'lurched';

/** Reads one person's pulse: face landmarks in, heart rate out. */
export class PulseReader {
  readonly sampler = new FaceSampler();
  /** The 30-second reading. */
  readonly scan = new TimedScan();
  /** Latest frame with this face in it. null when the face is lost. */
  frame: Frame | null = null;
  wave: Wave | null = null;
  reading: PulseReading = { status: 'no-face', ...COPY['no-face'], quality: 0, bpm: null };
  /** Last 2 minutes of measurements (numbers only, never images). */
  log: number[][] = [];
  private readonly heart = new HeartRateEstimator(3);
  private readonly pose = new PoseWatch();
  private readonly debounce = new Debounce();
  private good: TimedBpm[] = [];
  private measuringSince: number | null = null;
  private faceSeen = 0;
  private nextEstimate = 0;
  private lastSnr = -20;
  private count = 0;
  /** Last anchor of the current beat train, for on-beat animation. */
  private beatAnchor: number | null = null;

  /** Forget the live measurement, e.g. because the face is gone. The 30-second reading may continue. */
  private drop(): void {
    this.heart.reset();
    this.sampler.reset();
    this.pose.reset();
    this.frame = null;
    this.wave = null;
    this.measuringSince = null;
    this.lastSnr = -20;
    this.beatAnchor = null;
  }

  clear(): void {
    this.drop();
    this.scan.restart();
    this.publish('no-face');
  }

  /** Also forget past readings, so nothing carries over from another person or from sample mode. */
  forget(): void {
    this.clear();
    this.log = [];
    this.good = [];
  }

  private publish(status: Status, bpm: number | null = null): void {
    const quality = qualityScore(status, this.lastSnr, this.heart.filled);
    const title = status === 'good' && quality >= 85 ? 'Excellent signal' : COPY[status].title;
    this.reading = { status, title, hint: COPY[status].hint, quality, bpm: status === 'good' ? bpm : null };
  }

  /** Call on every camera frame, with null when this face was not found. */
  step(t: number, video: HTMLVideoElement, landmarks: Point[] | null, room: Room): StepResult {
    if (!landmarks) {
      this.frame = null;
      // The tracker misses the odd frame; only a real absence should wipe the measurement.
      if (t - this.faceSeen <= 1) return 'missed';
      this.drop();
      this.publish(findProblem({ face: false, frameLuma: room.luma } as Conditions)!);
      return 'lost';
    }
    this.faceSeen = t;
    this.measuringSince ??= t;

    const sample = this.sampler.sample(video, landmarks);
    this.frame = { t, landmarks, sample };
    const cond = this.pose.check(t, landmarks, sample, video.videoWidth, video.videoHeight, room);
    const locked = this.reading.status === 'good';
    // Before the first reading, advise at once. During one, only a lasting problem may interrupt.
    const advice = findProblem(cond);
    const problem = this.debounce.update(t, locked ? findBlocker(cond) : advice, locked ? undefined : 0.6);

    const lurched = cond.motion > LURCH;
    if (lurched) {
      this.heart.reset();
      this.measuringSince = t;
    }
    this.heart.push(t, sample.regions);
    this.log.push([t, ...sample.regions.flatMap((c) => c ?? [0, 0, 0]), sample.luma, cond.motion, cond.size, cond.yaw, this.reading.bpm ?? 0]);
    if (this.log.length > 3600) this.log.shift();
    this.scan.step(t, this.log, this.reading.bpm);

    if (++this.count % 3 === 0) this.wave = this.heart.wave();
    if (t < this.nextEstimate) {
      if (problem) this.publish(problem);
    } else {
      this.nextEstimate = t + 0.5;
      this.estimate(t, problem, advice, cond);
    }
    return lurched ? 'lurched' : 'ok';
  }

  private estimate(t: number, problem: Status | null, advice: Status | null, cond: Conditions): void {
    const r = this.heart.estimate();
    this.lastSnr = r.snr;
    if (r.bpm !== null && (!problem || !findBlocker(cond))) {
      this.publish('good', r.bpm);
      if (advice) this.reading.hint = COPY[advice].hint;
      this.good.push({ t, bpm: r.bpm });
      if (this.good.length > 1200) this.good.shift();
      this.anchorBeat(r.bpm);
    } else if (problem) this.publish(problem);
    else this.publish(t - (this.measuringSince ?? t) < 18 ? 'measuring' : 'weak');
  }

  private anchorBeat(bpm: number): void {
    const w = this.wave;
    if (!w) return;
    const n = w.samples.length;
    const end = n - 12; // the newest 0.4 s is still settling
    const from = Math.max(1, end - Math.ceil((60 / bpm) * 30 * 1.1));
    let best = from;
    for (let i = from; i < end; i++) if (w.samples[i] > w.samples[best]) best = i;
    this.beatAnchor = w.tEnd - (n - 1 - best) / 30;
  }

  /** 1 at the moment of a heartbeat, decaying to 0. Always 0 without a good signal. */
  beatLevel(now: number): number {
    if (this.reading.bpm === null || this.beatAnchor === null) return 0;
    const period = 60 / this.reading.bpm;
    const phase = (((now - this.beatAnchor) / period) % 1 + 1) % 1;
    return Math.exp(-phase * 4.5);
  }

  /** Average of good readings taken between two times, or null if there were too few. */
  averageBpm(from: number, to: number, min = 6): number | null {
    const v = this.good.filter((g) => g.t >= from && g.t <= to).map((g) => g.bpm);
    return v.length >= min ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  /** Heart rate over a past stretch of time. Finds fainter pulses than the live reading can. */
  measure(from: number, to: number): number | null {
    return measure(this.log, from, to, this.averageBpm(from, to));
  }

  /** Heart rate at one moment of a restless stretch, such as a talk. Stricter than either reading alone. */
  around(t: number, reach: number): number | null {
    // Color needs a longer look than rhythm, hence the wider stretch. The live number describes the last
    // 10 seconds, so the one shown 5 seconds later belongs to this moment.
    const live = this.averageBpm(t + 3, t + 7, 4);
    if (live !== null) return looksLikeBlood(this.log, t - 3 * reach, t + reach) ? live : null;
    return this.measure(t - reach, t + reach);
  }

  /** Good readings taken since a moment in time. */
  readingsSince(from: number): readonly TimedBpm[] {
    return this.good.filter((g) => g.t >= from);
  }

  get lastGood(): TimedBpm | null {
    return this.good[this.good.length - 1] ?? null;
  }

  /** The measured numbers as JSON, for replaying a session when a reading looks wrong. */
  exportSignal(): string {
    const columns = ['t', ...['forehead', 'right', 'left'].flatMap((r) => ['r', 'g', 'b'].map((c) => `${r}_${c}`)), 'luma', 'motion', 'size', 'yaw', 'shown'];
    const start = this.log[0]?.[0] ?? 0;
    return JSON.stringify({ columns, rows: this.log.map((r) => r.map((v, i) => Number((i ? v : v - start).toFixed(4)))) });
  }
}
