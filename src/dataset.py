"""AUTSL landmark veri seti (PyTorch Dataset).

CSV'ler basliksiz: video_adi,etiket. Landmark dosyalari data\\landmarks altinda,
adlari video adiyla ayni (signerX_sampleY_color.npy). Eksik dosyalar atlanir.

Hizli test:  python src\\dataset.py test
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from torch.utils.data import Dataset

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw" / "AUTSL"
LM_DIR = ROOT / "data" / "landmarks"


def _stem(name: str) -> str:
    """'signer0_sample1_color.mp4' / 'signer0_sample1' -> 'signer0_sample1'"""
    s = Path(str(name)).stem
    return s[:-6] if s.endswith("_color") else s


class AutslLandmarks(Dataset):
    def __init__(self, split: str, augment: bool = False):
        assert split in ("train", "val", "test")
        self.augment = augment

        csv_files = list(RAW_DIR.rglob(f"{split}.csv"))
        if not csv_files:
            raise FileNotFoundError(f"{split}.csv bulunamadi: {RAW_DIR}")
        df = pd.read_csv(csv_files[0], header=None, names=["video", "label"])

        # landmark dosyalarini bir kez tara: ad -> yol
        files = {_stem(p.name): p for p in (LM_DIR / split).rglob("*.npy")
                 if not p.name.endswith(".tmp.npy")}

        xs, ys, missing = [], [], 0
        for video, label in zip(df["video"], df["label"]):
            p = files.get(_stem(video))
            if p is None:
                missing += 1
                continue
            xs.append(np.load(p).astype(np.float32))  # (48, 98)
            ys.append(int(label))

        self.x = torch.from_numpy(np.stack(xs)) if xs else torch.empty(0, 48, 98)
        self.y = torch.tensor(ys, dtype=torch.long)
        print(f"[{split}] {len(ys)} ornek yuklendi, {missing} eksik (CSV'de {len(df)} satir)")

    def __len__(self):
        return len(self.y)

    def _augment(self, x: torch.Tensor) -> torch.Tensor:
        """x: (48, 98). Sol/sag aynalama YOK (isaret dilinde anlam degistirir)."""
        pts = x.view(x.shape[0], 49, 2)
        present = (pts.abs().sum(-1, keepdim=True) > 0).float()  # eksik nokta = 0 kalsin

        scale = 1.0 + (torch.rand(1) - 0.5) * 0.2          # +-%10 olcek
        shift = (torch.rand(1, 1, 2) - 0.5) * 0.1          # +-0.05 kayma
        theta = (torch.rand(1) - 0.5) * 0.2                # +-~6 derece donme
        c, s = torch.cos(theta), torch.sin(theta)
        rot = torch.stack([torch.cat([c, -s]), torch.cat([s, c])])  # (2, 2)

        pts = (pts @ rot.T) * scale + shift
        pts = pts + torch.randn_like(pts) * 0.005          # kucuk gurultu
        return (pts * present).reshape(x.shape[0], 98)

    def __getitem__(self, i):
        x = self.x[i]
        if self.augment:
            x = self._augment(x)
        return x, self.y[i]


if __name__ == "__main__":
    split = sys.argv[1] if len(sys.argv) > 1 else "test"
    ds = AutslLandmarks(split, augment=True)
    if len(ds):
        x, y = ds[0]
        print("ornek:", tuple(x.shape), "etiket:", int(y), "| etiket araligi:",
              int(ds.y.min()), "-", int(ds.y.max()))