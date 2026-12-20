// TC-70: Home "X Tracker" — a customisable J7 Tracker-style live X feed.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ACCOUNT_COLORS, COLUMN_SOURCES, PRESET_PACKS, REFRESH_OPTIONS,
  addAccounts, removeAccount, resetXTrackerPrefs, updateAccount, updateXTrackerPrefs, useXTrackerPrefs,
} from "./xTrackerPrefs.js";
import { mergeTweets, useLiveTweets, useMirrorTweets } from "./xTrackerData.js";
import "./xTracker.css";

/* ---------------- detection ---------------- */
const B58 = "[1-9A-HJ-NP-Za-km-z]";
const TOKEN_RE = new RegExp("(0x[a-fA-F0-9]{40})|(?<![1-9A-HJ-NP-Za-km-z])(" + B58 + "{32,44})(?![1-9A-HJ-NP-Za-km-z])|\\$([A-Za-z][A-Za-z0-9]{1,9})\\b", "g");

function isSolAddress(s) {
  if (s.length < 32 || s.length > 44) return false;
  if (!/[0-9]/.test(s)) return false;
  if (!/[a-z]/.test(s) && !/[A-Z]/.test(s)) return false;
  return true;
}

export function detectTokens(text) {
  const out = [];
  for (const m of String(text || "").matchAll(TOKEN_RE)) {
    if (m[1]) out.push({ type: "evm", value: m[1], start: m.index, end: m.index + m[1].length });
    else if (m[2] && isSolAddress(m[2])) out.push({ type: "sol", value: m[2], start: m.index, end: m.index + m[2].length });
    else if (m[3]) out.push({ type: "ticker", value: m[3].toUpperCase(), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

const short = (s) => (s.length > 14 ? s.slice(0, 5) + "…" + s.slice(-4) : s);

function relTime(t, now) {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return s + "s";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return Math.floor(s / 86400) + "d";
}

const fmt = (n) => (!n ? "0" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n));

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); return true; } catch { return false; }
  }
}

/* ---------------- sound ---------------- */
let audioCtx = null;
export function playPing(kind = "normal") {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t0 = audioCtx.currentTime;
    const notes = kind === "alert" ? [880, 1320, 1760] : [660, 990];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      const start = t0 + i * 0.07;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.18, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      o.connect(g).connect(audioCtx.destination);
      o.start(start); o.stop(start + 0.18);
    });
  } catch { /* audio blocked */ }
}

/* ---------------- filtering ---------------- */
const hasWord = (text, w) => String(text || "").toLowerCase().includes(w.toLowerCase());

function enrich(tweets, prefs) {
  const acc = new Map(prefs.accounts.map((a) => [a.handle, a]));
  return tweets.map((t) => {
    const a = acc.get(t.handle) || { handle: t.handle, enabled: true };
    const tokens = detectTokens(t.text + (t.quote?.text ? " " + t.quote.text : ""));
    const hits = prefs.filters.highlight.filter((w) => hasWord(t.text, w));
    return { ...t, acc: a, tokens, cas: tokens.filter((x) => x.type !== "ticker"), keywordHits: hits };
  });
}

function passes(t, prefs, source = "all") {
  const f = prefs.filters;
  if (!t.acc || t.acc.enabled === false || t.acc.muted) return false;
  if (t.kind === "retweet" && !f.retweets) return false;
  if (t.kind === "reply" && !f.replies) return false;
  if (f.mutedWords.some((w) => hasWord(t.text, w))) return false;
  if (f.mediaOnly && !t.media?.length) return false;
  if (f.caOnly && !t.tokens.length) return false;
  if (source === "vip" && !t.acc.vip) return false;
  if (source === "ca" && !t.tokens.length) return false;
  if (source === "keywords" && !t.keywordHits.length) return false;
  if (source === "pinned" && !t.acc.pinned) return false;
  if (source === "media" && !t.media?.length) return false;
  return true;
}

/* ---------------- small pieces ---------------- */
function Avatar({ t, size = 32 }) {
  const [broken, setBroken] = useState(false);
  const url = t.author?.avatar;
  return (
    <span className="xt-avatar" style={{ width: size, height: size }}>
      {url && !broken ? <img src={url} alt="" loading="lazy" draggable="false" onError={() => setBroken(true)} /> : <span>{(t.author?.name || t.handle || "?")[0]?.toUpperCase()}</span>}
    </span>
  );
}

function RichBody({ text, tokens, highlights }) {
  const parts = [];
  let pos = 0;
  [...tokens].sort((a, b) => a.start - b.start).forEach((m, i) => {
    if (m.start < pos) return;
    if (m.start > pos) parts.push(text.slice(pos, m.start));
    parts.push(<mark key={"t" + i} className={"xt-tok xt-tok-" + m.type}>{text.slice(m.start, m.end)}</mark>);
    pos = m.end;
  });
  if (pos < text.length) parts.push(text.slice(pos));
  if (highlights?.length) {
    const re = new RegExp("(" + highlights.map((w) => w.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&")).join("|") + ")", "ig");
    return <>{parts.map((p, i) => (typeof p === "string" ? p.split(re).map((s, j) => (j % 2 ? <mark key={i + "-" + j} className="xt-kw">{s}</mark> : s)) : p))}</>;
  }
  return <>{parts}</>;
}

function CaBar({ t, say }) {
  const seen = new Set();
  const items = t.tokens.filter((x) => (seen.has(x.value) ? false : seen.add(x.value))).slice(0, 4);
  if (!items.length) return null;
  return (
    <div className="xt-ca-bar">
      {items.map((x) => (
        <span key={x.value} className={"xt-ca xt-ca-" + x.type}>
          <span className="xt-ca-label">{x.type === "ticker" ? "$" + x.value : short(x.value)}</span>
          {x.type !== "ticker" && <button type="button" onClick={async () => say((await copyText(x.value)) ? "Contract address copied" : "Couldn't copy")}>Copy CA</button>}
          <a href={"https://dexscreener.com/search?q=" + encodeURIComponent(x.value)} target="_blank" rel="noopener noreferrer">DexScreener</a>
          {x.type === "sol" && <a href={"https://pump.fun/coin/" + x.value} target="_blank" rel="noopener noreferrer">Pump.fun</a>}
          {x.type === "ticker" && <a href={"https://x.com/search?q=" + encodeURIComponent("$" + x.value)} target="_blank" rel="noopener noreferrer">Search $</a>}
        </span>
      ))}
      {t.url && <a className="xt-ca-x" href={t.url} target="_blank" rel="noopener noreferrer">Open on X</a>}
    </div>
  );
}

function TweetCard({ t, prefs, now, isNew, say }) {
  const L = prefs.layout;
  const a = t.acc || {};
  const stripe = a.color || (a.vip ? "#ffd23f" : "");
  const [menuOpen, setMenuOpen] = useState(false);
  const kindLabel = t.kind === "retweet" ? "↻ " + (t.retweetedBy ? "@" + t.retweetedBy + " reposted" : "Repost")
    : t.kind === "reply" ? "↩ Reply" + (t.replyTo ? " to @" + t.replyTo : "")
    : t.kind === "quote" ? "❝ Quote" : "";
  return (
    <article className={"xt-card" + (isNew ? " is-new" : "") + (a.vip ? " is-vip" : "") + (a.pinned ? " is-pinned" : "") + (t.cas.length ? " has-ca" : "")} style={stripe ? { "--xt-stripe": stripe } : undefined}>
      {L.avatars && L.density !== "compact" && <Avatar t={t} size={L.density === "expanded" ? 42 : 34} />}
      <div className="xt-card-main">
        {kindLabel && <div className="xt-kind">{kindLabel}</div>}
        <header className="xt-head">
          {L.avatars && L.density === "compact" && <Avatar t={t} size={20} />}
          <strong className="xt-name">{t.author?.name || t.handle}</strong>
          <span className="xt-handle">@{t.author?.handle || t.handle}</span>
          {a.vip && <span className="xt-badge-vip">VIP</span>}
          {a.pinned && <span className="xt-badge-pin" title="Pinned account">📌</span>}
          {t.via === "mirror" && <span className="xt-badge-tt" title="Mirrored into TrenchTalk">TT</span>}
          {L.timestamps && <time className="xt-time" title={new Date(t.createdAt).toLocaleString()}>{relTime(t.createdAt, now)}</time>}
          <button type="button" className="xt-more" aria-label="Tweet actions" onClick={() => setMenuOpen((v) => !v)}>⋯</button>
        </header>
        <div className="xt-text"><RichBody text={t.text} tokens={detectTokens(t.text)} highlights={t.keywordHits} /></div>
        {t.quote && (
          <div className="xt-quote">
            <span className="xt-quote-author">{t.quote.author?.name} <small>@{t.quote.author?.handle}</small></span>
            <span>{t.quote.text}</span>
          </div>
        )}
        {L.media && t.media?.length > 0 && L.density !== "compact" && (
          <div className={"xt-media n" + Math.min(4, t.media.length)}>
            {t.media.slice(0, 4).map((m) => <a key={m.url} href={t.url || m.url} target="_blank" rel="noopener noreferrer"><img src={m.url} alt="" loading="lazy" draggable="false" />{m.type !== "photo" && <span className="xt-media-play">▶</span>}</a>)}
          </div>
        )}
        {L.media && t.media?.length > 0 && L.density === "compact" && <div className="xt-media-mini">{t.media.slice(0, 4).map((m) => <img key={m.url} src={m.url} alt="" loading="lazy" />)}</div>}
        {L.caBar && <CaBar t={t} say={say} />}
        {L.stats && (t.stats?.replies || t.stats?.reposts || t.stats?.likes || t.stats?.views) ? (
          <div className="xt-stats"><span>↩ {fmt(t.stats.replies)}</span><span>↻ {fmt(t.stats.reposts)}</span><span>♡ {fmt(t.stats.likes)}</span>{t.stats.views ? <span>◉ {fmt(t.stats.views)}</span> : null}</div>
        ) : null}
        {menuOpen && (
          <div className="xt-actions" onMouseLeave={() => setMenuOpen(false)}>
            <button type="button" onClick={() => { updateAccount(t.handle, { pinned: !a.pinned }); setMenuOpen(false); }}>{a.pinned ? "Unpin" : "Pin"} @{t.handle}</button>
            <button type="button" onClick={() => { updateAccount(t.handle, { vip: !a.vip }); setMenuOpen(false); }}>{a.vip ? "Remove VIP" : "Make VIP"}</button>
            <button type="button" onClick={() => { updateAccount(t.handle, { muted: true }); setMenuOpen(false); }}>Mute @{t.handle}</button>
            <span className="xt-colors">{ACCOUNT_COLORS.map((c) => <button key={c || "none"} type="button" aria-label={c ? "Colour " + c : "No colour"} className={"xt-swatch" + (a.color === c ? " is-on" : "")} style={{ background: c || "transparent" }} onClick={() => updateAccount(t.handle, { color: c })} />)}</span>
            {t.url && <button type="button" onClick={async () => { say((await copyText(t.url)) ? "Link copied" : "Couldn't copy"); setMenuOpen(false); }}>Copy link</button>}
            {t.url && <a href={t.url} target="_blank" rel="noopener noreferrer">Open on X</a>}
          </div>
        )}
      </div>
    </article>
  );
}

/* ---------------- settings drawer ---------------- */
function Toggle({ on, onChange, label }) {
  return <button type="button" role="switch" aria-checked={on} className={"xt-switch" + (on ? " is-on" : "")} onClick={() => onChange(!on)} aria-label={label}><span /></button>;
}
function Row({ label, children, hint }) {
  return <div className="xt-set-row"><div><span>{label}</span>{hint && <small>{hint}</small>}</div><div className="xt-set-ctl">{children}</div></div>;
}
function Seg({ value, options, onChange }) {
  return <div className="xt-seg">{options.map((o) => <button key={String(o.value)} type="button" className={value === o.value ? "is-on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
function WordInput({ words, onChange, placeholder }) {
  const [v, setV] = useState("");
  const add = () => {
    const list = v.split(",").map((s) => s.trim()).filter(Boolean);
    if (list.length) onChange([...new Set([...words, ...list])].slice(0, 40));
    setV("");
  };
  return (
    <div className="xt-words">
      <div className="xt-chips">{words.map((w) => <span key={w} className="xt-chip">{w}<button type="button" aria-label={"Remove " + w} onClick={() => onChange(words.filter((x) => x !== w))}>×</button></span>)}</div>
      <div className="xt-add">
        <input value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }} onBlur={add} />
        <button type="button" onClick={add}>Add</button>
      </div>
    </div>
  );
}

function Settings({ prefs, onClose }) {
  const [tab, setTab] = useState("accounts");
  const [handle, setHandle] = useState("");
  const F = prefs.filters; const L = prefs.layout; const A = prefs.alerts;
  const setF = (p) => updateXTrackerPrefs((s) => ({ filters: { ...s.filters, ...p } }));
  const setL = (p) => updateXTrackerPrefs((s) => ({ layout: { ...s.layout, ...p } }));
  const setA = (p) => updateXTrackerPrefs((s) => ({ alerts: { ...s.alerts, ...p } }));
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const addHandle = (e) => { e?.preventDefault(); if (handle.trim()) { addAccounts(handle.split(/[\s,]+/)); setHandle(""); } };
  return createPortal(
    <div className="xt-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={"xt-drawer xt-tint-" + L.tint} role="dialog" aria-label="X Tracker settings">
        <header className="xt-drawer-head">
          <div><strong>X Tracker settings</strong><small>Saved automatically · syncs across your devices</small></div>
          <button type="button" className="xt-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <nav className="xt-drawer-tabs">
          {[["accounts", "Accounts"], ["filters", "Filters"], ["layout", "Layout"], ["alerts", "Alerts"]].map(([id, label]) => (
            <button key={id} type="button" className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        <div className="xt-drawer-body">
          {tab === "accounts" && (
            <>
              <form className="xt-add" onSubmit={addHandle}>
                <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="Add @handle or x.com link" aria-label="Add X handle" />
                <button type="submit">Add</button>
              </form>
              <div className="xt-presets">
                <span>Presets</span>
                {PRESET_PACKS.map((p) => <button key={p.id} type="button" onClick={() => addAccounts(p.handles)}>+ {p.label}</button>)}
                <button type="button" className="xt-danger" onClick={() => resetXTrackerPrefs()}>Reset to defaults</button>
              </div>
              <ul className="xt-acc-list">
                {prefs.accounts.map((a) => (
                  <li key={a.handle} className={(a.enabled && !a.muted ? "" : " is-off") + (a.vip ? " is-vip" : "")}>
                    <div className="xt-acc-main">
                      <span className="xt-acc-dot" style={{ background: a.color || (a.vip ? "#ffd23f" : "var(--xt-accent)") }} />
                      <strong>@{a.handle}</strong>
                      {a.vip && <span className="xt-badge-vip">VIP</span>}
                      {a.muted && <span className="xt-badge-muted">Muted</span>}
                    </div>
                    <div className="xt-acc-ctl">
                      <button type="button" title="VIP" className={a.vip ? "is-on" : ""} onClick={() => updateAccount(a.handle, { vip: !a.vip })}>★</button>
                      <button type="button" title="Pin to top" className={a.pinned ? "is-on" : ""} onClick={() => updateAccount(a.handle, { pinned: !a.pinned })}>📌</button>
                      <button type="button" title="Sound ping for this account" className={a.sound ? "is-on" : ""} onClick={() => updateAccount(a.handle, { sound: !a.sound })}>🔔</button>
                      <button type="button" title={a.muted ? "Unmute" : "Mute"} className={a.muted ? "is-on" : ""} onClick={() => updateAccount(a.handle, { muted: !a.muted })}>🔇</button>
                      <span className="xt-colors">{ACCOUNT_COLORS.slice(1).map((c) => <button key={c} type="button" aria-label={"Colour " + c} className={"xt-swatch" + (a.color === c ? " is-on" : "")} style={{ background: c }} onClick={() => updateAccount(a.handle, { color: a.color === c ? "" : c })} />)}</span>
                      <Toggle on={a.enabled} onChange={(v) => updateAccount(a.handle, { enabled: v })} label={"Show @" + a.handle} />
                      <button type="button" title="Remove" className="xt-remove" onClick={() => removeAccount(a.handle)}>✕</button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {tab === "filters" && (
            <>
              <Row label="Show reposts / retweets"><Toggle on={F.retweets} onChange={(v) => setF({ retweets: v })} /></Row>
              <Row label="Show replies"><Toggle on={F.replies} onChange={(v) => setF({ replies: v })} /></Row>
              <Row label="Media only"><Toggle on={F.mediaOnly} onChange={(v) => setF({ mediaOnly: v })} /></Row>
              <Row label="CA / ticker only" hint="Instant alpha filter: only tweets with a contract address or $TICKER"><Toggle on={F.caOnly} onChange={(v) => setF({ caOnly: v })} /></Row>
              <h4>Highlight / alert keywords</h4>
              <WordInput words={F.highlight} onChange={(w) => setF({ highlight: w })} placeholder="e.g. listing, airdrop, launch" />
              <h4>Muted words</h4>
              <WordInput words={F.mutedWords} onChange={(w) => setF({ mutedWords: w })} placeholder="Hide tweets containing…" />
            </>
          )}
          {tab === "layout" && (
            <>
              <Row label="Columns"><Seg value={L.columns} onChange={(v) => setL({ columns: v })} options={[{ value: 1, label: "1 · Stream" }, { value: 2, label: "2 · Split" }, { value: 3, label: "3 · Terminal" }]} /></Row>
              {L.columns > 1 && [0, 1, 2].slice(0, L.columns).map((i) => (
                <Row key={i} label={"Column " + (i + 1)}>
                  <select value={L.columnSources[i]} onChange={(e) => setL({ columnSources: L.columnSources.map((s, j) => (j === i ? e.target.value : s)) })}>
                    {COLUMN_SOURCES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </Row>
              ))}
              <Row label="Card density"><Seg value={L.density} onChange={(v) => setL({ density: v })} options={[{ value: "compact", label: "Compact" }, { value: "cozy", label: "Cozy" }, { value: "expanded", label: "Expanded" }]} /></Row>
              <Row label="Font size"><Seg value={L.fontSize} onChange={(v) => setL({ fontSize: v })} options={[{ value: "small", label: "S" }, { value: "medium", label: "M" }, { value: "large", label: "L" }]} /></Row>
              <Row label="Accent"><Seg value={L.tint} onChange={(v) => setL({ tint: v })} options={[{ value: "lime", label: "Lime" }, { value: "cyan", label: "Cyan" }, { value: "purple", label: "Purple" }, { value: "amber", label: "Amber" }, { value: "mono", label: "Mono" }]} /></Row>
              <Row label="Avatars"><Toggle on={L.avatars} onChange={(v) => setL({ avatars: v })} /></Row>
              <Row label="Media / images"><Toggle on={L.media} onChange={(v) => setL({ media: v })} /></Row>
              <Row label="Engagement stats"><Toggle on={L.stats} onChange={(v) => setL({ stats: v })} /></Row>
              <Row label="CA quick-action bar"><Toggle on={L.caBar} onChange={(v) => setL({ caBar: v })} /></Row>
              <Row label="Timestamps"><Toggle on={L.timestamps} onChange={(v) => setL({ timestamps: v })} /></Row>
            </>
          )}
          {tab === "alerts" && (
            <>
              <Row label="Auto-refresh" hint="Live X polling speed. TrenchTalk mirror posts always arrive instantly."><Seg value={A.refresh} onChange={(v) => setA({ refresh: v })} options={REFRESH_OPTIONS} /></Row>
              <Row label="Sound"><Seg value={A.sound} onChange={(v) => setA({ sound: v })} options={[{ value: "all", label: "All tweets" }, { value: "vipca", label: "VIP & CA" }, { value: "off", label: "Off" }]} /></Row>
              <Row label="Test sound"><span className="xt-test"><button type="button" onClick={() => playPing("normal")}>Ping</button><button type="button" onClick={() => playPing("alert")}>Alert</button></span></Row>
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

/* ---------------- column ---------------- */
function Column({ title, tweets, prefs, now, newKeys, paused, say }) {
  const ref = useRef(null);
  const [pending, setPending] = useState([]);
  const [shown, setShown] = useState(tweets);
  const shownKeys = useRef(new Set(tweets.map((t) => t.key)));
  const scrolled = useRef(false);

  useEffect(() => {
    const hold = paused || scrolled.current;
    const byKey = new Map(tweets.map((t) => [t.key, t]));
    if (!hold) {
      setShown(tweets); setPending([]);
      shownKeys.current = new Set(tweets.map((t) => t.key));
      return;
    }
    setPending(tweets.filter((t) => !shownKeys.current.has(t.key)).map((t) => t.key));
    // update tweets already on screen in place; new ones wait behind the banner
    setShown((prev) => prev.filter((t) => byKey.has(t.key)).map((t) => byKey.get(t.key)));
  }, [tweets, paused]);

  const release = () => {
    scrolled.current = false;
    setShown(tweets); setPending([]);
    shownKeys.current = new Set(tweets.map((t) => t.key));
    ref.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onScroll = (e) => {
    const top = e.currentTarget.scrollTop;
    scrolled.current = top > 24;
    if (top < 8 && pending.length && !paused) release();
  };

  const ordered = [...shown.filter((t) => t.acc?.pinned), ...shown.filter((t) => !t.acc?.pinned)];

  return (
    <section className="xt-col">
      {title && <div className="xt-col-head">{title}<span>{tweets.length}</span></div>}
      {pending.length > 0 && <button type="button" className="xt-new-banner" onClick={release}>↑ {pending.length} new tweet{pending.length === 1 ? "" : "s"}</button>}
      <div className="xt-list" ref={ref} onScroll={onScroll}>
        {ordered.length === 0 && <div className="xt-empty">No tweets match here yet. New ones appear automatically.</div>}
        {ordered.map((t) => <TweetCard key={t.key} t={t} prefs={prefs} now={now} isNew={newKeys.has(t.key)} say={say} />)}
      </div>
    </section>
  );
}

/* ---------------- main ---------------- */
export function XTracker({ user }) {
  const prefs = useXTrackerPrefs(user?.uid);
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState("");
  const say = useCallback((m) => { setToast(m); setTimeout(() => setToast(""), 1800); }, []);

  const enabledHandles = useMemo(() => prefs.accounts.filter((a) => a.enabled).map((a) => a.handle), [prefs.accounts]);
  const mirror = useMirrorTweets(enabledHandles, true);
  const { live, status, refresh } = useLiveTweets(enabledHandles, { active: true, seconds: prefs.alerts.refresh, paused });

  const merged = useMemo(() => enrich(mergeTweets(mirror, live), prefs), [mirror, live, prefs]);

  const seen = useRef(null);
  const [newKeys, setNewKeys] = useState(new Set());
  useEffect(() => {
    if (!merged.length && !seen.current) return;
    if (!seen.current) { seen.current = new Set(merged.map((t) => t.key)); return; }
    const fresh = merged.filter((t) => !seen.current.has(t.key) && passes(t, prefs));
    merged.forEach((t) => seen.current.add(t.key));
    if (!fresh.length) return;
    setNewKeys((prev) => new Set([...prev, ...fresh.map((t) => t.key)]));
    setTimeout(() => setNewKeys((prev) => { const n = new Set(prev); fresh.forEach((t) => n.delete(t.key)); return n; }), 2600);
    const mode = prefs.alerts.sound;
    const accountPing = fresh.some((t) => t.acc?.sound);
    if (accountPing || mode === "all" || (mode === "vipca" && fresh.some((t) => t.acc?.vip || t.cas.length || t.keywordHits.length))) {
      playPing(fresh.some((t) => t.cas.length || t.acc?.vip) ? "alert" : "normal");
    }
  }, [merged]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(iv); }, []);

  const L = prefs.layout;
  const cols = L.columns;
  const sources = cols === 1 ? ["all"] : L.columnSources.slice(0, cols);
  const colTweets = sources.map((s) => merged.filter((t) => passes(t, prefs, s)));
  const label = (s) => COLUMN_SOURCES.find((c) => c.id === s)?.label || s;
  const loading = status.loading && !merged.length;
  const liveOk = status.lastOk && Date.now() - status.lastOk < 60000;

  return (
    <div className={"xt-root xt-tint-" + L.tint + " xt-density-" + L.density + " xt-font-" + L.fontSize + " xt-cols-" + cols} data-xtracker>
      <div className="xt-toolbar">
        <div className="xt-live" title={status.error || "Live"}>
          <span className={"xt-dot" + (paused ? " is-paused" : liveOk || mirror.length ? " is-live" : "")} />
          <strong>X TRACKER</strong>
          <small>{paused ? "Paused" : prefs.alerts.refresh ? "Live · " + prefs.alerts.refresh + "s" : "Manual"}</small>
        </div>
        <div className="xt-tools">
          <button type="button" className={"xt-tool" + (prefs.filters.caOnly ? " is-on" : "")} onClick={() => updateXTrackerPrefs((s) => ({ filters: { ...s.filters, caOnly: !s.filters.caOnly } }))} title="Only tweets with a contract address or $ticker">CA only</button>
          <button type="button" className="xt-tool xt-cols-btn" onClick={() => updateXTrackerPrefs((s) => ({ layout: { ...s.layout, columns: (s.layout.columns % 3) + 1 } }))} title="Columns">{cols} col</button>
          <button type="button" className="xt-tool" onClick={() => setPaused((p) => !p)} title={paused ? "Resume" : "Pause"}>{paused ? "▶ Resume" : "❚❚ Pause"}</button>
          <button type="button" className="xt-tool" onClick={refresh} title="Refresh now" aria-label="Refresh now">⟳</button>
          <button type="button" className="xt-tool xt-settings-btn" onClick={() => setOpen(true)} title="Customise">⚙ Customise</button>
        </div>
      </div>
      {status.error && <div className="xt-status">{status.error}{mirror.length ? " Showing TrenchTalk mirror posts meanwhile." : ""}</div>}
      {loading && <div className="xt-status">Loading live X feed…</div>}
      <div className="xt-columns">
        {colTweets.map((tw, i) => (
          <Column key={sources[i] + i} title={cols > 1 ? label(sources[i]) : ""} tweets={tw} prefs={prefs} now={now} newKeys={newKeys} paused={paused} say={say} />
        ))}
      </div>
      {toast && <div className="xt-toast">{toast}</div>}
      {open && <Settings prefs={prefs} onClose={() => setOpen(false)} />}
    </div>
  );
}
