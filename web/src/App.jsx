import { useState } from "react";
import Dictionary from "./Dictionary.jsx";
import Translator from "./Translator.jsx";
import Practice from "./Practice.jsx";
import { isMuted, setMuted, canSpeak, speak } from "./speech.js";
import "./App.css";

const TABS = [
  { id: "dict", label: "Sözlük" },
  { id: "practice", label: "Pratik" },
  { id: "translate", label: "Çevirmen" },
];

export default function App() {
  const [tab, setTab] = useState("dict");
  const [practiceWord, setPracticeWord] = useState(null);
  const [muted, setMute] = useState(isMuted);
  const toggleSound = () => {
    const m = !muted; setMuted(m); setMute(m);
    if (!m) speak("Ses açık", { force: true });
  };

  return (
    <div className="shell">
      <nav className="topbar">
        <div className="brand">TID<span>·</span>NET <small>Türk İşaret Dili</small></div>
        <div className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={"tab" + (tab === t.id ? " on" : "")} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        {canSpeak() && (
          <button className={"sound-btn" + (muted ? " off" : "")} onClick={toggleSound}
                  title={muted ? "Sesi aç" : "Sesi kapat"}>
            {muted ? "🔇" : "🔊"}
          </button>
        )}
      </nav>

      {tab === "dict" && (
        <Dictionary onPractice={(w) => { setPracticeWord(w); setTab("practice"); }} />
      )}
      {tab === "practice" && <Practice key={practiceWord?.key ?? "none"} initialWord={practiceWord} />}
      {tab === "translate" && <Translator />}
    </div>
  );
}
