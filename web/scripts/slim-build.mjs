// Yayin paketi icin derleme sonrasi temizlik (sadece `npm run build`):
//  - AUTSL videolari (.mp4) ve ornek avatar yayina girmez
//  - hareket verileri kucultulur: kare sayisi yariya iner, sayilar 3 basamaga yuvarlanir
//  Vercel ucretsiz planinda yuklenebilecek toplam boyut 100 MB.
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const round = (x) => (typeof x === "number" ? Math.round(x * 1000) / 1000
  : Array.isArray(x) ? x.map(round) : x && typeof x === "object"
    ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : x);

function size(dir) {
  let s = 0;
  for (const f of readdirSync(dir)) { const p = join(dir, f); const st = statSync(p); s += st.isDirectory() ? size(p) : st.size; }
  return s;
}

export default function slimBuild() {
  return {
    name: "tidnet-slim-build",
    apply: "build",
    closeBundle() {
      const dist = "dist";
      const rm = (p) => rmSync(join(dist, p), { recursive: true, force: true });
      rm("sample.vrm");
      rm("ort");                                   // ONNX Runtime dosyalari zaten assets/ icinde
      for (const f of readdirSync(join(dist, "mediapipe-wasm")))
        if (f.includes("module_internal")) rm(join("mediapipe-wasm", f));
      for (const f of readdirSync(join(dist, "refs3d"))) {
        const p = join(dist, "refs3d", f);
        if (f.endsWith(".mp4")) { rmSync(p); continue; }
        if (!f.endsWith(".json") || f === "index.json") continue;
        const d = JSON.parse(readFileSync(p, "utf8"));
        d.frames = d.frames.filter((_, i) => i % 2 === 0)
          .map((fr) => ({ ...fr, p: fr.p ? fr.p.map((q) => q.slice(0, 2)) : fr.p }));
        d.fps = d.fps / 2;
        delete d.video;
        writeFileSync(p, JSON.stringify(round(d)));
      }
      const refs = join(dist, "refs.json");
      writeFileSync(refs, JSON.stringify(round(JSON.parse(readFileSync(refs, "utf8")))));
      console.log(`\nYayin paketi: ${(size(dist) / 1e6).toFixed(1)} MB (dist/)`);
    },
  };
}
