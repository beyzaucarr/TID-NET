// Tarayicida calisan motorun ihtiyac duydugu dosyalari public/ klasorune kopyalar
// (MediaPipe ve ONNX Runtime wasm dosyalari, MediaPipe iskelet modelleri). npm run dev / build oncesi calisir.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";

const copy = (from, to, filter = () => true) => {
  if (!existsSync(from)) return console.warn(`bulunamadi: ${from}`);
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from).filter(filter)) {
    const src = `${from}/${f}`, dst = `${to}/${f}`;
    if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue;   // zaten guncel
    cpSync(src, dst);
  }
};

copy("node_modules/@mediapipe/tasks-vision/wasm", "public/mediapipe-wasm", (f) => f.startsWith("vision_wasm_internal"));
copy("../src/models", "public/models", (f) => ["pose_landmarker_lite.task", "hand_landmarker.task"].includes(f));
