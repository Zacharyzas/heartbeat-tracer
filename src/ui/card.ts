import type { HeartRing } from '../render/heartRing';

export interface CardFacts {
  before: number | null;
  after: number | null;
  /** The face was simulated, so the card must say so. */
  simulated: boolean;
}

const W = 1080;
const H = 1350;

/** Draws the finished session as a picture and saves it on this device. */
export async function saveCard(ring: HeartRing, f: CardFacts): Promise<void> {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const text = (s: string, y: number, font: string, colour: string) => {
    x.font = font;
    x.fillStyle = colour;
    x.fillText(s, W / 2, y);
  };
  const display = "'Anybody Variable'";
  const body = "'Instrument Sans Variable'";
  x.fillStyle = '#130c0f';
  x.fillRect(0, 0, W, H);
  x.textAlign = 'center';
  text('Calm Before the Test', 130, `650 58px ${display}`, '#f7ece4');
  text(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), 182, `400 30px ${body}`, '#b8a49f');
  ring.draw(x, W / 2, 660, 330, 96, 3.5);

  const a = f.before === null ? null : Math.round(f.before);
  const b = f.after === null ? null : Math.round(f.after);
  if (a !== null && b !== null) {
    const d = b - a;
    text(`${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}`, 700, `700 190px ${display}`, '#f7ece4');
    text(`${a} to ${b} BPM`, 770, `500 38px ${body}`, '#b8a49f');
  } else if (b !== null || a !== null) {
    text(String(b ?? a), 700, `700 190px ${display}`, '#f7ece4');
    text('BPM', 770, `500 38px ${body}`, '#b8a49f');
  }
  text('Every spike is one heartbeat, read by a webcam.', 1180, `500 34px ${body}`, '#f7ece4');
  text('zacharyzas.github.io/heartbeat-tracer', 1232, `400 30px ${body}`, '#ff9a82');
  text(f.simulated ? 'Simulated example. Not a real person. Not a medical device.' : 'Not a medical device.', 1290, `400 26px ${body}`, '#b8a49f');

  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png'));
  if (!blob) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = f.simulated ? 'heartbeat-card-simulated.png' : 'heartbeat-card.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
