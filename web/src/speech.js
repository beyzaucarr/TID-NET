// Sesli geri bildirim.
// 1) Sunucudaki dogal Turkce ses (/tts, Microsoft neural sesleri) — en dogal sonuc, internet gerekir.
// 2) Olmazsa tarayicinin kendi Turkce sesi (Web Speech API).
const API = "";   // ayni adres (vite.config.js sunucuya yonlendirir)
const KEY = "tidnet_sound";
const VOICE = "tr-TR-EmelNeural";   // kadin ses; erkek icin "tr-TR-AhmetNeural"
let voice = null, audio = null, serverOk = import.meta.env.DEV;   // yayindaki sitede sunucu yok: tarayici sesi

function pickVoice() {
  const all = window.speechSynthesis?.getVoices() ?? [];
  const tr = all.filter((v) => v.lang?.toLowerCase().startsWith("tr"));
  voice = tr.find((v) => /natural|online/i.test(v.name)) ?? tr[0] ?? null;
}
if (typeof window !== "undefined" && window.speechSynthesis) {
  pickVoice();
  window.speechSynthesis.addEventListener?.("voiceschanged", pickVoice);
}

export const canSpeak = () => typeof window !== "undefined";
export const isMuted = () => { try { return localStorage.getItem(KEY) === "off"; } catch { return false; } };
export const setMuted = (m) => { try { localStorage.setItem(KEY, m ? "off" : "on"); } catch {} if (m) stop(); };
export function stop() {
  if (audio) { audio.pause(); audio = null; }
  window.speechSynthesis?.cancel();
}

function browserSpeak(text) {
  const s = window.speechSynthesis;
  if (!s) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "tr-TR";
  if (voice) u.voice = voice;
  s.speak(u);
}

export function speak(text, { force = false } = {}) {
  if (!text || (!force && isMuted())) return;
  stop();
  const clean = text.replace(/[^\p{L}\p{N}\s.,!?;:'%()-]/gu, "").replace(/\s+/g, " ").trim();
  if (!clean) return;
  if (!serverOk) return browserSpeak(clean);
  const a = new Audio(`${API}/tts?voice=${VOICE}&text=${encodeURIComponent(clean)}`);
  audio = a;
  a.onerror = () => {               // sunucu sesi yoksa (internet / paket) tarayici sesine gec
    serverOk = false;
    setTimeout(() => { serverOk = import.meta.env.DEV; }, 60000);   // bir dakika sonra yeniden dene
    if (audio === a) { audio = null; browserSpeak(clean); }
  };
  a.play().catch(() => {});
}
