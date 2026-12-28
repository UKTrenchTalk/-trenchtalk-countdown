// TC-121: Yap chat. Bird/pigeon launcher buttons + the Yap chat panel (talks to /api/yap).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import YapIcon from "./YapIcon.jsx";

// Real full-colour Yap pigeon portrait, shown only inside the Yap chat and Auto-Mod cards.
export function YapAvatar() {
  return <img className="yap-photo" src="/yap-avatar.webp" alt="" width="256" height="256" decoding="async" draggable="false" />;
}
import "./yap.css";

const STORE_KEY = "tt-yap-chat-v1";
const MAX_LEN = 800;
const STARTERS = [
  "How does TrenchTalk work?",
  "What does Insider Networks mean?",
  "Explain market cap vs liquidity",
  "Check a Solana coin",
];

function loadHistory() {
  try {
    const rows = JSON.parse(sessionStorage.getItem(STORE_KEY) || "[]");
    return Array.isArray(rows) ? rows.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-30) : [];
  } catch { return []; }
}
function saveHistory(rows) {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(rows.slice(-30))); } catch { /* ignore */ }
}

export function YapLauncher({ variant = "sidebar", onClick }) {
  if (variant === "mobile") {
    return (
      <button type="button" className="yap-launch yap-launch-mobile" onClick={onClick} aria-label="Ask Yap, TrenchTalk AI" title="Ask Yap">
        <YapIcon size={22} stroke={1.8} />
      </button>
    );
  }
  return (
    <button type="button" className="yap-launch yap-launch-sidebar tt-nav-item" onClick={onClick} aria-label="Ask Yap, TrenchTalk AI" title="Ask Yap">
      <span className="tt-nav-icon"><YapIcon size={24} stroke={1.8} /></span>
      <span className="tt-nav-label">Ask Yap</span>
    </button>
  );
}

/** Minimal, safe rendering: plain text with line breaks, and bare URLs/addresses left as text. */
function Bubble({ role, content }) {
  return (
    <div className={`yap-msg is-${role}`}>
      {role === "assistant" && <span className="yap-msg-avatar" aria-hidden="true"><YapAvatar /></span>}
      <div className="yap-bubble">{content}</div>
    </div>
  );
}

export default function YapChat({ open, onClose }) {
  const [messages, setMessages] = useState(loadHistory);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const abortRef = useRef(null);

  useEffect(() => { saveHistory(messages); }, [messages]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    const t = setTimeout(() => { if (!window.matchMedia("(max-width: 750px)").matches) inputRef.current?.focus(); }, 120);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(t); };
  }, [open, onClose]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy, open]);
  useEffect(() => () => abortRef.current?.abort(), []);

  async function ask(text) {
    const message = String(text || "").trim().slice(0, MAX_LEN);
    if (!message || busy) return;
    const history = messages.slice(-8).map(({ role, content }) => ({ role, content }));
    setMessages((rows) => [...rows, { role: "user", content: message }]);
    setDraft("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 45000);
    try {
      const res = await fetch("/api/yap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      const reply = typeof data.reply === "string" && data.reply.trim()
        ? data.reply.trim()
        : (res.status === 429 ? "Chirp… slow down a little, I'm out of breath. Try again in a minute." : "Chirp… I couldn't get an answer just now. Try again in a moment.");
      setMessages((rows) => [...rows, { role: "assistant", content: reply }]);
    } catch {
      setMessages((rows) => [...rows, { role: "assistant", content: "Chirp… I lost the signal. Check your connection and try again." }]);
    } finally {
      clearTimeout(timer);
      setBusy(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  function onStarter(chip) {
    if (chip === "Check a Solana coin") {
      setDraft("Check this Solana coin: ");
      inputRef.current?.focus();
      return;
    }
    ask(chip);
  }

  if (!open) return null;
  return createPortal(
    <div className="yap-layer" role="presentation">
      <button type="button" className="yap-backdrop" aria-label="Close Yap" onClick={onClose} />
      <section className="yap-panel" role="dialog" aria-modal="true" aria-labelledby="yap-title">
        <header className="yap-head">
          <span className="yap-head-avatar" aria-hidden="true"><YapAvatar /></span>
          <div className="yap-head-text">
            <strong id="yap-title">Yap <span>· TrenchTalk AI</span></strong>
            <small>Crypto &amp; site help · not financial advice</small>
          </div>
          {messages.length > 0 && (
            <button type="button" className="yap-head-btn" onClick={() => { setMessages([]); }} aria-label="Clear Yap chat" title="Clear chat">Clear</button>
          )}
          <button type="button" className="yap-head-btn yap-close" onClick={onClose} aria-label="Close Yap">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>

        <div className="yap-list" ref={listRef} aria-live="polite">
          {messages.length === 0 && (
            <div className="yap-intro">
              <span className="yap-intro-avatar" aria-hidden="true"><YapAvatar /></span>
              <h2>Chirp! I'm Yap.</h2>
              <p>TrenchTalk's carrier pigeon. Ask me about crypto, Solana, memecoins, rug-check stats, or how anything on TrenchTalk works. Paste a contract address and I'll fetch live numbers.</p>
            </div>
          )}
          {messages.map((m, i) => <Bubble key={i} role={m.role} content={m.content} />)}
          {busy && (
            <div className="yap-msg is-assistant" aria-label="Yap is typing">
              <span className="yap-msg-avatar" aria-hidden="true"><YapAvatar /></span>
              <div className="yap-bubble yap-typing"><i /><i /><i /><span>chirping…</span></div>
            </div>
          )}
        </div>

        <div className="yap-starters" aria-label="Suggested questions">
          {STARTERS.map((chip) => (
            <button key={chip} type="button" className="yap-chip" disabled={busy} onClick={() => onStarter(chip)}>{chip}</button>
          ))}
        </div>

        <form className="yap-compose" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={MAX_LEN}
            placeholder="Ask Yap anything…"
            aria-label="Message Yap"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !window.matchMedia("(pointer: coarse)").matches) { e.preventDefault(); ask(draft); }
            }}
          />
          <button type="submit" className="yap-send" disabled={busy || !draft.trim()} aria-label="Send to Yap">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </form>
      </section>
    </div>,
    document.body,
  );
}

/** Yap Auto-Mod popup: listens for tt-yap-mod events fired by yapMod.js. */
export function YapModNotice() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    let timer = 0;
    const onMod = (e) => {
      setNotice({ ...(e.detail || {}), key: Date.now() });
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 9000);
    };
    window.addEventListener("tt-yap-mod", onMod);
    return () => { window.removeEventListener("tt-yap-mod", onMod); clearTimeout(timer); };
  }, []);
  if (!notice) return null;
  const squawk = notice.level === "squawk";
  return createPortal(
    <div className={`yap-mod ${squawk ? "is-squawk" : "is-warning"}`} role="alertdialog" aria-live="assertive" aria-label="Yap Auto-Mod" key={notice.key}>
      <span className="yap-mod-avatar" aria-hidden="true"><YapAvatar /></span>
      <div className="yap-mod-text">
        <strong>Yap Auto-Mod</strong>
        <p>{notice.message}</p>
        <small>Your message wasn't sent.</small>
      </div>
      <button type="button" className="yap-mod-close" onClick={() => setNotice(null)} aria-label="Dismiss">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>,
    document.body,
  );
}
