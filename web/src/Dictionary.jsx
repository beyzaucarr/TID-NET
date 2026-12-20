import { useEffect, useMemo, useRef, useState } from "react";
import AvatarView from "./AvatarView.jsx";
import { signHand, HAND_TEXT } from "./handInfo.js";

const ITEM_H = 64;   // tekerlekteki satir yuksekligi
const VISIBLE = 5;   // seciliden yukari/asagi gosterilen satir sayisi

export default function Dictionary({ onPractice }) {
  const [words, setWords] = useState([]);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [mirror, setMirror] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const wheelLock = useRef(0);
  const [hand, setHand] = useState(null);

  // kelime listesi + hangi kelimelerin hareket verisi var
  useEffect(() => {
    Promise.all([
      fetch("/words.json").then((r) => r.json()),
      fetch("/refs3d/index.json").then((r) => r.json()).catch(() => ({ words: [] })),
    ]).then(([all, idx]) => {
      const have = new Set(idx.words);
      const list = all.filter((w) => have.has(w.key))
        .sort((a, b) => a.tr.localeCompare(b.tr, "tr"));
      setWords(list);
      const start = list.findIndex((w) => w.key === "merhaba" || w.key === "selam");
      setSel(start > 0 ? start : 0);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    if (!q) return words;
    return words.filter((w) => w.tr.toLocaleLowerCase("tr").startsWith(q)
      || w.tr.toLocaleLowerCase("tr").includes(q) || w.en.toLowerCase().includes(q));
  }, [words, query]);

  const safeSel = Math.min(sel, Math.max(filtered.length - 1, 0));
  const current = filtered[safeSel];
  useEffect(() => {
    let off = false; setHand(null);
    signHand(current?.key).then((h) => !off && setHand(h)).catch(() => {});
    return () => { off = true; };
  }, [current?.key]);

  const move = (d) => setSel((s) => Math.max(0, Math.min(filtered.length - 1, Math.min(s, filtered.length - 1) + d)));

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" && !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      if (e.key === "ArrowDown") { move(1); e.preventDefault(); }
      if (e.key === "ArrowUp") { move(-1); e.preventDefault(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onWheel = (e) => {
    const now = Date.now();
    if (now - wheelLock.current < 90) return;
    wheelLock.current = now;
    move(e.deltaY > 0 ? 1 : -1);
  };

  return (
    <section className="dict">
      <div className="dict-left">
        <AvatarView word={current?.key} speed={speed} mirror={mirror} showVideo={showVideo} />
        <div className="dict-tools">
          <button className={"chip" + (speed < 1 ? " on" : "")} onClick={() => setSpeed(speed < 1 ? 1 : 0.5)}>
            🐢 Yavaş
          </button>
          <button className={"chip" + (mirror ? " on" : "")} onClick={() => setMirror(!mirror)}
                  title="Solak kullanıcılar için elleri değiştirir">
            ⇄ Elleri değiştir
          </button>
          {import.meta.env.DEV && (   // AUTSL videolari yalnizca yerel surumde (yayinda yok)
            <button className={"chip" + (showVideo ? " on" : "")} onClick={() => setShowVideo(!showVideo)}>
              🎬 Orijinal video
            </button>
          )}
        </div>
      </div>

      <div className="dict-right">
        <div className="wheel" onWheel={onWheel}>
          <div className="wheel-track" style={{ transform: `translateY(${-safeSel * ITEM_H}px)` }}>
            {filtered.map((w, i) => {
              const d = Math.abs(i - safeSel);
              if (d > VISIBLE) return <div key={w.key} className="wheel-item hidden" />;
              return (
                <button key={w.key} className={"wheel-item d" + Math.min(d, 4)} onClick={() => setSel(i)}>
                  <span className="tr">{w.tr}</span>
                  {d === 0 && <span className="en">{w.en}</span>}
                  {d === 0 && hand && <span className={"hand-badge inline" + (hand === "iki" ? " two" : "")}>✋ {HAND_TEXT[hand].short}</span>}
                </button>
              );
            })}
          </div>
          {!filtered.length && <p className="empty">“{query}” bulunamadı</p>}
        </div>

        <div className="dict-bottom">
          <input className="search" placeholder="🔍  Kelime ara (Türkçe ya da İngilizce)"
                 value={query} onChange={(e) => { setQuery(e.target.value); setSel(0); }} />
          <button className="practice" disabled={!current} onClick={() => onPractice?.(current)}>
            Şimdi sen dene →
          </button>
          <p className="count">{filtered.length} / {words.length} kelime · ↑ ↓ ya da fare tekerleği ile gez</p>
        </div>
      </div>
    </section>
  );
}
