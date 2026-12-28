/**
 * POS: "Plane-Orthogonal-to-Skin" remote PPG.
 * Wang, den Brinker, Stuijk & de Haan, "Algorithmic Principles of Remote PPG", IEEE TBME 2017.
 *
 * Each 1.6 s slice of colour is divided by its own average, which cancels skin tone and lamp
 * colour. It is then projected onto two axes that ignore plain brightness changes, and the two are
 * mixed so that leftover motion cancels. Slices are overlap-added into one continuous pulse.
 *
 * `trust` (0..1 per sample) turns down slices recorded while the head was moving.
 *
 * Output is flipped so that up means more blood (skin gets darker as blood arrives).
 */
export function pos(r: Float64Array, g: Float64Array, b: Float64Array, rate: number, evenness = 0, trust?: Float64Array): Float64Array {
  const n = r.length;
  const win = Math.min(n, Math.round(1.6 * rate));
  const out = new Float64Array(n);
  const hits = new Uint16Array(n);
  const s1 = new Float64Array(win);
  const s2 = new Float64Array(win);

  for (let start = 0; start + win <= n; start++) {
    let mr = 0;
    let mg = 0;
    let mb = 0;
    for (let i = start; i < start + win; i++) {
      mr += r[i];
      mg += g[i];
      mb += b[i];
    }
    if (mr <= 0 || mg <= 0 || mb <= 0) continue;
    const kr = win / mr;
    const kg = win / mg;
    const kb = win / mb;

    let m1 = 0;
    let m2 = 0;
    for (let i = 0; i < win; i++) {
      const cr = r[start + i] * kr;
      const cg = g[start + i] * kg;
      const cb = b[start + i] * kb;
      s1[i] = cg - cb;
      s2[i] = cg + cb - 2 * cr;
      m1 += s1[i];
      m2 += s2[i];
    }
    m1 /= win;
    m2 /= win;
    let v1 = 0;
    let v2 = 0;
    for (let i = 0; i < win; i++) {
      v1 += (s1[i] - m1) ** 2;
      v2 += (s2[i] - m2) ** 2;
    }
    const alpha = v2 > 0 ? Math.sqrt(v1 / v2) : 0;
    let power = 0;
    for (let i = 0; i < win; i++) {
      s1[i] = s1[i] - m1 + alpha * (s2[i] - m2);
      power += s1[i] * s1[i];
    }
    // evenness 1 gives every slice the same loudness, so one sudden movement cannot drown the others.
    // evenness 2 goes further and trusts calm slices more than shaky ones.
    let scale = evenness ? (power / win + 1e-12) ** (-evenness / 2) : 1;
    if (trust) {
      let sum = 0;
      for (let i = start; i < start + win; i++) sum += trust[i];
      scale *= sum / win;
    }
    for (let i = 0; i < win; i++) {
      out[start + i] -= s1[i] * scale;
      hits[start + i]++;
    }
  }
  // Edge samples are covered by fewer slices; normalise so the live edge is not faded out.
  for (let i = 0; i < n; i++) if (hits[i]) out[i] /= hits[i];
  return out;
}
