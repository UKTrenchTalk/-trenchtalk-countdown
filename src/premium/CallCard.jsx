// TC-47: call tracking UI. Call card on posts, the profile Calls record, and the composer's coin picker.
import { useEffect, useMemo, useRef, useState } from "react";
import { searchCoins } from "../coins/coinData.js";
import { fmtMoney, fmtPrice } from "../coins/format.js";
import { watchAuthor } from "../posts/postService.js";
import { callKey, callMultiple, callStats, coinFromCall, fmtMultiple, openCoin, useLiveCall, useLiveCalls } from "./calls.js";
import { Spark } from "./PremiumLock.jsx";
import { openPremium } from "./premium.js";
import CoinLogo from "../coins/CoinLogo.jsx"; // TC-108
import "./premium.css";

const tone = (x) => (x == null ? "" : x >= 1 ? "is-up" : "is-down");
const when = (v) => { const t = v?.toMillis ? v.toMillis() : null; return t ? new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""; };

function Logo({ src, symbol, size = 30 }) {
  const [bad, setBad] = useState(false);
  return src && !bad
    ? <CoinLogo className="ttpm-call-logo" src={src} symbol={symbol} alt="" width={size} height={size} loading="lazy" onFail={() => setBad(true)} />
    : <span className="ttpm-call-logo is-fallback" style={{ width: size, height: size }}>{String(symbol || "?").slice(0, 3)}</span>;
}

export function TargetIcon({ size = 16 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.5" /><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" /></svg>;
}

/** Inline card on a post that carries callData. */
export function CallCard({ call, compact = false, live: liveIn }) {
  const own = useLiveCall(liveIn === undefined ? call : null);
  const live = liveIn === undefined ? own : liveIn;
  const x = callMultiple(call, live);
  const now = live?.market?.marketCapOrFdv;
  const byPrice = !call.entryMcap;
  return (
    <button type="button" className={`ttpm-call ${compact ? "is-compact" : ""}`} aria-label={`Open $${call.symbol} chart`}
      onClick={(e) => { e.stopPropagation(); openCoin(live || coinFromCall(call)); }} onKeyDown={(e) => e.stopPropagation()}>
      <Logo src={call.logoUrl || live?.imageUrl} symbol={call.symbol} size={compact ? 26 : 30} />
      <span className="ttpm-call-main">
        <span className="ttpm-call-top"><b>${call.symbol}</b><span className="ttpm-call-tag"><TargetIcon size={11} /> Call</span></span>
        <span className="ttpm-call-line">
          {byPrice ? `Called at ${fmtPrice(call.entryPriceUsd)}` : `Called at ${fmtMoney(call.entryMcap)} MC`}
          <i aria-hidden="true">→</i>
          {live ? (byPrice ? fmtPrice(live.market?.priceUsd) : `${fmtMoney(now)}`) : "…"}
        </span>
      </span>
      <span className={`ttpm-call-x ${tone(x)}`}>{x == null ? "—" : fmtMultiple(x)}</span>
    </button>
  );
}

/** Profile → Calls tab: summary strip + every tracked call with its live multiple. */
export function CallRecord({ uid, own = false, premium = false }) {
  const [state, setState] = useState({ posts: [], loading: true });
  useEffect(() => watchAuthor(uid, (posts) => setState({ posts, loading: false })), [uid]);
  const calls = useMemo(() => state.posts.filter((p) => p.callData?.address)
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)), [state.posts]);
  const live = useLiveCalls(useMemo(() => calls.map((p) => p.callData), [calls]));
  const s = callStats(calls, live);
  if (state.loading) return <div className="ttpm-calls"><div className="ttpm-calls-skel" aria-busy="true" /></div>;
  if (!calls.length) {
    return (
      <div className="ttpm-calls is-empty">
        <TargetIcon size={22} />
        <strong>No tracked calls yet</strong>
        <p>{own ? (premium ? "Paste a contract address in a post, or tap the call button in the composer. The entry market cap is stamped when you post." : "Call tracking is part of Premium. Tag a coin when you post and your record builds here.") : "Calls this member tracks will show here with their live multiple."}</p>
        {own && !premium && <button type="button" className="ttpm-btn is-small" onClick={() => openPremium()}><Spark size={11} /> See Premium</button>}
      </div>
    );
  }
  return (
    <div className="ttpm-calls">
      <div className="ttpm-calls-stats">
        <span><b>{s.total}</b><small>Calls</small></span>
        <span><b className={tone(s.best?.x)}>{s.best ? fmtMultiple(s.best.x) : "—"}</b><small>Best{s.best ? ` · $${s.best.post.callData.symbol}` : ""}</small></span>
        <span><b>{s.winRate == null ? "—" : `${s.winRate}%`}</b><small>Above entry</small></span>
      </div>
      <ul className="ttpm-calls-list">
        {calls.map((p) => (
          <li key={p.id}>
            <CallCard call={p.callData} compact live={live[callKey(p.callData)] || null} />
            <span className="ttpm-calls-when">{when(p.callData.calledAt || p.createdAt)}</span>
          </li>
        ))}
      </ul>
      <p className="ttpm-calls-note">Entry is the market data at the moment of posting. Live values refresh every minute.</p>
    </div>
  );
}

/** Composer: chip for the attached call. */
export function CallChip({ coin, loading = false, onRemove }) {
  const m = coin?.market || {};
  return (
    <div className="ttpm-callchip" role="status">
      <TargetIcon size={14} />
      {loading ? <span>Finding coin…</span> : <span>Tracking <b>${String(coin.symbol || "").replace(/^\$/, "")}</b> from {m.marketCapOrFdv ? `${fmtMoney(m.marketCapOrFdv)} MC` : fmtPrice(m.priceUsd)}</span>}
      {onRemove && <button type="button" aria-label="Remove call" onClick={onRemove}>×</button>}
    </div>
  );
}

/** Composer: search a coin to tag as a call. */
export function CallPicker({ onPick, onClose }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRows([]); return undefined; }
    const ctl = new AbortController();
    setBusy(true);
    const t = setTimeout(() => {
      searchCoins(term, { signal: ctl.signal, onUpdate: (r) => setRows(r.slice(0, 6)) })
        .then((r) => setRows((r || []).slice(0, 6))).catch(() => {}).finally(() => setBusy(false));
    }, 280);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  return (
    <div className="ttpm-picker" onClick={(e) => e.stopPropagation()}>
      <div className="ttpm-picker-row">
        <input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a coin or paste a contract address" aria-label="Search a coin to call"
          onKeyDown={(e) => { if (e.key === "Escape") onClose(); if (e.key === "Enter") { e.preventDefault(); if (rows[0]) onPick(rows[0]); } }} />
        <button type="button" className="ttpm-btn is-ghost is-small" onClick={onClose}>Cancel</button>
      </div>
      {(rows.length > 0 || busy) && (
        <ul className="ttpm-picker-list" role="listbox">
          {rows.map((c) => (
            <li key={`${c.source}:${c.chainId}:${c.mint}`}>
              <button type="button" role="option" aria-selected="false" onClick={() => onPick(c)}>
                <Logo src={c.imageUrl} symbol={c.symbol} size={24} />
                <span><b>${String(c.symbol || "").replace(/^\$/, "")}</b><small>{c.name}</small></span>
                <em>{fmtMoney(c.market?.marketCapOrFdv)}</em>
              </button>
            </li>
          ))}
          {busy && !rows.length && <li className="ttpm-picker-empty">Searching…</li>}
        </ul>
      )}
    </div>
  );
}
