"""Klasordeki tum videolari paralel isle (AUTSL icin).

Kullanim (proje klasorunden):
  python src\\extract_folder.py data\\raw\\AUTSL --workers 6 --limit 50   (hiz testi)
  python src\\extract_folder.py data\\raw\\AUTSL --workers 6              (hepsi)

Cikti: data\\landmarks\\<train|val|test>\\<video>.npy  (48, 98)
Yarida kesilirse tekrar calistirinca olanlari atlayip kaldigi yerden devam eder.
"""
import argparse
import contextlib
import io
import multiprocessing
import os
from pathlib import Path

import numpy as np
from tqdm import tqdm

from extract import OUT_DIR, ensure_models, process_video


def init_worker():
    """Isci surecinin stderr'ini kapat (MediaPipe uyarilari terminali yavaslatiyor)."""
    devnull = os.open(os.devnull, os.O_WRONLY)
    os.dup2(devnull, 2)


def work(job):
    path, out, n_frames = job
    try:
        with contextlib.redirect_stdout(io.StringIO()):  # tek tek yazdirmayi sustur
            arr = process_video(path, n_frames)
        if arr is None:
            return f"{path} (bos video)", False
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.stem + ".tmp.npy")
        np.save(tmp, arr)
        tmp.replace(out)  # yazma bitince atomik olarak yerine koy
        return str(path), True
    except Exception as e:
        return f"{path} ({e})", False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=str)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--frames", type=int, default=48)
    ap.add_argument("--limit", type=int, default=0, help="sadece ilk N video (test icin)")
    args = ap.parse_args()

    ensure_models()
    base = Path(args.folder)
    jobs = []
    for path in sorted(base.rglob("*.mp4")):
        if "_depth" in path.name:  # derinlik videolarini atla (varsa)
            continue
        out = OUT_DIR / path.relative_to(base).with_suffix(".npy")
        if not out.exists():
            jobs.append((path, out, args.frames))
    if args.limit:
        jobs = jobs[: args.limit]
    print(f"{len(jobs)} video islenecek, {args.workers} isci")

    failed = []
    with multiprocessing.Pool(args.workers, initializer=init_worker) as pool:
        for name, ok in tqdm(pool.imap_unordered(work, jobs), total=len(jobs)):
            if not ok:
                failed.append(name)
    if failed:
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        (OUT_DIR / "failed.txt").write_text("\n".join(failed), encoding="utf-8")
        print(f"{len(failed)} video basarisiz, liste: data\\landmarks\\failed.txt")
    print("Bitti.")


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()