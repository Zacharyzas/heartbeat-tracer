/** MediaPipe face-mesh landmark indices. "Right" means the subject's right (image left). */
export const OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150,
  136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
/** Eye sockets including brows, so blinking and eyebrow movement never reach the signal. */
export const RIGHT_EYE = [70, 63, 105, 66, 107, 55, 193, 244, 233, 232, 231, 230, 229, 228, 31, 226];
export const LEFT_EYE = [300, 293, 334, 296, 336, 285, 417, 464, 453, 452, 451, 450, 449, 448, 261, 446];
export const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];

/** Whole cheek, from under the eye to beside the mouth: more skin means less camera noise. */
export const RIGHT_CHEEK = [116, 117, 118, 119, 100, 142, 203, 206, 216, 192, 213, 147, 123];
export const LEFT_CHEEK = [345, 346, 347, 348, 329, 371, 423, 426, 436, 416, 433, 376, 352];

const HAIRLINE = [103, 67, 109, 10, 338, 297, 332];
const MIDLINE = [104, 69, 108, 151, 337, 299, 333];
const BROWLINE = [105, 66, 107, 9, 336, 296, 334];

export interface Point {
  x: number;
  y: number;
}

const mix = (a: Point, b: Point, f: number): Point => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });

/** Forehead patch, pulled in from both the hairline and the brows. */
export function foreheadPolygon(p: Point[]): Point[] {
  const top = HAIRLINE.map((h, i) => mix(p[h], p[MIDLINE[i]], 0.15));
  const bottom = MIDLINE.map((m, i) => mix(p[m], p[BROWLINE[i]], 0.6));
  return [...top, ...bottom.reverse()];
}

export const pick = (p: Point[], idx: number[]): Point[] => idx.map((i) => p[i]);

/** The three patches the heart rate is read from. */
export function skinPolygons(p: Point[]): Point[][] {
  return [foreheadPolygon(p), pick(p, RIGHT_CHEEK), pick(p, LEFT_CHEEK)];
}
