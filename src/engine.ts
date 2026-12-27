import { median } from './signal/dsp';
import { BreathingEstimator, MIN_BREATH_S } from './signal/breathing';
import { FlowMap } from './signal/flowMap';
import { HeartRateEstimator, type Wave } from './signal/heartRate';
import { Magnifier } from './signal/magnify';
import { COPY, Debounce, findBlocker, findProblem, LURCH, qualityScore, type Conditions, type Status } from './signal/quality';
import { measure, TimedScan } from './signal/timedScan';
import { openCamera } from './vision/camera';
import { FaceTracker } from './vision/faceTracker';
import { ShoulderTracker } from './vision/shoulders';
import { OVAL, type Point } from './vision/regions';
import { FaceSampler, type FaceSample } from './vision/sampler';

export interface Reading {
  status: Status;
  title: string;
  hint: string;
  /** 0..100 */
  quality: number;
  /** Only ever a number while the signal is good. */
  bpm: number | null;
  /** Breaths per minute, or null while unclear. */
  breaths: number | null;
  /** Why there is no breathing rate yet. */
  breathNote: string;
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

/** Runs camera -> face -> colour -> pulse, and publishes the current reading. */
export class Engine {
  readonly video = document.createElement('video');
  readonly sampler = new FaceSampler();
  readonly magnifier = new Magnifier();
  readonly flow = new FlowMap();
  /** The flow map is the heaviest step, so it only runs while it is on screen. */
  mapping = false;
  /** Pulse Mirror strength, 0.25..2 */
  strength = 1;
  private readonly heart = new HeartRateEstimator(3);
  private readonly breathing = new BreathingEstimator();
  private readonly shoulders = new ShoulderTracker();
  private tracker: FaceTracker | null = null;
  private loading: Promise<FaceTracker> | null = null;

  /** Latest frame with a face in it. null when the face is lost. */
  frame: Frame | null = null;
  frameId = 0;
  wave: Wave | null = null;
  reading: Reading = { status: 'no-face', ...COPY['no-face'], quality: 0, bpm: null, breaths: null, breathNote: '' };
  running = false;
  onLost: (message: string) => void = () => {};

  /** The 30-second reading. */
  readonly scan = new TimedScan();

  private good: TimedBpm[] = [];
  private readonly debounce = new Debounce();
  private measuringSince: number | null = null;
  /** Last 2 minutes of measurements (numbers only, never images), for the "save signal" button. */
  private log: number[][] = [];
  private nose: { t: number; x: number; y: number; w: number }[] = [];
  private ticks: number[] = [];
  private faceSeen = 0;
  private nextEstimate = 0;
  private lastSnr = -20;
  private frameLuma = 128;
  private readonly tiny: CanvasRenderingContext2D;
  /** Last anchor of the current beat train, for on-beat animation. */
  private beatAnchor: number | null = null;

  constructor() {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 12;
    this.tiny = c.getContext('2d', { willReadFrequently: true })!;
  }

  preload(): Promise<FaceTracker> {
    this.loading ??= FaceTracker.load().catch((err) => {
      this.loading = null;
      throw err;
    });
    return this.loading;
  }

  async start(): Promise<void> {
    const loading = this.preload();
    loading.catch(() => {}); // reported below, after the camera prompt
    const stream = await openCamera(this.video);
    try {
      this.tracker = await loading;
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('The face tracker could not load. Check that your browser has hardware acceleration on, then reload.');
    }
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      this.running = false;
      this.clear();
      this.onLost('The camera was disconnected. Reconnect it, then start again.');
    });
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    (this.video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
    this.clear();
  }

  private clear(): void {
    this.measuringSince = null;
    this.resetBreathing();
    this.heart.reset();
    this.sampler.reset();
    this.magnifier.reset();
    this.flow.reset();
    this.frame = null;
    this.wave = null;
    this.nose = [];
    this.ticks = [];
    this.lastSnr = -20;
    this.beatAnchor = null;
    this.scan.restart();
    this.publish('no-face');
  }

  private resetBreathing(): void {
    this.breathing.reset();
    this.shoulders.reset();
  }

  private schedule(): void {
    if (!this.running) return;
    if ('requestVideoFrameCallback' in this.video) {
      this.video.requestVideoFrameCallback((now, meta) => {
        // Prefer the moment of capture: it is steadier than the moment we got round to it.
        this.step((meta.captureTime ?? now) / 1000);
        this.schedule();
      });
    } else {
      requestAnimationFrame((now) => {
        this.step(now / 1000);
        this.schedule();
      });
    }
  }

  private publish(status: Status, bpm: number | null = null): void {
    const { hint } = COPY[status];
    let { title } = COPY[status];
    const quality = qualityScore(status, this.lastSnr, this.heart.filled);
    if (status === 'good' && quality >= 85) title = 'Excellent signal';
    const usable = status === 'good' || status === 'measuring' || status === 'weak';
    const breaths = usable ? this.breathing.rate : null;
    const wait = Math.ceil(MIN_BREATH_S + 4 - this.breathing.filled);
    const breathNote =
      breaths !== null ? '' : !usable ? 'Waiting for a steady picture' : wait > 0 ? `Measuring, about ${wait} s` : 'Not clear yet. Keep your shoulders in view.';
    this.reading = { status, title, hint, quality, bpm: status === 'good' ? bpm : null, breaths, breathNote };
  }

  private step(t: number): void {
    if (!this.running || !this.tracker || this.video.readyState < 2) return;
    const prev = this.ticks[this.ticks.length - 1];
    if (prev !== undefined && t <= prev) return;
    // A hidden tab or stalled camera leaves a hole that would be read as a pulse.
    if (prev !== undefined && t - prev > 2) this.clear();
    this.ticks.push(t);
    if (this.ticks.length > 45) this.ticks.shift();
    this.frameId++;

    if (this.frameId % 10 === 1) this.measureRoom();

    const landmarks = this.tracker.detect(this.video, performance.now());
    if (!landmarks) {
      this.frame = null;
      // The tracker misses the odd frame; only a real absence should wipe the measurement.
      if (t - this.faceSeen > 1) {
        this.heart.reset();
        this.flow.reset();
        this.sampler.reset();
        this.resetBreathing();
        this.nose = [];
        this.wave = null;
        this.measuringSince = null;
        this.publish(findProblem({ face: false, frameLuma: this.frameLuma } as Conditions)!);
      }
      return;
    }
    this.faceSeen = t;
    this.measuringSince ??= t;

    const sample = this.sampler.sample(this.video, landmarks);
    this.frame = { t, landmarks, sample };
    const cond = this.conditions(t, landmarks, sample);
    const locked = this.reading.status === 'good';
    // Before the first reading, advise at once. During one, only a lasting problem may interrupt.
    const advice = findProblem(cond);
    const problem = this.debounce.update(t, locked ? findBlocker(cond) : advice, locked ? undefined : 0.6);

    if (cond.motion > LURCH) {
      this.heart.reset();
      this.flow.reset();
      this.resetBreathing();
      this.measuringSince = t;
    }
    this.breathing.push(t, faceHeight(landmarks), this.shoulders.step(this.video, landmarks));
    this.heart.push(t, sample.regions);
    this.magnifier.push(t, sample.cells, sample.coverage, this.reading.bpm, this.strength);
    this.flow.push(t, sample.cells, sample.coverage);
    if (this.mapping && this.reading.bpm !== null) this.flow.update(this.reading.bpm, sample.coverage);
    this.log.push([t, ...sample.regions.flatMap((c) => c ?? [0, 0, 0]), sample.luma, cond.motion, cond.size, cond.yaw, this.reading.bpm ?? 0]);
    if (this.log.length > 3600) this.log.shift();
    this.scan.step(t, this.log, this.reading.bpm);

    if (this.frameId % 3 === 0) this.wave = this.heart.wave();
    if (t < this.nextEstimate) {
      if (problem) this.publish(problem);
      return;
    }
    this.nextEstimate = t + 0.5;
    const r = this.heart.estimate();
    this.lastSnr = r.snr;

    if (r.bpm !== null && (!problem || !findBlocker(cond))) {
      this.publish('good', r.bpm);
      if (advice) this.reading.hint = COPY[advice].hint;
      this.good.push({ t, bpm: r.bpm });
      if (this.good.length > 400) this.good.shift();
      this.anchorBeat(r.bpm);
    } else if (problem) this.publish(problem);
    else this.publish(t - this.measuringSince < 18 ? 'measuring' : 'weak');
  }

  /** The measured numbers as JSON, for replaying a session when a reading looks wrong. */
  exportSignal(): string {
    const columns = ['t', ...['forehead', 'right', 'left'].flatMap((r) => ['r', 'g', 'b'].map((c) => `${r}_${c}`)), 'luma', 'motion', 'size', 'yaw', 'shown'];
    const start = this.log[0]?.[0] ?? 0;
    return JSON.stringify({ columns, rows: this.log.map((r) => r.map((v, i) => Number((i ? v : v - start).toFixed(4)))) });
  }

  private measureRoom(): void {
    this.tiny.drawImage(this.video, 0, 0, 16, 12);
    const px = this.tiny.getImageData(0, 0, 16, 12).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    this.frameLuma = sum / (px.length / 4);
  }

  private conditions(t: number, p: Point[], s: FaceSample): Conditions {
    const w = this.video.videoWidth;
    const h = this.video.videoHeight;
    const faceW = Math.hypot(p[454].x - p[234].x, p[454].y - p[234].y) || 1;
    // Bridge of the nose: rigid, so talking or smiling does not count as head motion.
    this.nose.push({ t, x: p[168].x, y: p[168].y, w: faceW });
    while (this.nose[0].t < t - 1) this.nose.shift();
    const xs = this.nose.map((n) => n.x);
    const ys = this.nose.map((n) => n.y);
    const ws = this.nose.map((n) => n.w);
    const range = (v: number[]) => Math.max(...v) - Math.min(...v);
    const out = OVAL.filter((i) => p[i].x < 0 || p[i].x > w || p[i].y < 0 || p[i].y > h).length;
    const dx = (p[454].x - p[234].x) / faceW;
    const dy = (p[454].y - p[234].y) / faceW;
    const along = ((p[1].x - p[234].x) * dx + (p[1].y - p[234].y) * dy) / faceW;
    const gaps = this.ticks.slice(1).map((v, i) => v - this.ticks[i]);
    return {
      face: true,
      luma: s.luma,
      clipped: s.clipped,
      frameLuma: this.frameLuma,
      size: faceW / h,
      offFrame: out > 3,
      yaw: Math.abs(along - 0.5),
      motion: (Math.hypot(range(xs), range(ys)) + range(ws)) / faceW,
      fps: gaps.length > 10 ? 1 / median(gaps) : 30,
    };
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

  /** Good readings taken since a moment in time. */
  readingsSince(from: number): readonly TimedBpm[] {
    return this.good.filter((g) => g.t >= from);
  }

  get lastGood(): TimedBpm | null {
    return this.good[this.good.length - 1] ?? null;
  }
}

/** Vertical position in face widths, averaged over points on the skull (not the jaw or lips) to cancel jitter. */
function faceHeight(p: Point[]): number {
  const rigid = [10, 151, 9, 8, 168, 6, 197, 195, 5, 33, 263, 133, 362, 127, 356, 234, 454, 93, 323];
  const w = Math.hypot(p[454].x - p[234].x, p[454].y - p[234].y) || 1;
  return rigid.reduce((s, i) => s + p[i].y, 0) / rigid.length / w;
}

export const now = (): number => performance.now() / 1000;
