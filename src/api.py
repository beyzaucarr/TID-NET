"""TID-NET tahmin sunucusu (FastAPI).

Calistir:  python -m uvicorn api:app --app-dir src --port 8000
Deneme:    http://127.0.0.1:8000/docs
"""
import csv
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from extract import resample  # egitimle ayni yeniden ornekleme
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CKPT = ROOT / "checkpoints" / "best.pt"
NAMES_CSV = ROOT / "data" / "class_names.csv"  # istege bagli: id,isim
N_FRAMES, FEAT_DIM, N_CLASSES = 48, 98, 226

device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
model = TidNet(n_classes=N_CLASSES).to(device)
model_loaded = False
if CKPT.exists():
    model.load_state_dict(torch.load(CKPT, map_location=device))
    model_loaded = True
model.eval()

names = {}
if NAMES_CSV.exists():
    with open(NAMES_CSV, encoding="utf-8") as f:
        for row in csv.reader(f):
            if len(row) >= 2 and row[0].isdigit():
                names[int(row[0])] = row[1]

app = FastAPI(title="TID-NET")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class PredictRequest(BaseModel):
    landmarks: list[list[float]]  # (kare_sayisi, 98), normalize edilmis
    top_k: int = 5


@app.get("/health")
def health():
    return {"model_loaded": model_loaded, "device": str(device)}


@app.post("/predict")
def predict(req: PredictRequest):
    arr = np.asarray(req.landmarks, dtype=np.float32)
    if arr.ndim != 2 or arr.shape[1] != FEAT_DIM or arr.shape[0] < 2:
        raise HTTPException(400, f"landmarks sekli (T, {FEAT_DIM}) olmali, T >= 2")
    seq = resample(arr, N_FRAMES)
    x = torch.from_numpy(np.asarray(seq, dtype=np.float32)).unsqueeze(0).to(device)
    with torch.no_grad():
        probs = torch.softmax(model(x).float(), dim=-1)[0]
    k = max(1, min(req.top_k, N_CLASSES))
    conf, idx = probs.topk(k)
    return {
        "predictions": [
            {"class_id": int(i), "name": names.get(int(i), f"sinif {int(i)}"),
             "confidence": round(float(c), 4)}
            for c, i in zip(conf.tolist(), idx.tolist())
        ]
    }