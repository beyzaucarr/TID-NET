// Referans hareketten isaretin hangi elle yapildigini bulur (govde bileklerinin kat ettigi yol).
// MediaPipe govde noktalari: 15 = sol bilek, 16 = sag bilek (kisinin kendi solu/sagi).
const cache = {};
export async function signHand(key) {
  if (!key) return null;
  if (cache[key]) return cache[key];
  const d = await fetch(`/refs3d/${key}.json`).then((r) => r.json());
  const path = (k) => {
    let s = 0, prev = null;
    for (const f of d.frames) {
      const p = f.p?.[k];
      if (!p || p[3] < 0.5) { prev = null; continue; }
      if (prev) s += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
    }
    return s;
  };
  const l = path(15), r = path(16);
  let hand = "iki";
  if (Math.max(l, r) < 0.05) hand = null;
  else if (l > 2 * r) hand = "sol";
  else if (r > 2 * l) hand = "sağ";
  cache[key] = hand;
  return hand;
}
export const HAND_TEXT = {
  sol: { short: "Sol elle yapılır", long: "Bu işaret sol elle yapılıyor; sen de sol elini kullan." },
  "sağ": { short: "Sağ elle yapılır", long: "Bu işaret sağ elle yapılıyor; sen de sağ elini kullan." },
  iki: { short: "İki elle yapılır", long: "Bu işaret iki elle yapılıyor; iki elini de kullan." },
};
