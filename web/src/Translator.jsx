import { useState } from "react";
import TextToSign from "./TextToSign.jsx";
import LiveTest from "./LiveTest.jsx";
import SignToText from "./SignToText.jsx";

const MODES = [
  { id: "sign2text", label: "✋ İşaret → Yazı" },
  { id: "text2sign", label: "⌨️ Yazı → İşaret" },
];

export default function Translator() {
  const [mode, setMode] = useState("sign2text");
  const [measure, setMeasure] = useState(false);

  return (
    <section className="translator-page">
      <div className="tr-head">
        <div className="tr-modes">
          {MODES.map((m) => (
            <button key={m.id} className={"tr-mode" + (mode === m.id && !measure ? " on" : "")}
                    onClick={() => { setMode(m.id); setMeasure(false); }}>{m.label}</button>
          ))}
        </div>
        {import.meta.env.DEV && <button className={"tr-measure" + (measure ? " on" : "")} onClick={() => setMeasure(!measure)}
                title="Doğruluk ölçümü için kullanılan canlı test ekranı">
          📊 Ölçüm modu
        </button>}
      </div>
      {measure ? <LiveTest /> : mode === "text2sign" ? <TextToSign /> : <SignToText />}
    </section>
  );
}
