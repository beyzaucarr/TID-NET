"""Gercek ortam testi icin rastgele (sabit tohumlu) 12 isaret secer.

Her isaret icin AUTSL'den iki referans video yolu yazar; videolari izleyip taklit et.
Secilen liste data\\live_test_signs.csv dosyasina kaydedilir.

  python src\\pick_signs.py
"""
import csv
import random
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "AUTSL"
SEED, N_SIGNS = 2026, 12


def stem(name):
    s = Path(str(name)).stem
    return s[:-6] if s.endswith("_color") else s


names = {}
with open(ROOT / "data" / "class_names.csv", encoding="utf-8") as f:
    for row in csv.reader(f):
        if len(row) >= 3 and row[0].isdigit():
            names[int(row[0])] = (row[1], row[2])

df = pd.read_csv(next(RAW.rglob("test.csv")), header=None, names=["video", "label"])
classes = sorted(random.Random(SEED).sample(range(226), N_SIGNS))

out = []
for c in classes:
    tr, en = names[c]
    print(f"\n[{c}] {tr} ({en})")
    shown = 0
    for v in df[df.label == c].video:
        hit = next(RAW.rglob(f"{stem(v)}_color.mp4"), None)
        if hit is not None:
            print("   ", hit.relative_to(ROOT))
            shown += 1
        if shown == 2:
            break
    out.append((c, tr, en))

with open(ROOT / "data" / "live_test_signs.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["class_id", "tr", "en"])
    w.writerows(out)
print("\nKaydedildi: data\\live_test_signs.csv")