import { PulseReader } from './pulseReader';
import type { Room } from './vision/pose';
import type { Point } from './vision/regions';

export interface Spot {
  x: number;
  y: number;
  /** Face width */
  w: number;
}

/** How far, in face widths, a face may be from a seat before it counts as somebody new. */
const NEW_FACE = 1.5;
/** An empty seat is forgotten after this long, so the next person never inherits someone else's reading. */
const VACATE_S = 4;

const spotOf = (p: Point[]): Spot => ({ x: p[168].x, y: p[168].y, w: Math.hypot(p[454].x - p[234].x, p[454].y - p[234].y) || 1 });
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) / Math.max(a.w, b.w);

/** Which found face belongs in each of the two seats, or null for an empty seat. */
export function seat(seats: readonly (Spot | null)[], found: readonly Spot[]): (number | null)[] {
  // The tracker sometimes reports one face twice.
  const list = found.map((_, i) => i).filter((i) => !found.slice(0, i).some((o) => apart(o, found[i]) < 0.5)).slice(0, 2);
  const cost = (s: number, i: number) => {
    const at = seats[s];
    return at ? apart(at, found[i]) : NEW_FACE;
  };
  if (!list.length) return [null, null];
  if (list.length === 1) return cost(0, list[0]) <= cost(1, list[0]) ? [list[0], null] : [null, list[0]];
  const [a, b] = list;
  const straight = cost(0, a) + cost(1, b);
  const crossed = cost(0, b) + cost(1, a);
  // Nobody seated yet: the picture is mirrored, so the larger x is on the left of the screen.
  if (straight === crossed) return found[a].x > found[b].x ? [a, b] : [b, a];
  return straight < crossed ? [a, b] : [b, a];
}

/** Two people side by side, each with their own complete pulse reader. */
export class Duo {
  readonly people = [new PulseReader(), new PulseReader()] as const;
  private spots: (Spot | null)[] = [null, null];
  private seen = [0, 0];

  clear(): void {
    this.people.forEach((p) => p.clear());
    this.spots = [null, null];
  }

  step(t: number, video: HTMLVideoElement, faces: Point[][], room: Room): void {
    const found = faces.map(spotOf);
    const seats = seat(this.spots, found);
    this.people.forEach((person, s) => {
      const i = seats[s];
      if (i !== null) {
        this.spots[s] = found[i];
        this.seen[s] = t;
      } else if (this.spots[s] && t - this.seen[s] > VACATE_S) {
        this.spots[s] = null;
        person.clear();
      }
      person.step(t, video, i === null ? null : faces[i], room);
    });
  }
}

/** One plain sentence comparing two finished readings. */
export function compare(a: number, b: number, nameA: string, nameB: string): string {
  const d = Math.round(a) - Math.round(b);
  if (d === 0) return 'Your hearts are beating at the same speed.';
  if (Math.abs(d) <= 3) return `Nearly the same: ${Math.abs(d)} BPM apart.`;
  return `${d > 0 ? nameA : nameB}’s heart is ${Math.abs(d)} BPM faster.`;
}

/** What a minute of breathing did to one heart. Small changes are within the margin of a webcam reading. */
export function change(name: string, before: number | null, after: number | null): string {
  if (before === null || after === null) return `${name}: no clear reading at the end.`;
  const d = Math.round(after) - Math.round(before);
  return Math.abs(d) < 2 ? `${name}: steady.` : `${name}: ${Math.abs(d)} BPM ${d < 0 ? 'slower' : 'faster'}.`;
}
