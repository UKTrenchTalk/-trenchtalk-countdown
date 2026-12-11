// "Create a memecoin": fill in the token details, preview the coin card, then launch on Pump.fun.
// Honest by design: TrenchTalk never mints anything here. The on-chain launch happens on Pump.fun with the user's own wallet.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { openExternal, copyText } from "../native/openExternal.js";
import "./Create.css";

const PUMP_CREATE_URL = "https://pump.fun/create";
const clean = (value) => value.trim();
const tickerOf = (value) => value.replace(/[^a-z0-9]/gi, "").slice(0, 10).toUpperCase();

export default function CreateMemecoinModal({ onClose }) {
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [about, setAbout] = useState("");
  const [x, setX] = useState("");
  const [telegram, setTelegram] = useState("");
  const [website, setWebsite] = useState("");
  const [image, setImage] = useState(null);
  const [imageError, setImageError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => () => { if (image?.url) URL.revokeObjectURL(image.url); }, [image]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);

  const ready = clean(name).length >= 2 && tickerOf(ticker).length >= 2;
  const summary = useMemo(() => [
    `Name: ${clean(name)}`, `Ticker: ${tickerOf(ticker)}`, about.trim() && `Description: ${about.trim()}`,
    clean(x) && `X: ${clean(x)}`, clean(telegram) && `Telegram: ${clean(telegram)}`, clean(website) && `Website: ${clean(website)}`
  ].filter(Boolean).join("\n"), [name, ticker, about, x, telegram, website]);

  function pickImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) { setImageError("Use a PNG, JPG, GIF or WebP image."); return; }
    if (file.size > 5 * 1024 * 1024) { setImageError("Image is over 5 MB. Pick a smaller one."); return; }
    setImageError("");
    setImage({ url: URL.createObjectURL(file), name: file.name });
  }

  async function launch() {
    if (!ready || busy) return;
    setBusy(true);
    const copied = await copyText(summary);
    const result = await openExternal(PUMP_CREATE_URL);
    setBusy(false);
    if (result === "opened") setNote(copied ? "Pump.fun opened. Your details are copied, so paste them in. Re-add your image there." : "Pump.fun opened. Re-enter your details and image there.");
    else if (result === "copied") setNote("Couldn't open your browser here. The Pump.fun link is copied, so paste it in your browser. Your details are in the preview.");
    else setNote("Couldn't open Pump.fun. Go to pump.fun/create in your browser.");
  }

  const symbol = tickerOf(ticker) || "TICKER";
  return createPortal(
    <div className="tt-mc-layer" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="tt-mc" role="dialog" aria-modal="true" aria-labelledby="tt-mc-title">
        <header className="tt-mc-head">
          <div><h2 id="tt-mc-title">Create a memecoin</h2><p>Draft your token, then launch it on Pump.fun.</p></div>
          <button type="button" className="tt-mc-x" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="tt-mc-body">
          <form className="tt-mc-form" onSubmit={(event) => { event.preventDefault(); launch(); }}>
            <div className="tt-mc-row2">
              <label><span>Token name</span><input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="Trench Cat" autoComplete="off" /></label>
              <label><span>Ticker</span><div className="tt-mc-ticker"><i>$</i><input value={ticker} maxLength={10} onChange={(e) => setTicker(tickerOf(e.target.value))} placeholder="TCAT" autoComplete="off" autoCapitalize="characters" spellCheck="false" /></div></label>
            </div>
            <label><span>Description</span><textarea value={about} maxLength={280} rows={3} onChange={(e) => setAbout(e.target.value)} placeholder="What's the coin about?" /><em>{about.length}/280</em></label>
            <div className="tt-mc-img">
              <span>Image</span>
              <button type="button" className="tt-mc-drop" onClick={() => fileRef.current?.click()}>
                {image ? <img src={image.url} alt="" /> : <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v14H4V5Zm0 11 4.5-4.5 3.5 3.5 2.5-2.5L20 16.5M15.5 9.5h.01" /></svg>}
                <b>{image ? "Change image" : "Upload image"}</b><small>{image ? image.name : "PNG, JPG, GIF or WebP, up to 5 MB"}</small>
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={pickImage} />
              {imageError && <p className="tt-mc-err" role="alert">{imageError}</p>}
            </div>
            <div className="tt-mc-links">
              <label><span>X <small>optional</small></span><input value={x} onChange={(e) => setX(e.target.value)} placeholder="https://x.com/…" inputMode="url" autoComplete="off" /></label>
              <label><span>Telegram <small>optional</small></span><input value={telegram} onChange={(e) => setTelegram(e.target.value)} placeholder="https://t.me/…" inputMode="url" autoComplete="off" /></label>
              <label><span>Website <small>optional</small></span><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" inputMode="url" autoComplete="off" /></label>
            </div>
          </form>
          <aside className="tt-mc-side">
            <span className="tt-mc-kicker">Live preview</span>
            <div className="tt-mc-card">
              <div className="tt-mc-card-img">{image ? <img src={image.url} alt="" /> : <span>{(symbol[0] || "?")}</span>}</div>
              <div className="tt-mc-card-text"><strong>{clean(name) || "Token name"}</strong><em>${symbol}</em><p>{about.trim() || "Your description shows here."}</p></div>
            </div>
            <p className="tt-mc-honest"><b>Heads up:</b> TrenchTalk doesn't mint tokens. The launch happens on Pump.fun with your own wallet, and launching a coin is risky. Your details are copied for you; images need re-adding there. A native TrenchTalk launchpad is coming later.</p>
            <button type="button" className="tt-mc-launch" disabled={!ready || busy} onClick={launch}>Launch on Pump.fun ↗</button>
            {!ready && <small className="tt-mc-hint">Add a name and a ticker to continue.</small>}
            {note && <p className="tt-mc-note" role="status">{note}</p>}
          </aside>
        </div>
      </div>
    </div>,
    document.body
  );
}
