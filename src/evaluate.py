"""Kayitli modeli degerlendirir: top-1/top-5, en zayif siniflar, en cok karisan ciftler.

  python src\\evaluate.py test
"""
import csv
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader

from dataset import AutslLandmarks
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CKPT = ROOT / "checkpoints" / "best.pt"
NAMES = ROOT / "data" / "class_names.csv"


def load_names():
    names = {}
    if NAMES.exists():
        with open(NAMES, encoding="utf-8") as f:
            for row in csv.reader(f):
                if len(row) >= 3 and row[0].isdigit():
                    names[int(row[0])] = f"{row[1]} ({row[2]})"
    return names


def main():
    split = sys.argv[1] if len(sys.argv) > 1 else "test"
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ds = AutslLandmarks(split)
    model = TidNet(n_classes=226).to(device)
    model.load_state_dict(torch.load(CKPT, map_location=device))
    model.eval()

    preds, top5_ok, ys = [], [], []
    with torch.no_grad():
        for x, y in DataLoader(ds, batch_size=256):
            logits = model(x.to(device)).float().cpu()
            preds.append(logits.argmax(1))
            top5_ok.append((logits.topk(5, dim=1).indices == y[:, None]).any(1))
            ys.append(y)
    preds = torch.cat(preds).numpy()
    ys = torch.cat(ys).numpy()
    top5_ok = torch.cat(top5_ok).numpy()
    print(f"{split}: {len(ys)} ornek | top-1 %{(preds == ys).mean()*100:.2f} "
          f"| top-5 %{top5_ok.mean()*100:.2f}")

    names = load_names()

    def nm(i):
        return names.get(int(i), f"sinif {int(i)}")

    rows = []
    for c in range(226):
        m = ys == c
        if m.sum():
            rows.append((float((preds[m] == c).mean()), int(m.sum()), c))
    rows.sort()
    print("\nEn zayif 10 sinif:")
    for acc, n, c in rows[:10]:
        print(f"  %{acc*100:5.1f}  ({n} ornek)  {nm(c)}")

    pairs = Counter((int(t), int(p)) for t, p in zip(ys, preds) if t != p)
    print("\nEn cok karisan 10 cift (gercek -> tahmin):")
    for (t, p), k in pairs.most_common(10):
        print(f"  {k:2d}x  {nm(t)}  ->  {nm(p)}")

    np.savez(ROOT / "checkpoints" / f"eval_{split}.npz", y=ys, pred=preds)


if __name__ == "__main__":
    main()