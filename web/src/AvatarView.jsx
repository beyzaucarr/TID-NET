import { useEffect, useRef, useState } from "react";
import { AvatarPlayer } from "./avatar/AvatarPlayer.js";

const cache = new Map();
const loadSign = (key) => {
  if (!cache.has(key)) cache.set(key, fetch(`/refs3d/${key}.json`).then((r) => {
    if (!r.ok) throw new Error("Bu kelimenin hareket verisi yok"); return r.json();
  }));
  return cache.get(key);
};

// 3D avatar: secilen kelimenin referans hareketini tekrar tekrar oynatir.
// sequence verilirse kelimeleri sirayla bir kez oynatir (ceviri modu).
export default function AvatarView({ word, speed = 1, mirror = false, showVideo = false,
                                     sequence = null, seqId = 0, onIndex, onDone }) {
  const boxRef = useRef(null);
  const videoRef = useRef(null);
  const playerRef = useRef(null);
  const dataRef = useRef(null);
  const [state, setState] = useState("loading"); // loading | ready | error
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const p = new AvatarPlayer(boxRef.current);
    playerRef.current = p;
    p.onLoop = () => { if (videoRef.current) videoRef.current.currentTime = 0; };
    p.load().then(() => setState("ready")).catch((e) => { setState("error"); setMsg(e.message); });
    return () => p.dispose();
  }, []);

  useEffect(() => {
    if (sequence || !word || state !== "ready") return;
    let cancelled = false;
    const p = playerRef.current;
    p.gap = 0.7; p.playing = true;
    p.onLoop = () => { if (videoRef.current) videoRef.current.currentTime = 0; };
    loadSign(word)
      .then((d) => {
        if (cancelled) return;
        dataRef.current = d;
        playerRef.current.setData(d, { mirror });
        if (videoRef.current) { videoRef.current.currentTime = 0; videoRef.current.play().catch(() => {}); }
        setMsg("");
      })
      .catch((e) => !cancelled && setMsg(e.message));
    return () => { cancelled = true; };
  }, [word, state]); // eslint-disable-line react-hooks/exhaustive-deps

  // cumle modu: kelimeleri sirayla oynat
  useEffect(() => {
    if (!sequence || !sequence.length || state !== "ready") return;
    let cancelled = false;
    const p = playerRef.current;
    Promise.all(sequence.map(loadSign)).then((datas) => {
      if (cancelled) return;
      let i = 0;
      p.gap = 0.25; p.playing = true;
      p.setData(datas[0], { mirror }); onIndex?.(0);
      p.onLoop = () => {
        i += 1;
        if (i < datas.length) { p.setData(datas[i], { mirror }); onIndex?.(i); }
        else { p.playing = false; p.t = 0; onIndex?.(-1); onDone?.(); }
      };
    }).catch((e) => !cancelled && setMsg(e.message));
    return () => { cancelled = true; };
  }, [seqId, state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (playerRef.current) playerRef.current.speed = speed;
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    if (dataRef.current && playerRef.current) playerRef.current.setData(dataRef.current, { mirror });
    if (videoRef.current) videoRef.current.currentTime = 0;
  }, [mirror]);

  return (
    <div className="avatar-view">
      <div ref={boxRef} className="avatar-canvas" />
      {state === "loading" && <div className="avatar-note">Avatar yükleniyor…</div>}
      {msg && <div className="avatar-note">{msg}</div>}
      {showVideo && word && (
        <video ref={videoRef} className={"ref-video" + (mirror ? " mirrored" : "")}
               src={`/refs3d/${word}.mp4`} muted loop playsInline autoPlay />
      )}
    </div>
  );
}
