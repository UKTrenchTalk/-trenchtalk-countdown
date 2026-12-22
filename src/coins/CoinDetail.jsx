// out32 / TC-49: coin detail sheet. Live price hero driven by the chart crosshair, stats strip (MC/FDV, volume,
// liquidity, holders, buys/sells, age, contract), live "watching" count, and a Global Chat per coin.
// Phones: Chart | Chat | Bubbles | Info tabs (full screen). Desktop: chart (or Bubblemaps) + stats + tools on the left, live chat on the right.
// TC-51: black trading-terminal chart card, TrenchTalk-mark chat icon, Bubblemaps view, Quick Tools row (DEX Screener lives here,
// not on the cards) and a live safety check.
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase.js";
import CoinChart from "./CoinChart.jsx";
import CoinLogo from "./CoinLogo.jsx"; // TC-108
import CoinChat from "./CoinChat.jsx";
import { markMentionsRead, useUnreadMentions } from "../mentions/mentionService.js"; // TC-54
import { MentionDot } from "../mentions/MentionPicker.jsx";
import { BubblesPanel, QuickTools, SafetyCard } from "./CoinTools.jsx";
import { contractKind, loadSafety } from "./coinTools.js";
import { TTIcon } from "../components/TTLogo.jsx";
import { refreshCoin, chainLabel, coinKey, loadHolders } from "./coinData.js";
import { countViewers, startPresence } from "./coinChat.js";
import { fmtMoney, fmtPrice, fmtChange, fmtAge } from "./format.js";
import "./coins.css";
import { CoinPremiumBar } from "../premium/CoinTools.jsx"; // TC-46
import { useTrenchTalkLaunches, findLaunch } from "../create/trenchtalkLaunches.js"; // TC-59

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

export default function CoinDetail({ coin: initial, onClose }) {
  const [coin, setCoin] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState(initial?.openTab === "chat" ? "chat" : "chart"); // phones only
  const [hover, setHover] = useState(null);
  const [holders, setHolders] = useState(undefined); // undefined = loading, null = not available
  const [safetyState, setSafetyState] = useState({ key: "", value: undefined });
  const [viewers, setViewers] = useState(null);
  const [flash, setFlash] = useState("");
  const uid = useUid();
  const key = coinKey(initial);
  const ttLaunch = findLaunch(useTrenchTalkLaunches(), initial); // TC-59: "Launched on TrenchTalk"
  // TC-54: opening this coin's chat (always visible on desktop, the Chat tab on phones) clears its @mention dots.
  const mentions = useUnreadMentions();
  const coinMentioned = (n) => n.surface === "coin" && n.coinKey === key;
  useEffect(() => {
    if (!mentions.some(coinMentioned)) return;
    const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 751px)").matches;
    if (wide || tab === "chat") markMentionsRead(coinMentioned);
  }, [mentions, tab, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    const load = () => refreshCoin(initial).then(next => {
      if (!live || !next) return;
      setCoin((prev) => {
        const a = prev?.market?.priceUsd; const b = next?.market?.priceUsd;
        if (a && b && a !== b) { setFlash(b > a ? "is-tick-up" : "is-tick-down"); setTimeout(() => setFlash(""), 900); }
        return next;
      });
    });
    load();
    const timer = setInterval(load, 30_000);
    return () => { live = false; clearInterval(timer); };
  }, [initial]);

  useEffect(() => {
    const controller = new AbortController();
    loadHolders(initial, { signal: controller.signal }).then((h) => { if (!controller.signal.aborted) setHolders(h); });
    return () => controller.abort();
  }, [initial]);

  // Safety check: undefined = loading, null = not covered / failed.
  const safety = !contractKind(initial) ? null : safetyState.key === key ? safetyState.value : undefined;
  useEffect(() => {
    if (!contractKind(initial)) return undefined;
    const controller = new AbortController();
    loadSafety(initial, { signal: controller.signal }).then((value) => { if (!controller.signal.aborted) setSafetyState({ key, value }); });
    return () => controller.abort();
  }, [initial, key]);

  // Presence: heartbeat while open (signed-in), and poll the 90s-active viewer count for everyone.
  useEffect(() => (uid ? startPresence(key, uid) : undefined), [key, uid]);
  useEffect(() => {
    let live = true;
    const poll = () => countViewers(key).then((n) => { if (live) setViewers(n); }).catch(() => {});
    const first = setTimeout(poll, uid ? 1200 : 0);
    const timer = setInterval(poll, 30_000);
    return () => { live = false; clearTimeout(first); clearInterval(timer); };
  }, [key, uid]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  const onHover = useCallback((point) => setHover(point), []);

  const m = coin.market || {};
  const listed = coin.source === "coingecko";
  const address = listed ? "" : coin.mint;
  const image = coin.imageUrl || m.imageUrl || ttLaunch?.imageUrl || null;
  const mcFactor = m.marketCapOrFdv && m.priceUsd ? m.marketCapOrFdv / m.priceUsd : null;
  const valuationLabel = m.valuationType === "FDV" ? "FDV" : "MC";
  const shownPrice = hover ? hover.price : m.priceUsd;
  const shownMc = mcFactor && shownPrice ? shownPrice * mcFactor : m.marketCapOrFdv;
  const hoverChange = hover && hover.open ? ((hover.price - hover.open) / hover.open) * 100 : null;
  const watching = viewers == null ? null : Math.max(viewers, uid ? 1 : 0);

  const copy = async () => {
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* ignore */ }
  };

  const buys = m.buys24h || 0; const sells = m.sells24h || 0;
  const buyPct = buys + sells ? Math.round((buys / (buys + sells)) * 100) : null;
  const age = fmtAge(m.pairCreatedAt);
  const tiles = [
    { id: "mc", label: m.valuationType === "FDV" ? "FDV" : "Market cap", value: fmtMoney(m.marketCapOrFdv), sub: m.fdv && m.valuationType === "MC" && Math.abs(m.fdv - m.marketCapOrFdv) / m.fdv > 0.01 ? `FDV ${fmtMoney(m.fdv)}` : coin.marketCapRank ? `Rank #${coin.marketCapRank}` : null },
    { id: "vol", label: "24h volume", value: fmtMoney(m.volume24h) },
    { id: "liq", label: "Liquidity", value: listed ? "—" : fmtMoney(m.liquidity) },
    { id: "holders", label: "Holders", value: holders === undefined ? <span className="tt-coin-skel-text" /> : holders ? fmtCount(holders.count) : "—", sub: holders?.top10 != null ? `Top 10 hold ${holders.top10.toFixed(1)}%` : null },
    { id: "txns", label: "24h txns", value: m.txns24h ? fmtCount(m.txns24h) : "—", bar: buyPct, sub: buyPct != null ? `${fmtCount(buys)} buys · ${fmtCount(sells)} sells` : null },
    { id: "age", label: age ? "Age" : "Chain", value: age || chainLabel(coin.chainId) || "—", sub: age ? chainLabel(coin.chainId) : null }
  ];

  const links = [
    !listed && coin.pool && m.network && { label: "GeckoTerminal", href: `https://www.geckoterminal.com/${m.network}/pools/${coin.pool}` },
    ...(coin.links?.websites || []).slice(0, 1).map(w => ({ label: "Website", href: w.url })),
    ...(coin.links?.socials || []).filter(s => /^(twitter|x|telegram)$/i.test(s.type)).slice(0, 2).map(s => ({ label: /telegram/i.test(s.type) ? "Telegram" : "X", href: s.url })),
    // TC-59: TrenchTalk launches always link to Pump.fun + Solscan, even before DexScreener indexes them.
    ttLaunch && address && { label: "Pump.fun", href: `https://pump.fun/coin/${address}` },
    ttLaunch && address && { label: "Solscan", href: `https://solscan.io/token/${address}` }
  ].filter(link => link && /^https:\/\//.test(link.href));

  const intraday = !listed;
  return createPortal(
    <div className="tt-coin-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="tt-coin-sheet" role="dialog" aria-modal="true" aria-label={`${coin.name} chart, stats and chat`}>
        <header className="tt-coin-head">
          <button type="button" className="tt-coin-icon-btn" onClick={onClose} aria-label="Back">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <div className="tt-coin-id">
            <CoinLogo src={image} symbol={coin.symbol} alt="" className="tt-coin-logo" fallbackClassName="tt-coin-logo is-fallback" />
            <div>
              <h2>{coin.name}{ttLaunch && <span className="tt-tt-launch-badge is-detail" title="Launched on TrenchTalk">Launched on TrenchTalk</span>}</h2>
              <span>${coin.symbol}{coin.chainId ? ` · ${chainLabel(coin.chainId)}` : ""}{coin.protocol && !listed ? ` · ${coin.protocol}` : ""}</span>
            </div>
          </div>
          <span className={`tt-coin-watching ${watching ? "is-live" : ""}`} title="People viewing this coin right now">
            <span className="tt-coin-watching-dot" aria-hidden="true" />
            {watching == null ? "—" : fmtCount(watching)}<small> watching</small>
          </span>
        </header>

        <nav className="tt-coin-tabs" role="tablist" aria-label="Coin sections">
          {[["chart", "Chart"], ["chat", "Chat"], ["bubbles", "Bubbles"], ["info", "Info"]].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
              {id === "chat" && <TTIcon size={15} stroke="currentColor" strokeWidth={7} className="tt-coin-tab-mark" />}{label}{id === "chat" && tab !== "chat" && <MentionDot match={coinMentioned} className="is-inline" />}
            </button>
          ))}
        </nav>

        <div className="tt-coin-body" data-tab={tab}>
          <div className="tt-coin-main">
            <div className="tt-coin-view" role="group" aria-label="Left panel view">
              <button type="button" className={tab !== "bubbles" ? "is-on" : ""} aria-pressed={tab !== "bubbles"} onClick={() => setTab("chart")}>Chart</button>
              <button type="button" className={tab === "bubbles" ? "is-on" : ""} aria-pressed={tab === "bubbles"} onClick={() => setTab("bubbles")}>Bubblemaps</button>
            </div>

            <div data-part="chart"><CoinPremiumBar coin={coin} /></div>
            <div className="tt-coin-terminal" data-part="chart">
              <div className="tt-coin-hero">
                <div className={`tt-coin-price ${flash}`}>
                  <strong>{fmtPrice(shownPrice)}</strong>
                  {hover
                    ? <><ChangePill value={hoverChange} /><span className="tt-coin-when">{fmtWhen(hover.time, intraday)}</span></>
                    : <><ChangePill value={m.priceChange24h} label="24h" />{m.priceChange1h != null && <span className="tt-coin-1h"><ChangePill value={m.priceChange1h} label="1h" /></span>}<span className="tt-coin-livebadge"><i aria-hidden="true" />Live</span></>}
                </div>
                <div className="tt-coin-subprice">
                  {mcFactor || m.marketCapOrFdv ? <span>{valuationLabel} <b>{fmtMoney(shownMc)}</b></span> : null}
                  {hover?.volume > 0 && <span>Vol <b>{fmtMoney(hover.volume)}</b></span>}
                </div>
              </div>
              <div className="tt-coin-chart-wrap"><CoinChart key={`${coin.source}:${coin.mint}`} coin={coin} onHover={onHover} /></div>
            </div>

            <div data-part="bubbles"><BubblesPanel key={key} coin={coin} safety={safety} /></div>

            <dl className="tt-coin-stats" data-part="stats">
              {tiles.map(tile => (
                <div key={tile.id} className={`tt-coin-stat is-${tile.id}`}>
                  <dt>{tile.label}</dt>
                  <dd>{tile.value}</dd>
                  {tile.bar != null && <span className="tt-coin-bsbar" aria-label={`${tile.bar}% buys`}><i style={{ width: `${tile.bar}%` }} /></span>}
                  {tile.sub && <small>{tile.sub}</small>}
                </div>
              ))}
              {address && (
                <div className="tt-coin-stat is-ca">
                  <dt>Contract</dt>
                  <dd><button type="button" className="tt-coin-copy" onClick={copy} title={address}>
                    <span>{`${address.slice(0, 5)}…${address.slice(-5)}`}</span>
                    {copied
                      ? <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                      : <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>}
                  </button></dd>
                  <small>{copied ? "Copied" : "Tap to copy"}</small>
                </div>
              )}
            </dl>

            <div data-part="stats" className="tt-coin-research">
              <QuickTools coin={coin} />
              <SafetyCard coin={coin} safety={safety} />
            </div>

            <div className="tt-coin-info" data-part="info">
              {ttLaunch && (ttLaunch.description || ttLaunch.creatorHandle || ttLaunch.creatorName) && (
                <p className="tt-tt-launch-note">{ttLaunch.description}{ttLaunch.description && (ttLaunch.creatorHandle || ttLaunch.creatorName) ? " · " : ""}{(ttLaunch.creatorHandle || ttLaunch.creatorName) ? `Launched on TrenchTalk by ${ttLaunch.creatorHandle ? `@${ttLaunch.creatorHandle}` : ttLaunch.creatorName}` : ""}</p>
              )}
              {links.length > 0 && <div className="tt-coin-links">{links.map(link => <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">{link.label} ↗</a>)}</div>}
              <p className="tt-coin-source">Data: {listed ? "CoinGecko" : "DEX Screener · charts & holders by GeckoTerminal · safety by RugCheck / GoPlus"}. Third-party data, can be delayed or wrong. Not financial advice.</p>
            </div>
          </div>

          <aside className="tt-coin-side" data-part="chat">
            <CoinChat key={key} coinKey={key} symbol={coin.symbol || "coin"} uid={uid} coinAddress={coin.mint || coin.coinId || ""} coinChain={coin.source === "coingecko" ? "coingecko" : coin.chainId || ""} />
          </aside>
        </div>
      </section>
    </div>,
    document.body
  );
}
