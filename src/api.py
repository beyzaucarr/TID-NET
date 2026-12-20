"""TID-NET tahmin sunucusu (FastAPI).

Calistir:  python -m uvicorn api:app --app-dir src --port 8000
Deneme:    http://127.0.0.1:8000/docs
Web arayuzu kamera karelerini (JPEG) WebSocket ile /ws'e yollar.
Canli test modunda her deneme data\\live_tests\\log.csv dosyasina yazilir.
Pratik modunda ("target" verilirse) isaret referans hareketle karsilastirilir (feedback.py).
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
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from extract import ensure_models, make_landmarkers, normalize, raw_landmarks, resample
from feedback import compare
from segmenter import Segmenter
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
CKPT = ROOT / "checkpoints" / "best.pt"
NAMES_CSV = ROOT / "data" / "class_names.csv"  # id,TR,EN
SIGNS_CSV = ROOT / "data" / "live_test_signs.csv"
LIVE_DIR = ROOT / "data" / "live_tests"
REFS_JSON = ROOT / "web" / "public" / "refs.json"  # reference.py ciktisi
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

# Pratik modu icin her kelimenin referans hareketi (48 x 98)
refs = {}
if REFS_JSON.exists():
    for c in json.loads(REFS_JSON.read_text(encoding="utf-8"))["classes"]:
        refs[c["id"]] = np.asarray(c["frames"], dtype=np.float32)


def to_list(raw):
    """(49, 2) ham nokta -> JSON (bulunamayan nokta None)"""
    return [[None if np.isnan(v) else round(float(v), 4) for v in p] for p in raw]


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


TTS_DIR = ROOT / "data" / "tts_cache"


@app.get("/tts")
async def tts(text: str, voice: str = "tr-TR-EmelNeural"):
    """Dogal Turkce ses (Microsoft neural sesleri, edge-tts).
    Ilk istekte ses uretildikce akitilir (beklemeden calmaya baslar) ve diske kaydedilir; sonraki isteklerde dosyadan gelir."""
    import hashlib
    if not text.strip() or len(text) > 400:
        raise HTTPException(400, "Metin bos ya da cok uzun")
    TTS_DIR.mkdir(parents=True, exist_ok=True)
    path = TTS_DIR / (hashlib.md5(f"{voice}|{text}".encode()).hexdigest() + ".mp3")
    if path.exists() and path.stat().st_size > 0:
        return FileResponse(path, media_type="audio/mpeg")
    try:
        import edge_tts
        stream = edge_tts.Communicate(text, voice, rate="-5%").stream()
        first = None
        async for chunk in stream:              # ilk ses parcasini bekle; hata varsa burada yakalanir
            if chunk["type"] == "audio":
                first = chunk["data"]
                break
        if first is None:
            raise RuntimeError("bos ses")
    except Exception as e:  # internet yoksa ya da paket kurulu degilse tarayici sesine dusulur
        raise HTTPException(503, f"Ses uretilemedi: {e}")

    async def gen():
        parts = [first]
        yield first
        async for chunk in stream:
            if chunk["type"] == "audio":
                parts.append(chunk["data"])
                yield chunk["data"]
        path.write_bytes(b"".join(parts))

    return StreamingResponse(gen(), media_type="audio/mpeg")


@app.get("/health")
def health():
    return {"model_loaded": model_loaded, "device": str(device), "references": len(refs)}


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
    feats, raws, n, live, preview = [], [], 0, False, False
    cont, seg = False, Segmenter()  # isaret -> yazi: kesintisiz akis, kelimelere bolunur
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
                if cont:
                    n += 1
                    await ws.send_json({"type": "lm", "p": to_list(raw)})
                    raw[:, 0] *= w / h
                    word, event = seg.push(normalize(raw))
                    if event == "start":
                        await ws.send_json({"type": "cstate", "state": "active"})
                    elif event == "drop":
                        await ws.send_json({"type": "cstate", "state": "idle"})
                    elif event == "end":
                        preds = predict_features(word, 5)
                        cdir = ROOT / "data" / "continuous"  # ayar icin: bolunen kelimeler saklanir
                        cdir.mkdir(parents=True, exist_ok=True)
                        np.save(cdir / f"{datetime.now():%Y%m%d_%H%M%S_%f}_{preds[0]['class_id']}.npy", word)
                        await ws.send_json({"type": "word", "frames": len(word), "predictions": preds})
                        await ws.send_json({"type": "cstate", "state": "idle"})
                    continue
                raws.append(raw.copy())
                if live or preview:  # pratik modu: arayuz iskeleti / konum rehberi canli cizer
                    await ws.send_json({"type": "lm", "p": to_list(raw)})
                raw[:, 0] *= w / h  # kare olmayan goruntuyu egitimdeki (kare) olcege getir
                feats.append(normalize(raw))
                n += 1
            elif msg.get("text") is not None:
                data = json.loads(msg["text"])
                kind = data.get("type")
                if kind == "cont":  # isaret -> yazi modunu ac / kapat
                    cont = bool(data.get("on"))
                    seg.reset()
                    feats, raws = [], []
                elif kind == "preview":  # kayit oncesi konum ayari: sadece noktalar geri gonderilir
                    preview = bool(data.get("on"))
                elif kind == "start":
                    feats, raws, n = [], [], 0
                    live = bool(data.get("live"))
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
                        target, fb = data.get("target"), None
                        if target is not None and int(target) in refs:
                            fb = compare(arr, refs[int(target)])
                            k = round(fb["worst_frame"] * (len(raws) - 1) / (N_FRAMES - 1))
                            fb["worst_pose"] = to_list(raws[k])
                            pdir = Path(__file__).resolve().parent.parent / "data" / "practice"
                            pdir.mkdir(parents=True, exist_ok=True)
                            np.savez(pdir / f"{datetime.now():%Y%m%d_%H%M%S}_{int(target)}.npz",
                                     feats=arr, raws=np.stack(raws))
                        await ws.send_json({
                            "type": "result",
                            "predictions": predict_features(arr, 10) if target is not None else preds,
                            "feedback": fb,
                            "target": target,
                            "truth": truth,
                            "note": (f"{len(arr)} kare | pose %{pose_ok*100:.0f} | "
                                     f"Left el %{left*100:.0f} | Right el %{right*100:.0f}"),
                        })
                    feats, raws, n = [], [], 0
                    # bir sonraki kayit icin takip durumunu sifirla
                    pose.close()
                    hands.close()
                    pose, hands = make_landmarkers()
    except WebSocketDisconnect:
        pass
    finally:
        pose.close()
        hands.close()