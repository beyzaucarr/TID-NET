import { useEffect, useMemo, useRef, useState } from "react";
import AvatarView from "./AvatarView.jsx";
import { signHand, HAND_TEXT } from "./handInfo.js";
import { speak, stop } from "./speech.js";

const WS_URL = "ws://127.0.0.1:8000/ws";
const FPS = 15;
const MAX_SECONDS = 4;
const PROGRESS_KEY = "tidnet_progress";

// iskelet baglantilari (49 nokta: 0-6 govde, 7-27 ve 28-48 eller)
const BODY = [[1, 2], [1, 3], [3, 5], [2, 4], [4, 6]];
const HAND = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const EDGES = [...BODY, ...[7, 28].flatMap((b) => HAND.map(([a, c]) => [a + b, c + b]))];

function loadProgress() {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}"); } catch { return {}; }
}
function saveProgress(p) {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* depolama yoksa sorun degil */ }
}

export function drawSkeleton(canvas, pts, { bad = [], color = "rgba(255,255,255,.55)", dim = false, bodyOnly = false } = {}) {
  if (!canvas) return;
  const g = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  g.clearRect(0, 0, W, H);
  if (!pts) return;
  if (dim) { g.fillStyle = "rgba(10,12,40,.55)"; g.fillRect(0, 0, W, H); }
  const ok = (p) => p && p[0] != null && p[1] != null;
  const P = (p) => [p[0] * W, p[1] * H];
  const badSet = new Set(bad);
  g.lineCap = "round";
  for (const [a, b] of bodyOnly ? BODY : EDGES) {
    if (!ok(pts[a]) || !ok(pts[b])) continue;
    g.strokeStyle = badSet.has(a) || badSet.has(b) ? "#FF5C5C" : color;
    g.lineWidth = a < 7 && b < 7 ? 3 : 2;
    g.beginPath(); g.moveTo(...P(pts[a])); g.lineTo(...P(pts[b])); g.stroke();
  }
  pts.forEach((p, i) => {
    if (!ok(p) || (bodyOnly && i >= 7)) return;
    const isBad = badSet.has(i);
    if (i === 0 && !isBad) return;                     // burun noktasi yuzun ortasinda durmasin
    g.fillStyle = isBad ? "#FF5C5C" : "rgba(255,255,255,.85)";
    g.beginPath(); g.arc(...P(p), isBad ? 9 : i < 7 ? 3.5 : 2, 0, 7); g.fill();
    if (isBad) { g.strokeStyle = "rgba(255,92,92,.5)"; g.lineWidth = 3; g.beginPath(); g.arc(...P(p), 16, 0, 7); g.stroke(); }
  });
}

// Kayit oncesi konum kontrolu: ham noktalar goruntu koordinatinda (0-1), ayna degil.
// Hedef: omuzlar goruntunun ortasinda, omuz genisligi genisligin ~%22-40'i (bel ve eller kadraja girer).
const GUIDE = { head: { x: 0.5, y: 0.27, rx: 0.085, ry: 0.13 }, shY: 0.5, shW: 0.31 };
export function checkPosition(p) {
  const ok = (q) => q && q[0] != null;
  const nose = p[0], ls = p[1], rs = p[2];
  if (!ok(ls) || !ok(rs) || !ok(nose)) return { ok: false, msg: "Kameranın karşısına geç; yüzün kutuya, omuzların görüntüye girsin." };
  const w = Math.abs(ls[0] - rs[0]), cx = (ls[0] + rs[0]) / 2, sy = (ls[1] + rs[1]) / 2;
  const fx = nose[0], fy = nose[1];
  if (w > 0.40) return { ok: false, msg: "Biraz geri çekil." };
  if (w < 0.20) return { ok: false, msg: "Biraz yaklaş." };
  if (fx < FACE.x - FACE.w * 0.3) return { ok: false, msg: "Yüzünü kutuya getir: biraz sola kay." };   // ekranda ayna goruntu
  if (fx > FACE.x + FACE.w * 0.3) return { ok: false, msg: "Yüzünü kutuya getir: biraz sağa kay." };
  if (fy > FACE.y + FACE.h * 0.3) return { ok: false, msg: "Yüzün kutunun altında: kamerayı biraz aşağı eğ ya da dik otur." };
  if (fy < FACE.y - FACE.h * 0.3) return { ok: false, msg: "Yüzün kutunun üstünde: kamerayı biraz yukarı eğ." };
  return { ok: true, msg: "Harika, yerin doğru. Başlayabilirsin." };
}
// Yuz kutusu (goruntu koordinati) ve koseli cerceve
const FACE = { x: 0.5, y: 0.29, w: 0.21, h: 0.30 };
export function drawGuide(canvas, ok) {
  if (!canvas) return;
  const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  const x = (FACE.x - FACE.w / 2) * W, y = (FACE.y - FACE.h / 2) * H, w = FACE.w * W, h = FACE.h * H;
  const L = Math.min(w, h) * 0.26, r = 16;
  g.save();
  g.fillStyle = ok ? "rgba(75,227,162,.06)" : "rgba(255,255,255,.07)";
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.strokeStyle = ok ? "#4BE3A2" : "rgba(255,255,255,.92)";
  g.lineWidth = 5; g.lineCap = "round";
  g.shadowColor = ok ? "rgba(75,227,162,.8)" : "rgba(0,0,0,.35)"; g.shadowBlur = ok ? 16 : 6;
  const corner = (cx, cy, dx, dy) => {
    g.beginPath();
    g.moveTo(cx + dx * L, cy);
    g.lineTo(cx + dx * r, cy);
    g.quadraticCurveTo(cx, cy, cx, cy + dy * r);
    g.lineTo(cx, cy + dy * L);
    g.stroke();
  };
  corner(x, y, 1, 1); corner(x + w, y, -1, 1); corner(x, y + h, 1, -1); corner(x + w, y + h, -1, -1);
  g.restore();
}
// Ellerin stilize cizimi: her kemik iki eklem arasinda bosluklu, yuvarlak uclu bir parca;
// eklemler beyaz nokta. Renk avuctan parmak ucuna dogru acilir.
const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]];
const SHADES = ["#6C4DF5", "#8B6CFF", "#AA92FF", "#CBBBFF"];   // mor tonlari, avuctan uca
export function drawHands(canvas, pts, { bad = [] } = {}) {
  if (!canvas || !pts) return;
  const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  const ok = (p) => p && p[0] != null;
  const P = (p) => [p[0] * W, p[1] * H];
  const badSet = new Set(bad);
  g.save(); g.lineCap = "round";
  for (const base of [7, 28]) {
    if (!ok(pts[base])) continue;
    const handBad = badSet.has(base);
    const size = Math.hypot((pts[base + 9][0] - pts[base][0]) * W, (pts[base + 9][1] - pts[base][1]) * H) || 60;
    const width = Math.max(5, size * 0.16), jr = Math.max(2.5, size * 0.055);
    // avuc ici: yari saydam
    g.fillStyle = handBad ? "rgba(255,77,77,.22)" : "rgba(139,108,255,.22)";
    g.beginPath(); [0, 1, 5, 9, 13, 17].forEach((k, i) => { const q = P(pts[base + k]); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fill();
    // kemikler (eklem noktalarinda kisa bosluk birakarak)
    for (const f of FINGERS) {
      for (let k = 0; k < f.length - 1; k++) {
        const a = pts[base + f[k]], b = pts[base + f[k + 1]];
        if (!ok(a) || !ok(b)) continue;
        const [ax, ay] = P(a), [bx, by] = P(b);
        const len = Math.hypot(bx - ax, by - ay) || 1, gap = Math.min(jr * 1.6, len * 0.3);
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        const hit = handBad || badSet.has(base + f[k + 1]);
        g.strokeStyle = hit ? "#FF5A5A" : SHADES[k];
        g.lineWidth = width * (1 - k * 0.1);
        g.globalAlpha = 0.95;
        g.beginPath(); g.moveTo(ax + ux * gap, ay + uy * gap); g.lineTo(bx - ux * gap, by - uy * gap); g.stroke();
      }
    }
    // eklemler
    g.globalAlpha = 1;
    for (let k = 0; k < 21; k++) {
      const p = pts[base + k]; if (!ok(p)) continue;
      const hit = handBad || badSet.has(base + k);
      g.fillStyle = hit ? "#FFD1D1" : "#FFFFFF";
      g.strokeStyle = hit ? "#C42B2B" : "rgba(40,20,110,.7)"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(...P(p), k === 0 ? jr * 1.4 : jr, 0, 7); g.fill(); g.stroke();
    }
    if (handBad) {
      const [wx, wy] = P(pts[base]);
      g.strokeStyle = "rgba(255,90,90,.9)"; g.lineWidth = 3; g.setLineDash([6, 5]);
      g.beginPath(); g.arc(wx, wy - size * 0.45, size * 1.05, 0, 7); g.stroke(); g.setLineDash([]);
    }
  }
  g.restore();
}

export default function Practice({ initialWord }) {
  const [words, setWords] = useState([]);
  const [word, setWord] = useState(initialWord ?? null);
  const [query, setQuery] = useState("");
  const [slow, setSlow] = useState(false);
  const [camOk, setCamOk] = useState(false);
  const [wsOk, setWsOk] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | countdown | recording | processing
  const [count, setCount] = useState(3);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(loadProgress);
  const [guide, setGuide] = useState({ ok: false, msg: "Kameranın karşısına geç." });
  const [ready, setReady] = useState(false);   // konum en az 1 sn dogru kaldi
  const [hand, setHand] = useState(null);      // isaret hangi elle yapiliyor

  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const grabRef = useRef(null);
  const wsRef = useRef(null);
  const timerRef = useRef(null);
  const startedAt = useRef(0);
  const wordRef = useRef(word);
  const recRef = useRef(false);   // sadece kayit sirasinda canli iskelet ciz
  const resultRef = useRef(null);
  const okSince = useRef(0);
  const previewTimer = useRef(null);
  wordRef.current = word;

  // kelime listesi
  useEffect(() => {
    Promise.all([
      fetch("/words.json").then((r) => r.json()),
      fetch("/refs3d/index.json").then((r) => r.json()).catch(() => ({ words: [] })),
    ]).then(([all, idx]) => {
      const have = new Set(idx.words);
      const list = all.filter((w) => have.has(w.key)).sort((a, b) => a.tr.localeCompare(b.tr, "tr"));
      setWords(list);
      setWord((w) => w ?? list.find((x) => x.key === "selam") ?? list[0]);
    });
  }, []);

  useEffect(() => {
    let off = false;
    setHand(null);
    signHand(word?.key).then((h) => !off && setHand(h)).catch(() => {});
    return () => { off = true; };
  }, [word?.key]);

  // kamera
  useEffect(() => {
    let stream;
    navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false })
      .then((s) => { stream = s; if (videoRef.current) videoRef.current.srcObject = s; setCamOk(true); })
      .catch(() => setError("Kameraya erişilemedi. Tarayıcıda kamera iznini kontrol et."));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  // sunucu baglantisi
  useEffect(() => {
    let closed = false, retry;
    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.onopen = () => setWsOk(true);
      ws.onclose = () => { setWsOk(false); if (!closed) retry = setTimeout(connect, 2000); };
      ws.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.type === "lm") {
          if (recRef.current) { drawSkeleton(overlayRef.current, d.p, { bodyOnly: true }); drawHands(overlayRef.current, d.p); return; }
          if (resultRef.current) return;                    // sonuc ekrandayken iskeleti bozma
          const chk = checkPosition(d.p);
          const cv = overlayRef.current;
          cv?.getContext("2d").clearRect(0, 0, cv.width, cv.height);
          drawGuide(cv, chk.ok);
          drawHands(cv, d.p);
          const now = Date.now();
          if (chk.ok) { if (!okSince.current) okSince.current = now; if (now - okSince.current > 1000) setReady(true); }
          else { okSince.current = 0; setReady(false); }
          setGuide((g) => (g.ok === chk.ok && g.msg === chk.msg ? g : chk));
        }
        else if (d.type === "result") { resultRef.current = d; setResult(d); setStatus("idle"); record(d); }
        else if (d.type === "error") { setError(d.message); setStatus("idle"); }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); wsRef.current?.close(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const record = (d) => {
    const w = wordRef.current; if (!w) return;
    const rank = d.predictions.findIndex((p) => p.class_id === w.id);
    setProgress((p) => {
      const cur = p[w.key] ?? { n: 0, ok: 0 };
      const next = { ...p, [w.key]: { n: cur.n + 1, ok: cur.ok + (rank === 0 ? 1 : 0) } };
      saveProgress(next);
      return next;
    });
  };

  // sonuc gelince en cok sapan karede iskeleti hatali noktalarla goster
  useEffect(() => {
    const fb = result?.feedback;
    if (fb?.worst_pose) {
      // kadraj uyarilari hata degil: sadece duzeltilecek hareketler kirmizi
      const bad = fb.issues.filter((i) => !["framing", "missing"].includes(i.kind)).flatMap((i) => i.joints);
      drawSkeleton(overlayRef.current, fb.worst_pose, { bad, dim: true, bodyOnly: true });
      drawHands(overlayRef.current, fb.worst_pose, { bad });
    }
  }, [result]);

  // kayit disinda yavas kare gonder: konum rehberi icin
  useEffect(() => {
    if (!camOk || !wsOk || status !== "idle") return;
    const ws = wsRef.current;
    ws.send(JSON.stringify({ type: "preview", on: true }));
    previewTimer.current = setInterval(() => {
      const v = videoRef.current, c = grabRef.current;
      if (!v || !c || ws.readyState !== 1 || resultRef.current) return;
      c.width = 640; c.height = 480;
      c.getContext("2d").drawImage(v, 0, 0, 640, 480);
      c.toBlob((b) => b && ws.readyState === 1 && ws.send(b), "image/jpeg", 0.6);
    }, 125);
    return () => { clearInterval(previewTimer.current); if (ws.readyState === 1) ws.send(JSON.stringify({ type: "preview", on: false })); };
  }, [camOk, wsOk, status]);

  const sendFrame = () => {
    const v = videoRef.current, c = grabRef.current, ws = wsRef.current;
    if (!v || !c || ws?.readyState !== 1) return;
    c.width = 640; c.height = 480;
    c.getContext("2d").drawImage(v, 0, 0, 640, 480);
    c.toBlob((b) => b && ws.readyState === 1 && ws.send(b), "image/jpeg", 0.7);
    if (Date.now() - startedAt.current > MAX_SECONDS * 1000) stop();
  };
  const begin = () => {
    wsRef.current.send(JSON.stringify({ type: "start", live: true }));
    startedAt.current = Date.now();
    recRef.current = true;
    setStatus("recording");
    timerRef.current = setInterval(sendFrame, 1000 / FPS);
  };
  const stop = () => {
    if (!timerRef.current) return;
    clearInterval(timerRef.current); timerRef.current = null;
    recRef.current = false;
    setStatus("processing");
    setTimeout(() => wsRef.current?.send(JSON.stringify({ type: "stop", target: wordRef.current?.id })), 200);
  };
  const countdown = () => {
    setError(""); setResult(null); resultRef.current = null; drawSkeleton(overlayRef.current, null);
    setStatus("countdown");
    let n = 3; setCount(n);
    const t = setInterval(() => { n -= 1; if (n === 0) { clearInterval(t); begin(); } else setCount(n); }, 1000);
  };

  const pick = (w) => { setWord(w); setResult(null); resultRef.current = null; setQuery(""); drawSkeleton(overlayRef.current, null); };
  const idx = words.findIndex((w) => w.key === word?.key);
  const step = (d) => words.length && pick(words[(idx + d + words.length) % words.length]);

  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return q ? words.filter((w) => w.tr.toLocaleLowerCase("tr").includes(q) || w.en.toLowerCase().includes(q)).slice(0, 8) : [];
  }, [words, query]);

  // sonuc yorumu
  let verdict = null, targetProb = null, top1 = null;
  if (result && word) {
    const rank = result.predictions.findIndex((p) => p.class_id === word.id);
    targetProb = rank >= 0 ? result.predictions[rank].confidence : null;
    top1 = result.predictions[0];
    if (rank === 0) verdict = { cls: "ok", title: "Doğru! 🎉", sub: "Sistem işaretini tanıdı." };
    else if (rank > 0 && rank < 5) verdict = { cls: "mid", title: "Çok yakın", sub: `Doğru kelime ilk 5 tahmin arasında (${rank + 1}. sırada).` };
    else verdict = { cls: "bad", title: "Tekrar dene", sub: "Sistem bu işareti başka bir kelimeye benzetti." };
  }
  const issues = result?.feedback?.issues ?? [];

  // sonucu sesli soyle: karar + en onemli geri bildirim
  useEffect(() => {
    if (!result || !verdict) return;
    const first = issues[0]?.text;
    const title = verdict.title.replace(/[^\p{L}\s!,.]/gu, "").trim();
    speak(verdict.cls === "ok" ? (first ? `${title} ${first}` : `${title} Harika.`) : (first ? `${title}. ${first}` : `${title}.`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  useEffect(() => stop, []);
  const learned = Object.values(progress).filter((p) => p.ok > 0).length;
  const mine = word ? progress[word.key] : null;
  const busy = status !== "idle";

  return (
    <section className="practice-page">
      <div className="pr-head">
        <div className="pr-word">
          <button className="chip" onClick={() => step(-1)} disabled={busy}>←</button>
          <div>
            <div className="pr-label">Şimdi yap</div>
            <div className="pr-title">{word?.tr ?? "…"} <span>{word?.en}</span></div>
            {hand && <div className={"hand-badge " + (hand === "iki" ? "two" : "")}>✋ {HAND_TEXT[hand].short}</div>}
          </div>
          <button className="chip" onClick={() => step(1)} disabled={busy}>→</button>
        </div>
        <div className="pr-search">
          <input className="search" placeholder="🔍  Başka bir kelime seç" value={query}
                 onChange={(e) => setQuery(e.target.value)} disabled={busy} />
          {matches.length > 0 && (
            <div className="pr-matches">
              {matches.map((w) => <button key={w.key} onClick={() => pick(w)}>{w.tr} <span>{w.en}</span></button>)}
            </div>
          )}
        </div>
        <div className="pr-stats">
          <div><b>{learned}</b> / {words.length}<span>öğrenilen kelime</span></div>
          {mine && <div><b>{mine.ok}</b> / {mine.n}<span>bu kelimede doğru</span></div>}
        </div>
      </div>

      <div className="pr-grid">
        <div className="pr-col">
          <AvatarView word={word?.key} speed={slow ? 0.5 : 1} />
          <div className="dict-tools">
            <button className={"chip" + (slow ? " on" : "")} onClick={() => setSlow(!slow)}>🐢 Yavaş izle</button>
            <span className="pr-hint">{hand ? HAND_TEXT[hand].long + " " : ""}Önce avatarı izle, sonra kameraya dönüp aynısını yap.</span>
          </div>
        </div>

        <div className="pr-col">
          <div className={"cam" + (ready || busy || result ? " live" : "")}>
            <video ref={videoRef} autoPlay playsInline muted />
            <canvas ref={overlayRef} width={640} height={480} className="cam-overlay" />
            {status === "idle" && !result && (
              <div className={"cam-guide" + (guide.ok ? " ok" : "")}>{guide.ok ? "✓ " : ""}{guide.msg}</div>
            )}
            {status === "countdown" && <div className="cam-count">{count}</div>}
            {status === "recording" && <div className="cam-rec">● KAYIT</div>}
            {status === "processing" && <div className="cam-rec proc">Değerlendiriliyor…</div>}
            <div className="cam-pills">
              <span className={"pill " + (camOk ? "ok" : "bad")}>Kamera</span>
              <span className={"pill " + (wsOk ? "ok" : "bad")}>{wsOk ? "Sunucu bağlı" : "Sunucu yok"}</span>
            </div>
          </div>
          {status === "recording" ? (
            <button className="practice stop" onClick={stop}>Bitirdim</button>
          ) : (
            <button className="practice" disabled={busy || !camOk || !wsOk || !word || (!ready && !result)} onClick={countdown}>
              {result ? "Tekrar dene" : ready ? "Başla (3-2-1)" : "Önce yüzünü ve omuzlarını çerçeveye yerleştir"}
            </button>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </div>

      {verdict && (
        <div className={"pr-result " + verdict.cls}>
          <div className="pr-verdict">
            <div className="pr-vt">{verdict.title}</div>
            <div className="pr-vs">{verdict.sub}</div>
            <div className="pr-prob">
              <span>“{word.tr}” olasılığı</span>
              <span className="bar"><span style={{ width: `${Math.round((targetProb ?? 0) * 100)}%` }} /></span>
              <b>{targetProb != null ? `%${(targetProb * 100).toFixed(0)}` : "<%1"}</b>
            </div>
            {verdict.cls !== "ok" && top1 && <div className="pr-vs">Sistemin tahmini: <b>{top1.name}</b></div>}
          </div>
          <div className="pr-feedback">
            <div className="pr-label">{verdict.cls === "ok" ? "Daha da iyi olması için" : "Geri bildirim"}</div>
            {issues.length ? (
              <ul>{issues.map((i, k) => <li key={k} className={i.kind + (verdict.cls === "ok" ? " soft" : "")}>{i.text}</li>)}</ul>
            ) : (
              <p>{verdict.cls === "ok" ? "Harika, hareketin referansa çok benziyor." :
                  "Belirgin bir konum hatası yok; hareketi avatarla yavaş modda karşılaştırıp tekrar dene."}</p>
            )}
            {issues.some((i) => !["framing", "missing"].includes(i.kind)) &&
              <p className="pr-note">Kırmızı noktalar kameradaki iskelette düzeltmen gereken yeri gösteriyor.</p>}
            <div className="pr-actions">
              <button className="chip" onClick={countdown} disabled={busy || !wsOk}>↻ Tekrar dene</button>
              <button className="chip on" onClick={() => step(1)} disabled={busy}>Sonraki kelime →</button>
            </div>
          </div>
        </div>
      )}
      <canvas ref={grabRef} hidden />
    </section>
  );
}
