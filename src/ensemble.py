"""Ensemble: birden fazla egitilmis modelin olasiliklarini ortalar.

Mevcut dosyalara dokunmaz; sadece kayitli modelleri okur.
Hangi kombinasyonun kullanilacagi VALIDATION sonucuna gore secilir,
test seti sadece raporlamak icindir (test'e bakip secim yapilmaz).

  python src\\ensemble.py
"""
from pathlib import Path

import torch
from torch.utils.data import DataLoader

from dataset import AutslLandmarks
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CK = ROOT / "checkpoints"

SINGLES = ["transformer_aug_s1", "transformer_aug_s2", "transformer_aug_s42",
           "transformer_noaug_s1", "transformer_noaug_s2"]
COMBOS = {
    "ensemble_aug_3 (s1+s2+s42)": ["transformer_aug_s1", "transformer_aug_s2", "transformer_aug_s42"],
    "ensemble_all_5 (3 aug + 2 noaug)": SINGLES,
}


def load(name, device):
    sd = torch.load(CK / f"{name}.pt", map_location=device)
    if isinstance(sd, dict) and "model" in sd:
        sd = sd["model"]
    m = TidNet(n_classes=226).to(device)
    m.load_state_dict(sd)
    m.eval()
    return m


@torch.no_grad()
def probs(model, ds, device):
    out = []
    for x, _ in DataLoader(ds, batch_size=256):
        out.append(torch.softmax(model(x.to(device)).float(), dim=1).cpu())
    return torch.cat(out)


def score(p, y):
    top1 = (p.argmax(1) == y).float().mean().item() * 100
    top5 = (p.topk(5, dim=1).indices == y[:, None]).any(1).float().mean().item() * 100
    return top1, top5


def main():
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    data = {s: AutslLandmarks(s) for s in ("val", "test")}
    P = {s: {} for s in data}
    for name in SINGLES:
        m = load(name, device)
        for s, ds in data.items():
            P[s][name] = probs(m, ds, device)

    print(f"\n{'Model':38s} {'val top1':>9s} {'test top1':>10s} {'test top5':>10s}")
    print("-" * 70)
    rows = {}
    for name in SINGLES:
        v, _ = score(P["val"][name], data["val"].y)
        t1, t5 = score(P["test"][name], data["test"].y)
        rows[name] = (v, t1, t5)
        print(f"{name:38s} {v:9.2f} {t1:10.2f} {t5:10.2f}")
    print("-" * 70)
    for label, names in COMBOS.items():
        pv = torch.stack([P["val"][n] for n in names]).mean(0)
        pt = torch.stack([P["test"][n] for n in names]).mean(0)
        v, _ = score(pv, data["val"].y)
        t1, t5 = score(pt, data["test"].y)
        rows[label] = (v, t1, t5)
        print(f"{label:38s} {v:9.2f} {t1:10.2f} {t5:10.2f}")

    aug = [rows[n][1] for n in SINGLES[:3]]
    mean = sum(aug) / 3
    best = max(COMBOS, key=lambda k: rows[k][0])  # secim validation'a gore
    print(f"\nTek model ortalamasi (3 aug seed) test top-1: %{mean:.2f}")
    print(f"Validation'a gore secilen ensemble: {best}")
    print(f"  test top-1 %{rows[best][1]:.2f}  (fark {rows[best][1]-mean:+.2f} puan)"
          f" | test top-5 %{rows[best][2]:.2f}")


if __name__ == "__main__":
    main()
