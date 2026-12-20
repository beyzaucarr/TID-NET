// Isaret dizisini (TID sozcuk sirasi, eksiz) duzgun Turkce cumleye ceviren kurallar.
// TID'de fiil ek almaz, olumsuzluk ve soru sozcukleri genelde sona gelir, ozne cogu zaman zamirdir.
// Bu kurallar zamir + zaman + fiil / yuklem kaliplarini cekimler; kalanini oldugu gibi birakir.

const VOWELS = "aeıioöuü";
const HARD = "fstkçşhp";
const lastVowel = (s) => [...s].reverse().find((c) => VOWELS.includes(c)) ?? "e";
const back = (s) => "aıou".includes(lastVowel(s));
const h2 = (s) => (back(s) ? "a" : "e");
const h4 = (s) => ({ a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" })[lastVowel(s)];
const endsVowel = (s) => VOWELS.includes(s.at(-1));
const endsHard = (s) => HARD.includes(s.at(-1));
const cap = (s) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

const PRON = { ben: 1, sen: 2, biz: 4, siz: 5, onlar: 6 };          // 1-3 tekil, 4-6 cogul
const OBJ = { ben: "beni", sen: "seni", biz: "bizi", siz: "sizi", onlar: "onları" };  // ikinci zamir nesne olur
const QUESTION = new Set(["nasıl", "neden", "nerede", "kim"]);
const NEG = new Set(["yok", "hayır", "olmaz"]);
const FIXED = {
  selam: "Merhaba", "teşekkür": "Teşekkür ederim", "geçmiş olsun": "Geçmiş olsun",
  "afiyet olsun": "Afiyet olsun", "hayırlı olsun": "Hayırlı olsun", "hoşça kal": "Hoşça kal",
  "maşallah": "Maşallah", evet: "Evet", tamam: "Tamam", olur: "Olur", "keşke": "Keşke",
  "rica etmek": "Rica ederim", "özür dilemek": "Özür dilerim",
};
// Fiiller: mastar -> govde (duzensizler elle)
const VERB_STEM = { yemek: "ye", etmek: "et", demek: "de" };
const isVerb = (w) => /(mek|mak)$/.test(w.split(" ").at(-1)) && w !== "yemek";
const PREDICATE = new Set(["hasta", "yorgun", "üzgün", "iyi", "kötü", "evli", "bekâr", "haklı", "akıllı",
  "akılsız", "emekli", "memnun", "yalnız", "zor", "çirkin", "tatlı", "ağır", "hafif", "uzak", "yakın", "dolu",
  "serbest", "yasak", "aynı", "yanlış", "öğretmen", "doktor", "polis", "terzi", "müdür", "şampiyon", "misafir"]);

// --- cekim yardimcilari -------------------------------------------------
function split(verb) {                       // "bilgi vermek" -> ["bilgi ", "ver"]
  const parts = verb.split(" ");
  const last = parts.pop();
  const stem = VERB_STEM[last] ?? last.replace(/(mek|mak)$/, "");
  return [parts.length ? parts.join(" ") + " " : "", stem];
}

function present(stem, p, neg) {           // -iyor
  let base;
  if (neg) base = stem + "m" + h4(stem + "m" + (back(stem) ? "a" : "e"));
  else if (stem === "ye") base = "yi";
  else if (stem === "et") base = "edi";
  else if (endsVowel(stem)) base = stem.slice(0, -1) + h4(stem.slice(0, -1));
  else base = stem + h4(stem);
  const w = base + "yor";
  return w + ["um", "sun", "", "uz", "sunuz", "lar"][p - 1];
}

function past(stem, p, neg) {              // -di
  const s = neg ? stem + "m" + h2(stem) : stem;
  const d = endsHard(s) ? "t" : "d";
  const w = s + d + h4(s);
  return w + ["m", "n", "", "k", "n" + h4(w) + "z", "l" + h2(w) + "r"][p - 1];
}

function future(stem, p, neg) {            // -ecek
  let s = neg ? stem + "m" + h2(stem) : stem;
  if (!neg && stem === "et") s = "ed";
  if (!neg && stem === "ye") s = "yi";
  const a = h2(s);
  const y = endsVowel(s) ? "y" : "";
  const root = s + y + a + "c" + a;
  const k = ["ğ", "k", "k", "ğ", "k", "k"][p - 1];
  return root + k + ["" + h4(root) + "m", "s" + h4(root) + "n", "", h4(root) + "z", "s" + h4(root) + "n" + h4(root) + "z", "l" + a + "r"][p - 1];
}

function copula(word, p, tense, neg) {     // "yorgun" + 1 -> "yorgunum"
  if (neg) return word + " " + copula("değil", p, tense, false);
  const y = endsVowel(word) ? "y" : "";
  if (tense === "past") {
    const d = endsHard(word) && !y ? "t" : "d";
    const w = word + y + d + h4(word);
    return w + ["m", "n", "", "k", "n" + h4(w) + "z", "l" + h2(w) + "r"][p - 1];
  }
  const v = h4(word);
  return word + ["", "", "", "", "", ""][p - 1] + [y + v + "m", "s" + v + "n", "", y + v + "z", "s" + v + "n" + v + "z", "l" + h2(word) + "r"][p - 1];
}

function possessive(noun, p) {             // "para" + 1 -> "param"
  let n = noun;
  const soft = { p: "b", ç: "c", t: "d", k: "ğ" };
  const syllables = [...n].filter((c) => VOWELS.includes(c)).length;
  if (!endsVowel(n) && soft[n.at(-1)] && syllables > 1) n = n.slice(0, -1) + soft[n.at(-1)];
  const v = h4(n);
  if (endsVowel(n)) return n + ["m", "n", "s" + v, "m" + v + "z", "n" + v + "z", "l" + h2(n) + "r" + h4(h2(n))][p - 1];
  return n + [v + "m", v + "n", v, v + "m" + v + "z", v + "n" + v + "z", "l" + h2(n) + "r" + h4(h2(n))][p - 1];
}

// --- bir yan cumle ------------------------------------------------------
function clause(words) {
  let person = 3, tense = "present", neg = false, q = null;
  const time = [], rest = [];
  let subj = false;
  for (const w of words) {
    if (w in PRON && !subj) { person = PRON[w]; subj = true; }
    else if (w in PRON && PRON[w] === person) continue;              // TID'de ozne zamiri sonda tekrarlanir: "ben yorgun ben"
    else if (w in PRON) rest.push(OBJ[w]);
    else if (w === "dün") { tense = "past"; time.push(w); }
    else if (w === "yarın") { tense = "future"; time.push(w); }
    else if (NEG.has(w) && rest.length) neg = w;
    else if (QUESTION.has(w)) q = w;
    else rest.push(w);
  }
  const hasPron = words.some((w) => w in PRON);

  // var / yok: "ben para yok" -> "Param yok"
  if ((neg === "yok" || words.includes("var")) && !rest.some(isVerb)) {
    const nouns = rest.filter((w) => w !== "var");
    const exist = neg === "yok" ? "yok" : "var";
    if (nouns.length) {
      const owned = hasPron ? [...nouns.slice(0, -1), possessive(nouns.at(-1), person)] : nouns;
      return { text: [...time, ...owned, q, exist].filter(Boolean).join(" "), q: !!q };
    }
  }

  let vi = rest.findIndex(isVerb);
  if (vi < 0 && rest.length && rest.at(-1) === "yemek" && (hasPron || rest.length > 1)) vi = rest.length - 1;  // "yemek" fiil olarak
  if (vi >= 0) {                              // fiil cumlesi
    const [pre, stem] = split(rest[vi]);
    const f = { present, past, future }[tense];
    const others = rest.slice(0, vi).concat(rest.slice(vi + 1));
    const before = [...others.filter((w) => Object.values(OBJ).includes(w)), ...others.filter((w) => !Object.values(OBJ).includes(w))];
    const verb = pre + f(stem, person, !!neg);
    return { text: [...time, ...before, q, verb].filter(Boolean).join(" "), q: !!q };
  }

  // nasil / soru + zamir: "sen nasil" -> "Nasılsın?"
  if (q && hasPron && !rest.length) return { text: copula(q, person, tense, false), q: true };

  const objs = Object.values(OBJ);
  let pi = rest.length - 1;                 // ad / sifat yuklemi: "ben yorgun" -> "Yorgunum"
  while (pi >= 0 && objs.includes(rest[pi])) pi--;
  if (pi >= 0 && (hasPron || neg === "hayır") && (PREDICATE.has(rest[pi]) || hasPron)) {
    const pred = copula(rest[pi], person, tense === "future" ? "present" : tense, !!neg);
    return { text: [...time, ...rest.slice(0, pi), ...rest.slice(pi + 1), q, pred].filter(Boolean).join(" "), q: !!q };
  }
  if (q) return { text: [...time, ...rest, q].join(" "), q: true };
  return { text: [...time, ...rest, neg || null].filter(Boolean).join(" "), q: false };
}

// --- disari acilan ------------------------------------------------------
export function glossToTurkish(glosses) {
  const words = glosses.map((g) => g.toLocaleLowerCase("tr"));
  const parts = [];
  let cur = [];
  const flush = () => { if (cur.length) { parts.push(clause(cur)); cur = []; } };
  for (const w of words) {
    if (FIXED[w] && isVerb(w) && cur.length) cur.push(w);          // "ben ozur dilemek" -> fiil olarak cekimlenir
    else if (FIXED[w]) { flush(); parts.push({ text: FIXED[w], fixed: true }); }
    else cur.push(w);
  }
  flush();
  for (let i = parts.length - 1; i >= 0; i--) if (!parts[i].text) parts.splice(i, 1);
  if (!parts.length) return "";
  let out = "";
  parts.forEach((p, i) => {
    const t = i === 0 || parts[i - 1].end ? cap(p.text) : p.text;
    const end = p.q ? "?" : i === parts.length - 1 ? "." : p.fixed ? "," : ".";
    p.end = end !== ",";
    out += (i ? " " : "") + t + end;
  });
  return out.replace(/\s+/g, " ").trim();
}
