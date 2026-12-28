import type { PulseReader } from '../pulseReader';

const SPAN = 8;
/** The newest samples are still settling, so the trace runs slightly behind real time. */
const LAG = 0.45;

/** Scrolling pulse trace. Flat and dim whenever there is no trustworthy signal. */
export class Waveform {
  private scale = 1;
  private presence = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly source: PulseReader,
    /** Red, green, blue. */
    private readonly colour = '255,90,60',
  ) {}

  draw(now: number): void {
    const { canvas, source, colour } = this;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const good = source.reading.status === 'good';
    this.presence += ((good ? 1 : 0) - this.presence) * 0.08;
    const mid = h * 0.54;
    const head = w - 14;
    const wave = source.wave;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(150,130,126,.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(w, mid);
    ctx.stroke();
    if (!wave || this.presence < 0.02) return;

    const { samples, tEnd } = wave;
    const n = samples.length;
    let top = 1e-6;
    for (let i = 0; i < n - LAG * 30; i++) top = Math.max(top, Math.abs(samples[i]));
    this.scale += (top - this.scale) * 0.1;
    const amp = (h * 0.4 * this.presence) / Math.max(this.scale, 1e-6);

    const right = now - LAG;
    const x = (i: number) => head - ((right - (tEnd - (n - 1 - i) / 30)) / SPAN) * w;
    const y = (i: number) => mid - samples[i] * amp;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, `rgba(${colour},0)`);
    grad.addColorStop(0.3, `rgba(${colour},.75)`);
    grad.addColorStop(1, `rgba(${colour},1)`);
    ctx.strokeStyle = grad;
    ctx.globalAlpha = this.presence;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    let tip = mid;
    let started = false;
    for (let i = 0; i < n; i++) {
      const px = x(i);
      if (px < -20) continue;
      if (px > head) {
        const p0 = x(i - 1);
        if (i > 0) tip = y(i - 1) + ((y(i) - y(i - 1)) * (head - p0)) / (px - p0 || 1);
        ctx.lineTo(head, tip);
        break;
      }
      tip = y(i);
      if (started) ctx.lineTo(px, tip);
      else ctx.moveTo(px, tip);
      started = true;
    }
    ctx.stroke();
    ctx.fillStyle = `rgb(${colour})`;
    ctx.beginPath();
    ctx.arc(head, tip, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
