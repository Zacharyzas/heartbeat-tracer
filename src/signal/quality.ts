/** Decides, in plain language, whether the picture is good enough to measure from. */
export type Status =
  | 'no-face'
  | 'off-frame'
  | 'too-dark'
  | 'too-bright'
  | 'too-far'
  | 'too-close'
  | 'turned'
  | 'moving'
  | 'slow-camera'
  | 'measuring'
  | 'weak'
  | 'good';

export interface Conditions {
  face: boolean;
  /** Mean skin brightness 0..255 */
  luma: number;
  /** Share of skin pixels that are blown out */
  clipped: number;
  /** Mean brightness of the whole frame 0..255 */
  frameLuma: number;
  /** Face width / frame height */
  size: number;
  offFrame: boolean;
  /** 0 = looking straight on, 0.5 = full profile */
  yaw: number;
  /** Largest head travel in the last second, in face widths */
  motion: number;
  fps: number;
}

/** Ordinary swaying and breathing stay well below this. */
export const MOVING = 0.13;
/** Movement this large makes the older samples useless. */
export const LURCH = 0.4;
/** A problem must last this long before it interrupts a reading. */
export const PATIENCE_S = 1.2;

/** Too dark to carry any color signal at all. */
const PITCH_DARK = 18;

/**
 * Problems serious enough to hide a pulse that has already been found. A dim or badly framed picture
 * is not one of them: if the pulse still passes its own checks, the reading stands.
 */
export function findBlocker(c: Conditions): Status | null {
  if (c.luma < PITCH_DARK) return 'too-dark';
  return c.motion > MOVING ? 'moving' : null;
}

/** The first thing the user should fix, or null when the picture is fine. */
export function findProblem(c: Conditions): Status | null {
  if (!c.face) return c.frameLuma < 18 ? 'too-dark' : 'no-face';
  // Dark skin in good light must not be called "too dark", so also look at the room.
  if (c.luma < 24 || (c.luma < 40 && c.frameLuma < 38)) return 'too-dark';
  if (c.clipped > 0.25) return 'too-bright';
  if (c.offFrame) return 'off-frame';
  if (c.size < 0.09) return 'too-far';
  if (c.size > 0.95) return 'too-close';
  if (c.yaw > 0.3) return 'turned';
  if (c.motion > MOVING) return 'moving';
  if (c.fps < 10) return 'slow-camera';
  return null;
}

export const COPY: Record<Status, { title: string; hint: string }> = {
  'no-face': { title: 'Face not found', hint: 'Look at the camera with your whole face in view.' },
  'off-frame': { title: 'Center your face', hint: 'Part of your face is outside the picture.' },
  'too-dark': { title: 'Too dark', hint: 'Turn on Screen light, or a lamp in front of you.' },
  'too-bright': { title: 'Too bright', hint: 'Move out of direct light.' },
  'too-far': { title: 'Move closer', hint: 'You are too far away to read. Try an arm’s length or two.' },
  'too-close': { title: 'Move back', hint: 'Leave a little room around your face.' },
  turned: { title: 'Face the camera', hint: 'Look straight ahead.' },
  moving: { title: 'Moving a lot', hint: 'Settle back in your chair for a moment.' },
  'slow-camera': { title: 'Camera is running slowly', hint: 'More light usually fixes this.' },
  measuring: { title: 'Measuring', hint: 'Looking for your live pulse.' },
  weak: { title: 'Faint pulse', hint: 'Too faint to follow live. More light on your face helps.' },
  good: { title: 'Good signal', hint: 'You’re all set. Small movements are fine.' },
};

/** 0..100 for the meter. Only a locked pulse can reach the upper half. */
export function qualityScore(status: Status, snr: number, filled: number): number {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  if (status === 'good') return Math.round(clamp(62 + snr * 9, 50, 100));
  if (status === 'weak') return Math.round(clamp(34 + snr * 5, 12, 45));
  if (status === 'measuring') return Math.round(clamp(filled * 4, 5, 40));
  return status === 'no-face' ? 0 : 8;
}

/** Ignores problems that come and go, such as one blurred frame or a quick shift in the chair. */
export class Debounce {
  private since: number | null = null;

  /** Returns the problem once it has lasted long enough, otherwise null. */
  update(t: number, problem: Status | null, patience = PATIENCE_S): Status | null {
    if (!problem) {
      this.since = null;
      return null;
    }
    this.since ??= t;
    return t - this.since >= patience ? problem : null;
  }
}
