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
    const word = matchToken(a, idx);
    out.push({ text: raw[i], word, stop: !word && STOP.has(a), suggest: word || STOP.has(a) ? [] : suggest(a, idx) });
  }
  return out;
}

// --- sozlukte olmayan kelime icin yakin oneriler ---------------------------
// Anlamca yakin kelimeler (elle hazirlandi; anahtar: kelimenin koku)
const RELATED = {
  su: ["süt", "çay", "içmek"], kahve: ["çay", "süt"], ekmek: ["yemek", "kahvaltı"], aç: ["acıkmak", "yemek"],
  araba: ["yol", "benzin", "kaza"], otobüs: ["yol", "uzak"], mutlu: ["iyi", "memnun olmak", "gülmek"], sevinç: ["memnun olmak", "gülmek"],
  ağrı: ["hasta", "doktor", "ilaç"], hastalık: ["hasta", "doktor", "ilaç"], gitmek: ["yol", "uzak"], git: ["yol", "uzak"], gid: ["yol", "uzak"],
  gel: ["getirmek", "beklemek", "yakın"], konuş: ["söylemek", "söz"], anla: ["bilgi vermek", "bakmak"], iste: ["rica etmek", "sevmek"],
  oku: ["kitap", "okul", "ezberlemek"], yaz: ["kalem", "kitap"], uyu: ["yatak", "yastık", "yorgun"], sevgili: ["sevmek", "arkadaş"],
  abi: ["ağabey"], amca: ["akraba", "aile"], teyze: ["akraba", "aile"], dayı: ["akraba", "aile"], hala: ["akraba", "aile"],
  kedi: ["hayvan", "köpek"], iş: ["çalışmak", "maaş"], bugün: ["zaman", "saat"], şimdi: ["zaman", "saat"], güzel: ["iyi", "tatlı"],
  sıcak: ["kalorifer"], soğuk: ["kalorifer"], üşü: ["kalorifer"], yağmur: ["şemsiye"], bilgisayar: ["telefon"],
  öğrenci: ["okul", "öğretmen"], sınav: ["okul", "ezberlemek", "zor"], ders: ["okul", "öğretmen"], affet: ["özür dilemek"],
  günaydın: ["selam"], merhaba: ["selam"], görüş: ["hoşça kal", "görmek"], doğum: ["hediye", "bayram"], kutla: ["bayram", "hediye"],
  evlen: ["evli", "düğün"], spor: ["futbol", "olimpiyat"], maç: ["futbol", "gol"], takım: ["futbol"], deniz: ["tatil", "piknik"],
  otel: ["tatil"], kork: ["tehlike"], kız: ["sinir"], banyo: ["tuvalet", "sabun", "havlu"], duş: ["havlu", "sabun"],
  kıyafet: ["gömlek", "pantolon"], elbise: ["gömlek"], ayak: ["ayakkabı"], el: ["eldiven"], baş: ["şapka"], para: ["maaş"],
  alış: ["alışveriş"], market: ["alışveriş"], hastane: ["doktor"], oyun: ["futbol"], polis: ["polis"], arkadaşlık: ["arkadaş"],
  yemek: ["yemek"], kitaplık: ["kitap"], yorgunluk: ["yorgun"], ev: ["ev"], anneanne: ["nine"], babaanne: ["nine"], dede: ["dede"],
};
const RELATED_KEYS = Object.keys(RELATED).sort((a, b) => b.length - a.length);

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// -> en fazla 3 sozluk kaydi
function suggest(tok, idx) {
  const out = [];
  const add = (w) => { if (w && !out.includes(w) && out.length < 3) out.push(w); };
  const key = RELATED_KEYS.find((k) => tok.startsWith(k) && (k.length > 2 || tok.length <= k.length + 3));
  if (key) for (const t of RELATED[key]) add(idx.byTr.get(norm(t)));
  if (out.length < 3 && tok.length >= 4) {                 // yazim hatasi: "telfon" -> telefon
    const near = [...idx.byTr.values()].map((w) => [lev(tok, norm(w.tr)), w]).filter(([d, w]) => d <= (norm(w.tr).length > 5 ? 2 : 1));
    near.sort((a, b) => a[0] - b[0]).forEach(([, w]) => add(w));
  }
  return out;
}
