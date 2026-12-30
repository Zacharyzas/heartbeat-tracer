import type { PulseReader } from '../pulseReader';

/** The wave settles about this long after it happened. */
const LAG_S = 1;
const RATE = 30;
/** This far below the starting heart rate, the ring is fully blue. */
const COOL_BPM = 10;
const WARM = [255, 90, 60];
const COOL = [134, 201, 207];

interface Bead {
  /** Position around the ring, 0..1. */
  at: number;
  /** Height of the pulse at this moment, 0..1. */
  h: number;
  /** null while there was no trustworthy reading. */
  bpm: number | null;
}

/** A session drawn as a circle: every spike is one measured heartbeat, and the color follows the heart rate. */
export class HeartRing {
  private beads: Bead[] = [];
  private from = 0;
  private length = 1;
  private last = 0;
  base: number | null = null;

  begin(t: number, length: number, base: number | null): void {
    this.beads = [];
    this.from = this.last = t;
    this.length = length;
    this.base = base;
  }

  /** Call every frame; takes over whatever part of the pulse wave has settled since the last call. */
  collect(t: number, pulse: PulseReader): void {
    const end = Math.min(t - LAG_S, this.from + this.length);
    const { wave } = pulse;
    const { bpm } = pulse.reading;
    if (bpm !== null) this.base ??= bpm;
    let top = 1e-9;
    if (wave) for (const v of wave.samples) top = Math.max(top, v);
    while (this.last + 1 / RATE <= end) {
      this.last += 1 / RATE;
      let h = 0;
      if (bpm !== null && wave) {
        const v = wave.samples[Math.round(wave.samples.length - 1 - (wave.tEnd - this.last) * RATE)] ?? 0;
        h = Math.min(1, Math.max(0, v / top)) ** 1.7;
      }
      this.beads.push({ at: (this.last - this.from) / this.length, h, bpm: h || bpm ? bpm : null });
    }
  }

  get beats(): boolean {
    return this.beads.some((b) => b.bpm !== null);
  }

  /** `reach`: how far the spikes stand out from radius r. */
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, reach: number, width: number, faint = 'rgba(184,164,159,.28)'): void {
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = width;
    ctx.strokeStyle = faint;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    const { beads } = this;
    const RUN = 12;
    for (let i = 0; i < beads.length; i += RUN) {
      const { bpm } = beads[i];
      if (bpm === null) continue;
      const k = this.base === null ? 0 : Math.min(1, Math.max(0, (this.base - bpm) / COOL_BPM));
      ctx.strokeStyle = `rgb(${WARM.map((v, c) => Math.round(v + (COOL[c] - v) * k))})`;
      ctx.beginPath();
      for (let j = i; j <= Math.min(i + RUN, beads.length - 1); j++) {
        const a = beads[j].at * Math.PI * 2 - Math.PI / 2;
        const d = r + reach * beads[j].h;
        if (j === i) ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
        else ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      }
      ctx.stroke();
    }
  }
}
