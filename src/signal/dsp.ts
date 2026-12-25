/** Small, dependency-free signal processing toolkit. All functions are pure. */

/** Linear interpolation of unevenly timed samples onto a uniform grid ending at `tEnd`. */
export function resample(
  times: ArrayLike<number>,
  values: ArrayLike<number>,
  tEnd: number,
  count: number,
  rate: number,
): Float64Array {
  const out = new Float64Array(count);
  const n = times.length;
  if (n === 0) return out;
  let j = 0;
  for (let i = 0; i < count; i++) {
    const t = tEnd - (count - 1 - i) / rate;
    while (j < n - 2 && times[j + 1] < t) j++;
    if (t <= times[0] || n === 1) {
      out[i] = values[0];
      continue;
    }
    const t0 = times[j];
    const t1 = times[j + 1];
    const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
    out[i] = values[j] + (values[j + 1] - values[j]) * f;
  }
  return out;
}

/** Remove the best-fit straight line. */
export function detrend(x: ArrayLike<number>): Float64Array {
  const n = x.length;
  const mid = (n - 1) / 2;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n || 1;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mid) * (x[i] - mean);
    den += (i - mid) * (i - mid);
  }
  const slope = den > 0 ? num / den : 0;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i] - mean - slope * (i - mid);
  return out;
}

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function lowpass(freq: number, rate: number, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * freq) / rate;
  const c = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - alpha) / a0 };
}

export function highpass(freq: number, rate: number, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * freq) / rate;
  const c = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: (1 + c) / 2 / a0, b1: -(1 + c) / a0, b2: (1 + c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - alpha) / a0 };
}

/** Bandpass with 0 dB gain and zero phase shift exactly at `freq`. */
export function bandpassAt(freq: number, rate: number, q: number): Biquad {
  const w = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - alpha) / a0 };
}

function runBiquad(x: Float64Array, f: Biquad): void {
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = f.b0 * v + z1;
    z1 = f.b1 * v - f.a1 * y + z2;
    z2 = f.b2 * v - f.a2 * y;
    x[i] = y;
  }
}

/** Zero-phase bandpass: Butterworth high + low pass, run forwards then backwards, with mirrored edges. */
export function bandpass(x: ArrayLike<number>, lo: number, hi: number, rate: number): Float64Array {
  const n = x.length;
  if (n < 4) return new Float64Array(n);
  const flat = detrend(x);
  const pad = Math.min(n - 1, Math.round(rate / lo));
  const buf = new Float64Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) {
    buf[i] = 2 * flat[0] - flat[pad - i];
    buf[n + pad + i] = 2 * flat[n - 1] - flat[n - 2 - i];
  }
  buf.set(flat, pad);
  const stages = [highpass(lo, rate), lowpass(hi, rate)];
  for (const s of stages) runBiquad(buf, s);
  buf.reverse();
  for (const s of stages) runBiquad(buf, s);
  buf.reverse();
  return buf.slice(pad, pad + n);
}

/** In-place radix-2 FFT. Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = i; k < i + half; k++) {
        const m = k + half;
        const tr = re[m] * cr - im[m] * ci;
        const ti = re[m] * ci + im[m] * cr;
        re[m] = re[k] - tr;
        im[m] = im[k] - ti;
        re[k] += tr;
        im[k] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

export interface Spectrum {
  power: Float64Array;
  /** Hz per bin */
  df: number;
}

/** Hann-windowed, zero-padded power spectrum. */
export function powerSpectrum(x: ArrayLike<number>, rate: number, size = 4096): Spectrum {
  const n = x.length;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n || 1;
  for (let i = 0; i < n; i++) re[i] = (x[i] - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
  fft(re, im);
  const power = new Float64Array(size / 2);
  for (let i = 0; i < power.length; i++) power[i] = re[i] * re[i] + im[i] * im[i];
  return { power, df: rate / size };
}

export interface Peak {
  freq: number;
  power: number;
}

/** Strongest local maximum between lo and hi, refined with a parabola. */
export function findPeak({ power, df }: Spectrum, lo: number, hi: number): Peak | null {
  let best = -1;
  const a = Math.max(1, Math.ceil(lo / df));
  const b = Math.min(power.length - 2, Math.floor(hi / df));
  for (let i = a; i <= b; i++) {
    if (power[i] >= power[i - 1] && power[i] > power[i + 1] && (best < 0 || power[i] > power[best])) best = i;
  }
  if (best < 0 || power[best] <= 0) return null;
  const [l, c, r] = [power[best - 1], power[best], power[best + 1]];
  const den = l - 2 * c + r;
  const shift = den !== 0 ? (0.5 * (l - r)) / den : 0;
  return { freq: (best + shift) * df, power: c };
}

export function bandPower({ power, df }: Spectrum, lo: number, hi: number): number {
  let sum = 0;
  const b = Math.min(power.length - 1, Math.floor(hi / df));
  for (let i = Math.max(0, Math.ceil(lo / df)); i <= b; i++) sum += power[i];
  return sum;
}

export function median(values: ArrayLike<number>): number {
  const s = Array.from(values).sort((a, b) => a - b);
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
