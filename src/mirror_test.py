"""Ayna testi: model hangi el ile yapilan isaretleri bekliyor?

AUTSL bir Kinect kamerasiyla cekildi; bu tur kameralar goruntuyu ayna gibi kaydedebilir.
Oyleyse egitim verisindeki "sol el" aslinda isaretcinin sag eli olabilir. Bunu olcmek icin
ayni diziler bir de aynalanmis halde modele verilir:
  - x koordinati ters cevrilir
  - govdedeki sol/sag noktalar (omuz, dirsek, bilek) yer degistirir
  - iki elin bloklari yer degistirir
Aynalanmis halin dogrulugu belirgin sekilde yuksekse, canli kamera goruntusu de
aynalanarak modele verilmelidir.

Kullanim (proje klasorunden):  python src\\mirror_test.py
"""
from pathlib import Path

import numpy as np
import pandas as pd
import torch

from dataset import AutslLandmarks
from extract import resample
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "data" / "live_tests"
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
model = TidNet(n_classes=226).to(device)
model.load_state_dict(torch.load(ROOT / "checkpoints" / "best.pt", map_location=device))
model.eval()


def mirror(seq):
    """(T, 98) normalize dizi -> aynalanmis dizi"""
    p = seq.reshape(len(seq), 49, 2).copy()
    p[..., 0] *= -1
    for a, b in [(1, 2), (3, 4), (5, 6)]:
        p[:, [a, b]] = p[:, [b, a]]
    p[:, 7:28], p[:, 28:49] = p[:, 28:49].copy(), p[:, 7:28].copy()
    return p.reshape(len(seq), 98)


@torch.no_grad()
def topk(seqs):
    x = torch.from_numpy(np.stack([resample(s, 48) for s in seqs]).astype(np.float32)).to(device)
    return model(x).float().topk(5, dim=1).indices.cpu().numpy()


def score(seqs, labels, name):
    labels = np.asarray(labels)
    for tag, data in [("normal", seqs), ("aynali", [mirror(s) for s in seqs])]:
        k = topk(data)
        t1 = (k[:, 0] == labels).mean() * 100
        t5 = (k == labels[:, None]).any(1).mean() * 100
        print(f"  {name:28s} {tag:7s}  top-1 %{t1:5.1f}   top-5 %{t5:5.1f}")


print("\n1) Canli test (senin kameran, olcum oturumu, her denemenin son kaydi)")
log = pd.read_csv(LIVE / "log.csv")
last = log.groupby("trial").tail(1)
seqs, labels = [], []
for _, row in last.iterrows():
    f = sorted(LIVE.glob(f"{row.time}_c{row.truth}_t{row.trial}.npy"))
    if f:
        seqs.append(np.load(f[0]).astype(np.float32))
        labels.append(int(row.truth))
print(f"  {len(seqs)} deneme")
score(seqs, labels, "canli test")

print("\n2) AUTSL dogrulama seti (kontrol)")
ds = AutslLandmarks("val")
score([s.numpy() for s in ds.x], ds.y.numpy(), "AUTSL val")
