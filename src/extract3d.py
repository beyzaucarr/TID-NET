"""3D avatar icin referans videolardan tam 3D nokta cikarir.

Her kelimenin "en tipik" videosu (data/references.csv) MediaPipe ile islenir:
  - Pose: 33 nokta, goruntu koordinati (x, y, z, gorunurluk) + dunya koordinati (metre)
  - Eller: her elde 21 nokta (x, y, z) ve el etiketi
Kare sayisi azaltilmaz; avatar orijinal hizda oynar.

Cikti: web/public/refs3d/<kelime>.json

Kullanim (proje klasorunden):
  python src\\extract3d.py selam tesekkur hayir     -> sadece bu kelimeler
  python src\\extract3d.py --all                     -> 226 kelimenin hepsi
"""
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

import cv2
import mediapipe as mp
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / "src" / "models"
VIDEOS = ROOT / "data" / "raw" / "AUTSL" / "train"
REFS = ROOT / "data" / "references.csv"
NAMES = ROOT / "data" / "class_names.csv"
OUT = ROOT / "web" / "public" / "refs3d"
MODELS = {
    "pose_landmarker_full.task": "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
    "hand_landmarker.task": "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
}


def ensure_models():
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name, url in MODELS.items():
        if not (MODEL_DIR / name).exists():
            print("Indiriliyor:", name)
            urllib.request.urlretrieve(url, MODEL_DIR / name)


def landmarkers():
    v, B = mp.tasks.vision, mp.tasks.BaseOptions
    pose = v.PoseLandmarker.create_from_options(v.PoseLandmarkerOptions(
        base_options=B(model_asset_path=str(MODEL_DIR / "pose_landmarker_full.task")),
        running_mode=v.RunningMode.VIDEO))
    hands = v.HandLandmarker.create_from_options(v.HandLandmarkerOptions(
        base_options=B(model_asset_path=str(MODEL_DIR / "hand_landmarker.task")),
        running_mode=v.RunningMode.VIDEO, num_hands=2))
    return pose, hands


def to_h264(src, dst):
    """AUTSL videolari MPEG-4 Part 2; tarayici oynatamaz. H.264'e cevir.
    Gerekli: pip install imageio-ffmpeg (icinde hazir ffmpeg var)."""
    try:
        import imageio_ffmpeg
    except ImportError:
        print("  (video atlandi: once 'pip install imageio-ffmpeg' calistir)")
        return
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-y", "-i", str(src),
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart", "-an", str(dst)], check=True)


def r(x):
    return round(float(x), 4)


def process(path):
    pose, hands = landmarkers()
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)); h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    frames, i = [], 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        ts = int(i * 1000 / fps)
        pr, hr = pose.detect_for_video(img, ts), hands.detect_for_video(img, ts)
        f = {"p": None, "pw": None, "hands": []}
        if pr.pose_landmarks:
            f["p"] = [[r(l.x), r(l.y), r(l.z), r(l.visibility)] for l in pr.pose_landmarks[0]]
            f["pw"] = [[r(l.x), r(l.y), r(l.z)] for l in pr.pose_world_landmarks[0]]
        for lms, hd in zip(hr.hand_landmarks, hr.handedness):
            f["hands"].append({"label": hd[0].category_name,
                               "lm": [[r(l.x), r(l.y), r(l.z)] for l in lms]})
        frames.append(f)
        i += 1
    cap.release(); pose.close(); hands.close()
    return {"fps": fps, "w": w, "h": h, "frames": frames}


def main():
    args = sys.argv[1:]
    refs = pd.read_csv(REFS)
    names = pd.read_csv(NAMES).set_index("ClassId")
    if args != ["--all"]:
        refs = refs[refs.tr.isin(args)]
        missing = set(args) - set(refs.tr)
        if missing:
            print("Bulunamayan kelime:", ", ".join(sorted(missing)))
    ensure_models()
    OUT.mkdir(parents=True, exist_ok=True)
    for _, row in refs.iterrows():
        out = OUT / f"{row.tr}.json"
        if out.exists() and args == ["--all"]:
            continue
        data = process(VIDEOS / f"{row.video}_color.mp4")
        data.update({"key": row.tr, "en": names.loc[row.class_id, "EN"], "video": row.video})
        out.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        seen_p = sum(f["p"] is not None for f in data["frames"])
        seen_h = sum(len(f["hands"]) for f in data["frames"])
        to_h264(VIDEOS / f"{row.video}_color.mp4", OUT / f"{row.tr}.mp4")  # karsilastirma icin
        print(f"{row.tr:15s} {len(data['frames'])} kare | govde {seen_p} | el {seen_h} -> {out.name}")
    words = sorted(p.stem for p in OUT.glob("*.json") if p.stem != "index")
    (OUT / "index.json").write_text(json.dumps({"words": words}), encoding="utf-8")


if __name__ == "__main__":
    main()
