"""Her kelime icin "en tipik" egitim videosunu secer (medoid) ve avatar verisini yazar.

Yontem: Bir kelimenin egitim setindeki tum ornekleri (48 x 98) arasindan,
digerlerine ortalama uzakligi en kucuk olan ornek secilir. Ornekler zaten
48 kareye esitlendigi icin uzaklik kare kare Oklid uzakligidir.
Govde noktalari eksik olan ornekler aday olamaz.

Cikti:
  web/public/refs.json      -> 226 kelimenin referans hareketi (arayuz icin)
  data/references.csv       -> hangi video secildi (rapor icin)
  avatar_preview.html       -> birkac kelimeyle onizleme (tarayicida ac)

Kullanim (proje klasorunden):  python src\\reference.py
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "AUTSL"
LM = ROOT / "data" / "landmarks" / "train"
NAMES = ROOT / "data" / "class_names.csv"
OUT_JSON = ROOT / "web" / "public" / "refs.json"
OUT_CSV = ROOT / "data" / "references.csv"
PREVIEW = ROOT / "avatar_preview.html"
TEMPLATE = Path(__file__).resolve().parent / "avatar_preview_template.html"

PREVIEW_WORDS = ["selam", "tesekkur", "anne", "baba", "ev", "okul",
                 "bayram", "pencere", "doktor", "yardim", "evet", "hayir"]

# ASCII sinif adlari -> Turkce yazim (arayuzde gosterim icin)
TR_FIX = {"acikmak": "acıkmak", "agabey": "ağabey", "agac": "ağaç", "agir": "ağır",
          "aglamak": "ağlamak", "akilli": "akıllı", "akilsiz": "akılsız",
          "alisveris": "alışveriş", "arkadas": "arkadaş", "ataturk": "Atatürk",
          "ayakkabi": "ayakkabı", "bahce": "bahçe", "calismak": "çalışmak",
          "carsamba": "çarşamba", "catal": "çatal", "cay": "çay",
          "caydanlik": "çaydanlık", "cekic": "çekiç", "cirkin": "çirkin",
          "cocuk": "çocuk", "corba": "çorba", "cuzdan": "cüzdan",
          "degistirmek": "değiştirmek", "dugun": "düğün", "dun": "dün",
          "dusman": "düşman", "fotograf": "fotoğraf", "gecmis": "geçmiş",
          "gecmis_olsun": "geçmiş olsun", "gol": "gol", "gomlek": "gömlek",
          "gormek": "görmek", "gostermek": "göstermek", "gulmek": "gülmek",
          "hakli": "haklı", "hali": "halı", "hayir": "hayır",
          "hayirli_olsun": "hayırlı olsun", "hic": "hiç", "hoscakal": "hoşça kal",
          "icmek": "içmek", "igne": "iğne", "ilac": "ilaç", "isik": "ışık",
          "kacmak": "kaçmak", "kahvalti": "kahvaltı", "kapi": "kapı",
          "kardes": "kardeş", "kavsak": "kavşak", "kiyma": "kıyma", "kiz": "kız",
          "komur": "kömür", "kopek": "köpek", "kopru": "köprü", "kotu": "kötü",
          "kucak": "kucak", "maas": "maaş", "masallah": "maşallah",
          "mudur": "müdür", "ogretmen": "öğretmen", "oruc": "oruç",
          "ozur_dilemek": "özür dilemek", "pastirma": "pastırma",
          "persembe": "perşembe", "salca": "salça", "sali": "salı",
          "sampiyon": "şampiyon", "sapka": "şapka", "savas": "savaş",
          "seker": "şeker", "semsiye": "şemsiye", "seytan": "şeytan",
          "sinir": "sinir", "soylemek": "söylemek", "soz": "söz", "sut": "süt",
          "tesekkur": "teşekkür", "turkiye": "Türkiye", "uzgun": "üzgün",
          "yardim": "yardım", "yastik": "yastık", "yavas": "yavaş",
          "yildiz": "yıldız", "yanlis": "yanlış", "yemek_pisirmek": "yemek pişirmek",
          "afiyet_olsun": "afiyet olsun", "bilgi_vermek": "bilgi vermek",
          "memnun_olmak": "memnun olmak", "rica_etmek": "rica etmek",
          "ilgilenmemek": "ilgilenmemek", "tornavida": "tornavida",
          "yarabandi": "yarabandı", "kalorifer": "kalorifer", "olimpiyat": "olimpiyat"}


def stem(name):
    s = Path(str(name)).stem
    return s[:-6] if s.endswith("_color") else s


def fill_gaps(seq):
    """(48, 98) dizide eksik (0,0) noktalari en yakin gecerli kareden doldurur.
    Hic gorulmeyen nokta 0 kalir (arayuz onu cizmez)."""
    pts = seq.reshape(len(seq), 49, 2).copy()
    valid = np.abs(pts).sum(-1) > 0                      # (48, 49)
    for j in range(49):
        idx = np.where(valid[:, j])[0]
        if len(idx) == 0:
            continue
        nearest = idx[np.abs(np.arange(len(seq))[:, None] - idx[None]).argmin(1)]
        pts[:, j] = pts[nearest, j]
    return pts.reshape(len(seq), 98)


def main():
    df = pd.read_csv(RAW / "train.csv", header=None, names=["video", "label"])
    names = pd.read_csv(NAMES)
    files = {stem(p.name): p for p in LM.glob("*.npy")}

    classes, rows = [], []
    for cid in range(226):
        vids = [stem(v) for v in df.loc[df.label == cid, "video"] if stem(v) in files]
        X = np.stack([np.load(files[v]).astype(np.float32) for v in vids])  # (n, 48, 98)
        pose_ok = (np.abs(X[:, :, :14]).sum(-1) > 0).mean(1)                # govde gorulme orani
        cand = np.where(pose_ok >= 0.95)[0]
        if len(cand) == 0:
            cand = np.arange(len(vids))
        F = X.reshape(len(vids), -1)
        d = np.sqrt(((F[cand, None, :] - F[None, :, :]) ** 2).sum(-1))       # (c, n)
        best = cand[d.mean(1).argmin()]

        tr = names.loc[names.ClassId == cid, "TR"].item()
        en = names.loc[names.ClassId == cid, "EN"].item()
        seq = fill_gaps(X[best])
        classes.append({"id": cid, "key": tr, "tr": TR_FIX.get(tr, tr.replace("_", " ")),
                        "en": en.replace("_", " "), "video": vids[best],
                        "frames": np.round(seq, 3).tolist()})
        rows.append({"class_id": cid, "tr": tr, "video": vids[best],
                     "n_samples": len(vids), "mean_dist": round(float(d.mean(1).min()), 3)})
        if cid % 25 == 0:
            print(f"{cid:3d}/226  {tr:15s} -> {vids[best]}  ({len(vids)} ornek)")

    classes.sort(key=lambda c: c["tr"].lower().replace("ç", "c~").replace("ğ", "g~")
                 .replace("ı", "h~").replace("ö", "o~").replace("ş", "s~").replace("ü", "u~"))
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps({"version": 1, "classes": classes}, ensure_ascii=False,
                                   separators=(",", ":")), encoding="utf-8")
    pd.DataFrame(rows).to_csv(OUT_CSV, index=False)

    subset = [c for c in classes if c["key"] in PREVIEW_WORDS]
    html = TEMPLATE.read_text(encoding="utf-8").replace(
        "__DATA__", json.dumps(subset, ensure_ascii=False, separators=(",", ":")))
    PREVIEW.write_text(html, encoding="utf-8")
    print(f"\nYazildi: {OUT_JSON.relative_to(ROOT)} ({OUT_JSON.stat().st_size/1e6:.1f} MB), "
          f"{OUT_CSV.relative_to(ROOT)}, {PREVIEW.name}")


if __name__ == "__main__":
    main()
