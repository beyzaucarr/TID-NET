"""Canli kamera testinin sonuclarini hesaplar (data/live_tests/log.csv)."""
import csv
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "live_tests"
LOG = DIR / "log.csv"
NAMES = ROOT / "data" / "class_names.csv"


def wilson(k, n, z=1.96):
    """Oran icin %95 Wilson guven araligi (yuzde olarak)."""
    if n == 0:
        return 0.0, 0.0
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return 100 * max(0.0, c - h), 100 * min(1.0, c + h)


def fmt(k, n):
    lo, hi = wilson(k, n)
    return f"{k}/{n} = %{100 * k / n:5.1f}   (%95 GA: {lo:.0f}-{hi:.0f})"


names = {}
with open(NAMES, newline="", encoding="utf-8-sig") as f:
    for r in csv.reader(f):
        if len(r) >= 3 and r[0].strip().isdigit():
            names[int(r[0])] = f"{r[1].strip()} ({r[2].strip()})"

with open(LOG, newline="", encoding="utf-8-sig") as f:
    rows = list(csv.DictReader(f))
for r in rows:
    r["trial"], r["truth"], r["top1"] = int(r["trial"]), int(r["truth"]), int(r["top1"])
    r["top5"] = [int(x) for x in r["top5"].split()]
    r["frames"] = int(r["frames"])
    r["hand"] = max(float(r["left"]), float(r["right"]))
    r["ok1"] = r["top1"] == r["truth"]
    r["ok5"] = r["truth"] in r["top5"]

trials = defaultdict(list)          # deneme no -> kayitlar (zaman sirasiyla)
for r in rows:
    trials[r["trial"]].append(r)
first = [v[0] for _, v in sorted(trials.items())]
last = [v[-1] for _, v in sorted(trials.items())]
n = len(trials)

print("=== GENEL ===")
print(f"Dosya: {LOG}")
print(f"Zaman: {rows[0]['time']} - {rows[-1]['time']}")
print(f"Toplam kayit: {len(rows)} | deneme: {n} | tekrar kaydedilen kayit: {len(rows) - n}")
bad = [t for t, v in trials.items() if len({r['truth'] for r in v}) > 1]
if bad:
    print("UYARI: ayni denemede farkli isaret var:", sorted(bad))
per_sign_n = Counter(r["truth"] for r in first)
print(f"Isaret sayisi: {len(per_sign_n)} | isaret basina deneme: {sorted(set(per_sign_n.values()))}")

print("\n=== DOGRULUK ===")
print("Ilk kayit (kati olcum)")
print("   top-1:", fmt(sum(r["ok1"] for r in first), n))
print("   top-5:", fmt(sum(r["ok5"] for r in first), n))
print("Son kayit (tekrarlar dahil)")
print("   top-1:", fmt(sum(r["ok1"] for r in last), n))
print("   top-5:", fmt(sum(r["ok5"] for r in last), n))

print("\n=== TEKRAR KAYITLARI ===")
rep = {t: v for t, v in trials.items() if len(v) > 1}
print(f"Tekrar kaydedilen deneme: {len(rep)} / {n}")
c = Counter((v[0]["ok1"], v[-1]["ok1"]) for v in rep.values())
print(f"   ilk yanlis -> son dogru : {c[(False, True)]}")
print(f"   ilk yanlis -> son yanlis: {c[(False, False)]}")
print(f"   ilk dogru  -> son dogru : {c[(True, True)]}")
print(f"   ilk dogru  -> son yanlis: {c[(True, False)]}")
tech = sum(1 for v in rep.values() if v[0]["hand"] < 0.30 or v[0]["frames"] < 15)
print(f"   ilk kaydi teknik olarak zayif (el < %30 veya < 15 kare): {tech}")
single = [v[0] for v in trials.values() if len(v) == 1]
if single:
    print("Hic tekrar edilmeyen denemelerde top-1:",
          fmt(sum(r["ok1"] for r in single), len(single)))

print("\n=== ISARET BAZINDA (dogru / deneme) ===")
print(f"{'isaret':32s} {'ilk top-1':>10s} {'son top-1':>10s} {'son top-5':>10s}")
for cid in sorted(per_sign_n, key=lambda c: names.get(c, str(c))):
    f1 = sum(r["ok1"] for r in first if r["truth"] == cid)
    l1 = sum(r["ok1"] for r in last if r["truth"] == cid)
    l5 = sum(r["ok5"] for r in last if r["truth"] == cid)
    m = per_sign_n[cid]
    print(f"{names.get(cid, str(cid)):32s} {f'{f1}/{m}':>10s} {f'{l1}/{m}':>10s} {f'{l5}/{m}':>10s}")

print("\n=== EN SIK KARISTIRILANLAR (ilk kayit) ===")
conf = Counter((r["truth"], r["top1"]) for r in first if not r["ok1"])
for (t, p), k in conf.most_common(10):
    print(f"   {names.get(t, t)} -> {names.get(p, p)}: {k} kez")