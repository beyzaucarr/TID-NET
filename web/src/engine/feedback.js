// Pratik geri bildirimi: Python'daki feedback.py'nin birebir JavaScript karsiligi.
// Diziler: kare dizisi, her kare 98 sayilik (49 nokta x (x, y)), normalize.
import { resample } from "./features.js";

const N = 48;
const POSE = { lel: 3, rel: 4, lwr: 5, rwr: 6 };
const HANDS = { sol: 7, "sağ": 28 };
const POS_T = 0.32, SHAPE_T = 2.6, MISS_T = 0.10, FRAME_T = 0.7, FINGER_T = 0.22;
const FINGER_NAMES = ["Başparmağını", "İşaret parmağını", "Orta parmağını", "Yüzük parmağını", "Serçe parmağını"];
const FINGER_IDX = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const cap = (s) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);
const lower = (s) => s.toLocaleLowerCase("tr");

const X = (f, i) => f[2 * i], Y = (f, i) => f[2 * i + 1];
const dist = (f, i, g, j) => Math.hypot(X(f, i) - X(g, j), Y(f, i) - Y(g, j));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

function present(p, base) {
  return p.map((f) => {
    for (let k = 2 * base; k < 2 * (base + 21); k++) if (f[k] !== 0) return true;
    return false;
  });
}
const presentMean = (p, base) => mean(present(p, base).map(Number));

function fill(p, base) {
  const ok = present(p, base);
  const idx = ok.flatMap((v, i) => (v ? [i] : []));
  if (!idx.length) return p;
  return p.map((f, t) => {
    let near = idx[0], best = Math.abs(t - near);
    for (const i of idx) { const d = Math.abs(t - i); if (d < best) { best = d; near = i; } }
    const q = Float32Array.from(f);
    q.set(p[near].subarray(2 * base, 2 * (base + 21)), 2 * base);
    return q;
  });
}

function dtwPath(a, b) {                  // a, b: kare -> vektor
  const n = a.length, m = b.length;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  D[0][0] = 0;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    let c = 0;
    for (let k = 0; k < a[i - 1].length; k++) c += (a[i - 1][k] - b[j - 1][k]) ** 2;
    D[i][j] = Math.sqrt(c) + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]);
  }
  let i = n, j = m;
  const path = [];
  while (i > 0 && j > 0) {
    path.push([i - 1, j - 1]);
    const c = [D[i - 1][j - 1], D[i - 1][j], D[i][j - 1]];
    const k = c.indexOf(Math.min(...c));
    if (k === 0) { i--; j--; } else if (k === 1) i--; else j--;
  }
  return path.reverse();
}

function handShape(f, base) {            // 20 parmak noktasi, bilege gore, el boyuna bolunmus
  const size = dist(f, base + 9, f, base) + 1e-6;
  const out = [];
  for (let k = 1; k < 21; k++) out.push([(X(f, base + k) - X(f, base)) / size, (Y(f, base + k) - Y(f, base)) / size]);
  return out;
}

function straightness(f, base) {
  return FINGER_IDX.map((fi) => {
    let seg = 0;
    for (let k = 0; k < 3; k++) seg += dist(f, base + fi[k + 1], f, base + fi[k]);
    return dist(f, base + fi[3], f, base + fi[0]) / (seg + 1e-6);
  });
}

function wristPath(p, k) {
  let s = 0;
  for (let t = 1; t < p.length; t++) {
    const a = p[t - 1], b = p[t];
    const okA = Math.abs(X(a, k)) + Math.abs(Y(a, k)) > 0, okB = Math.abs(X(b, k)) + Math.abs(Y(b, k)) > 0;
    if (okA && okB) s += dist(a, k, b, k);
  }
  return s;
}
const totalPath = (p, k) => { let s = 0; for (let t = 1; t < p.length; t++) s += dist(p[t - 1], k, p[t], k); return s; };

export function dominantHand(p) {
  const pl = presentMean(p, HANDS.sol), pr = presentMean(p, HANDS["sağ"]);
  if (pl > 0.08 && pr < 0.25 * pl) return "sol";
  if (pr > 0.08 && pl < 0.25 * pr) return "sağ";
  const lw = wristPath(p, 5), rw = wristPath(p, 6);
  if (Math.max(lw, rw) < 0.5) return null;
  if (lw > 2 * rw) return "sol";
  if (rw > 2 * lw) return "sağ";
  return "iki";
}

// user: kare dizisi (T x 98), ref: 48 x 98 -> { issues, worst_frame, hands, ref_hand, user_hand }
export function compare(user, ref) {
  const u = resample(user, N), r = ref;
  const issues = [];

  const rd = dominantHand(r), ud = dominantHand(u);
  if ((rd === "sol" || rd === "sağ") && (ud === "sol" || ud === "sağ") && rd !== ud) {
    issues.push({ kind: "hand", hand: ud, joints: [HANDS[ud]], severity: 5,
      text: `Bu işaret ${rd} elle yapılıyor, sen ${ud} elini kullandın. ${cap(rd)} elinle tekrar dene.` });
  }

  const active = {};
  for (const [name, base] of Object.entries(HANDS)) {
    if (issues.length && issues[0].kind === "hand" && name === rd) continue;
    const rOn = presentMean(r, base), uOn = presentMean(u, base);
    const moving = totalPath(fill(r, base), base) > 0.8;
    if (rOn > 0.5 && moving) {
      if (uOn < MISS_T) {
        issues.push({ kind: "missing", hand: name, joints: [base], severity: 4,
          text: `${cap(name)} elin kamerada görünmedi; kameradan biraz uzaklaş, ellerin ve belin görüntüye girsin.` });
      } else if (uOn < FRAME_T) {
        issues.push({ kind: "framing", hand: name, joints: [base], severity: 3,
          text: `${cap(name)} elin bazı anlarda kadrajdan çıkıyor (görünme oranı %${Math.round(uOn * 100)}); kameradan biraz uzaklaş.` });
      } else active[name] = base;
    }
  }

  const keys = [POSE.lel, POSE.rel, POSE.lwr, POSE.rwr];
  let uf = u, rf = r;
  for (const base of Object.values(active)) { uf = fill(uf, base); rf = fill(rf, base); keys.push(base); }
  const vec = (f) => keys.flatMap((k) => [X(f, k), Y(f, k)]);
  const path = dtwPath(uf.map(vec), rf.map(vec));
  const ui = path.map((p) => p[0]), ri = path.map((p) => p[1]);

  for (const [name, base] of Object.entries(active)) {
    const dx = mean(path.map(([a, b]) => X(uf[a], base) - X(rf[b], base)));
    const dy = mean(path.map(([a, b]) => Y(uf[a], base) - Y(rf[b], base)));
    if (Math.abs(dy) > POS_T && Math.abs(dy) >= Math.abs(dx)) {
      issues.push({ kind: "position", hand: name, joints: [base], severity: 2, amount: +Math.abs(dy).toFixed(2),
        text: `${cap(name)} elin olması gerekenden ${dy > 0 ? "aşağıda" : "yukarıda"}; elini biraz ${dy > 0 ? "yukarı kaldır" : "aşağı indir"}.` });
    } else if (Math.abs(dx) > POS_T) {
      issues.push({ kind: "position", hand: name, joints: [base], severity: 2, amount: +Math.abs(dx).toFixed(2),
        text: `${cap(name)} elin fazla ${dx > 0 ? "soluna" : "sağına"} kayıyor; vücudunun ortasına biraz daha yaklaştır.` });
    }
    const su = [0, 1, 2, 3, 4].map((k) => mean(ui.map((t) => straightness(uf[t], base)[k])));
    const sr = [0, 1, 2, 3, 4].map((k) => mean(ri.map((t) => straightness(rf[t], base)[k])));
    const order = [0, 1, 2, 3, 4].sort((a, b) => Math.abs(su[b] - sr[b]) - Math.abs(su[a] - sr[a]));
    let fingerMsgs = 0;
    for (const k of order) {
      const d = su[k] - sr[k];
      if (Math.abs(d) < FINGER_T || fingerMsgs >= 2) break;
      issues.push({ kind: "finger", hand: name, joints: FINGER_IDX[k].map((j) => base + j), severity: 2, amount: +Math.abs(d).toFixed(2),
        text: `${cap(name)} elinde: ${lower(FINGER_NAMES[k])} ${d > 0 ? "biraz daha bük" : "daha düz aç"}.` });
      fingerMsgs++;
    }
    const per = path.map(([a, b]) => { const hu = handShape(uf[a], base), hr = handShape(rf[b], base); return hu.map((q, k) => Math.hypot(q[0] - hr[k][0], q[1] - hr[k][1])); });
    const se = mean(per.flat());
    if (se > SHAPE_T && fingerMsgs === 0) {
      const fingers = per[0].map((_, k) => mean(per.map((row) => row[k])));
      const worst = fingers.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0]).slice(-4).map(([, k]) => base + 1 + k);
      issues.push({ kind: "shape", hand: name, joints: worst, severity: 1, amount: +se.toFixed(2),
        text: `${cap(name)} elinin şekli farklı; parmaklarının duruşunu avatara göre kontrol et.` });
    }
    const ul = totalPath(uf, base), rl = totalPath(rf, base);
    if (rl > 0.8 && ul < 0.4 * rl) {
      issues.push({ kind: "motion", hand: name, joints: [base], severity: 1, text: `${cap(name)} elinin hareketi çok küçük; hareketi daha geniş yap.` });
    } else if (ul > 3.5 * rl) {
      issues.push({ kind: "motion", hand: name, joints: [base], severity: 1, text: `${cap(name)} elin fazla hareket ediyor; daha sakin ve kısa yap.` });
    }
  }

  issues.sort((a, b) => b.severity - a.severity);
  const err = path.map(([a, b]) => mean(keys.map((k) => dist(uf[a], k, rf[b], k))));
  const worst = ui[err.indexOf(Math.max(...err))];
  return { issues: issues.slice(0, 3), worst_frame: worst, hands: Object.keys(active), ref_hand: rd, user_hand: ud };
}
