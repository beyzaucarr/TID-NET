"""Isaret -> yazi modundaki kelime bolme ayarlarini olcer.
Canli test kayitlarini (data/live_tests, her biri bilinen tek bir kelime, el inik baslayip biten)
kesintisiz bir akis gibi kelime ayiricidan gecirir ve ayrilan parcanin dogru tanınma oranini,
kaydin tamamina gore karsilastirir. Kullanim:  python src\\seg_tune.py"""
import re
from pathlib import Path

import numpy as np
import torch

import segmenter as S
from extract import resample
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
model = TidNet(n_classes=226).to(device)
model.load_state_dict(torch.load(ROOT / "checkpoints" / "best.pt", map_location=device))
model.eval()


def top(seq, k=5):
    x = torch.from_numpy(np.asarray(resample(seq, 48), dtype=np.float32)).unsqueeze(0).to(device)
    with torch.no_grad():
        p = torch.softmax(model(x).float(), -1)[0]
    return p.topk(k).indices.tolist()


def cut(seq):
    """Kaydi kelime ayiricidan gecir; en uzun parcayi dondur (yoksa None)."""
    seg, best = S.Segmenter(), None
    rest = seq[-1:].repeat(S.END_N + 2, 0)                 # kayit sonunda eller inik kalsin
    for f in np.concatenate([seq, rest]):
        out, ev = seg.push(f)
        if ev == "end" and (best is None or len(out) > len(best)):
            best = out
    if seg.active and seg.up_frames >= S.MIN_UP and (best is None or len(seg.buf) > len(best)):
        best = np.stack(seg.buf)                            # kayit el inmeden bittiyse
    return best


samples = []
for f in sorted((ROOT / "data" / "live_tests").glob("*.npy")):
    m = re.search(r"_c(\d+)_", f.name)
    if m:
        samples.append((np.load(f).astype(np.float32), int(m.group(1))))
print(f"{len(samples)} canli test kaydi\n")


def score(fn):
    t1 = t5 = miss = 0
    for seq, t in samples:
        s = fn(seq)
        if s is None:
            miss += 1
            continue
        p = top(s)
        t1 += p[0] == t
        t5 += t in p
    n = len(samples)
    return f"top-1 %{t1/n*100:5.1f}   top-5 %{t5/n*100:5.1f}   bolunemeyen {miss}"


print(f"{'kaydin tamami (referans)':38s}", score(lambda s: s))
for act in (0.6, 0.8, 0.9, 1.0, 1.1):
    for pre in (4, 8, 12):
        for end in (4, 6, 9):
            S.ACT_Y, S.PRE, S.END_N = act, pre, end
            print(f"{f'bilek<{act}  once {pre}  bitis {end}':38s}", score(cut))
