import { useEffect, useRef, useState } from "react";
import { AvatarPlayer } from "./avatar/AvatarPlayer.js";

// 3D avatar: secilen kelimenin referans hareketini tekrar tekrar oynatir.
export default function AvatarView({ word, speed = 1, mirror = false, showVideo = false }) {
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
    if (!word || state !== "ready") return;
    let cancelled = false;
    fetch(`/refs3d/${word}.json`)
      .then((r) => { if (!r.ok) throw new Error("Bu kelimenin hareket verisi yok"); return r.json(); })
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
