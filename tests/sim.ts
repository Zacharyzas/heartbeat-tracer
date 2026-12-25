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
