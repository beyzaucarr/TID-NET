// Sunucusuz calisma: Python sunucusunun (api.py) WebSocket protokolunu tarayicinin icinde taklit eder.
// Pratik ve Cevirmen ekranlari bunu bir WebSocket gibi kullanir; kamera goruntusu bilgisayardan cikmaz.
import { createLandmarker, toList } from "./landmarks.js";
import { loadModel, predict } from "./model.js";
import { normalize } from "./features.js";
import { compare } from "./feedback.js";
import { Segmenter } from "./segmenter.js";

let ready = null, refs = null;
const init = () => (ready = ready ?? Promise.all([createLandmarker(), loadModel()]).then(([lm]) => lm));
const loadRefs = async () => {
  if (!refs) {
    const d = await fetch("/refs.json").then((r) => r.json());
    refs = new Map(d.classes.map((c) => [c.id, c.frames.map((f) => Float32Array.from(f))]));
  }
  return refs;
};

export class LocalConnection {
  constructor() {
    this.local = true;
    this.readyState = 0;
    this.onopen = this.onmessage = this.onclose = null;
    this.feats = []; this.raws = [];
    this.live = this.preview = this.cont = false;
    this.seg = new Segmenter();
    this.busy = false;
    init().then((lm) => {
      if (this.readyState === 3) return;
      this.lm = lm; this.readyState = 1; this.onopen?.();
    }).catch((e) => { console.error(e); this.readyState = 3; this.onclose?.(); });
  }

  emit(obj) { this.onmessage?.({ data: JSON.stringify(obj) }); }
  close() { this.readyState = 3; }

  // kamera karesi (canvas): Python'daki binary mesajin karsiligi
  async sendFrame(canvas) {
    if (this.readyState !== 1 || this.busy) return;     // onceki kare islenmeden yenisini alma
    this.busy = true;
    try {
      const raw = this.lm.detect(canvas);
      const aspect = canvas.width / canvas.height;
      if (this.cont) {
        this.emit({ type: "lm", p: toList(raw) });
        const [word, ev] = this.seg.push(normalize(raw, aspect));
        if (ev === "start") this.emit({ type: "cstate", state: "active" });
        else if (ev === "drop") this.emit({ type: "cstate", state: "idle" });
        else if (ev === "end") {
          this.emit({ type: "word", frames: word.length, predictions: await predict(word, 5) });
          this.emit({ type: "cstate", state: "idle" });
        }
        return;
      }
      this.raws.push(raw);
      if (this.live || this.preview) this.emit({ type: "lm", p: toList(raw) });
      this.feats.push(normalize(raw, aspect));
      if (!this.live && this.feats.length > 120) { this.feats.shift(); this.raws.shift(); }
    } finally { this.busy = false; }
  }

  send(msg) {
    if (typeof msg !== "string") return;                 // eski JPEG yolu kullanilmiyor
    const d = JSON.parse(msg);
    if (d.type === "cont") { this.cont = !!d.on; this.seg.reset(); this.feats = []; this.raws = []; }
    else if (d.type === "preview") this.preview = !!d.on;
    else if (d.type === "start") { this.feats = []; this.raws = []; this.live = !!d.live; }
    else if (d.type === "stop") this.stop(d);
  }

  async stop(d) {
    const feats = this.feats, raws = this.raws;
    this.feats = []; this.raws = [];
    if (feats.length < 8) { this.emit({ type: "error", message: "Kayıt çok kısa, tekrar dene." }); return; }
    const target = d.target ?? null;
    let fb = null;
    if (target !== null) {
      const ref = (await loadRefs()).get(Number(target));
      if (ref) {
        fb = compare(feats, ref);
        const k = Math.round(fb.worst_frame * (raws.length - 1) / 47);
        fb.worst_pose = toList(raws[k]);
      }
    }
    this.emit({ type: "result", predictions: await predict(feats, target !== null ? 10 : 5),
                feedback: fb, target, truth: d.truth ?? null, note: `${feats.length} kare` });
  }
}

// ekranlarin kullandigi tek nokta: kareyi gonder (yerel motor ya da gercek sunucu)
export function sendCanvas(ws, canvas, quality = 0.7) {
  if (!ws || ws.readyState !== 1) return;
  if (ws.local) ws.sendFrame(canvas);
  else canvas.toBlob((b) => b && ws.readyState === 1 && ws.send(b), "image/jpeg", quality);
}
