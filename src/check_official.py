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
            key = r[0].replace("_color", "").replace("_depth", "").replace(".mp4", "")
            out[key] = int(r[1])
    return out


def names(path):
    return {int(r[0]): (r[1], r[2]) for r in read_rows(path)
            if len(r) >= 3 and r[0].isdigit()}


# Yerel etiketler: ornek adi -> (etiket, hangi dosyadan)
local = {}
for p in (ROOT / "data" / "raw" / "AUTSL").rglob("*.csv"):
    for k, v in labels(p).items():
        local[k] = (v, p.name)

# 1) Etiket dosyalari: train_labels.csv + zip'ten cikan ground_truth.csv dosyalari
all_ok = True
for off_path in [DL / "train_labels.csv"] + sorted(DL.rglob("ground_truth.csv")):
    official = labels(off_path)
    missing = [k for k in official if k not in local]
    diff = [k for k in official if k in local and local[k][0] != official[k]]
    matched = sorted({local[k][1] for k in official if k in local})
    print(off_path.relative_to(DL))
    print(f"   satir: {len(official)} | yerelde yok: {len(missing)} | "
          f"etiketi farkli: {len(diff)} | eslesen yerel dosya: {', '.join(matched) or '-'}")
    for k in diff[:5]:
        print("     ", k, "resmi:", official[k], "yerel:", local[k][0])
    all_ok = all_ok and bool(official) and not (missing or diff)

# 2) Sinif adlari
off_n = names(DL / "SignList_ClassId_TR_EN.csv")
loc_n = names(ROOT / "data" / "class_names.csv")
bad = [i for i in off_n if loc_n.get(i) != off_n[i]]
print(f"Sinif adlari\n   sinif: {len(off_n)} | adi farkli: {len(bad)}")
for i in bad[:5]:
    print("     ", i, "resmi:", off_n[i], "yerel:", loc_n.get(i))
all_ok = all_ok and bool(off_n) and not bad

print("SONUC:", "Hepsi resmi dosyalarla ayni." if all_ok else "Fark var, ciktiyi gonder.")