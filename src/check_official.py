"""Yerel (Kaggle) etiketleri resmi AUTSL dosyalariyla karsilastirir."""
import csv
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DL = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "Downloads"


def read_rows(path):
    if not path.exists():
        raise SystemExit(f"Dosya yok: {path}")
    for enc in ("utf-8-sig", "cp1254"):
        try:
            with open(path, newline="", encoding=enc) as f:
                return [[c.strip() for c in r] for r in csv.reader(f) if r]
        except UnicodeDecodeError:
            continue
    raise SystemExit(f"Okunamadi: {path}")


def labels(path):
    out = {}
    for r in read_rows(path):
        if len(r) >= 2 and r[1].isdigit():
            out[r[0].replace("_color", "").replace("_depth", "").replace(".mp4", "")] = int(r[1])
    return out


def names(path):
    return {int(r[0]): (r[1], r[2]) for r in read_rows(path)
            if len(r) >= 3 and r[0].isdigit()}


# 1) Egitim etiketleri
official = labels(DL / "train_labels.csv")
local = {}
for p in (ROOT / "data" / "raw" / "AUTSL").rglob("*.csv"):
    local.update(labels(p))
missing = [k for k in official if k not in local]
diff = [k for k in official if k in local and local[k] != official[k]]
print(f"Resmi egitim etiketi : {len(official)}")
print(f"Yerelde bulunmayan   : {len(missing)}")
print(f"Etiketi farkli       : {len(diff)}")
for k in diff[:5]:
    print("   ", k, "resmi:", official[k], "yerel:", local[k])

# 2) Sinif adlari
off_n = names(DL / "SignList_ClassId_TR_EN.csv")
loc_n = names(ROOT / "data" / "class_names.csv")
bad = [i for i in off_n if loc_n.get(i) != off_n[i]]
print(f"Resmi sinif sayisi   : {len(off_n)}")
print(f"Adi farkli sinif     : {len(bad)}")
for i in bad[:5]:
    print("   ", i, "resmi:", off_n[i], "yerel:", loc_n.get(i))

ok = official and off_n and not (missing or diff or bad)
print("SONUC:", "Hepsi resmi dosyalarla ayni." if ok else "Fark var, ciktiyi gonder.")