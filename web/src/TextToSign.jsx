import { useEffect, useMemo, useRef, useState } from "react";
import AvatarView from "./AvatarView.jsx";
import { buildIndex, textToSigns } from "./textToSign.js";

const EXAMPLES = ["Merhaba, nasılsın?", "Teşekkür ederim", "Annem hasta, doktor lazım", "Yarın okul yok", "Geçmiş olsun"];

const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export default function TextToSign() {
  const [index, setIndex] = useState(null);
  const [text, setText] = useState("");
  const [tokens, setTokens] = useState([]);
  const [seq, setSeq] = useState(null);        // { keys, tokenPos, id }
  const [cur, setCur] = useState(-1);          // oynatilan kelimenin seq icindeki sirasi
  const [slow, setSlow] = useState(false);
  const [listening, setListening] = useState(false);
  const [micMsg, setMicMsg] = useState("");
  const recRef = useRef(null);

  useEffect(() => {
    Promise.all([
      fetch("/words.json").then((r) => r.json()),
      fetch("/refs3d/index.json").then((r) => r.json()).catch(() => null),
    ]).then(([words, ix]) => {
      const have = ix ? new Set(ix.words) : null;
      setIndex(buildIndex(have ? words.filter((w) => have.has(w.key)) : words));
    });
    return () => recRef.current?.abort();
  }, []);

  const run = (t = text) => {
    if (!index || !t.trim()) return;
    const toks = textToSigns(t, index);
    setTokens(toks);
    const pos = toks.map((tk, i) => (tk.word ? i : -1)).filter((i) => i >= 0);
    if (!pos.length) { setSeq(null); setCur(-1); return; }
    setSeq({ keys: pos.map((i) => toks[i].word.key), tokenPos: pos, id: Date.now() });
  };

  const listen = () => {
    if (!SR) { setMicMsg("Bu tarayıcı konuşma tanımayı desteklemiyor; Chrome ya da Edge kullan."); return; }
    if (listening) { recRef.current?.stop(); return; }
    const r = new SR();
    r.lang = "tr-TR"; r.interimResults = true; r.continuous = false;
    let finalText = "";
    r.onresult = (e) => {
      let s = "";
      for (const res of e.results) s += res[0].transcript;
      setText(s);
      if (e.results[e.results.length - 1].isFinal) finalText = s;
    };
    r.onerror = (e) => setMicMsg(e.error === "not-allowed" ? "Mikrofon izni verilmedi." :
                                 e.error === "network" ? "Konuşma tanıma için internet gerekiyor." :
                                 e.error === "no-speech" ? "Ses duyulmadı, tekrar dene." : "Mikrofon hatası: " + e.error);
    r.onend = () => { setListening(false); if (finalText) run(finalText); };
    recRef.current = r; setMicMsg(""); setListening(true); r.start();
  };

  const playingToken = seq && cur >= 0 ? seq.tokenPos[cur] : -1;
  const missing = tokens.filter((t) => !t.word).length;
  const current = playingToken >= 0 ? tokens[playingToken] : null;

  return (
    <div className="t2s">
      <div className="t2s-left">
        <div className="t2s-card">
          <div className="pr-label">Türkçe cümle</div>
          <div className="t2s-input">
            <textarea value={text} rows={3} placeholder="Bir cümle yaz ya da 🎤 ile söyle…"
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(); } }} />
            <button className={"mic" + (listening ? " on" : "")} onClick={listen}
                    title={listening ? "Dinlemeyi bitir" : "Konuşarak yaz"}>🎤</button>
          </div>
          {listening && <div className="t2s-note live">Dinliyorum… konuşmayı bitirince otomatik çevrilecek.</div>}
          {micMsg && <div className="t2s-note warn">{micMsg}</div>}
          <div className="t2s-actions">
            <button className="primary" onClick={() => run()} disabled={!index || !text.trim()}>İşaret diline çevir →</button>
            <button className={"chip" + (slow ? " on" : "")} onClick={() => setSlow(!slow)}>🐢 Yavaş</button>
            {seq && <button className="chip" onClick={() => setSeq({ ...seq, id: Date.now() })}>↻ Tekrar oynat</button>}
          </div>
          <div className="t2s-examples">
            {EXAMPLES.map((e) => <button key={e} onClick={() => { setText(e); run(e); }}>{e}</button>)}
          </div>
        </div>

        {tokens.length > 0 && (
          <div className="t2s-card">
            <div className="pr-label">İşaret sırası</div>
            <div className="t2s-tokens">
              {tokens.map((t, i) => (
                <span key={i} className={"tok" + (t.word ? "" : " miss") + (i === playingToken ? " on" : "")}
                      title={t.word ? `İşaret: ${t.word.tr}` : "Sözlükte yok, atlanıyor"}>
                  {t.text.replace(/[.,!?;:]+$/, "")}
                  {t.word && t.word.tr.toLocaleLowerCase("tr") !== t.text.replace(/[.,!?;:]+$/, "").toLocaleLowerCase("tr") &&
                    <small>{t.word.tr}</small>}
                </span>
              ))}
            </div>
            {missing > 0 && <div className="t2s-note">Soluk kelimeler sözlükte yok, avatar onları atlıyor.</div>}
          </div>
        )}
      </div>

      <div className="t2s-right">
        <AvatarView sequence={seq?.keys ?? null} seqId={seq?.id ?? 0} speed={slow ? 0.6 : 1}
                    onIndex={setCur} onDone={() => setCur(-1)} />
        <div className="t2s-caption">
          {current ? <><b>{current.word.tr}</b><span>{current.word.en}</span></> :
            seq ? <span>Bitti — ↻ ile tekrar izle</span> : <span>Cümleyi yaz, avatar işaretlesin</span>}
        </div>
      </div>
    </div>
  );
}
