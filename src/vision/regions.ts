/** MediaPipe face-mesh landmark indices. "Right" means the subject's right (image left). */
export const OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150,
  136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
/** Eye sockets including brows, so blinking and eyebrow movement never reach the signal. */
export const RIGHT_EYE = [70, 63, 105, 66, 107, 55, 193, 244, 233, 232, 231, 230, 229, 228, 31, 226];
export const LEFT_EYE = [300, 293, 334, 296, 336, 285, 417, 464, 453, 452, 451, 450, 449, 448, 261, 446];
export const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];

/**
 * Each side of the face, from under the eye to the jaw and in to the middle of the nose. Nearly all the
 * skin is read, because averaging more pixels is what beats camera noise. Left out: the eyes, the lips
 * and the skin right around them, and the very edge of the face, where background would leak in.
 */
export const RIGHT_SIDE = [
  227, 116, 117, 118, 119, 120, 47, 174, 197, 195, 5, 4, 1, 2, 164, 167, 165, 92, 186, 57, 43, 106, 182, 83, 18, 200, 175,
  171, 140, 170, 169, 135, 138, 215, 177, 137,
];
export const LEFT_SIDE = [
  447, 345, 346, 347, 348, 349, 277, 399, 197, 195, 5, 4, 1, 2, 164, 393, 391, 322, 410, 287, 273, 335, 406, 313, 18, 200, 175,
  396, 369, 395, 394, 364, 367, 435, 401, 366,
];

const HAIRLINE = [54, 103, 67, 109, 10, 338, 297, 332, 284];
const MIDLINE = [68, 104, 69, 108, 151, 337, 299, 333, 298];
const BROWLINE = [63, 105, 66, 107, 9, 336, 296, 334, 293];

export interface Point {
  x: number;
  y: number;
}

const mix = (a: Point, b: Point, f: number): Point => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });

/** Forehead patch, pulled in from both the hairline and the brows. */
export function foreheadPolygon(p: Point[]): Point[] {
  const top = HAIRLINE.map((h, i) => mix(p[h], p[MIDLINE[i]], 0.15));
  const bottom = MIDLINE.map((m, i) => mix(p[m], p[BROWLINE[i]], 0.7));
  return [...top, ...bottom.reverse()];
}

export const pick = (p: Point[], idx: number[]): Point[] => idx.map((i) => p[i]);

/** The three areas the heart rate is read from. */
export function skinPolygons(p: Point[]): Point[][] {
  return [foreheadPolygon(p), pick(p, RIGHT_SIDE), pick(p, LEFT_SIDE)];
}
