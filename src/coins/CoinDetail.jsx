// out32 / TC-49 / TC-111: True full-screen native coin page redesign.
// Zero external links, roomy resizable Global Chat rail + Focus Mode, expanded Security & Risk Intelligence,
// ATH/ATL history bar, 15 interactive trench-trader tools, keyboard shortcuts, and first-class mobile responsiveness.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase.js";
import CoinChart from "./CoinChart.jsx";
import CoinLogo from "./CoinLogo.jsx";
import CoinChat from "./CoinChat.jsx";
import { markMentionsRead, useUnreadMentions } from "../mentions/mentionService.js";
import { MentionDot } from "../mentions/MentionPicker.jsx";
import { BubblesPanel, SafetyPanel } from "./CoinTools.jsx";
import { computeTrenchScore, contractKind, loadSafety } from "./coinTools.js";
import {
  AthAtlBar,
  BagTrackerCard,
  BenchmarkNotesCard,
  LiveTradesTape,
  MomentumMatrix,
  MoonMathCard,
  PriceAlertsCard,
  SentimentPulseCard,
  SlippageEstimator,
  TrenchScoreCard,
  playAlertChime,
} from "./CoinIntel.jsx";
import { copyCanvasPng, downloadCanvasPng, renderTrenchCardCanvas } from "./trenchCard.js";
import { TTIcon } from "../components/TTLogo.jsx";
import {
  chainLabel,
  coinKey,
  loadAthAtl,
  loadHolders,
  loadSolPrice,
  refreshCoin,
  timeframesFor,
} from "./coinData.js";
import { countViewers, startPresence } from "./coinChat.js";
import { fmtAge, fmtChange, fmtMoney, fmtPrice } from "./format.js";
import { CoinPremiumBar, coinToast } from "../premium/CoinTools.jsx";
import { findLaunch, useTrenchTalkLaunches } from "../create/trenchtalkLaunches.js";
import "./coins.css";

const PINS_STORE = "tt-coin-pins";
const CHAT_W_STORE = "tt-coin-chat-w";
const CHIME_STORE = "tt-coin-chime";

const readJson = (k, fb) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch { return fb; } };
const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

function useUid() {
  const [uid, setUid] = useState(() => auth?.currentUser?.uid || "");
  useEffect(() => { try { return onAuthStateChanged(auth, (u) => setUid(u?.uid || "")); } catch { return undefined; } }, []);
  return uid;
}

function ChangePill({ value, label }) {
  const text = fmtChange(value);
  if (!text) return null;
  return <span className={`tt-coin-pill ${Number(value) >= 0 ? "is-up" : "is-down"}`}>{text}{label && <small>{label}</small>}</span>;
}

const fmtCount = (n) => (n == null ? "—" : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : Number(n).toLocaleString());
const fmtWhen = (sec, intraday) => {
  const d = new Date(sec * 1000);
  return intraday
    ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

function isTypingTarget(el) {
  if (!el) return false;
  const tag = (el.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
}

export default function CoinDetail({ coin: initial, onClose }) {
  const [coin, setCoin] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState(() => (initial?.openTab === "chat" ? "chat" : "overview"));
  const [chatOpen, setChatOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [chatWidth, setChatWidth] = useState(() => {
    const saved = Number(readJson(CHAT_W_STORE, 430));
    return Number.isFinite(saved) && saved >= 320 && saved <= 640 ? saved : 430;
  });
  const [resizing, setResizing] = useState(false);
  const [hover, setHover] = useState(null);
  const [frame, setFrame] = useState(null);
  const [holders, setHolders] = useState(undefined);
  const [safetyState, setSafetyState] = useState({ key: "", value: undefined });
  const [athState, setAthState] = useState({ key: "", value: null, loading: true });
  const [solPrice, setSolPrice] = useState(null);
  const [viewers, setViewers] = useState(null);
  const [flash, setFlash] = useState("");
  const [chatStats, setChatStats] = useState({ bull: 0, bear: 0, calls: 0, total: 0 });
  const [entryPrice, setEntryPrice] = useState(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [draftForChat, setDraftForChat] = useState(null);
  const shareCanvasRef = useRef(null);

  const uid = useUid();
  const key = coinKey(initial);
  const ttLaunch = findLaunch(useTrenchTalkLaunches(), initial);

  const [pins, setPins] = useState(() => readJson(PINS_STORE, []));
  const isPinned = pins.some((p) => p.key === key);
  const togglePin = () => {
    setPins((prev) => {
      const next = prev.some((p) => p.key === key)
        ? prev.filter((p) => p.key !== key)
        : [{ key, symbol: coin.symbol, name: coin.name, chainId: coin.chainId || "", mint: coin.mint || "", at: Date.now() }, ...prev].slice(0, 50);
      writeJson(PINS_STORE, next);
      return next;
    });
    coinToast(isPinned ? `Unpinned $${coin.symbol}` : `Pinned $${coin.symbol} to quick watchlist`, 2000);
  };

  const alertKey = `tt-coin-alerts:${key}`;
  const [alerts, setAlerts] = useState(() => readJson(alertKey, []));
  const [chimeOn, setChimeOn] = useState(() => !!readJson(CHIME_STORE, false));
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  const chimeRef = useRef(chimeOn);
  chimeRef.current = chimeOn;

  useEffect(() => { setAlerts(readJson(alertKey, [])); }, [alertKey]);
  const updateAlerts = useCallback((next) => {
    setAlerts(next);
    writeJson(alertKey, next);
  }, [alertKey]);
  const toggleChime = () => {
    setChimeOn((v) => {
      const next = !v;
      writeJson(CHIME_STORE, next);
      if (next) playAlertChime();
      return next;
    });
  };

  const checkLocalAlerts = useCallback((nextCoin) => {
    const curAlerts = alertsRef.current;
    if (!curAlerts?.length || !nextCoin?.market) return;
    const m = nextCoin.market;
    let changed = false;
    const updated = curAlerts.map((a) => {
      if (!a.active) return a;
      const val = a.kind === "mc" ? Number(m.marketCapOrFdv) : Number(m.priceUsd);
      if (!(val > 0)) return a;
      const hit = a.dir === "below" ? val <= a.target : val >= a.target;
      if (!hit) return a;
      changed = true;
      const label = a.kind === "mc" ? (m.valuationType || "MC") : "Price";
      const valStr = a.kind === "mc" ? fmtMoney(val) : fmtPrice(val);
      coinToast(`🔔 $${nextCoin.symbol} ${label} ${a.dir} target: ${valStr}`, 5500);
      if (chimeRef.current) playAlertChime();
      return { ...a, active: false, triggeredAt: Date.now(), triggeredValue: val };
    });
    if (changed) {
      setAlerts(updated);
      writeJson(alertKey, updated);
    }
  }, [alertKey]);

  const mentions = useUnreadMentions();
  const coinMentioned = (n) => n.surface === "coin" && n.coinKey === key;
  useEffect(() => {
    if (!mentions.some(coinMentioned)) return;
    const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 861px)").matches;
    if ((wide && chatOpen && !focusMode) || tab === "chat") markMentionsRead(coinMentioned);
  }, [mentions, tab, chatOpen, focusMode, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    const load = () => refreshCoin(initial).then((next) => {
      if (!live || !next) return;
      setCoin((prev) => {
        const a = prev?.market?.priceUsd; const b = next?.market?.priceUsd;
        if (a && b && a !== b) { setFlash(b > a ? "is-tick-up" : "is-tick-down"); setTimeout(() => setFlash(""), 900); }
        return next;
      });
      checkLocalAlerts(next);
    });
    load();
    const timer = setInterval(load, 30_000);
    return () => { live = false; clearInterval(timer); };
  }, [initial, checkLocalAlerts]);

  useEffect(() => {
    const controller = new AbortController();
    loadHolders(initial, { signal: controller.signal }).then((h) => { if (!controller.signal.aborted) setHolders(h); });
    loadSolPrice({ signal: controller.signal }).then((p) => { if (!controller.signal.aborted) setSolPrice(p); });
    setAthState({ key, value: null, loading: true });
    loadAthAtl(initial, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setAthState({ key, value: data, loading: false });
    });
    return () => controller.abort();
  }, [initial, key]);

  const safety = !contractKind(initial) ? null : safetyState.key === key ? safetyState.value : undefined;
  useEffect(() => {
    if (!contractKind(initial)) return undefined;
    const controller = new AbortController();
    loadSafety(initial, { signal: controller.signal }).then((value) => { if (!controller.signal.aborted) setSafetyState({ key, value }); });
    return () => controller.abort();
  }, [initial, key]);

  const m = coin.market || {};
  useEffect(() => {
    const prevTitle = document.title;
    const sym = coin?.symbol ? `$${coin.symbol}` : coin?.name || "Coin";
    const mcText = m.marketCapOrFdv ? fmtMoney(m.marketCapOrFdv) : fmtPrice(m.priceUsd);
    document.title = mcText && mcText !== "—" ? `${sym} · ${mcText} | TrenchTalk` : `${sym} | TrenchTalk`;
    return () => { document.title = prevTitle; };
  }, [coin?.symbol, coin?.name, m.marketCapOrFdv, m.priceUsd]);

  useEffect(() => (uid ? startPresence(key, uid) : undefined), [key, uid]);
  useEffect(() => {
    let live = true;
    const poll = () => countViewers(key).then((n) => { if (live) setViewers(n); }).catch(() => {});
    const first = setTimeout(poll, uid ? 1200 : 0);
    const timer = setInterval(poll, 30_000);
    return () => { live = false; clearTimeout(first); clearInterval(timer); };
  }, [key, uid]);

  const frames = useMemo(() => timeframesFor(coin), [coin]);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event) => {
      if (event.key === "Escape") {
        if (shareOpen) { setShareOpen(false); return; }
        if (showShortcuts) { setShowShortcuts(false); return; }
        onClose();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      const k = event.key.toLowerCase();
      if (k === "?") { event.preventDefault(); setShowShortcuts((v) => !v); return; }
      if (k === "c") {
        event.preventDefault();
        const wide = window.matchMedia("(min-width: 861px)").matches;
        if (wide) { setFocusMode(false); setChatOpen((v) => !v); }
        else setTab((t) => (t === "chat" ? "overview" : "chat"));
        return;
      }
      if (k === "f") { event.preventDefault(); setFocusMode((v) => !v); return; }
      if (k === "s") { event.preventDefault(); setTab("security"); return; }
      if (k === "b") { event.preventDefault(); setTab("holders"); return; }
      if (k === "t") { event.preventDefault(); setTab("trades"); return; }
      if (/^[1-6]$/.test(k)) {
        const tf = frames[Number(k) - 1];
        if (tf) { setTab("overview"); setFrame(tf.id); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose, frames, shareOpen, showShortcuts]);

  const startResize = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = chatWidth;
    setResizing(true);
    const onMove = (ev) => {
      const next = Math.max(320, Math.min(640, startW + (startX - ev.clientX)));
      setChatWidth(next);
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setChatWidth((w) => { writeJson(CHAT_W_STORE, w); return w; });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onHover = useCallback((point) => setHover(point), []);
  const athData = athState.key === key ? athState.value : null;
  const athLoading = athState.key !== key || athState.loading;
  const trenchScore = useMemo(() => computeTrenchScore({ coin, safety, holders }), [coin, safety, holders]);

  const listed = coin.source === "coingecko";
  const address = listed ? "" : coin.mint;
  const image = coin.imageUrl || m.imageUrl || ttLaunch?.imageUrl || null;
  const mcFactor = m.marketCapOrFdv && m.priceUsd ? m.marketCapOrFdv / m.priceUsd : null;
  const valuationLabel = m.valuationType === "FDV" ? "FDV" : "MC";
  const shownPrice = hover ? hover.price : m.priceUsd;
  const shownMc = mcFactor && shownPrice ? shownPrice * mcFactor : m.marketCapOrFdv;
  const hoverChange = hover && hover.open ? ((hover.price - hover.open) / hover.open) * 100 : null;
  const watching = viewers == null ? null : Math.max(viewers, uid ? 1 : 0);
  const activeAlertsCount = alerts.filter((a) => a.active).length;

  const copyCa = async () => {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* ignore */ }
  };

  const openShareCard = async () => {
    setShareOpen(true);
    setShareBusy(true);
    try {
      const canvas = await renderTrenchCardCanvas({ coin, safety, trenchScore, athData, holders });
      shareCanvasRef.current = canvas;
      setShareUrl(canvas.toDataURL("image/png"));
    } catch {
      coinToast("Couldn't generate share card.");
    } finally {
      setShareBusy(false);
    }
  };

  const handleCopyCard = async () => {
    if (!shareCanvasRef.current) return;
    const ok = await copyCanvasPng(shareCanvasRef.current).catch(() => false);
    coinToast(ok ? "Trench Card copied to clipboard!" : "Clipboard image copy unavailable — use Download PNG.");
  };

  const handleDownloadCard = () => {
    if (!shareCanvasRef.current) return;
    downloadCanvasPng(shareCanvasRef.current, `trenchtalk-${String(coin.symbol || "coin").toLowerCase()}.png`);
    coinToast("Downloaded PNG snapshot!");
  };

  const onDraftCallFromSentiment = useCallback((dir) => {
    const mcStr = m.marketCapOrFdv ? `${fmtMoney(m.marketCapOrFdv)} ${valuationLabel}` : "";
    const txt = `CALL @ ${mcStr}${mcStr ? " — " : ""}feeling ${dir === "bull" ? "bullish" : "bearish"} on $${coin.symbol}`;
    setDraftForChat({ text: txt, sentiment: dir, ts: Date.now() });
    const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 861px)").matches;
    if (wide) { setFocusMode(false); setChatOpen(true); }
    else setTab("chat");
  }, [m.marketCapOrFdv, valuationLabel, coin.symbol]);

  const buys = m.buys24h || 0; const sells = m.sells24h || 0;
  const buyPct = buys + sells ? Math.round((buys / (buys + sells)) * 100) : null;
  const age = fmtAge(m.pairCreatedAt);
  const liqMc = !listed && m.liquidity && m.marketCapOrFdv ? (m.liquidity / m.marketCapOrFdv) * 100 : null;
  const tiles = [
    { id: "mc", label: m.valuationType === "FDV" ? "FDV" : "Market cap", value: fmtMoney(m.marketCapOrFdv), sub: m.fdv && m.valuationType === "MC" && Math.abs(m.fdv - m.marketCapOrFdv) / m.fdv > 0.01 ? `FDV ${fmtMoney(m.fdv)}` : coin.marketCapRank ? `Rank #${coin.marketCapRank}` : null },
    { id: "vol", label: "24h volume", value: fmtMoney(m.volume24h) },
    { id: "liq", label: "Liquidity", value: listed ? "—" : fmtMoney(m.liquidity), sub: liqMc != null ? `${liqMc.toFixed(1)}% of ${valuationLabel}` : null },
    { id: "holders", label: "Holders", value: holders === undefined ? <span className="tt-coin-skel-text" /> : holders ? fmtCount(holders.count) : safety?.holderCount ? fmtCount(safety.holderCount) : "—", sub: (safety?.top10Pct ?? holders?.top10) != null ? `Top 10: ${(safety?.top10Pct ?? holders.top10).toFixed(1)}%` : null },
    { id: "txns", label: "24h txns", value: m.txns24h ? fmtCount(m.txns24h) : "—", bar: buyPct, sub: buyPct != null ? `${fmtCount(buys)}B · ${fmtCount(sells)}S` : null },
    { id: "age", label: age ? "Age" : "Chain", value: age || chainLabel(coin.chainId) || "—", sub: age ? chainLabel(coin.chainId) : null },
  ];

  const safetyDot = safety === undefined ? "" : safety?.level === "danger" ? "is-danger" : safety?.level === "warn" ? "is-warn" : safety?.level === "good" ? "is-good" : "";
  const desktopChatVisible = chatOpen && !focusMode;
  const intraday = !listed;
  const effectiveLeftTab = tab === "chat" ? "overview" : tab;

  const navItems = [
    { id: "overview", label: "Overview" },
    { id: "chat", label: "Chat", mobileOnly: true, mention: true },
    { id: "security", label: "Security", dot: safetyDot },
    { id: "holders", label: "Holders" },
    ...(listed ? [] : [{ id: "trades", label: "Trades" }]),
    { id: "tools", label: "Tools", count: activeAlertsCount },
  ];

  return createPortal(
    <div className={`tt-coin-layer is-fullscreen ${resizing ? "is-resizing" : ""}`} role="presentation">
      <section className="tt-coin-sheet is-fullscreen" role="dialog" aria-modal="true" aria-label={`${coin.name} full-screen page`}>
        <header className="tt-coin-head">
          <button type="button" className="tt-coin-icon-btn" onClick={onClose} aria-label="Back" title="Back (Esc)">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>

          <div className="tt-coin-id">
            <CoinLogo src={image} symbol={coin.symbol} alt="" className="tt-coin-logo" fallbackClassName="tt-coin-logo is-fallback" />
            <div className="tt-coin-id-text">
              <h2>
                <span className="tt-coin-name">{coin.name}</span>
                {ttLaunch && <span className="tt-tt-launch-badge is-detail" title="Launched on TrenchTalk">TT Launch</span>}
              </h2>
              <span className="tt-coin-submeta">
                {"$"}{coin.symbol}
                {coin.chainId ? ` · ${chainLabel(coin.chainId)}` : ""}
                {coin.protocol && !listed ? ` · ${coin.protocol}` : ""}
              </span>
            </div>
          </div>

          <div className={`tt-coin-head-ticker ${flash}`}>
            <strong>{fmtMoney(m.marketCapOrFdv) !== "—" ? fmtMoney(m.marketCapOrFdv) : fmtPrice(m.priceUsd)}</strong>
            <ChangePill value={m.priceChange24h} />
          </div>

          <div className="tt-coin-head-actions">
            <span className={`tt-coin-watching ${watching ? "is-live" : ""}`} title="People viewing this coin right now">
              <span className="tt-coin-watching-dot" aria-hidden="true" />
              {watching == null ? "—" : fmtCount(watching)}<small> watching</small>
            </span>

            <button
              type="button"
              className={`tt-coin-icon-btn is-sm ${isPinned ? "is-pinned" : ""}`}
              onClick={togglePin}
              aria-pressed={isPinned}
              title={isPinned ? "Pinned on quick watchlist" : "Pin to quick watchlist"}
              aria-label={isPinned ? "Unpin coin" : "Pin coin"}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill={isPinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8L12 3.2Z" /></svg>
            </button>

            <button type="button" className="tt-coin-icon-btn is-sm" onClick={openShareCard} title="Generate shareable Trench Card PNG" aria-label="Share card">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" /><path d="m16 6-4-4-4 4" /><path d="M12 2v13" /></svg>
            </button>

            <button type="button" className={`tt-coin-icon-btn is-sm is-desktop-only ${showShortcuts ? "is-active" : ""}`} onClick={() => setShowShortcuts((v) => !v)} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">
              <span className="tt-coin-qmark">?</span>
            </button>

            <button type="button" className={`tt-coin-icon-btn is-sm is-desktop-only ${focusMode ? "is-active" : ""}`} onClick={() => setFocusMode((v) => !v)} title="Focus Mode (F)" aria-label="Toggle focus mode">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
            </button>

            <button type="button" className={`tt-coin-chat-tog is-desktop-only ${desktopChatVisible ? "is-on" : ""}`} onClick={() => { setFocusMode(false); setChatOpen((v) => !v); }} title="Toggle Global Chat (C)">
              <TTIcon size={15} stroke="currentColor" strokeWidth={6.5} />
              <span>Chat</span>
              <MentionDot match={coinMentioned} className="is-inline" />
            </button>
          </div>
        </header>

        <nav className="tt-coin-tabs" role="tablist" aria-label="Coin sections">
          {navItems.map((it) => (
            <button
              key={it.id}
              type="button"
              role="tab"
              aria-selected={tab === it.id}
              className={`tt-coin-tabbtn ${it.mobileOnly ? "is-mobile-only" : ""} ${tab === it.id ? "is-on" : ""}`}
              onClick={() => setTab(it.id)}
            >
              {it.id === "chat" && <TTIcon size={14} stroke="currentColor" strokeWidth={7} className="tt-coin-tab-mark" />}
              <span>{it.label}</span>
              {it.dot && <i className={`tt-tab-dot ${it.dot}`} aria-hidden="true" />}
              {it.count > 0 && <em className="tt-tab-count">{it.count}</em>}
              {it.mention && tab !== "chat" && <MentionDot match={coinMentioned} className="is-inline" />}
            </button>
          ))}
        </nav>

        <div
          className={`tt-coin-body ${desktopChatVisible ? "has-chat" : "no-chat"}`}
          data-tab={tab}
          style={{ "--tt-chat-w": `${chatWidth}px` }}
        >
          <div className="tt-coin-main">
            <div className="tt-coin-main-inner">
              {effectiveLeftTab === "overview" && (
                <>
                  <div className="tt-coin-terminal">
                    <div className="tt-coin-hero">
                      <div className={`tt-coin-price ${flash}`}>
                        <strong>{fmtPrice(shownPrice)}</strong>
                        {hover ? (
                          <><ChangePill value={hoverChange} /><span className="tt-coin-when">{fmtWhen(hover.time, intraday)}</span></>
                        ) : (
                          <>
                            <ChangePill value={m.priceChange24h} label="24h" />
                            {m.priceChange1h != null && <span className="tt-coin-1h"><ChangePill value={m.priceChange1h} label="1h" /></span>}
                            <span className="tt-coin-livebadge"><i aria-hidden="true" />Live</span>
                          </>
                        )}
                      </div>
                      <div className="tt-coin-subprice">
                        {(mcFactor || m.marketCapOrFdv) && <span>{valuationLabel} <b>{fmtMoney(shownMc)}</b></span>}
                        {hover?.volume > 0 && <span>Vol <b>{fmtMoney(hover.volume)}</b></span>}
                        {address && (
                          <button type="button" className="tt-hero-ca" onClick={copyCa} title={address}>
                            <span>{copied ? "Copied CA!" : `${address.slice(0, 5)}…${address.slice(-4)}`}</span>
                            {copied
                              ? <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                              : <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="tt-coin-chart-wrap">
                      <CoinChart
                        key={`${coin.source}:${coin.mint}`}
                        coin={coin}
                        onHover={onHover}
                        frame={frame}
                        onFrameChange={setFrame}
                        athPrice={athData?.athPrice || null}
                        atlPrice={athData?.atlPrice || null}
                        entryPrice={entryPrice}
                      />
                    </div>
                  </div>

                  <AthAtlBar coin={coin} athData={athData} loading={athLoading} />

                  <dl className="tt-coin-stats">
                    {tiles.map((tile) => (
                      <div key={tile.id} className={`tt-coin-stat is-${tile.id}`}>
                        <dt>{tile.label}</dt>
                        <dd>{tile.value}</dd>
                        {tile.bar != null && <span className="tt-coin-bsbar" aria-label={`${tile.bar}% buys`}><i style={{ width: `${tile.bar}%` }} /></span>}
                        {tile.sub && <small>{tile.sub}</small>}
                      </div>
                    ))}
                  </dl>

                  <div className="tt-intel-split">
                    <TrenchScoreCard scoreData={trenchScore} loading={safety === undefined && !!contractKind(coin)} />
                    <SentimentPulseCard coinKey={key} symbol={coin.symbol || "coin"} chatStats={chatStats} onDraftCall={onDraftCallFromSentiment} />
                  </div>

                  <MomentumMatrix coin={coin} />

                  <div className="tt-overview-sec-wrap">
                    <SafetyPanel coin={coin} safety={safety} holders={holders} expanded={false} />
                    <button type="button" className="tt-jump-btn" onClick={() => setTab("security")}>
                      View full security audit &amp; all risk flags →
                    </button>
                  </div>

                  {!listed && (
                    <div className="tt-overview-sec-wrap">
                      <LiveTradesTape coin={coin} compact />
                      <button type="button" className="tt-jump-btn" onClick={() => setTab("trades")}>
                        Open full swap tape &amp; slippage calculator →
                      </button>
                    </div>
                  )}
                </>
              )}

              {effectiveLeftTab === "security" && (
                <>
                  <TrenchScoreCard scoreData={trenchScore} loading={safety === undefined && !!contractKind(coin)} />
                  <SafetyPanel coin={coin} safety={safety} holders={holders} expanded />
                </>
              )}

              {effectiveLeftTab === "holders" && (
                <BubblesPanel key={key} coin={coin} safety={safety} holders={holders} />
              )}

              {effectiveLeftTab === "trades" && !listed && (
                <>
                  <SlippageEstimator coin={coin} solPrice={solPrice} />
                  <LiveTradesTape coin={coin} />
                </>
              )}

              {effectiveLeftTab === "tools" && (
                <>
                  <div className="tt-tools-premium-wrap"><CoinPremiumBar coin={coin} /></div>
                  <div className="tt-intel-split">
                    <MoonMathCard coin={coin} athData={athData} solPrice={solPrice} />
                    <BagTrackerCard coinKey={key} coin={coin} onEntryPriceChange={setEntryPrice} />
                  </div>
                  <div className="tt-intel-split">
                    <PriceAlertsCard
                      coinKey={key}
                      coin={coin}
                      alerts={alerts}
                      onAlertsChange={updateAlerts}
                      chimeOn={chimeOn}
                      onChimeToggle={toggleChime}
                    />
                    {!listed && <SlippageEstimator coin={coin} solPrice={solPrice} />}
                  </div>
                  <BenchmarkNotesCard coinKey={key} coin={coin} />
                </>
              )}

              <div className="tt-coin-info">
                {ttLaunch && (ttLaunch.description || ttLaunch.creatorHandle || ttLaunch.creatorName) && (
                  <p className="tt-tt-launch-note">
                    {ttLaunch.description}
                    {ttLaunch.description && (ttLaunch.creatorHandle || ttLaunch.creatorName) ? " · " : ""}
                    {(ttLaunch.creatorHandle || ttLaunch.creatorName) ? `Launched on TrenchTalk by ${ttLaunch.creatorHandle ? `@${ttLaunch.creatorHandle}` : ttLaunch.creatorName}` : ""}
                  </p>
                )}
                <p className="tt-coin-source">
                  Data aggregated natively from {listed ? "CoinGecko market feeds" : "DEX Screener, GeckoTerminal, RugCheck & GoPlus"}. All external links removed. Data may be delayed — not financial advice.
                </p>
              </div>
            </div>
          </div>

          {desktopChatVisible && (
            <div className="tt-coin-resize" role="separator" aria-orientation="vertical" aria-label="Resize chat rail" onPointerDown={startResize} />
          )}

          <aside className="tt-coin-side" data-part="chat">
            <CoinChat
              key={key}
              coinKey={key}
              symbol={coin.symbol || "coin"}
              uid={uid}
              coinAddress={coin.mint || coin.coinId || ""}
              coinChain={coin.source === "coingecko" ? "coingecko" : coin.chainId || ""}
              livePrice={m.priceUsd}
              liveMc={m.marketCapOrFdv}
              valuationLabel={valuationLabel}
              onSentimentStats={setChatStats}
              onCollapseChat={() => setChatOpen(false)}
              externalDraft={draftForChat}
              onExternalDraftConsumed={() => setDraftForChat(null)}
            />
          </aside>
        </div>

        {showShortcuts && (
          <div className="tt-coin-pop-backdrop" onClick={() => setShowShortcuts(false)}>
            <div className="tt-coin-pop" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
              <header><strong>Keyboard shortcuts</strong><button type="button" onClick={() => setShowShortcuts(false)} aria-label="Close">×</button></header>
              <ul>
                <li><kbd>1</kbd>–<kbd>6</kbd><span>Switch chart timeframe</span></li>
                <li><kbd>C</kbd><span>Toggle Global Chat</span></li>
                <li><kbd>F</kbd><span>Toggle Focus Mode</span></li>
                <li><kbd>S</kbd><span>Security &amp; risk audit</span></li>
                <li><kbd>B</kbd><span>Holder map &amp; whales</span></li>
                <li><kbd>T</kbd><span>Live swap tape</span></li>
                <li><kbd>?</kbd><span>Show/hide this menu</span></li>
                <li><kbd>Esc</kbd><span>Close modal / exit page</span></li>
              </ul>
            </div>
          </div>
        )}

        {shareOpen && (
          <div className="tt-coin-pop-backdrop" onClick={() => setShareOpen(false)}>
            <div className="tt-coin-pop is-share" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share Trench Card">
              <header><strong>Trench Card snapshot</strong><button type="button" onClick={() => setShareOpen(false)} aria-label="Close">×</button></header>
              {shareBusy ? (
                <p className="tt-intel-empty">Rendering PNG card…</p>
              ) : shareUrl ? (
                <>
                  <img src={shareUrl} alt={`TrenchTalk snapshot for $${coin.symbol}`} className="tt-share-preview" />
                  <div className="tt-share-actions">
                    <button type="button" className="tt-primary-mini" onClick={handleCopyCard}>Copy image</button>
                    <button type="button" className="tt-mini-btn" onClick={handleDownloadCard}>Download PNG</button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}
