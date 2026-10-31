"""Landmark cikarma: video / klasor / webcam -> data/landmarks/*.npy

Kullanim (proje klasorunden):
  python src/extract.py --webcam
  python src/extract.py --video data/raw/test1.mp4
  python src/extract.py --folder data/raw
"""
import argparse
import time
import urllib.request
from datetime import datetime
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from tqdm import tqdm

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "src" / "models"
OUT_DIR = ROOT / "data" / "landmarks"
MODELS = {
    "pose_landmarker_lite.task": "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
    "hand_landmarker.task": "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
}

# Pose: burun, omuzlar, dirsekler, bilekler (7 nokta) + iki el (21 + 21)
POSE_IDX = [0, 11, 12, 13, 14, 15, 16]
N_POINTS = 7 + 21 + 21  # satirlar: 0-6 pose, 7-27 "Left" el, 28-48 "Right" el
FEAT_DIM = N_POINTS * 2  # sadece x, y -> 98


def ensure_models():
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name, url in MODELS.items():
        path = MODEL_DIR / name
        if not path.exists():
            print(f"Indiriliyor: {name}")
            urllib.request.urlretrieve(url, path)


def make_landmarkers():
    BaseOptions = mp.tasks.BaseOptions
    vision = mp.tasks.vision
    pose = vision.PoseLandmarker.create_from_options(
        vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(MODEL_DIR / "pose_landmarker_lite.task")),
            running_mode=vision.RunningMode.VIDEO,
        )
    )
    hands = vision.HandLandmarker.create_from_options(
        vision.HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(MODEL_DIR / "hand_landmarker.task")),
            running_mode=vision.RunningMode.VIDEO,
            num_hands=2,
        )
    )
    return pose, hands


def raw_landmarks(frame_bgr, pose, hands, ts_ms):
    """Bir kareden (49, 2) ham koordinat dondurur. Bulunamayan noktalar NaN."""
    rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
    img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
    pr = pose.detect_for_video(img, ts_ms)
    hr = hands.detect_for_video(img, ts_ms)

    raw = np.full((N_POINTS, 2), np.nan, dtype=np.float32)
    if pr.pose_landmarks:
        lm = pr.pose_landmarks[0]
        for k, i in enumerate(POSE_IDX):
            raw[k] = (lm[i].x, lm[i].y)
    for lms, handed in zip(hr.hand_landmarks, hr.handedness):
        base = 7 if handed[0].category_name == "Left" else 28
        raw[base:base + 21] = [(p.x, p.y) for p in lms]
    return raw


def normalize(raw):
    """Omuz merkezine gore kaydir, omuz genisligine bol. Eksikler 0."""
    ls, rs = raw[1], raw[2]  # sol ve sag omuz
    if np.isnan(ls).any() or np.isnan(rs).any():
        return np.zeros(FEAT_DIM, dtype=np.float32)
    center = (ls + rs) / 2
    scale = np.linalg.norm(ls - rs)
    if scale < 1e-6:
        return np.zeros(FEAT_DIM, dtype=np.float32)
    return np.nan_to_num((raw - center) / scale).astype(np.float32).reshape(-1)


def resample(seq, n):
    idx = np.linspace(0, len(seq) - 1, n).round().astype(int)
    return seq[idx]


def process_video(path, n_frames):
    pose, hands = make_landmarkers()
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    feats, i = [], 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        raw = raw_landmarks(frame, pose, hands, int(i * 1000 / fps))
        feats.append(normalize(raw))
        i += 1
    cap.release()
    pose.close()
    hands.close()
    if not feats:
        return None
    arr = np.stack(feats)
    left = (np.abs(arr[:, 14:56]).sum(1) > 0).mean()
    right = (np.abs(arr[:, 56:98]).sum(1) > 0).mean()
    pose_ok = (np.abs(arr).sum(1) > 0).mean()
    print(f"{Path(path).name}: {len(arr)} kare | pose %{pose_ok*100:.0f} "
          f"| Left el %{left*100:.0f} | Right el %{right*100:.0f}")
    return resample(arr, n_frames)


def run_webcam(n_frames):
    pose, hands = make_landmarkers()
    cap = cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not cap.isOpened():
        print("Kamera acilamadi. Baska uygulama kullaniyor olabilir.")
        return
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    t0 = time.monotonic()
    recording, feats = False, []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        raw = raw_landmarks(frame, pose, hands, int((time.monotonic() - t0) * 1000))
        if recording:
            feats.append(normalize(raw))
        h, w = frame.shape[:2]
        for k, (x, y) in enumerate(raw):
            if not np.isnan(x):
                color = (0, 255, 0) if k < 7 else (255, 128, 0)
                cv2.circle(frame, (int(x * w), int(y * h)), 3, color, -1)
        status = f"REC {len(feats)}" if recording else "r: kayit baslat/durdur | q: cik"
        cv2.putText(frame, status, (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8,
                    (0, 0, 255) if recording else (255, 255, 255), 2)
        cv2.imshow("TID-NET extract", frame)
        key = cv2.waitKey(1) & 0xFF
        if key == ord("q"):
            break
        if key == ord("r"):
            if recording:
                recording = False
                if len(feats) >= 8:
                    arr = resample(np.stack(feats), n_frames)
                    out = OUT_DIR / f"webcam_{datetime.now():%Y%m%d_%H%M%S}.npy"
                    np.save(out, arr)
                    print("Kaydedildi:", out.name, arr.shape)
                else:
                    print("Kayit cok kisa, atlandi")
                feats = []
            else:
                recording, feats = True, []
    cap.release()
    cv2.destroyAllWindows()
    pose.close()
    hands.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--webcam", action="store_true")
    ap.add_argument("--video", type=str)
    ap.add_argument("--folder", type=str)
    ap.add_argument("--frames", type=int, default=48)
    args = ap.parse_args()

    ensure_models()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    if args.webcam:
        run_webcam(args.frames)
    elif args.video:
        arr = process_video(args.video, args.frames)
        if arr is not None:
            out = OUT_DIR / (Path(args.video).stem + ".npy")
            np.save(out, arr)
            print("Kaydedildi:", out, arr.shape)
    elif args.folder:
        for path in tqdm(sorted(Path(args.folder).rglob("*.mp4"))):
            out = OUT_DIR / (path.stem + ".npy")
            if out.exists():
                continue
            arr = process_video(path, args.frames)
            if arr is not None:
                np.save(out, arr)
    else:
        ap.print_help()


if __name__ == "__main__":
    main()