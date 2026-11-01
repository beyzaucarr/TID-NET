"""Sunucuyu gercek bir landmark dosyasiyla dener. Once sunucu calisiyor olmali."""
import json
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
f = next((ROOT / "data" / "landmarks" / "test").rglob("*.npy"))

arr = np.load(f)
body = json.dumps({"landmarks": arr.tolist(), "top_k": 5}).encode()
req = urllib.request.Request("http://127.0.0.1:8000/predict", body,
                             {"Content-Type": "application/json"})
print("dosya:", f.name)
print(json.loads(urllib.request.urlopen(req).read()))