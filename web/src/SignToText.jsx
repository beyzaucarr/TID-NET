import { useEffect, useRef, useState } from "react";
import { LocalConnection, sendCanvas } from "./engine/local.js";
import { drawSkeleton, drawHands, checkPosition, drawGuide } from "./Practice.jsx";
import { speak } from "./speech.js";
import { glossToTurkish } from "./glossToTurkish.js";

const FPS = 15;
const LOW = 0.3;   // bu guvenin altindaki kelimeler "emin degilim" olarak isaretlenir

// kisa uyari sesleri: isaret algilaninca alcak, kelime alininca yuksek ton
let actx = null;
function beep(freq, ms = 90) {
  try {
    actx = actx ?? new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = freq; o.type = "sine";
    g.gain.setValueAtTime(0.0001, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, actx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + ms / 1000);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + ms / 1000 + 0.02);
  } catch { /* ses calinamazsa sessiz gec */ }
}

const trName = (p, words) => words.get(p.class_id)?.tr ?? p.name.split(" (")[0];

export default function SignToText() {
  const videoRef = useRef(null), overlayRef = useRef(null), grabRef = useRef(null), wsRef = useRef(null);
  const runRef = useRef(false);
  const [words, setWords] = useState(new Map());
  const [camOk, setCamOk] = useState(false);
  const [wsOk, setWsOk] = useState(false);
  const [running, setRunning] = useState(false);
  const [active, setActive] = useState(false);       // su an isaret yapiliyor mu
  const [got, setGot] = useState(null);               // az once alinan kelime (kisa sure gosterilir)
  const gotTimer = useRef(null);
  const [sentence, setSentence] = useState([]);       // [{preds, pick}]
  const [open, setOpen] = useState(-1);               // alternatifleri acik olan kelime
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);          // konum en az 1 sn dogru kaldi
  const [guide, setGuide] = useState({ ok: false, msg: "Kameranın karşısına geç." });
  const okSince = useRef(0);

  useEffect(() => {
    fetch("/words.json").then((r) => r.json()).then((all) => setWords(new Map(all.map((w) => [w.id, w]))));
  }, []);

  useEffect(() => {
    let stream;
    navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false })
      .then((s) => { stream = s; if (videoRef.current) videoRef.current.srcObject = s; setCamOk(true); })
      .catch(() => setError("Kameraya erişilemedi. Kamerayı kullanan başka bir sekme ya da uygulama varsa kapat."));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  const wordsRef = useRef(words); wordsRef.current = words;
  useEffect(() => {
    let closed = false, retry;
    const connect = () => {
      const ws = new LocalConnection();
      wsRef.current = ws;
      ws.onopen = () => { setWsOk(true); if (runRef.current) ws.send(JSON.stringify({ type: "cont", on: true })); };
      ws.onclose = () => { setWsOk(false); if (!closed) retry = setTimeout(connect, 2000); };
      ws.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.type === "lm") {
          const chk = checkPosition(d.p);
          setGuide((g) => (g.ok === chk.ok && g.msg === chk.msg ? g : chk));
          if (runRef.current) {
            drawSkeleton(overlayRef.current, d.p, { bodyOnly: true });
            drawHands(overlayRef.current, d.p);
            return;
          }
          const cv = overlayRef.current;
          cv?.getContext("2d").clearRect(0, 0, cv.width, cv.height);
          drawGuide(cv, chk.ok);
          drawHands(cv, d.p);
          const now = Date.now();
          if (chk.ok) { if (!okSince.current) okSince.current = now; if (now - okSince.current > 1000) setReady(true); }
          else { okSince.current = 0; setReady(false); }
          return;
        }
        if (!runRef.current) return;
        if (d.type === "cstate") {
          const on = d.state === "active";
          setActive(on);
          if (on) { beep(440); setGot(null); }
        }
        else if (d.type === "word") {
          setSentence((s) => [...s, { preds: d.predictions, pick: 0 }]);
          beep(880, 120);
          setGot(trName(d.predictions[0], wordsRef.current));
          clearTimeout(gotTimer.current);
          gotTimer.current = setTimeout(() => setGot(null), 2500);
          speak(trName(d.predictions[0], wordsRef.current));
        }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); wsRef.current?.close(); };
  }, []);

  // baslamadan once: konum rehberi icin yavas kare gonder
  useEffect(() => {
    if (running || !camOk || !wsOk) return;
    const ws = wsRef.current;
    ws.send(JSON.stringify({ type: "preview", on: true }));
    const id = setInterval(() => {
      const v = videoRef.current, c = grabRef.current;
      if (!v || !c || ws.readyState !== 1) return;
      c.width = 640; c.height = 480;
      c.getContext("2d").drawImage(v, 0, 0, 640, 480);
      sendCanvas(ws, c, 0.6);
    }, 125);
    return () => { clearInterval(id); if (ws.readyState === 1) ws.send(JSON.stringify({ type: "preview", on: false })); };
  }, [running, camOk, wsOk]);

  // calisirken kareleri gonder
  useEffect(() => {
    if (!running || !camOk || !wsOk) return;
    const ws = wsRef.current;
    ws.send(JSON.stringify({ type: "cont", on: true }));
    const id = setInterval(() => {
      const v = videoRef.current, c = grabRef.current;
      if (!v || !c || ws.readyState !== 1) return;
      c.width = 640; c.height = 480;
      c.getContext("2d").drawImage(v, 0, 0, 640, 480);
      sendCanvas(ws, c, 0.7);
    }, 1000 / FPS);
    return () => {
      clearInterval(id);
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: "cont", on: false }));
    };
  }, [running, camOk, wsOk]);

  const toggle = () => {
    const r = !running;
    runRef.current = r; setRunning(r); setActive(false);
    if (!r) { const cv = overlayRef.current; cv?.getContext("2d").clearRect(0, 0, cv.width, cv.height); }
  };

  const text = sentence.map((w) => trName(w.preds[w.pick], words));
  const sentenceStr = text.length ? glossToTurkish(text) : "";
  const glossStr = text.join(" · ");
  const choose = (i, k) => { setSentence((s) => s.map((w, j) => (j === i ? { ...w, pick: k } : w))); setOpen(-1); };
  const remove = (i) => { setSentence((s) => s.filter((_, j) => j !== i)); setOpen(-1); };

  return (
    <div className="s2t">
      <div className="s2t-cam">
        <div className={"cam" + (running || ready ? " live" : "") + (running && active ? " rec" : "") + (running && got && !active ? " got" : "")}>
          <video ref={videoRef} autoPlay playsInline muted />
          <canvas ref={overlayRef} width={640} height={480} className="cam-overlay" />
          <canvas ref={grabRef} style={{ display: "none" }} />
          {running ? (
            <div className={"s2t-state" + (active ? " on" : got ? " got" : "") + (!guide.ok && !active && !got ? " warn" : "")}>
              {active ? "● Kaydediyorum… bitince ellerini indir"
                : got ? `✓ "${got}" alındı — sıradaki işarete geç`
                : guide.ok ? "Hazır — ellerini kaldırıp işareti yap" : guide.msg}
            </div>
          ) : (
            <div className={"cam-guide" + (guide.ok ? " ok" : "")}>{guide.ok ? "✓ " : ""}{guide.msg}</div>
          )}
          <div className="cam-pills">
            <span className={"pill " + (camOk ? "ok" : "bad")}>Kamera</span>
            <span className={"pill " + (wsOk ? "ok" : "bad")}>{wsOk ? "Model hazır" : "Model yükleniyor…"}</span>
          </div>
        </div>
        <button className={"practice" + (running ? " stop" : "")} onClick={toggle} disabled={!camOk || !wsOk || (!running && !ready)}>
          {running ? "■ Durdur" : ready ? "▶ Çevirmeye başla" : "Önce yüzünü ve omuzlarını çerçeveye yerleştir"}
        </button>
        {error && <div className="t2s-note warn">{error}</div>}
        <div className="s2t-steps">
          <span><b>1</b> Ellerini kaldır, işareti yap <i>(kalın “bip”: kayıt başladı)</i></span>
          <span><b>2</b> Bitince ellerini beline indir <i>(ince “bip”: kelime alındı)</i></span>
          <span><b>3</b> Yeşil “alındı” yazısını görünce sıradaki işarete geç</span>
        </div>
      </div>

      <div className="s2t-out">
        <div className="t2s-card">
          <div className="pr-label">Çeviri</div>
          <div className="s2t-sentence">{sentenceStr || <span className="ph">İşaret yaptıkça cümle burada oluşacak…</span>}</div>
          {glossStr && <div className="s2t-gloss" title="İşaret dilindeki sıra; yukarıdaki cümle Türkçe dil bilgisine göre düzenlendi">İşaretler: {glossStr}</div>}
          <div className="t2s-actions">
            <button className="primary" disabled={!sentenceStr} onClick={() => speak(sentenceStr, { force: true })}>🔊 Sesli oku</button>
            <button className="chip" disabled={!sentence.length} onClick={() => remove(sentence.length - 1)}>⌫ Son kelimeyi sil</button>
            <button className="chip" disabled={!sentence.length} onClick={() => { setSentence([]); setOpen(-1); }}>Temizle</button>
          </div>
        </div>

        {sentence.length > 0 && (
          <div className="t2s-card">
            <div className="pr-label">Tanınan işaretler</div>
            <div className="t2s-tokens">
              {sentence.map((w, i) => {
                const p = w.preds[w.pick];
                const low = w.pick === 0 && p.confidence < LOW;
                return (
                  <div key={i} className="s2t-wrap">
                    <button className={"tok" + (low ? " low" : "") + (open === i ? " on" : "")} onClick={() => setOpen(open === i ? -1 : i)}
                            title="Yanlışsa tıkla, alternatiflerden seç">
                      {trName(p, words)}{low && " ?"}
                      <small>%{Math.round(p.confidence * 100)}</small>
                    </button>
                    {open === i && (
                      <div className="s2t-alts">
                        {w.preds.map((q, k) => k !== w.pick && (
                          <button key={k} onClick={() => choose(i, k)}>{trName(q, words)} <span>%{Math.round(q.confidence * 100)}</span></button>
                        ))}
                        <button className="del" onClick={() => remove(i)}>Sil</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="t2s-note">Yanlış tanınan kelimeye tıkla, sistemin diğer tahminlerinden doğrusunu seç.</div>
          </div>
        )}
      </div>
    </div>
  );
}
