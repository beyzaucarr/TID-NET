import { useEffect, useRef, useState } from "react";
import "./App.css";

const API = "http://127.0.0.1:8000";
const WS_URL = "ws://127.0.0.1:8000/ws";
const FPS = 15;
const MAX_SECONDS = 4;
const REPS = 8; // her isaretten kac deneme
const SEED = 2026; // karisik siranin tohumu

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSchedule(signs) {
  const list = signs.flatMap((s) => Array(REPS).fill(s));
  const rnd = mulberry32(SEED);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function loadIdx() {
  try {
    return parseInt(localStorage.getItem("tidnet_idx") || "0", 10) || 0;
  } catch {
    return 0;
  }
}
function saveIdx(i) {
  try {
    localStorage.setItem("tidnet_idx", String(i));
  } catch {
    /* depolama yoksa sorun degil */
  }
}

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const wsRef = useRef(null);
  const frameTimer = useRef(null);
  const startedAt = useRef(0);
  const currentRef = useRef(null);
  const idxRef = useRef(0);
  const [camOk, setCamOk] = useState(false);
  const [wsOk, setWsOk] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | countdown | recording | processing
  const [count, setCount] = useState(3);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [schedule, setSchedule] = useState([]);
  const [idx, setIdx] = useState(loadIdx);

  const current = schedule[idx] ?? null;
  currentRef.current = current;
  idxRef.current = idx;

  // Webcam
  useEffect(() => {
    let stream;
    navigator.mediaDevices
      .getUserMedia({ video: { width: 640, height: 480 }, audio: false })
      .then((s) => {
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
        setCamOk(true);
      })
      .catch(() => setError("Kameraya erişilemedi. Tarayıcıda kamera iznini kontrol et."));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  // WebSocket (kopunca 2 sn'de bir yeniden dener)
  useEffect(() => {
    let closed = false;
    let retry;
    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.onopen = () => setWsOk(true);
      ws.onclose = () => {
        setWsOk(false);
        if (!closed) retry = setTimeout(connect, 2000);
      };
      ws.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.type === "result") {
          setResult(data);
          setStatus("idle");
        } else if (data.type === "error") {
          setError(data.message);
          setStatus("idle");
        }
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      wsRef.current?.close();
    };
  }, []);

  // Canli test isaret listesi (sunucu baglaninca bir kez alinir)
  useEffect(() => {
    if (!wsOk || schedule.length) return;
    fetch(`${API}/live-signs`)
      .then((r) => r.json())
      .then((s) => s.length && setSchedule(buildSchedule(s)))
      .catch(() => {});
  }, [wsOk, schedule.length]);

  const sendFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ws = wsRef.current;
    if (!video || !canvas || ws?.readyState !== 1) return;
    canvas.width = 640;
    canvas.height = 480;
    canvas.getContext("2d").drawImage(video, 0, 0, 640, 480);
    canvas.toBlob((blob) => blob && ws.readyState === 1 && ws.send(blob), "image/jpeg", 0.7);
    if (Date.now() - startedAt.current > MAX_SECONDS * 1000) stopRecording();
  };

  const beginRecording = () => {
    wsRef.current.send(JSON.stringify({ type: "start" }));
    startedAt.current = Date.now();
    setStatus("recording");
    frameTimer.current = setInterval(sendFrame, 1000 / FPS);
  };

  const stopRecording = () => {
    if (!frameTimer.current) return;
    clearInterval(frameTimer.current);
    frameTimer.current = null;
    setStatus("processing");
    // son karelerin ulaşması için kısa bekleme
    setTimeout(
      () =>
        wsRef.current?.send(
          JSON.stringify({
            type: "stop",
            truth: currentRef.current?.class_id ?? null,
            trial: idxRef.current,
          })
        ),
      200
    );
  };

  const startCountdown = () => {
    setError("");
    setResult(null);
    setStatus("countdown");
    let n = 3;
    setCount(n);
    const t = setInterval(() => {
      n -= 1;
      if (n === 0) {
        clearInterval(t);
        beginRecording();
      } else setCount(n);
    }, 1000);
  };

  const nextTrial = () => {
    setResult(null);
    setIdx((i) => {
      saveIdx(i + 1);
      return i + 1;
    });
  };

  const testMode = schedule.length > 0;
  const finished = testMode && idx >= schedule.length;
  const busy = status !== "idle";

  let verdict = null;
  if (result && result.truth != null) {
    const ids = result.predictions.map((p) => p.class_id);
    if (ids[0] === result.truth) verdict = { cls: "ok", text: "Doğru (top-1)" };
    else if (ids.includes(result.truth)) verdict = { cls: "mid", text: "İlk 5 içinde" };
    else verdict = { cls: "bad", text: "Yanlış" };
  }

  return (
    <main className="app">
      <header>
        <h1>TID-NET</h1>
        <p>Türk İşaret Dili için gerçek zamanlı işaret tanıma</p>
      </header>

      {testMode && (
        <section className="trial">
          {finished ? (
            <strong>Test tamamlandı. {schedule.length} deneme kaydedildi.</strong>
          ) : (
            <>
              <span className="muted">
                Deneme {idx + 1} / {schedule.length}
              </span>
              <span className="target">Şimdi yap: {current.name}</span>
            </>
          )}
        </section>
      )}

      <section className="stage">
        <div className="video-wrap">
          <video ref={videoRef} autoPlay playsInline muted />
          {status === "countdown" && <div className="overlay big">{count}</div>}
          {status === "recording" && <div className="overlay rec">● KAYIT</div>}
          {status === "processing" && <div className="overlay">İşleniyor…</div>}
        </div>

        <div className="controls">
          <div className="pills">
            <span className={"pill " + (camOk ? "ok" : "bad")}>Kamera</span>
            <span className={"pill " + (wsOk ? "ok" : "bad")}>
              {wsOk ? "Sunucu bağlı" : "Sunucuya bağlı değil"}
            </span>
          </div>
          {status === "recording" ? (
            <button className="btn stop" onClick={stopRecording}>Kaydı bitir</button>
          ) : (
            <button
              className="btn"
              disabled={busy || !camOk || !wsOk || finished}
              onClick={startCountdown}
            >
              {result ? "Tekrar kaydet" : "Kaydı başlat"}
            </button>
          )}
          {testMode && result && !finished && (
            <button className="btn ghost" onClick={nextTrial}>Sonraki işaret →</button>
          )}
          <p className="hint">
            Geri sayım bitince işareti yap, bitince "Kaydı bitir"e bas (en fazla {MAX_SECONDS} sn).
          </p>
          {testMode && (
            <p className="hint">
              Kuralı: yalnızca <em>teknik</em> bir aksaklık olduysa (geç başladın, el kadraj
              dışındaydı) "Tekrar kaydet" kullan. Sonuç yanlış diye tekrarlama.
            </p>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </section>

      {result && (
        <section className="results">
          <h2>
            Tahmin{" "}
            {verdict && <span className={"verdict " + verdict.cls}>{verdict.text}</span>}
          </h2>
          <ol>
            {result.predictions.map((p) => (
              <li key={p.class_id}>
                <span className="name">{p.name}</span>
                <span className="bar">
                  <span style={{ width: `${Math.round(p.confidence * 100)}%` }} />
                </span>
                <span className="pct">{(p.confidence * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ol>
          {result.note && <p className="hint">{result.note}</p>}
        </section>
      )}
      <canvas ref={canvasRef} hidden />
    </main>
  );
}