/** Timing and wording for the guided breathing session. Kept free of DOM code so it can be tested. */
export const INHALE_S = 4;
export const EXHALE_S = 6;
export const SESSION_S = 60;
const CYCLE_S = INHALE_S + EXHALE_S;

export interface Breath {
  phase: 'in' | 'out';
  /** Lung fullness 0..1, eased so the circle never jerks. */
  size: number;
  /** Whole seconds left in this phase, counting down to 1. */
  count: number;
}

const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);

export function breathAt(elapsed: number): Breath {
  const t = ((elapsed % CYCLE_S) + CYCLE_S) % CYCLE_S;
  if (t < INHALE_S) return { phase: 'in', size: ease(t / INHALE_S), count: Math.ceil(INHALE_S - t) };
  const out = t - INHALE_S;
  return { phase: 'out', size: 1 - ease(out / EXHALE_S), count: Math.ceil(EXHALE_S - out) };
}

export function verdict(before: number | null, after: number | null): { title: string; text: string } {
  if (before === null || after === null) {
    return {
      title: 'One minute well spent',
      text: `There was no clean ${before === null && after === null ? '' : before === null ? 'starting ' : 'ending '}reading to compare. For next time: more light on your face, and rest your back against the chair.`,
    };
  }
  // Compare the rounded numbers people actually see.
  const change = Math.round(after) - Math.round(before);
  if (change <= -2) {
    return { title: `Your heart slowed by ${-change} BPM`, text: 'Long, slow exhales nudge your body towards rest. You can do this at your desk before the test starts.' };
  }
  if (change < 2) {
    return { title: 'Your heart rate held steady', text: 'A change this small is within the margin of a webcam reading. The slow breathing still counts.' };
  }
  return { title: `Your heart rate rose by ${change} BPM`, text: 'That can happen from moving, nerves, or a noisy reading. Try another minute if you have one.' };
}
