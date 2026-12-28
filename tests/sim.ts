/** Synthetic skin: known heart rate in, noisy camera colours out. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gauss(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
}

export interface Skin {
  rgb: [number, number, number];
  /** Relative strength of the pulse in the green channel. */
  amp: number;
}

export const SKINS: Record<string, Skin> = {
  light: { rgb: [215, 170, 150], amp: 0.006 },
  medium: { rgb: [175, 125, 95], amp: 0.004 },
  dark: { rgb: [95, 62, 48], amp: 0.0022 },
};

/** One heartbeat's shape: blood volume rises quickly and falls slowly. Input is phase in beats. */
export function beat(phase: number): number {
  const p = 2 * Math.PI * phase;
  return Math.cos(p) + 0.35 * Math.cos(2 * p - 0.9);
}

export function skinSampler(opts: {
  bpm: number;
  skin: Skin;
  noise: number;
  sway?: number;
  seed?: number;
}): (t: number) => [number, number, number] {
  const rand = rng(opts.seed ?? 1);
  const { rgb, amp } = opts.skin;
  const sway = opts.sway ?? 0;
  return (t) => {
    const v = amp * beat((opts.bpm / 60) * t);
    // Head sway changes brightness equally in every channel.
    const light = 1 + sway * (Math.sin(2 * Math.PI * 0.31 * t) + 0.6 * Math.sin(2 * Math.PI * 1.13 * t + 1));
    return [
      rgb[0] * light * (1 - 0.43 * v) + opts.noise * gauss(rand),
      rgb[1] * light * (1 - v) + opts.noise * gauss(rand),
      rgb[2] * light * (1 - 0.69 * v) + opts.noise * gauss(rand),
    ];
  };
}

export interface Person {
  bpm: number;
  skin: Skin;
  /** How much the head wanders; 1 = sitting normally. */
  move: number;
  noise: number;
  /** Seconds between quick posture shifts, 0 = none. */
  shiftEvery?: number;
  /** Set false to remove the pulse and leave only movement and noise. */
  pulse?: boolean;
  /** The pulse disappears at this time, e.g. the light went bad. */
  until?: number;
  fps?: number;
  /** Camera color noise that hits the whole face at once, so all regions agree on it. */
  shared?: number;
  seed: number;
}

/** Colours of three face regions for someone sitting naturally: sway, glare, camera exposure drift, varying heart rate. */
export function person(p: Person): { times: number[]; colours: [number, number, number][][]; truth: number[]; motion: number[] } {
  const rand = rng(p.seed);
  const walk = (tau: number) => {
    let v = 0;
    return (dt: number) => (v += (-v * dt) / tau + Math.sqrt((2 * dt) / tau) * gauss(rand));
  };
  // Each region sees slow sway, faster fidgeting and its own local shading.
  const sway = walk(2.5);
  const fidget = walk(0.35);
  const exposure = walk(4);
  const local = [0, 1, 2].map(() => walk(1));
  const glare = [0, 1, 2].map(() => walk(0.8));
  // Camera colour processing and compression wander separately in each channel; POS cannot cancel this.
  const chroma = Array.from({ length: 9 }, () => walk(0.25));
  const whole = [0, 1, 2].map(() => walk(0.25));
  const side = [0.4, 1, -0.9];
  const resp = 0.2 + 0.08 * rand();
  const times: number[] = [];
  const colours: [number, number, number][][] = [];
  const truth: number[] = [];
  const motion: number[] = [];
  const recent: { t: number; m: number }[] = [];
  let phase = rand();
  let t = 0;
  let shift = 0;
  while (t < 60) {
    const dt = (1 / (p.fps ?? 30)) * (1 + 0.25 * (rand() - 0.5)) * (rand() < 0.03 ? 2 : 1);
    t += dt;
    const hr = p.bpm + 3 * Math.sin(2 * Math.PI * resp * t) + 3 * Math.sin(2 * Math.PI * 0.02 * t + p.seed);
    phase += (hr / 60) * dt;
    const v = p.pulse === false || t > (p.until ?? 1e9) ? 0 : p.skin.amp * beat(phase);
    const k = p.shiftEvery ? Math.floor(t / p.shiftEvery) : 0;
    shift += ((k % 2 ? 1 : 0) - shift) * Math.min(1, dt / 0.15);
    const m = p.move * (0.012 * sway(dt) + 0.0035 * fidget(dt)) + 0.09 * shift;
    // Like the app: how far the head travelled within the last second.
    recent.push({ t, m });
    while (recent[0].t < t - 1) recent.shift();
    motion.push(Math.max(...recent.map((v) => v.m)) - Math.min(...recent.map((v) => v.m)));
    const e = 1 + 0.012 * exposure(dt);
    times.push(t);
    truth.push(hr);
    const cast = whole.map((w) => (p.shared ?? 0) * w(dt));
    colours.push(
      [0, 1, 2].map((r) => {
        const light = e * (1 + side[r] * m + p.move * 0.004 * local[r](dt));
        const spec = p.move * 0.004 * glare[r](dt) + 0.02 * shift * side[r];
        const c = (j: number, a: number) =>
          p.skin.rgb[j] * light * (1 - a * v) + 255 * spec + p.noise * (gauss(rand) + chroma[r * 3 + j](dt)) + cast[j];
        return [c(0, 0.43), c(1, 1), c(2, 0.69)] as [number, number, number];
      }),
    );
  }
  return { times, colours, truth, motion };
}

export interface Score {
  /** Share of time a number was shown, after the first 12 s. */
  shown: number;
  /** Times per minute the number vanished. */
  drops: number;
  /** Mean and worst error against the true average of the last 10 s. */
  error: number;
  worst: number;
  /** Share of shown readings more than 10 BPM off. */
  wrong: number;
}

export function score(
  est: { push(t: number, c: readonly [number, number, number][]): void; estimate(): { bpm: number | null } },
  p: Person,
): Score {
  const { times, colours, truth } = person(p);
  let next = 0;
  let n = 0;
  let shown = 0;
  let drops = 0;
  let sum = 0;
  let worst = 0;
  let wrong = 0;
  let had = false;
  times.forEach((t, i) => {
    est.push(t, colours[i]);
    if (t < next) return;
    next = t + 0.5;
    const { bpm } = est.estimate();
    if (t > 12) n++;
    if (bpm === null) {
      if (had) drops++;
      had = false;
      return;
    }
    had = true;
    let s = 0;
    let c = 0;
    for (let j = i; j >= 0 && times[j] > t - 10; j--) {
      s += truth[j];
      c++;
    }
    const e = Math.abs(bpm - s / c);
    if (t > 12) shown++;
    sum += t > 12 ? e : 0;
    worst = Math.max(worst, e);
    if (e > 10) wrong++;
  });
  return { shown: shown / n, drops, error: shown ? sum / shown : 0, worst, wrong: shown ? wrong / shown : 0 };
}
