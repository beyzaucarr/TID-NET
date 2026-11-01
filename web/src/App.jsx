import { useEffect, useRef, useState } from "react";
import "./App.css";

const WS_URL = "ws://127.0.0.1:8000/ws";
const FPS = 15;
const MAX_SECONDS = 4;

export default function App() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const wsRef = useRef(null);
  const frameTimer = useRef(null);
  const startedAt = useRef(0);
  const [camOk, setCamOk] = useState(false);
  const [wsOk, setWsOk] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | countdown | recording | processing
  const [count, setCount] = useState(3);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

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
    clearInterval(frameTimer.current);
    frameTimer.current = null;
    setStatus("processing");
    // son karelerin ulaşması için kısa bekleme
    setTimeout(() => wsRef.current?.send(JSON.stringify({ type: "stop" })), 200);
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

  const busy = status !== "idle";

  return (
    <main className="app">
      <header>
        <h1>TID-NET</h1>
        <p>Türk İşaret Dili için gerçek zamanlı işaret tanıma</p>
      </header>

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
            <button className="btn" disabled={busy || !camOk || !wsOk} onClick={startCountdown}>
              Kaydı başlat
            </button>
          )}
          <p className="hint">
            Geri sayım bitince işareti yap, bitince "Kaydı bitir"e bas (en fazla {MAX_SECONDS} sn).
          </p>
          {error && <p className="error">{error}</p>}
        </div>
      </section>

      {result && (
        <section className="results">
          <h2>Tahmin</h2>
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