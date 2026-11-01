"""Train/val/test setlerinde ortak imzaci var mi kontrol eder."""
from pathlib import Path

import pandas as pd

RAW_DIR = Path(__file__).resolve().parent.parent / "data" / "raw" / "AUTSL"


def signers(split):
    p = next(RAW_DIR.rglob(f"{split}.csv"))
    df = pd.read_csv(p, header=None, names=["video", "label"])
    return set(df["video"].str.extract(r"signer(\d+)_")[0].dropna().astype(int))


s = {k: signers(k) for k in ("train", "val", "test")}
for k, v in s.items():
    print(k, len(v), "imzaci:", sorted(v))
print("train-val ortak:", s["train"] & s["val"])
print("train-test ortak:", s["train"] & s["test"])
print("val-test ortak:", s["val"] & s["test"])