"""Egitilmis modeli (checkpoints/best.pt) tarayicida calisacak ONNX bicimine cevirir ve
ayni girdilerde PyTorch ile ayni sonucu verdigini AUTSL dogrulama setinde kontrol eder.
Kullanim:  python src\\export_onnx.py
Cikti:     web/public/model/tidnet.onnx"""
from pathlib import Path

import numpy as np
import torch

from dataset import AutslLandmarks
from extract import resample
from model import TidNet

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "model" / "tidnet.onnx"
N_FRAMES, FEAT_DIM = 48, 98

model = TidNet(n_classes=226)
model.load_state_dict(torch.load(ROOT / "checkpoints" / "best.pt", map_location="cpu"))
model.eval()

OUT.parent.mkdir(parents=True, exist_ok=True)
dummy = torch.zeros(1, N_FRAMES, FEAT_DIM)
torch.onnx.export(
    model, dummy, str(OUT), dynamo=False, opset_version=17,
    input_names=["x"], output_names=["logits"],
    dynamic_axes={"x": {0: "batch"}, "logits": {0: "batch"}},
)
print(f"Kaydedildi: {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)")

# --- kontrol: ONNX ile PyTorch ayni tahmini veriyor mu? ---
import onnxruntime as ort

sess = ort.InferenceSession(str(OUT), providers=["CPUExecutionProvider"])
ds = AutslLandmarks("val")
x = np.stack([resample(s.numpy(), N_FRAMES) for s in ds.x]).astype(np.float32)
y = ds.y.numpy()
with torch.no_grad():
    pt = torch.cat([model(torch.from_numpy(x[i:i + 256])) for i in range(0, len(x), 256)]).numpy()
ox = np.concatenate([sess.run(None, {"x": x[i:i + 256]})[0] for i in range(0, len(x), 256)])
print(f"PyTorch dogruluk  %{(pt.argmax(1) == y).mean() * 100:.2f}")
print(f"ONNX dogruluk     %{(ox.argmax(1) == y).mean() * 100:.2f}")
print(f"Ayni tahmin       %{(pt.argmax(1) == ox.argmax(1)).mean() * 100:.2f}   "
      f"(en buyuk fark {np.abs(pt - ox).max():.5f})")
