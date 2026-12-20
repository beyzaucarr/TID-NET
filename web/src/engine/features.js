// Python'daki extract.py ile birebir ayni ozellik cikarma (normalize + resample).
// Satirlar: 0-6 govde (burun, omuzlar, dirsekler, bilekler), 7-27 "Left" el, 28-48 "Right" el; her biri (x, y).
export const N_POINTS = 49, FEAT_DIM = 98, N_FRAMES = 48;
export const POSE_IDX = [0, 11, 12, 13, 14, 15, 16];

// raw: Float32Array(98), bulunamayan noktalar NaN, goruntu koordinati (0-1). aspect = genislik / yukseklik
export function normalize(raw, aspect = 1) {
  const out = new Float32Array(FEAT_DIM);
  const lx = raw[2] * aspect, ly = raw[3], rx = raw[4] * aspect, ry = raw[5];   // sol / sag omuz
  if ([lx, ly, rx, ry].some(Number.isNaN)) return out;
  const cx = (lx + rx) / 2, cy = (ly + ry) / 2;
  const scale = Math.hypot(lx - rx, ly - ry);
  if (scale < 1e-6) return out;
  for (let i = 0; i < N_POINTS; i++) {
    const x = (raw[2 * i] * aspect - cx) / scale, y = (raw[2 * i + 1] - cy) / scale;
    out[2 * i] = Number.isFinite(x) ? x : 0;
    out[2 * i + 1] = Number.isFinite(y) ? y : 0;
  }
  return out;
}

// numpy.round gibi: tam yarimlari en yakin cift sayiya yuvarlar
function roundHalfEven(v) {
  const f = Math.floor(v), d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

// np.linspace(0, len-1, n).round() ile ayni kareleri secer
export function resample(seq, n = N_FRAMES) {
  const len = seq.length, out = [];
  const step = (len - 1) / (n - 1);
  for (let i = 0; i < n; i++) {
    const v = i === n - 1 ? len - 1 : i * step;
    out.push(seq[roundHalfEven(v)]);
  }
  return out;
}

export const handsVisible = (feat) => {
  for (let i = 14; i < FEAT_DIM; i++) if (feat[i] !== 0) return true;
  return false;
};
