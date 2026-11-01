"""TID-NET tahmin sunucusu (FastAPI).

Calistir:  python -m uvicorn api:app --app-dir src --port 8000
Deneme:    http://127.0.0.1:8000/docs
Web arayuzu kamera karelerini (JPEG) WebSocket ile /ws'e yollar.
Canli test modunda her deneme data\\live_tests\\log.csv dosyasina yazilir.
"""
import csv
import json
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np
import torch
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from extract import ensure_models, make_landmarkers, normalize, raw_landmarks, resample
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CKPT = ROOT / "checkpoints" / "best.pt"
NAMES_CSV = ROOT / "data" / "class_names.csv"  # id,TR,EN
SIGNS_CSV = ROOT / "data" / "live_test_signs.csv"
LIVE_DIR = ROOT / "data" / "live_tests"
N_FRAMES, FEAT_DIM, N_CLASSES = 48, 98, 226
WEB_FPS = 15  # arayuzun kare gonderme hizi (zaman damgasi icin)

ensure_models()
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
            if len(row) >= 3 and row[0].isdigit():
                names[int(row[0])] = f"{row[1]} ({row[2]})"

app = FastAPI(title="TID-NET")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def predict_features(arr, top_k=5):
    """arr: (T, 98) normalize edilmis dizi -> en olasi top_k sinif."""
    seq = resample(arr, N_FRAMES)
    x = torch.from_numpy(np.asarray(seq, dtype=np.float32)).unsqueeze(0).to(device)
    with torch.no_grad():
        probs = torch.softmax(model(x).float(), dim=-1)[0]
    k = max(1, min(top_k, N_CLASSES))
    conf, idx = probs.topk(k)
    return [
        {"class_id": int(i), "name": names.get(int(i), f"sinif {int(i)}"),
         "confidence": round(float(c), 4)}
        for c, i in zip(conf.tolist(), idx.tolist())
    ]


def log_live(truth, trial, preds, arr, pose_ok, left, right):
    """Canli test denemesini CSV'ye yazar, landmark dizisini .npy olarak saklar."""
    LIVE_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    np.save(LIVE_DIR / f"{ts}_c{truth}_t{trial}.npy", arr.astype(np.float32))
    path = LIVE_DIR / "log.csv"
    new = not path.exists()
    with open(path, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["time", "trial", "truth", "top1", "top1_conf", "top5",
                        "frames", "pose", "left", "right", "model"])
        w.writerow([ts, trial, truth, preds[0]["class_id"], preds[0]["confidence"],
                    " ".join(str(p["class_id"]) for p in preds), len(arr),
                    f"{pose_ok:.2f}", f"{left:.2f}", f"{right:.2f}", CKPT.name])


class PredictRequest(BaseModel):
    landmarks: list[list[float]]  # (kare_sayisi, 98), normalize edilmis
    top_k: int = 5


@app.get("/health")
def health():
    return {"model_loaded": model_loaded, "device": str(device)}


@app.get("/live-signs")
def live_signs():
    out = []
    if SIGNS_CSV.exists():
        with open(SIGNS_CSV, encoding="utf-8") as f:
            for row in csv.DictReader(f):
                out.append({"class_id": int(row["class_id"]),
                            "name": f'{row["tr"]} ({row["en"]})'})
    return out


@app.post("/predict")
def predict(req: PredictRequest):
    arr = np.asarray(req.landmarks, dtype=np.float32)
    if arr.ndim != 2 or arr.shape[1] != FEAT_DIM or arr.shape[0] < 2:
        raise HTTPException(400, f"landmarks sekli (T, {FEAT_DIM}) olmali, T >= 2")
    return {"predictions": predict_features(arr, req.top_k)}


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    pose, hands = make_landmarkers()
    feats, n = [], 0
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if msg.get("bytes") is not None:  # bir kamera karesi (JPEG)
                frame = cv2.imdecode(np.frombuffer(msg["bytes"], np.uint8), cv2.IMREAD_COLOR)
                if frame is None:
                    continue
                h, w = frame.shape[:2]
                raw = raw_landmarks(frame, pose, hands, int(n * 1000 / WEB_FPS))
                raw[:, 0] *= w / h  # kare olmayan goruntuyu egitimdeki (kare) olcege getir
                feats.append(normalize(raw))
                n += 1
            elif msg.get("text") is not None:
                data = json.loads(msg["text"])
                kind = data.get("type")
                if kind == "start":
                    feats, n = [], 0
                elif kind == "stop":
                    if len(feats) < 8:
                        await ws.send_json({"type": "error",
                                            "message": "Kayit cok kisa, tekrar dene."})
                    else:
                        arr = np.stack(feats)
                        left = float((np.abs(arr[:, 14:56]).sum(1) > 0).mean())
                        right = float((np.abs(arr[:, 56:98]).sum(1) > 0).mean())
                        pose_ok = float((np.abs(arr).sum(1) > 0).mean())
                        preds = predict_features(arr)
                        truth, trial = data.get("truth"), data.get("trial")
                        if truth is not None:
                            log_live(truth, trial, preds, arr, pose_ok, left, right)
                        await ws.send_json({
                            "type": "result",
                            "predictions": preds,
                            "truth": truth,
                            "note": (f"{len(arr)} kare | pose %{pose_ok*100:.0f} | "
                                     f"Left el %{left*100:.0f} | Right el %{right*100:.0f}"),
                        })
                    feats, n = [], 0
                    # bir sonraki kayit icin takip durumunu sifirla
                    pose.close()
                    hands.close()
                    pose, hands = make_landmarkers()
    except WebSocketDisconnect:
        pass
    finally:
        pose.close()
        hands.close()