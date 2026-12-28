import { Duo } from './duo';
import { PulseReader, type PulseReading } from './pulseReader';
import { BreathingEstimator, MIN_BREATH_S } from './signal/breathing';
import { median } from './signal/dsp';
import { FlowMap } from './signal/flowMap';
import { Magnifier } from './signal/magnify';
import { openCamera } from './vision/camera';
import { FaceTracker } from './vision/faceTracker';
import type { Point } from './vision/regions';
import { SampleCamera } from './vision/sampleCamera';
import { ShoulderTracker } from './vision/shoulders';

export interface Reading extends PulseReading {
  /** Breaths per minute, or null while unclear. */
  breaths: number | null;
  /** Why there is no breathing rate yet. */
  breathNote: string;
}

/** Runs camera -> face -> colour -> pulse, and publishes the current reading. */
export class Engine {
  readonly video = document.createElement('video');
  /** The person being measured in every view except Two Hearts. */
  readonly pulse = new PulseReader();
  readonly duo = new Duo();
  readonly magnifier = new Magnifier();
  readonly flow = new FlowMap();
  /** The flow map is the heaviest step, so it only runs while it is on screen. */
  mapping = false;
  /** Pulse Mirror strength, 0.25..2 */
  strength = 1;
  frameId = 0;
  running = false;
  /** The simulated camera, while sample mode is on. */
  sample: SampleCamera | null = null;
  onLost: (message: string) => void = () => {};
  private two = false;
  private readonly breathing = new BreathingEstimator();
  private readonly shoulders = new ShoulderTracker();
  private tracker: FaceTracker | null = null;
  private loading: Promise<FaceTracker> | null = null;
  private ticks: number[] = [];
  private frameLuma = 128;
  private readonly tiny: CanvasRenderingContext2D;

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

  async start(source: 'camera' | 'sample' = 'camera'): Promise<void> {
    const loading = this.preload();
    loading.catch(() => {}); // reported below, after the camera prompt
    const sample = source === 'sample' ? new SampleCamera() : null;
    const stream = await openCamera(this.video, sample?.open());
    try {
      this.tracker = await loading;
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      sample?.close();
      throw new Error('The face tracker could not load. Check that your browser has hardware acceleration on, then reload.');
    }
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      this.running = false;
      this.clear();
      this.onLost('The camera was disconnected. Reconnect it, then start again.');
    });
    this.sample = sample;
    if (this.two) {
      this.tracker.look(2);
      sample?.show(2);
    }
    this.pulse.forget();
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    (this.video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
    this.sample?.close();
    this.sample = null;
    this.clear();
  }

  /** Switches between measuring one person and two. */
  setDuo(on: boolean): void {
    if (this.two === on) return;
    this.two = on;
    this.tracker?.look(on ? 2 : 1);
    this.sample?.show(on ? 2 : 1);
    this.clear();
  }

  private clear(): void {
    this.pulse.clear();
    this.duo.clear();
    this.resetExtras();
    this.magnifier.reset();
    this.ticks = [];
  }

  private resetExtras(): void {
    this.flow.reset();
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

  get reading(): Reading {
    const r = this.pulse.reading;
    const usable = r.status === 'good' || r.status === 'measuring' || r.status === 'weak';
    const breaths = usable ? this.breathing.rate : null;
    const wait = Math.ceil(MIN_BREATH_S + 4 - this.breathing.filled);
    const breathNote =
      breaths !== null ? '' : !usable ? 'Waiting for a steady picture' : wait > 0 ? `Measuring, about ${wait} s` : 'Not clear yet. Keep your shoulders in view.';
    return { ...r, breaths, breathNote };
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

    const faces = this.tracker.detect(this.video, performance.now());
    const gaps = this.ticks.slice(1).map((v, i) => v - this.ticks[i]);
    const room = { luma: this.frameLuma, fps: gaps.length > 10 ? 1 / median(gaps) : 30 };
    if (this.two) {
      this.duo.step(t, this.video, faces, room);
      return;
    }

    const landmarks = faces[0] ?? null;
    const result = this.pulse.step(t, this.video, landmarks, room);
    if (result === 'lost' || result === 'lurched') this.resetExtras();
    const { frame } = this.pulse;
    if (!landmarks || !frame) return;
    const { cells, coverage } = frame.sample;
    const { bpm } = this.pulse.reading;
    this.breathing.push(t, faceHeight(landmarks), this.shoulders.step(this.video, landmarks));
    this.magnifier.push(t, cells, coverage, bpm, this.strength);
    this.flow.push(t, cells, coverage);
    if (this.mapping && bpm !== null) this.flow.update(bpm, coverage);
  }

  private measureRoom(): void {
    this.tiny.drawImage(this.video, 0, 0, 16, 12);
    const px = this.tiny.getImageData(0, 0, 16, 12).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    this.frameLuma = sum / (px.length / 4);
  }
}

/** Vertical position in face widths, averaged over points on the skull (not the jaw or lips) to cancel jitter. */
function faceHeight(p: Point[]): number {
  const rigid = [10, 151, 9, 8, 168, 6, 197, 195, 5, 33, 263, 133, 362, 127, 356, 234, 454, 93, 323];
  const w = Math.hypot(p[454].x - p[234].x, p[454].y - p[234].y) || 1;
  return rigid.reduce((s, i) => s + p[i].y, 0) / rigid.length / w;
}

export const now = (): number => performance.now() / 1000;
