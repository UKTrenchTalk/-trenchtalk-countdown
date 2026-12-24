// TC-111: Modular trench-trader native intelligence & interactive calculators for the full-screen coin page.
// Zero fake data, zero external links, localStorage-persisted state for personal bags/alerts/votes/notes.
import { useEffect, useMemo, useState } from "react";
import { loadTrades } from "./coinData.js";
import { fmtChange, fmtMoney, fmtPrice } from "./format.js";

const safeRead = (k, fallback) => {
  try {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
};
const safeWrite = (k, val) => {
  try { localStorage.setItem(k, JSON.stringify(val)); } catch { /* ignore */ }
};

function fmtDateShort(sec) {
  if (!sec || !Number.isFinite(sec)) return null;
  const d = new Date(sec * 1000);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
}

function fmtAgoMs(ms, now) {
  if (!ms) return "—";
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** Optional Web Audio chime when a live price/MC target alert triggers. */
export function playAlertChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
    osc.frequency.setValueAtTime(1046, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.44);
    setTimeout(() => ctx.close?.().catch(() => {}), 550);
  } catch { /* ignore */ }
}

/* ------------------------------- 1. ATH / ATL Range Bar ------------------------------- */
export function AthAtlBar({ coin, athData, loading }) {
  const m = coin?.market || {};
  const price = Number(m.priceUsd) || 0;
  const mcFactor = m.marketCapOrFdv && m.priceUsd ? m.marketCapOrFdv / m.priceUsd : null;
  const valLbl = m.valuationType === "FDV" ? "FDV" : "MC";

  if (loading && !athData) {
    return (
      <section className="tt-intel-card tt-ath-card" aria-label="All-time high and low" aria-busy="true">
        <div className="tt-ath-skel" />
      </section>
    );
  }
  if (!athData || !athData.athPrice || !athData.atlPrice) {
    return (
      <section className="tt-intel-card tt-ath-card" aria-label="All-time high and low">
        <header className="tt-intel-head"><strong>ATH / ATL range</strong><span>History unavailable for this pool</span></header>
      </section>
    );
  }

  const effectiveAth = Math.max(athData.athPrice, price || 0);
  const effectiveAtl = price > 0 ? Math.min(athData.atlPrice, price) : athData.atlPrice;
  const fromAthPct = price > 0 ? ((price - effectiveAth) / effectiveAth) * 100 : null;
  const fromAtlPct = price > 0 && effectiveAtl > 0 ? ((price - effectiveAtl) / effectiveAtl) * 100 : null;
  const posPct = price > 0 && effectiveAth > effectiveAtl
    ? Math.max(0, Math.min(100, ((price - effectiveAtl) / (effectiveAth - effectiveAtl)) * 100))
    : 50;
  const athMc = mcFactor ? effectiveAth * mcFactor : null;
  const atlMc = mcFactor ? effectiveAtl * mcFactor : null;

  return (
    <section className="tt-intel-card tt-ath-card" aria-label="All-time high and all-time low">
      <header className="tt-intel-head">
        <strong>ATH / ATL range</strong>
        <span className="tt-intel-sub">{athData.rangeLabel}</span>
      </header>
      <div className="tt-ath-row">
        <div className="tt-ath-end is-low">
          <small>ATL{fmtDateShort(athData.atlTime) ? ` · ${fmtDateShort(athData.atlTime)}` : ""}</small>
          <strong>{fmtPrice(effectiveAtl)}</strong>
          <span>
            {atlMc ? `${valLbl} ${fmtMoney(atlMc)}` : ""}
            {fromAtlPct != null && <em className="is-up"> {fromAtlPct >= 1000 ? `${(fromAtlPct / 100).toFixed(1)}×` : `+${fromAtlPct.toFixed(fromAtlPct >= 100 ? 0 : 1)}%`}</em>}
          </span>
        </div>
        <div className="tt-ath-mid">
          <span className="tt-ath-pos-label">{Math.round(posPct)}% of range</span>
          <div className="tt-ath-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(posPct)} aria-label="Current position between ATL and ATH">
            <div className="tt-ath-fill" style={{ width: `${posPct}%` }} />
            <i className="tt-ath-dot" style={{ left: `${posPct}%` }} />
          </div>
          <span className="tt-ath-now">Now {fmtPrice(price)}{mcFactor && price ? ` · ${fmtMoney(price * mcFactor)} ${valLbl}` : ""}</span>
        </div>
        <div className="tt-ath-end is-high">
          <small>ATH{fmtDateShort(athData.athTime) ? ` · ${fmtDateShort(athData.athTime)}` : ""}</small>
          <strong>{fmtPrice(effectiveAth)}</strong>
          <span>
            {athMc ? `${valLbl} ${fmtMoney(athMc)}` : ""}
            {fromAthPct != null && <em className={fromAthPct >= -0.5 ? "is-up" : "is-down"}> {fromAthPct >= -0.05 ? "At ATH!" : `${fromAthPct.toFixed(1)}%`}</em>}
          </span>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------- 2. Composite Trench Score ------------------------------- */
export function TrenchScoreCard({ scoreData, loading }) {
  const [open, setOpen] = useState(false);
  if (!scoreData && loading) {
    return (
      <section className="tt-intel-card tt-score-card" aria-busy="true">
        <header className="tt-intel-head"><strong>Trench Score</strong><span>Calculating…</span></header>
      </section>
    );
  }
  if (!scoreData) return null;
  return (
    <section className={`tt-intel-card tt-score-card is-${scoreData.tone}`} aria-label="Composite Trench Score">
      <button type="button" className="tt-score-top" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <div className={`tt-score-badge is-${scoreData.tone}`}>
          <strong>{scoreData.grade}</strong>
          <small>{scoreData.score}/100</small>
        </div>
        <div className="tt-score-meta">
          <strong>Trench Score</strong>
          <span>Weighted score from {scoreData.factors.length} live on-chain signals</span>
          <div className="tt-score-mini-bar"><i style={{ width: `${scoreData.score}%` }} /></div>
        </div>
        <span className="tt-score-toggle">{open ? "Hide" : "Breakdown"}</span>
      </button>
      {open && (
        <div className="tt-score-factors">
          {scoreData.factors.map((f) => (
            <div key={f.id} className="tt-score-factor">
              <div className="tt-sf-line">
                <b>{f.label}</b>
                <small>{f.detail}</small>
                <span className={`is-${f.tone}`}>{f.pct}/100</span>
              </div>
              <div className="tt-sf-track"><i className={`is-${f.tone}`} style={{ width: `${Math.max(4, f.pct)}%` }} /></div>
            </div>
          ))}
          <p className="tt-intel-note">Transparent composite metric — never financial advice.</p>
        </div>
      )}
    </section>
  );
}

/* ------------------------------- 3. Multi-Timeframe Momentum Matrix ------------------------------- */
export function MomentumMatrix({ coin }) {
  const m = coin?.market || {};
  const frames = [
    { key: "m5", label: "5m", chg: m.priceChange5m, stats: m.txns?.m5 },
    { key: "h1", label: "1h", chg: m.priceChange1h, stats: m.txns?.h1 },
    { key: "h6", label: "6h", chg: m.priceChange6h, stats: m.txns?.h6 },
    { key: "h24", label: "24h", chg: m.priceChange24h, stats: m.txns?.h24 },
  ].filter((f) => f.chg != null || (f.stats && (f.stats.txns > 0 || f.stats.volume > 0)));
  if (!frames.length) return null;

  return (
    <section className="tt-intel-card" aria-label="Multi-timeframe momentum">
      <header className="tt-intel-head">
        <strong>Momentum matrix</strong>
        <span className="tt-intel-sub">Price delta · buy/sell flow · volume</span>
      </header>
      <div className="tt-mom-grid">
        {frames.map((f) => {
          const buys = f.stats?.buys || 0;
          const sells = f.stats?.sells || 0;
          const tot = buys + sells;
          const buyPct = tot ? Math.round((buys / tot) * 100) : null;
          const chgText = fmtChange(f.chg);
          return (
            <div key={f.key} className="tt-mom-cell">
              <div className="tt-mom-top">
                <span className="tt-mom-tf">{f.label}</span>
                <b className={f.chg == null ? "" : Number(f.chg) >= 0 ? "is-up" : "is-down"}>{chgText || "—"}</b>
              </div>
              {buyPct != null && (
                <div className="tt-mom-bar" aria-label={`${buyPct}% buys`}><i style={{ width: `${buyPct}%` }} /></div>
              )}
              <div className="tt-mom-foot">
                <span>{tot ? `${buys}B / ${sells}S` : "No txns"}</span>
                {f.stats?.volume > 0 && <b>{fmtMoney(f.stats.volume)}</b>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------- 4. Live Recent Trades / Swap Tape ------------------------------- */
export function LiveTradesTape({ coin, compact = false }) {
  const [trades, setTrades] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all"); // all | buy | sell | whale
  const [copied, setCopied] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const canLoad = coin?.source !== "coingecko" && !!coin?.pool && !!coin?.mint;

  const fetchNow = async (force = false) => {
    if (!canLoad) return;
    setLoading(true);
    setError("");
    try {
      const rows = await loadTrades(coin, { force });
      setTrades(rows);
      setNow(Date.now());
    } catch (err) {
      setError(/rate/.test(err?.message || "") ? "Trade feed rate-limited — tap refresh in a moment." : "Recent trades unavailable right now.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!canLoad) return undefined;
    let alive = true;
    setLoading(true);
    setError("");
    loadTrades(coin)
      .then((rows) => { if (alive) { setTrades(rows); setNow(Date.now()); setLoading(false); } })
      .catch((err) => {
        if (!alive) return;
        setLoading(false);
        setError(/rate/.test(err?.message || "") ? "Trade feed busy — try refreshing shortly." : "Recent trades unavailable.");
      });
    const t = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadTrades(coin).then((rows) => { if (alive) { setTrades(rows); setNow(Date.now()); } }).catch(() => {});
      }
    }, 35_000);
    return () => { alive = false; clearInterval(t); };
  }, [coin?.mint, coin?.pool, coin?.source]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const base = filter === "whale" ? trades.filter((t) => t.usd >= 500) : filter === "all" ? trades : trades.filter((t) => t.kind === filter);
    return compact ? base.slice(0, 8) : base.slice(0, 40);
  }, [trades, filter, compact]);

  const maxUsd = useMemo(() => Math.max(100, ...filtered.map((t) => t.usd)), [filtered]);
  const copyWallet = (w) => {
    if (!w) return;
    try { navigator.clipboard.writeText(w).then(() => { setCopied(w); setTimeout(() => setCopied(""), 1200); }).catch(() => {}); } catch { /* ignore */ }
  };

  if (!canLoad) return null;

  return (
    <section className={`tt-intel-card tt-tape-card ${compact ? "is-compact" : ""}`} aria-label="Live recent trades">
      <header className="tt-intel-head">
        <div>
          <strong>Live swap tape</strong>
          <span className="tt-intel-sub">{trades.length ? `${trades.length} recent on-chain swaps` : "Latest pool transactions"}</span>
        </div>
        <button type="button" className="tt-mini-btn" onClick={() => fetchNow(true)} disabled={loading}>
          {loading ? "Loading…" : "Refresh"}
        </button>
      </header>

      <div className="tt-pill-scroll" role="tablist" aria-label="Filter trades">
        {[["all", "All"], ["buy", "Buys"], ["sell", "Sells"], ["whale", "Whales $500+"]].map(([id, lbl]) => (
          <button key={id} type="button" role="tab" aria-selected={filter === id} className={`tt-fpill is-${id} ${filter === id ? "is-on" : ""}`} onClick={() => setFilter(id)}>
            {lbl}
          </button>
        ))}
      </div>

      {error && !trades.length && <p className="tt-intel-empty">{error}</p>}
      {!error && loading && !trades.length && <div className="tt-tape-skel">{Array.from({ length: 5 }, (_, i) => <span key={i} />)}</div>}
      {!loading && !error && !filtered.length && <p className="tt-intel-empty">No {filter === "all" ? "" : `${filter} `}swaps in the latest batch.</p>}

      {filtered.length > 0 && (
        <div className="tt-tape-list">
          <div className="tt-tape-head"><span>Side</span><span>Size</span><span>Price</span><span>Trader</span><span>Age</span></div>
          {filtered.map((t) => (
            <div key={t.id} className={`tt-tape-row is-${t.kind}`}>
              <i className="tt-tape-bar" style={{ width: `${Math.max(4, Math.round((t.usd / maxUsd) * 100))}%` }} aria-hidden="true" />
              <span className={`tt-tape-side is-${t.kind}`}>{t.kind === "buy" ? "BUY" : "SELL"}{t.usd >= 1000 ? " 🐳" : ""}</span>
              <b className="tt-tape-usd">{fmtMoney(t.usd)}</b>
              <span className="tt-tape-price">{t.priceUsd ? fmtPrice(t.priceUsd) : "—"}</span>
              <button type="button" className="tt-tape-wallet" onClick={() => copyWallet(t.wallet)} title={t.wallet}>
                {copied === t.wallet ? "Copied" : t.wallet ? `${t.wallet.slice(0, 4)}…${t.wallet.slice(-3)}` : "—"}
              </button>
              <time>{fmtAgoMs(t.timeMs, now)}</time>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------- 5. Moon Math / Profit Simulator ------------------------------- */
export function MoonMathCard({ coin, athData, solPrice }) {
  const m = coin?.market || {};
  const curMc = Number(m.marketCapOrFdv) || 0;
  const curPrice = Number(m.priceUsd) || 0;
  const [unit, setUnit] = useState("usd");
  const [bagInput, setBagInput] = useState("250");
  const [targetMc, setTargetMc] = useState(() => (curMc > 0 ? String(Math.round(curMc * 5)) : "1000000"));

  const bagUsd = Math.max(0, Number(bagInput) || 0) * (unit === "sol" ? (solPrice || 0) : 1);
  const tgt = Math.max(0, Number(targetMc) || 0);
  const mult = curMc > 0 && tgt > 0 ? tgt / curMc : 0;
  const value = bagUsd * mult;
  const profit = value - bagUsd;
  const athMc = athData?.athPrice && curPrice > 0 && curMc > 0 ? athData.athPrice * (curMc / curPrice) : null;

  const presets = [
    ["2×", curMc * 2],
    ["5×", curMc * 5],
    ["10×", curMc * 10],
    athMc && athMc > curMc * 1.05 ? ["ATH", athMc] : null,
    ["$1M", 1e6],
    ["$10M", 1e7],
    ["$100M", 1e8],
  ].filter((x) => x && x[1] > 0);

  return (
    <section className="tt-intel-card" aria-label="Moon Math profit simulator">
      <header className="tt-intel-head">
        <div>
          <strong>Moon Math simulator</strong>
          <span className="tt-intel-sub">Target {m.valuationType || "MC"} &amp; bag profit calculator</span>
        </div>
        <div className="tt-unit-tog" role="group" aria-label="Bag currency">
          <button type="button" className={unit === "usd" ? "is-on" : ""} onClick={() => setUnit("usd")}>USD</button>
          <button type="button" className={unit === "sol" ? "is-on" : ""} disabled={!solPrice} onClick={() => setUnit("sol")} title={solPrice ? `1 SOL ≈ $${solPrice.toFixed(0)}` : "SOL price loading"}>SOL</button>
        </div>
      </header>
      <div className="tt-calc-inputs">
        <label>
          <span>Your bag ({unit === "sol" ? "SOL" : "$"})</span>
          <input type="text" inputMode="decimal" value={bagInput} onChange={(e) => setBagInput(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="250" />
          {unit === "sol" && solPrice && <small>≈ {fmtMoney(bagUsd)} @ ${solPrice.toFixed(0)}/SOL</small>}
        </label>
        <label>
          <span>Target {m.valuationType || "MC"} ($)</span>
          <input type="text" inputMode="decimal" value={targetMc} onChange={(e) => setTargetMc(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="1000000" />
          {tgt > 0 && <small>{fmtMoney(tgt)}</small>}
        </label>
      </div>
      <div className="tt-pill-scroll">
        {presets.map(([label, val]) => (
          <button key={label} type="button" className={`tt-fpill ${Math.abs(tgt - val) / Math.max(1, val) < 0.02 ? "is-on" : ""}`} onClick={() => setTargetMc(String(Math.round(val)))}>
            {label}
          </button>
        ))}
      </div>
      <div className="tt-calc-out">
        <div><small>Multiplier</small><strong>{mult > 0 ? `${mult >= 100 ? mult.toFixed(0) : mult.toFixed(2)}×` : "—"}</strong></div>
        <div><small>Projected value</small><strong>{value > 0 ? fmtMoney(value) : "—"}</strong></div>
        <div><small>Net profit</small><strong className={profit >= 0 ? "is-up" : "is-down"}>{bagUsd > 0 && tgt > 0 ? `${profit >= 0 ? "+" : "−"}${fmtMoney(Math.abs(profit))}` : "—"}</strong></div>
      </div>
    </section>
  );
}

/* ------------------------------- 6. Liquidity Depth & Price Impact / Slippage Estimator ------------------------------- */
export function SlippageEstimator({ coin, solPrice }) {
  const m = coin?.market || {};
  const poolLiq = Number(m.primaryLiquidity || m.liquidity) || 0;
  const [side, setSide] = useState("buy");
  const [unit, setUnit] = useState("usd");
  const [amount, setAmount] = useState("1000");

  if (!poolLiq || coin?.source === "coingecko") return null;

  const tradeUsd = Math.max(0, Number(amount) || 0) * (unit === "sol" ? (solPrice || 0) : 1);
  // Constant-product AMM estimate using single-side reserve R ≈ L/2.
  const reserve = poolLiq / 2;
  const impactPct = tradeUsd > 0 && reserve > 0 ? (tradeUsd / (reserve + tradeUsd)) * 100 : 0;
  const recSlippage = Math.max(0.5, Math.min(49, impactPct * 1.5 + 0.5));
  const netUsd = Math.max(0, tradeUsd * (1 - impactPct / 100));
  const tone = impactPct >= 10 ? "bad" : impactPct >= 3 ? "warn" : "good";

  return (
    <section className="tt-intel-card" aria-label="Price impact and slippage estimator">
      <header className="tt-intel-head">
        <div>
          <strong>Slippage &amp; price impact</strong>
          <span className="tt-intel-sub">Est. from {fmtMoney(poolLiq)} pool depth</span>
        </div>
        <div className="tt-unit-tog">
          <button type="button" className={side === "buy" ? "is-on is-bull" : ""} onClick={() => setSide("buy")}>Buy</button>
          <button type="button" className={side === "sell" ? "is-on is-bear" : ""} onClick={() => setSide("sell")}>Sell</button>
        </div>
      </header>
      <div className="tt-calc-inputs is-one">
        <label>
          <span>Trade size ({unit === "sol" ? "SOL" : "$"})</span>
          <div className="tt-input-inline">
            <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />
            <div className="tt-unit-tog">
              <button type="button" className={unit === "usd" ? "is-on" : ""} onClick={() => setUnit("usd")}>USD</button>
              <button type="button" className={unit === "sol" ? "is-on" : ""} disabled={!solPrice} onClick={() => setUnit("sol")}>SOL</button>
            </div>
          </div>
        </label>
      </div>
      <div className="tt-pill-scroll">
        {[100, 500, 1000, 5000, 10000].map((v) => (
          <button key={v} type="button" className={`tt-fpill ${unit === "usd" && Number(amount) === v ? "is-on" : ""}`} onClick={() => { setUnit("usd"); setAmount(String(v)); }}>
            ${v >= 1000 ? `${v / 1000}K` : v}
          </button>
        ))}
      </div>
      <div className="tt-calc-out">
        <div><small>Est. impact</small><strong className={`is-${tone === "bad" ? "down" : tone === "good" ? "up" : "warn"}`}>{tradeUsd > 0 ? `${impactPct.toFixed(impactPct >= 10 ? 1 : 2)}%` : "—"}</strong></div>
        <div><small>Est. {side === "buy" ? "tokens worth" : "receive"}</small><strong>{tradeUsd > 0 ? fmtMoney(netUsd) : "—"}</strong></div>
        <div><small>Suggested slip</small><strong>{tradeUsd > 0 ? `${recSlippage.toFixed(1)}%` : "—"}</strong></div>
      </div>
      <p className="tt-intel-note">Constant-product (x·y=k) estimate; concentrated CLMM pools may differ.</p>
    </section>
  );
}

/* ------------------------------- 7. My Bag / Paper Position & Live PnL ------------------------------- */
export function BagTrackerCard({ coinKey, coin, onEntryPriceChange }) {
  const storeKey = `tt-coin-bag:${coinKey}`;
  const m = coin?.market || {};
  const curPrice = Number(m.priceUsd) || 0;
  const curMc = Number(m.marketCapOrFdv) || 0;
  const mcFactor = curMc > 0 && curPrice > 0 ? curMc / curPrice : null;

  const [bag, setBag] = useState(() => safeRead(storeKey, null));
  const [editing, setEditing] = useState(!safeRead(storeKey, null));
  const [invested, setInvested] = useState(() => String(safeRead(storeKey, null)?.investedUsd || ""));
  const [entryMc, setEntryMc] = useState(() => String(safeRead(storeKey, null)?.entryMc || ""));

  useEffect(() => {
    const saved = safeRead(storeKey, null);
    setBag(saved);
    setEditing(!saved);
    setInvested(saved?.investedUsd ? String(saved.investedUsd) : "");
    setEntryMc(saved?.entryMc ? String(saved.entryMc) : "");
  }, [storeKey]);

  useEffect(() => {
    if (!onEntryPriceChange) return;
    if (bag?.entryPrice > 0) onEntryPriceChange(bag.entryPrice);
    else if (bag?.entryMc > 0 && mcFactor) onEntryPriceChange(bag.entryMc / mcFactor);
    else onEntryPriceChange(null);
  }, [bag, mcFactor, onEntryPriceChange]);

  const save = (e) => {
    e?.preventDefault?.();
    const inv = Number(invested);
    const emc = Number(entryMc);
    if (!(inv > 0) || !(emc > 0)) return;
    const next = {
      investedUsd: inv,
      entryMc: emc,
      entryPrice: mcFactor ? emc / mcFactor : curPrice,
      savedAt: Date.now(),
    };
    safeWrite(storeKey, next);
    setBag(next);
    setEditing(false);
  };

  const clear = () => {
    try { localStorage.removeItem(storeKey); } catch { /* ignore */ }
    setBag(null);
    setInvested("");
    setEntryMc("");
    setEditing(true);
  };

  const mult = bag?.entryMc > 0 && curMc > 0 ? curMc / bag.entryMc : null;
  const curVal = bag && mult ? bag.investedUsd * mult : null;
  const pnl = curVal != null && bag ? curVal - bag.investedUsd : null;
  const pnlPct = pnl != null && bag?.investedUsd ? (pnl / bag.investedUsd) * 100 : null;

  return (
    <section className="tt-intel-card" aria-label="My bag paper position tracker">
      <header className="tt-intel-head">
        <div>
          <strong>My bag &amp; live PnL</strong>
          <span className="tt-intel-sub">Private local tracker · plots Entry line on chart</span>
        </div>
        {bag && !editing && (
          <div className="tt-head-btns">
            <button type="button" className="tt-mini-btn" onClick={() => setEditing(true)}>Edit</button>
            <button type="button" className="tt-mini-btn is-danger" onClick={clear}>Clear</button>
          </div>
        )}
      </header>

      {editing ? (
        <form className="tt-bag-form" onSubmit={save}>
          <div className="tt-calc-inputs">
            <label>
              <span>Invested ($)</span>
              <input type="text" inputMode="decimal" value={invested} onChange={(e) => setInvested(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="100" />
            </label>
            <label>
              <span>Entry {m.valuationType || "MC"} ($)</span>
              <input type="text" inputMode="decimal" value={entryMc} onChange={(e) => setEntryMc(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={curMc ? String(Math.round(curMc)) : "500000"} />
            </label>
          </div>
          <div className="tt-bag-actions">
            {curMc > 0 && <button type="button" className="tt-mini-btn" onClick={() => setEntryMc(String(Math.round(curMc)))}>Use current {fmtMoney(curMc)}</button>}
            <button type="submit" className="tt-primary-mini" disabled={!(Number(invested) > 0 && Number(entryMc) > 0)}>Save position</button>
          </div>
        </form>
      ) : bag ? (
        <div className="tt-calc-out is-4">
          <div><small>Invested</small><strong>{fmtMoney(bag.investedUsd)}</strong></div>
          <div><small>Entry {m.valuationType || "MC"}</small><strong>{fmtMoney(bag.entryMc)}</strong></div>
          <div><small>Current value</small><strong>{curVal != null ? fmtMoney(curVal) : "—"}</strong></div>
          <div>
            <small>Unrealized PnL</small>
            <strong className={pnl >= 0 ? "is-up" : "is-down"}>
              {pnl != null ? `${pnl >= 0 ? "+" : "−"}${fmtMoney(Math.abs(pnl))}` : "—"}
              {pnlPct != null && <em> ({pnlPct >= 0 ? "+" : ""}{pnlPct.toFixed(1)}%)</em>}
            </strong>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------- 8. Live Bullish / Bearish Sentiment Pulse ------------------------------- */
export function SentimentPulseCard({ coinKey, symbol, chatStats, onDraftCall }) {
  const storeKey = `tt-coin-sent:${coinKey}`;
  const [vote, setVote] = useState(() => safeRead(storeKey, ""));
  useEffect(() => { setVote(safeRead(storeKey, "")); }, [storeKey]);

  const toggle = (dir) => {
    const next = vote === dir ? "" : dir;
    setVote(next);
    safeWrite(storeKey, next);
  };

  const bull = (chatStats?.bull || 0) + (vote === "bull" ? 1 : 0);
  const bear = (chatStats?.bear || 0) + (vote === "bear" ? 1 : 0);
  const total = bull + bear;
  const bullPct = total ? Math.round((bull / total) * 100) : 50;

  return (
    <section className="tt-intel-card tt-sent-card" aria-label="Community sentiment pulse">
      <header className="tt-intel-head">
        <div>
          <strong>Sentiment pulse</strong>
          <span className="tt-intel-sub">{total ? `${total} signal${total === 1 ? "" : "s"} from live chat & your vote` : `Vote bullish or bearish on $${symbol}`}</span>
        </div>
        {vote && onDraftCall && (
          <button type="button" className="tt-mini-btn" onClick={() => onDraftCall(vote)}>Share in chat</button>
        )}
      </header>
      <div className="tt-sent-buttons">
        <button type="button" className={`tt-sent-btn is-bull ${vote === "bull" ? "is-on" : ""}`} aria-pressed={vote === "bull"} onClick={() => toggle("bull")}>
          <span>▲ Bullish</span>
          <b>{total ? `${bullPct}%` : "Vote"}</b>
        </button>
        <button type="button" className={`tt-sent-btn is-bear ${vote === "bear" ? "is-on" : ""}`} aria-pressed={vote === "bear"} onClick={() => toggle("bear")}>
          <span>▼ Bearish</span>
          <b>{total ? `${100 - bullPct}%` : "Vote"}</b>
        </button>
      </div>
      <div className="tt-sent-bar" aria-label={`${bullPct}% bullish`}>
        <i style={{ width: `${bullPct}%` }} />
      </div>
      <div className="tt-sent-counts">
        <span>{bull} bullish</span>
        <span>{bear} bearish</span>
      </div>
    </section>
  );
}

/* ------------------------------- 9. Live Price / MC Target Alerts (local + chime) ------------------------------- */
export function PriceAlertsCard({ coinKey, coin, alerts, onAlertsChange, chimeOn, onChimeToggle }) {
  const m = coin?.market || {};
  const [kind, setKind] = useState("mc");
  const [dir, setDir] = useState("above");
  const [target, setTarget] = useState("");

  const curVal = kind === "mc" ? Number(m.marketCapOrFdv) : Number(m.priceUsd);

  const add = (e) => {
    e?.preventDefault?.();
    const num = Number(target);
    if (!(num > 0) || !Number.isFinite(num)) return;
    const next = [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, kind, dir, target: num, active: true, createdAt: Date.now() },
      ...alerts,
    ].slice(0, 12);
    onAlertsChange(next);
    setTarget("");
  };

  const remove = (id) => onAlertsChange(alerts.filter((a) => a.id !== id));

  return (
    <section className="tt-intel-card" aria-label="Target alerts">
      <header className="tt-intel-head">
        <div>
          <strong>Live target alerts</strong>
          <span className="tt-intel-sub">Toast + optional chime while coin page is open</span>
        </div>
        <button type="button" className={`tt-mini-btn ${chimeOn ? "is-active" : ""}`} onClick={onChimeToggle} aria-pressed={chimeOn}>
          {chimeOn ? "Sound ON" : "Sound OFF"}
        </button>
      </header>
      <form className="tt-alert-form" onSubmit={add}>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Metric">
          <option value="mc">{m.valuationType || "MC"}</option>
          <option value="price">Price</option>
        </select>
        <select value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Condition">
          <option value="above">Above</option>
          <option value="below">Below</option>
        </select>
        <input type="text" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={curVal ? String(Number((curVal * (dir === "above" ? 1.5 : 0.75)).toPrecision(4))) : "Target"} aria-label="Target value" />
        <button type="submit" className="tt-primary-mini" disabled={!(Number(target) > 0)}>Set</button>
      </form>
      {alerts.length > 0 && (
        <ul className="tt-alert-list">
          {alerts.map((a) => (
            <li key={a.id} className={a.active ? "is-active" : "is-hit"}>
              <span>
                <b>{a.kind === "mc" ? (m.valuationType || "MC") : "Price"} {a.dir} {a.kind === "mc" ? fmtMoney(a.target) : fmtPrice(a.target)}</b>
                <small>{a.active ? "Watching live" : "Triggered"}</small>
              </span>
              <button type="button" onClick={() => remove(a.id)} aria-label="Delete alert">×</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------- 10. MC Benchmark Comparator + Private Notes ------------------------------- */
const BENCHMARKS = [
  ["Micro $500K", 5e5],
  ["$1M club", 1e6],
  ["$5M mid", 5e6],
  ["$10M runner", 1e7],
  ["$50M cult", 5e7],
  ["$100M major", 1e8],
  ["$1B legend", 1e9],
];

export function BenchmarkNotesCard({ coinKey, coin }) {
  const m = coin?.market || {};
  const curMc = Number(m.marketCapOrFdv) || 0;
  const curPrice = Number(m.priceUsd) || 0;
  const noteKey = `tt-coin-note:${coinKey}`;
  const [note, setNote] = useState(() => safeRead(noteKey, ""));
  const [savedAt, setSavedAt] = useState(null);

  useEffect(() => { setNote(safeRead(noteKey, "")); setSavedAt(null); }, [noteKey]);
  const onChange = (e) => {
    const v = e.target.value;
    setNote(v);
    safeWrite(noteKey, v);
    setSavedAt(Date.now());
  };

  return (
    <div className="tt-intel-split">
      {curMc > 0 && (
        <section className="tt-intel-card" aria-label="Market cap benchmark comparator">
          <header className="tt-intel-head">
            <strong>MC tier comparator</strong>
            <span className="tt-intel-sub">Multiplier from {fmtMoney(curMc)}</span>
          </header>
          <div className="tt-bench-list">
            {BENCHMARKS.map(([label, val]) => {
              const mult = val / curMc;
              const hit = curMc >= val;
              const impPrice = curPrice > 0 ? curPrice * mult : null;
              return (
                <div key={label} className={`tt-bench-row ${hit ? "is-hit" : ""}`}>
                  <span>{label}</span>
                  <b>{hit ? "Reached ✓" : `${mult >= 100 ? mult.toFixed(0) : mult.toFixed(mult >= 10 ? 1 : 2)}×`}</b>
                  {!hit && impPrice && <small>{fmtPrice(impPrice)}</small>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="tt-intel-card" aria-label="Private coin notes">
        <header className="tt-intel-head">
          <div>
            <strong>Private trader notes</strong>
            <span className="tt-intel-sub">Saved only on this device{savedAt ? " · Saved" : ""}</span>
          </div>
          {note && <button type="button" className="tt-mini-btn is-danger" onClick={() => { setNote(""); safeWrite(noteKey, ""); setSavedAt(Date.now()); }}>Clear</button>}
        </header>
        <textarea
          className="tt-notes-area"
          value={note}
          onChange={onChange}
          rows={5}
          placeholder={`Thesis, entry triggers, dev wallet notes for $${coin?.symbol || "this coin"}…`}
          aria-label="Private notes"
        />
      </section>
    </div>
  );
}
