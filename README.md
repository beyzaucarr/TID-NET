# TID-NET: Sign Language Recognition with Landmark Transformers

Real-time recognition of isolated Turkish Sign Language (TİD) signs from a webcam.
MediaPipe extracts pose and hand landmarks from each video, and a Transformer
classifies the landmark sequence. Trained and evaluated on the AUTSL dataset.

**Status:** work in progress (graduation project, GP I). The training pipeline has
only been verified on synthetic data so far. No AUTSL results yet.

## Pipeline

1. `src/extract.py`: video or webcam -> 48 frames x 98 features (49 landmarks, x/y),
   normalized by shoulder center and shoulder width.
2. `src/model.py`: Transformer encoder with a class token, 226 output classes.
3. `src/train.py`: training loop (AdamW, cosine schedule, mixed precision).
4. Planned: FastAPI backend and React webcam frontend.

## Setup

```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

PyTorch must match your CUDA version (see pytorch.org). Tested with Python 3.11.

## Usage

```
python src\extract.py --webcam
python src\extract.py --video path\to\video.mp4
python src\model.py
python src\train.py --synthetic
```

## Dataset

AUTSL (Ankara University Turkish Sign Language Dataset): 226 signs, 43 signers,
signer-independent train/val/test split. For academic and research use only.
Data files are not included in this repository.

Sincan, O. M., Keles, H. Y. "AUTSL: A Large Scale Multi-modal Turkish Sign Language
Dataset and Baseline Methods." IEEE Access, vol. 8, pp. 181340-181355, 2020.