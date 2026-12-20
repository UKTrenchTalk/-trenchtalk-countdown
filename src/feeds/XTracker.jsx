// TC-70: tracked X post card (native TrenchTalk post style) + X Tracker options drawer (opened from the feed ••• button).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ACCOUNT_COLORS, PRESET_PACKS, REFRESH_OPTIONS,
  addAccounts, removeAccount, resetXTrackerPrefs, updateAccount, updateXTrackerPrefs,
} from "./xTrackerPrefs.js";
import { detectTokens, playPing } from "./xTrackerFeed.js";

const short = (s) => (s.length > 14 ? s.slice(0, 5) + "…" + s.slice(-4) : s);
const fmt = (n) => (!n ? "" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n));
function ago(t) {
  const d = Date.now() - t;
  if (!t) return "";
  if (d < 45_000) return "now";
  if (d < 3_600_000) return Math.max(1, Math.floor(d / 60_000)) + "m";
  if (d < 86_400_000) return Math.floor(d / 3_600_000) + "h";
  if (d < 7 * 86_400_000) return Math.floor(d / 86_400_000) + "d";
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); return true; } catch { return false; }
  }
}

export function XTrackLabel() {
  return <span className="xt-label" title="Tracked from X">X tracking post</span>;
}

export function XCaPills({ text, url, say }) {
  const seen = new Set();
  const items = detectTokens(text).filter((x) => (seen.has(x.value) ? false : seen.add(x.value))).slice(0, 4);
  if (!items.length) return null;
  return (
    <div className="xt-ca-bar" onClick={(e) => e.stopPropagation()}>
      {items.map((x) => (
        <span key={x.value} className={"xt-ca xt-ca-" + x.type}>
          <span className="xt-ca-label">{x.type === "ticker" ? "$" + x.value : short(x.value)}</span>
          {x.type !== "ticker" && <button type="button" onClick={async () => say?.((await copyText(x.value)) ? "Contract address copied" : "Couldn't copy")}>Copy CA</button>}
          <a href={"https://dexscreener.com/search?q=" + encodeURIComponent(x.value)} target="_blank" rel="noopener noreferrer">DexScreener</a>
          {x.type === "sol" && <a href={"https://pump.fun/coin/" + x.value} target="_blank" rel="noopener noreferrer">Pump.fun</a>}
          {x.type === "ticker" && <a href={"https://x.com/search?q=" + encodeURIComponent("$" + x.value)} target="_blank" rel="noopener noreferrer">Search $</a>}
        </span>
      ))}
      {url && <a className="xt-ca-x" href={url} target="_blank" rel="noopener noreferrer">Open on X</a>}
    </div>
  );
}

function Avatar({ author, handle }) {
  const [broken, setBroken] = useState(false);
  const url = author?.avatar;
  return (
    <span className="xt-post-avatar">
      {url && !broken ? <img src={url} alt="" loading="lazy" draggable="false" onError={() => setBroken(true)} /> : <span>{(author?.name || handle || "X")[0]?.toUpperCase()}</span>}
    </span>
  );
}

/** A live X tweet rendered exactly like a native TrenchTalk post card. */
export function XTrackedPost({ post, prefs, isNew, say }) {
  const t = post.__xlive;
  const a = t.acc || {};
  const L = prefs.layout;
  const [menu, setMenu] = useState(false);
  const kind = t.kind === "retweet" ? "↻ " + (t.retweetedBy ? "@" + t.retweetedBy + " reposted" : "Reposted")
    : t.kind === "reply" ? "↩ Reply" + (t.replyTo ? " to @" + t.replyTo : "")
    : t.kind === "quote" ? "❝ Quote" : "";
  const stripe = a.color || "";
  const open = () => { if (t.url) window.open(t.url, "_blank", "noopener,noreferrer"); };
  return (
    <article className={"ttp-card xt-post" + (isNew ? " is-new" : "") + (a.vip ? " is-vip" : "") + (t.url ? " is-clickable" : "") + " xt-density-" + L.density} style={stripe ? { borderLeft: "3px solid " + stripe } : undefined} onClick={open}>
      {kind && <div className="ttp-reposted">{kind}</div>}
      {a.pinned && <div className="ttp-reposted">📌 Pinned account</div>}
      <div className="ttp-row">
        {L.avatars && <Avatar author={t.author} handle={t.handle} />}
        <div className="ttp-main">
          <header className="ttp-head">
            <span className="xt-post-name">{t.author?.name || t.handle}</span>
            {a.vip && <span className="xt-badge-vip">VIP</span>}
            <span className="xt-post-handle">@{t.author?.handle || t.handle}</span>
            {L.timestamps && <><span className="ttp-dot" aria-hidden="true">·</span><time className="ttp-time" title={new Date(t.createdAt).toLocaleString()}>{ago(t.createdAt)}</time></>}
            <div className="xt-head-right">
              <XTrackLabel />
              <div className="ttp-menu-wrap">
                <button type="button" className="ttp-more" aria-label="Tracked post options" aria-expanded={menu} onClick={(e) => { e.stopPropagation(); setMenu((m) => !m); }}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                </button>
                {menu && (
                  <>
                    <div className="ttp-menu-scrim" onClick={(e) => { e.stopPropagation(); setMenu(false); }} />
                    <div className="ttp-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                      <button type="button" role="menuitem" onClick={() => { updateAccount(t.handle, { pinned: !a.pinned }); setMenu(false); }}>{a.pinned ? "Unpin" : "Pin"} @{t.handle}</button>
                      <button type="button" role="menuitem" onClick={() => { updateAccount(t.handle, { vip: !a.vip }); setMenu(false); }}>{a.vip ? "Remove VIP" : "Make VIP"}</button>
                      <button type="button" role="menuitem" onClick={() => { updateAccount(t.handle, { muted: true }); setMenu(false); }}>Mute @{t.handle}</button>
                      <span className="xt-colors">{ACCOUNT_COLORS.map((c) => <button key={c || "none"} type="button" aria-label={c ? "Colour " + c : "No colour"} className={"xt-swatch" + ((a.color || "") === c ? " is-on" : "")} style={{ background: c || "transparent" }} onClick={() => updateAccount(t.handle, { color: c })} />)}</span>
                      {t.url && <button type="button" role="menuitem" onClick={async () => { say?.((await copyText(t.url)) ? "Link copied" : "Couldn't copy"); setMenu(false); }}>Copy link to post on X</button>}
                      {t.url && <a role="menuitem" href={t.url} target="_blank" rel="noopener noreferrer">Open on X</a>}
                    </div>
                  </>
                )}
              </div>
            </div>
          </header>
          <div className="ttp-body tt-post-body">{t.text}</div>
          {t.quote && (
            <div className="xt-quote">
              <span className="xt-quote-author">{t.quote.author?.name} <small>@{t.quote.author?.handle}</small></span>
              <span>{t.quote.text}</span>
            </div>
          )}
          {L.media && t.media?.length > 0 && (
            <div className={"ttp-media n" + Math.min(4, t.media.length)}>
              {t.media.slice(0, 4).map((m) => <a key={m.url} className="ttp-media-item" href={t.url || m.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}><img src={m.url} alt="" loading="lazy" draggable="false" /></a>)}
            </div>
          )}
          {L.caBar && <XCaPills text={t.text + (t.quote?.text ? " " + t.quote.text : "")} url={t.url} say={say} />}
          {L.stats && (
            <footer className="ttp-actions xt-post-actions">
              <span className="ttp-action reply">↩ {fmt(t.stats?.replies)}</span>
              <span className="ttp-action repost">↻ {fmt(t.stats?.reposts)}</span>
              <span className="ttp-action like">♡ {fmt(t.stats?.likes)}</span>
              {t.stats?.views ? <span className="ttp-action">◉ {fmt(t.stats.views)}</span> : null}
              {t.url && <a className="ttp-action share" href={t.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Open on X</a>}
            </footer>
          )}
        </div>
      </div>
    </article>
  );
}

/* ---------------- options drawer (feed ••• menu) ---------------- */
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

export function XTrackerSettings({ prefs, onClose }) {
  const [tab, setTab] = useState("accounts");
  const [handle, setHandle] = useState("");
  const F = prefs.filters; const L = prefs.layout; const A = prefs.alerts;
  const on = prefs.enabled !== false;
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
      <aside className="xt-drawer" role="dialog" aria-modal="true" aria-label="X Tracker options">
        <header className="xt-drawer-head">
          <div><strong>X Tracker</strong><small>Tracked X posts show in your Home feed · saved automatically</small></div>
          <button type="button" className="xt-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className={"xt-master" + (on ? " is-on" : "")}>
          <div><strong>X Tracker {on ? "on" : "off"}</strong><small>{on ? "Tracked X posts appear in your feed" : "Tracked X posts are hidden from your feed"}</small></div>
          <Toggle on={on} onChange={(v) => updateXTrackerPrefs({ enabled: v })} label="Turn X Tracker on or off" />
        </div>
        <nav className="xt-drawer-tabs">
          {[["accounts", "Accounts"], ["filters", "Filters"], ["display", "Display"], ["alerts", "Alerts"]].map(([id, label]) => (
            <button key={id} type="button" className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        <div className={"xt-drawer-body" + (on ? "" : " is-disabled")}>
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
                      <span className="xt-acc-dot" style={{ background: a.color || (a.vip ? "#e0a800" : "var(--tt-primary, #6b8f1a)") }} />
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
              <Row label="CA / ticker only" hint="Only tracked posts with a contract address or $TICKER"><Toggle on={F.caOnly} onChange={(v) => setF({ caOnly: v })} /></Row>
              <h4>Highlight / alert keywords</h4>
              <WordInput words={F.highlight} onChange={(w) => setF({ highlight: w })} placeholder="e.g. listing, airdrop, launch" />
              <h4>Muted words</h4>
              <WordInput words={F.mutedWords} onChange={(w) => setF({ mutedWords: w })} placeholder="Hide tracked posts containing…" />
            </>
          )}
          {tab === "display" && (
            <>
              <Row label="Card density"><Seg value={L.density} onChange={(v) => setL({ density: v })} options={[{ value: "compact", label: "Compact" }, { value: "cozy", label: "Cozy" }, { value: "expanded", label: "Expanded" }]} /></Row>
              <Row label="Avatars"><Toggle on={L.avatars} onChange={(v) => setL({ avatars: v })} /></Row>
              <Row label="Media / images"><Toggle on={L.media} onChange={(v) => setL({ media: v })} /></Row>
              <Row label="Engagement stats"><Toggle on={L.stats} onChange={(v) => setL({ stats: v })} /></Row>
              <Row label="CA quick-action pills"><Toggle on={L.caBar} onChange={(v) => setL({ caBar: v })} /></Row>
              <Row label="Timestamps"><Toggle on={L.timestamps} onChange={(v) => setL({ timestamps: v })} /></Row>
            </>
          )}
          {tab === "alerts" && (
            <>
              <Row label="Live check speed" hint="How often TrenchTalk checks X for new posts from tracked accounts. Posts mirrored into TrenchTalk appear instantly."><Seg value={A.refresh} onChange={(v) => setA({ refresh: v })} options={REFRESH_OPTIONS} /></Row>
              <Row label="Sound"><Seg value={A.sound} onChange={(v) => setA({ sound: v })} options={[{ value: "all", label: "All posts" }, { value: "vipca", label: "VIP & CA" }, { value: "off", label: "Off" }]} /></Row>
              <Row label="Test sound"><span className="xt-test"><button type="button" onClick={() => playPing("normal")}>Ping</button><button type="button" onClick={() => playPing("alert")}>Alert</button></span></Row>
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
