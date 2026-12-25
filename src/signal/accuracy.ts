export interface Trial {
  id: string;
  /** ISO timestamp */
  at: string;
  reference: number;
  method: string;
  app: number;
  conditions: string;
}

export interface Summary {
  count: number;
  /** Mean absolute error */
  mae: number;
  /** Mean signed error: positive = app reads high */
  bias: number;
  worst: number;
}

export const errorOf = (t: Trial): number => Math.round(t.app) - Math.round(t.reference);

export function summarise(trials: Trial[]): Summary | null {
  if (!trials.length) return null;
  const e = trials.map(errorOf);
  const n = e.length;
  return {
    count: n,
    mae: e.reduce((s, v) => s + Math.abs(v), 0) / n,
    bias: e.reduce((s, v) => s + v, 0) / n,
    worst: Math.max(...e.map(Math.abs)),
  };
}

export const signed = (v: number, digits = 0): string => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(digits);

const cell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '–';

function stamp(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function toMarkdown(trials: Trial[]): string {
  const rows = trials.map(
    (t, i) =>
      `| ${i + 1} | ${stamp(t.at)} | ${Math.round(t.reference)} | ${cell(t.method)} | ${Math.round(t.app)} | ${signed(errorOf(t))} | ${cell(t.conditions)} |`,
  );
  const s = summarise(trials);
  return [
    '| # | Date | Reference (BPM) | Measured with | Heartbeat Tracer (BPM) | Error (BPM) | Conditions |',
    '|---|------|-----------------|---------------|------------------------|-------------|------------|',
    ...rows,
    ...(s ? ['', `Mean absolute error: **${s.mae.toFixed(1)} BPM** · Bias: ${signed(s.bias, 1)} BPM · Largest error: ${s.worst} BPM · Readings: ${s.count}`] : []),
    '',
  ].join('\n');
}
