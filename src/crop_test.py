"""Webcam kadraji testi: AUTSL'de dinlenen el hep goruntude, webcam'de ise kadrajin altinda kalir.
AUTSL dogrulama setinde, belli bir yukseklikten asagidaki elleri silerek (webcam'in goremeyecegi
kisim) modelin dogrulugunun ne kadar dustugunu olcer. Kullanim:  python src\\crop_test.py"""
from pathlib import Path

import numpy as np
import torch

from dataset import AutslLandmarks
from extract import resample
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
model = TidNet(n_classes=226).to(device)
model.load_state_dict(torch.load(ROOT / "checkpoints" / "best.pt", map_location=device))
model.eval()


def crop(seq, y_max):
    """Bilegi y_max'in altinda kalan el kareleri silinir (normalize: omuz merkezi 0, omuz genisligi 1)."""
    s = seq.copy()
    for b in (14, 56):                 # sol el, sag el bloklari
        wrist_y = s[:, b + 1]
        gone = (wrist_y > y_max) & (np.abs(s[:, b:b + 42]).sum(1) > 0)
        s[gone, b:b + 42] = 0
    return s


@torch.no_grad()
def score(seqs, labels):
    t1 = t5 = 0
    for i in range(0, len(seqs), 256):
        x = torch.from_numpy(np.stack([resample(s, 48) for s in seqs[i:i + 256]]).astype(np.float32)).to(device)
        k = model(x).float().topk(5, 1).indices.cpu().numpy()
        y = labels[i:i + 256]
        t1 += (k[:, 0] == y).sum()
        t5 += (k == y[:, None]).any(1).sum()
    return t1 / len(seqs) * 100, t5 / len(seqs) * 100


ds = AutslLandmarks("val")
seqs, labels = [s.numpy() for s in ds.x], ds.y.numpy()
print(f"AUTSL dogrulama: {len(seqs)} ornek\n")
print(f"{'durum':40s} top-1    top-5")
print(f"{'normal (iki el de gorunur)':40s} %{score(seqs, labels)[0]:5.1f}   %{score(seqs, labels)[1]:5.1f}")
for y in (1.2, 1.0, 0.8, 0.6):
    c = [crop(s, y) for s in seqs]
    seen = np.mean([(np.abs(s[:, 14:]).sum(1) > 0).mean() for s in c]) * 100
    a1, a5 = score(c, labels)
    print(f"{f'bilek y>{y} silindi (el gorunurlugu %{seen:.0f})':40s} %{a1:5.1f}   %{a5:5.1f}")
