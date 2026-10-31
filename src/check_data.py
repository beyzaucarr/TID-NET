"""Indirilen AUTSL klasorunu kontrol et.

Kullanim: python src\\check_data.py data\\raw\\AUTSL
"""
import sys
from pathlib import Path

import cv2
import pandas as pd

root = Path(sys.argv[1] if len(sys.argv) > 1 else "data/raw/AUTSL")
for split in ["train", "val", "test"]:
    vids = sorted((root / split).rglob("*.mp4"))
    print(f"\n== {split}: {len(vids)} mp4")
    print("  ornek:", [v.name for v in vids[:3]])
    csv = root / f"{split}.csv"
    if csv.exists():
        df = pd.read_csv(csv, sep=None, engine="python")
        print("  csv:", df.shape, list(df.columns))
        print(df.head(3).to_string())
        for c in df.columns:
            if pd.api.types.is_integer_dtype(df[c]) and df[c].nunique() <= 300:
                print(f"  '{c}': {df[c].nunique()} farkli deger, min {df[c].min()}, max {df[c].max()}")
    if vids:
        cap = cv2.VideoCapture(str(vids[0]))
        print("  ilk video:", int(cap.get(cv2.CAP_PROP_FRAME_COUNT)), "kare,",
              round(cap.get(cv2.CAP_PROP_FPS), 1), "fps,",
              int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), "x", int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))
        cap.release()