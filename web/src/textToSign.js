// Yazilan / soylenen Turkce cumleyi sozlukteki isaretlere eslestirir.
// Basit kurallar: tam eslesme, iki kelimelik ifadeler, es anlamlilar ve ek atma (okula -> okul, kitabi -> kitap).
const ALIAS = {
  merhaba: "selam", selamlar: "selam", "teşekkürler": "teşekkür", "sağ ol": "teşekkür", "teşekkür ederim": "teşekkür", "teşekkür ederiz": "teşekkür", "sağol": "teşekkür",
  "sağ olun": "teşekkür", "bana": "ben", "beni": "ben", "benim": "ben", "sana": "sen", "seni": "sen",
  "senin": "sen", "bize": "biz", "bizim": "biz", "size": "siz", "sizin": "siz", "neden": "neden", "niye": "neden",
  "niçin": "neden", "nerede": "nerede", "nereye": "nerede", "nerde": "nerede", "görüşürüz": "hoşça kal",
  "güle güle": "hoşça kal", "affedersin": "özür dilemek", "affedersiniz": "özür dilemek", "pardon": "özür dilemek",
  "özür dilerim": "özür dilemek", "lütfen": "rica etmek", "rica ederim": "rica etmek", "okey": "tamam",
  "peki": "tamam", "doğru": "evet", "hayır": "hayır", "değil": "hayır", "yardım et": "yardım",
  "hastayım": "hasta", "telefonum": "telefon",
};
const STOP = new Set(["için", "ile", "ve", "de", "da", "ki", "mi", "mı", "mu", "mü", "bir", "bu", "şu", "o", "çok", "ama", "gibi", "ne"]);
const SOFT = { p: "b", ç: "c", t: "d", k: "ğ" };

const norm = (s) => s.toLocaleLowerCase("tr").replace(/â/g, "a").replace(/î/g, "i").replace(/û/g, "u");

export function buildIndex(words) {
  const byTr = new Map(), forms = [];
  for (const w of words) {
    const t = norm(w.tr);
    byTr.set(t, w);
    const base = t.includes(" ") ? null : t;
    if (!base) continue;
    const stems = new Set([base]);
    const verb = base.match(/^(.+)(mek|mak)$/);
    if (verb && verb[1].length >= 2) stems.add(verb[1]);
    for (const s of [...stems]) {
      const last = s.at(-1);
      if (SOFT[last]) stems.add(s.slice(0, -1) + SOFT[last]);
    }
    for (const s of stems) forms.push([s, w]);
  }
  forms.sort((a, b) => b[0].length - a[0].length);   // en uzun eslesme once
  return { byTr, forms, alias: new Map(Object.entries(ALIAS).map(([k, v]) => [norm(k), byTr.get(norm(v))])) };
}

function matchToken(tok, idx) {
  if (idx.byTr.has(tok)) return idx.byTr.get(tok);
  if (idx.alias.get(tok)) return idx.alias.get(tok);
  if (STOP.has(tok)) return null;
  for (const [f, w] of idx.forms) {
    if (!tok.startsWith(f)) continue;
    if (f.length <= 2 && tok.length > 5) continue;       // "ev" -> "evet" gibi yanlis eslesmeleri onle
    if (tok.length - f.length > 7) continue;
    return w;
  }
  return null;
}

// -> [{text, word|null}]  (word: sozluk kaydi)
export function textToSigns(text, idx) {
  const raw = text.split(/\s+/).map((t) => t.trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const clean = (t) => norm(t.split(/['’]/)[0]).replace(/[^\p{L}]/gu, "");
    const a = clean(raw[i]);
    if (!a) continue;
    if (i + 1 < raw.length) {                              // iki kelimelik ifade: "geçmiş olsun", "sağ ol"
      const pair = a + " " + clean(raw[i + 1]);
      const w = idx.byTr.get(pair) ?? idx.alias.get(pair);
      if (w) { out.push({ text: raw[i] + " " + raw[i + 1], word: w }); i++; continue; }
    }
    out.push({ text: raw[i], word: matchToken(a, idx) });
  }
  return out;
}
