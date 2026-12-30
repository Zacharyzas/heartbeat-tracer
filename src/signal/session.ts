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

/** 1 (not at all) to 5 (very), or null if they skipped the question. */
export type Nerves = number | null;

/** A racing heart is not a failure: the wording never scolds, and never claims more than was measured. */
export function verdict(before: number | null, after: number | null, felt: Nerves = null, feel: Nerves = null): { title: string; text: string } {
  const eased = felt !== null && feel !== null && feel < felt;
  if (before === null || after === null) {
    const missing = before === null && after === null ? '' : before === null ? 'starting ' : 'ending ';
    return {
      title: eased ? 'You feel less nervous' : 'Time well spent',
      text: `There was no clean ${missing}reading to compare. For next time: more light on your face, and rest your back against the chair.`,
    };
  }
  // Compare the rounded numbers people actually see.
  const change = Math.round(after) - Math.round(before);
  if (change <= -2) {
    return {
      title: `Your heart slowed by ${-change} BPM`,
      text: eased ? 'And you feel less nervous too. You did that with nothing but your breath.' : 'You did that with nothing but your breath. The feeling can take a little longer to catch up.',
    };
  }
  const energy = 'A fast heart is also your body getting ready. In one study, students who were told that nerves can help did better on a GRE math section.';
  if (change < 2) return { title: eased ? 'You feel less nervous' : 'Your heart rate held steady', text: `The number barely moved, and that is fine. ${energy}` };
  return { title: `Your heart rate rose by ${change} BPM`, text: `That can happen from moving, nerves, or a noisy reading. ${energy}` };
}
