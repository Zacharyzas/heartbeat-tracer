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

export const MOVING = 0.055;

/** The first thing the user should fix, or null when the picture is fine. */
export function findProblem(c: Conditions): Status | null {
  if (!c.face) return c.frameLuma < 18 ? 'too-dark' : 'no-face';
  // Dark skin in good light must not be called "too dark", so also look at the room.
  if (c.luma < 28 || (c.luma < 50 && c.frameLuma < 45)) return 'too-dark';
  if (c.clipped > 0.25) return 'too-bright';
  if (c.offFrame) return 'off-frame';
  if (c.size < 0.2) return 'too-far';
  if (c.size > 0.95) return 'too-close';
  if (c.yaw > 0.24) return 'turned';
  if (c.motion > MOVING) return 'moving';
  if (c.fps < 14) return 'slow-camera';
  return null;
}

export const COPY: Record<Status, { title: string; hint: string }> = {
  'no-face': { title: 'Face not found', hint: 'Look at the camera with your whole face in view.' },
  'off-frame': { title: 'Center your face', hint: 'Part of your face is outside the picture.' },
  'too-dark': { title: 'Too dark', hint: 'Turn on a lamp or face a window.' },
  'too-bright': { title: 'Too bright', hint: 'Move out of direct light.' },
  'too-far': { title: 'Move closer', hint: 'About 50 cm from the camera works best.' },
  'too-close': { title: 'Move back', hint: 'About 50 cm from the camera works best.' },
  turned: { title: 'Face the camera', hint: 'Look straight ahead.' },
  moving: { title: 'Hold still', hint: 'Rest your back and keep your head steady.' },
  'slow-camera': { title: 'Camera is running slowly', hint: 'More light usually fixes this.' },
  measuring: { title: 'Measuring', hint: 'Stay still for a few seconds.' },
  weak: { title: 'Signal too weak', hint: 'Add soft light from the front and stay still.' },
  good: { title: 'Good signal', hint: 'Keep still for a steady reading.' },
};

/** 0..100 for the meter. Only a locked pulse can reach the upper half. */
export function qualityScore(status: Status, snr: number, filled: number): number {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  if (status === 'good') return Math.round(clamp(55 + snr * 4.5, 50, 100));
  if (status === 'weak') return Math.round(clamp(28 + snr * 4, 12, 45));
  if (status === 'measuring') return Math.round(clamp(filled * 4, 5, 40));
  return status === 'no-face' ? 0 : 8;
}
