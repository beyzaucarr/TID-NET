// Tanima modeli tarayicida (ONNX Runtime Web). Girdi: (48, 98) dizi -> en olasi k sinif
import * as ort from "onnxruntime-web/wasm";
import { FEAT_DIM, N_FRAMES, resample } from "./features.js";

import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import ortMjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";

ort.env.wasm.wasmPaths = { wasm: ortWasm, mjs: ortMjs };   // Vite bu dosyalari kendisi paketler
ort.env.wasm.numThreads = 1;      // ozel sunucu basligi gerektirmesin

let session = null, names = new Map();

export async function loadModel() {
  if (session) return;
  const [s, words] = await Promise.all([
    ort.InferenceSession.create("/model/tidnet.onnx", { executionProviders: ["wasm"] }),
    fetch("/words.json").then((r) => r.json()),
  ]);
  session = s;
  names = new Map(words.map((w) => [w.id, `${w.tr} (${w.en})`]));
}

export async function predict(seq, k = 5) {
  const frames = resample(seq, N_FRAMES);
  const data = new Float32Array(N_FRAMES * FEAT_DIM);
  frames.forEach((f, i) => data.set(f, i * FEAT_DIM));
  const out = await session.run({ x: new ort.Tensor("float32", data, [1, N_FRAMES, FEAT_DIM]) });
  const logits = out.logits.data;
  const m = Math.max(...logits);
  const e = Array.from(logits, (v) => Math.exp(v - m));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v, i) => [v / sum, i]).sort((a, b) => b[0] - a[0]).slice(0, k)
    .map(([c, i]) => ({ class_id: i, name: names.get(i) ?? `sinif ${i}`, confidence: +c.toFixed(4) }));
}
