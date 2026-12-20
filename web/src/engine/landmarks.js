// Tarayicida MediaPipe (Python'daki ile ayni pose_lite + hand modelleri) -> (49, 2) ham noktalar
import { FilesetResolver, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { N_POINTS, POSE_IDX } from "./features.js";

let fileset = null;

export async function createLandmarker() {
  fileset = fileset ?? await FilesetResolver.forVisionTasks("/mediapipe-wasm");
  const make = async (Cls, file, extra, delegate) => Cls.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: `/models/${file}`, delegate },
    runningMode: "VIDEO", ...extra,
  });
  const build = (delegate) => Promise.all([
    make(PoseLandmarker, "pose_landmarker_lite.task", { numPoses: 1 }, delegate),
    make(HandLandmarker, "hand_landmarker.task", { numHands: 2 }, delegate),
  ]);
  let pose, hands;
  try { [pose, hands] = await build("GPU"); }          // ekran karti varsa hizli
  catch { [pose, hands] = await build("CPU"); }

  let lastTs = 0;
  return {
    // image: video / canvas / ImageBitmap. Donus: Float32Array(98), bulunamayan noktalar NaN
    detect(image) {
      const ts = Math.max(lastTs + 1, Math.round(performance.now()));
      lastTs = ts;
      const raw = new Float32Array(N_POINTS * 2).fill(NaN);
      const pr = pose.detectForVideo(image, ts);
      const lm = pr.landmarks?.[0];
      if (lm) POSE_IDX.forEach((i, k) => { raw[2 * k] = lm[i].x; raw[2 * k + 1] = lm[i].y; });
      const hr = hands.detectForVideo(image, ts);
      const handed = hr.handedness ?? hr.handednesses ?? [];
      (hr.landmarks ?? []).forEach((pts, j) => {
        const base = handed[j]?.[0]?.categoryName === "Left" ? 7 : 28;
        pts.forEach((p, i) => { raw[2 * (base + i)] = p.x; raw[2 * (base + i) + 1] = p.y; });
      });
      return raw;
    },
    close() { pose.close(); hands.close(); },
  };
}

// arayuzun cizim fonksiyonlarinin bekledigi bicim: 49 x [x, y] (yoksa null)
export const toList = (raw) => Array.from({ length: N_POINTS }, (_, i) =>
  Number.isNaN(raw[2 * i]) ? [null, null] : [+raw[2 * i].toFixed(4), +raw[2 * i + 1].toFixed(4)]);
