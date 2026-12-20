import { useState } from "react";
import Dictionary from "./Dictionary.jsx";
import Translator from "./Translator.jsx";
import "./App.css";

const TABS = [
  { id: "dict", label: "Sözlük" },
  { id: "practice", label: "Pratik" },
  { id: "translate", label: "Çevirmen" },
];

export default function App() {
  const [tab, setTab] = useState("dict");
  const [practiceWord, setPracticeWord] = useState(null);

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
      </nav>

      {tab === "dict" && (
        <Dictionary onPractice={(w) => { setPracticeWord(w); setTab("practice"); }} />
      )}
      {tab === "practice" && (
        <section className="soon">
          <h2>Pratik</h2>
          <p>{practiceWord ? <>Seçilen kelime: <b>{practiceWord.tr}</b>. </> : null}
             Kamera ile işaret yapıp geri bildirim alacağın bölüm hazırlanıyor.</p>
        </section>
      )}
      {tab === "translate" && <Translator />}
    </div>
  );
}
