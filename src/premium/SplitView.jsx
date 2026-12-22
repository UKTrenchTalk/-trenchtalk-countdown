// TC-47: Premium Coins split view. 2-4 live coins side by side, each with price, MC, 24h and a live chart.
import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, AreaSeries } from "lightweight-charts";
import { loadCandles, refreshCoin, searchCoins } from "../coins/coinData.js";
import { fmtAxis, fmtChange, fmtMoney, fmtPrice } from "../coins/format.js";
import { coinFromItem } from "./watchlist.js";
import CoinLogo from "../coins/CoinLogo.jsx"; // TC-108
import "./premium.css";

export const SPLIT_KEY = "tt-split-view";
const SLOTS_KEY = "tt-split-slots-v1";
const MAX = 4;
const FRAMES = [["5m", "5m", "1d"], ["15m", "15m", "1d"], ["1h", "1H", "7d"], ["4h", "4H", "30d"], ["1d", "1D", "365d"]];
const keyOf = (c) => `${c?.source || ""}:${c?.chainId || ""}:${c?.mint || ""}`;
const slim = (c) => ({ source: c.source, chainId: c.chainId || null, mint: c.mint, coinId: c.coinId || null, symbol: c.symbol, name: c.name, imageUrl: c.imageUrl || c.market?.imageUrl || null, pool: c.pool || null, market: { network: c.market?.network || null } });
const readSlots = () => { try { const v = JSON.parse(localStorage.getItem(SLOTS_KEY) || "[]"); return Array.isArray(v) ? v.filter((c) => c?.mint).slice(0, MAX) : []; } catch { return []; } };

function colours() {
  const css = getComputedStyle(document.documentElement);
  const pick = (n, f) => { const v = css.getPropertyValue(n).trim(); return /^#|^rgb/.test(v) ? v : f; };
  return { text: pick("--tt-text-muted", "#62735c"), up: pick("--tt-success", "#2f9e5b"), down: pick("--tt-danger", "#d6454b") };
}
const alpha = (hex, a) => { const m = /^#([0-9a-f]{6})$/i.exec(hex); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };

function MiniChart({ coin, frame }) {
  const box = useRef(null);
  const chartRef = useRef(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!box.current) return undefined;
    const c = colours();
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: c.text, fontSize: 10, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { visible: false }, leftPriceScale: { visible: false },
      timeScale: { visible: false, borderVisible: false },
      crosshair: { vertLine: { visible: false, labelVisible: false }, horzLine: { visible: false, labelVisible: false } },
      handleScale: false, handleScroll: false,
      localization: { priceFormatter: fmtAxis },
    });
    chartRef.current = { chart, series: null };
    return () => { chart.remove(); chartRef.current = null; };
  }, []);
  useEffect(() => {
    const ctl = new AbortController();
    const listed = coin.source === "coingecko";
    const tf = FRAMES.find((f) => f[0] === frame) || FRAMES[2];
    setMsg("");
    loadCandles(coin, listed ? tf[2] : tf[0], { signal: ctl.signal }).then((rows) => {
      const ref = chartRef.current;
      if (ctl.signal.aborted || !ref) return;
      if (!rows.length) { setMsg("No trades yet"); return; }
      if (ref.series) ref.chart.removeSeries(ref.series);
      const c = colours();
      const col = rows.at(-1).close >= rows[0].close ? c.up : c.down;
      ref.series = ref.chart.addSeries(AreaSeries, { lineColor: col, topColor: alpha(col, 0.22), bottomColor: alpha(col, 0.01), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      ref.series.setData(rows.map((r) => ({ time: r.time, value: r.close })));
      ref.chart.timeScale().fitContent();
    }).catch(() => { if (!ctl.signal.aborted) setMsg("Chart unavailable"); });
    return () => ctl.abort();
  }, [coin.mint, coin.pool, coin.source, frame]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="ttpm-split-chart" ref={box}>{msg && <span className="ttpm-split-msg">{msg}</span>}</div>;
}

function Pane({ coin: base, frame, onOpen, onRemove }) {
  const [coin, setCoin] = useState(base);
  useEffect(() => {
    let on = true;
    const load = () => refreshCoin(base).then((c) => { if (on && c) setCoin(c); });
    load();
    const t = setInterval(load, 30_000);
    return () => { on = false; clearInterval(t); };
  }, [keyOf(base)]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = coin.market || {};
  const ch = Number(m.priceChange24h);
  const img = coin.imageUrl || m.imageUrl;
  return (
    <article className="ttpm-split-pane">
      <header>
        <button type="button" className="ttpm-split-id" onClick={() => onOpen?.(coin)} aria-label={`Open $${coin.symbol}`}>
          <CoinLogo src={img} symbol={coin.symbol} alt="" width="24" height="24" fallback={<span className="ttpm-call-logo is-fallback" style={{ width: 24, height: 24 }}>{String(coin.symbol || "?").slice(0, 3)}</span>} />
          <b>${coin.symbol}</b><small>{coin.name}</small>
        </button>
        <button type="button" className="ttpm-split-x" aria-label={`Remove $${coin.symbol}`} onClick={onRemove}>×</button>
      </header>
      <div className="ttpm-split-body" onClick={() => onOpen?.(coin)}>
        <span className="ttpm-split-stats">
          <span><small>Price</small><b>{fmtPrice(m.priceUsd)}</b></span>
          <span><small>{m.valuationType === "FDV" ? "FDV" : "MC"}</small><b>{fmtMoney(m.marketCapOrFdv)}</b></span>
          <span><small>24h</small><b className={Number.isFinite(ch) ? (ch >= 0 ? "is-up" : "is-down") : ""}>{fmtChange(m.priceChange24h) || "—"}</b></span>
        </span>
        <MiniChart coin={coin} frame={frame} />
      </div>
    </article>
  );
}

export default function SplitView({ watchlist = [], trending = [], onOpen }) {
  const [slots, setSlots] = useState(readSlots);
  const [frame, setFrame] = useState(() => { try { return localStorage.getItem("tt-split-frame") || "1h"; } catch { return "1h"; } });
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  useEffect(() => { try { localStorage.setItem(SLOTS_KEY, JSON.stringify(slots.map(slim))); } catch { /* ignore */ } }, [slots]);
  useEffect(() => { try { localStorage.setItem("tt-split-frame", frame); } catch { /* ignore */ } }, [frame]);
  const suggestions = useMemo(() => {
    const have = new Set(slots.map(keyOf));
    const list = [...watchlist.map(coinFromItem), ...trending];
    const out = []; const seen = new Set();
    for (const c of list) { const k = keyOf(c); if (!c?.mint || have.has(k) || seen.has(k)) continue; seen.add(k); out.push(c); if (out.length >= 8) break; }
    return out;
  }, [slots, watchlist, trending]);
  // First open: start with two coins so the grid is never empty.
  useEffect(() => { if (!slots.length && suggestions.length >= 2) setSlots(suggestions.slice(0, 2).map(slim)); }, [suggestions.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    const ctl = new AbortController();
    const t = setTimeout(() => { searchCoins(term, { signal: ctl.signal, onUpdate: (r) => setResults(r.slice(0, 6)) }).then((r) => setResults((r || []).slice(0, 6))).catch(() => {}); }, 280);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  const add = (c) => { setSlots((s) => (s.length >= MAX || s.some((x) => keyOf(x) === keyOf(c)) ? s : [...s, slim(c)])); setQ(""); setResults([]); };
  const full = slots.length >= MAX;
  return (
    <section className="ttpm-split" aria-label="Split view">
      <div className="ttpm-split-bar">
        <div className="ttpm-seg" role="tablist" aria-label="Timeframe">
          {FRAMES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={frame === id} className={frame === id ? "is-on" : ""} onClick={() => setFrame(id)}>{label}</button>)}
        </div>
        <span className="ttpm-split-count">{slots.length}/{MAX}</span>
      </div>
      {!full && (
        <div className="ttpm-split-add">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a coin: name, ticker or contract" aria-label="Add a coin to split view" />
          {results.length > 0 ? (
            <div className="ttpm-split-chips">{results.map((c) => <button key={keyOf(c)} type="button" className="ttpm-chip" onClick={() => add(c)}>+ ${c.symbol}<small>{fmtMoney(c.market?.marketCapOrFdv)}</small></button>)}</div>
          ) : suggestions.length > 0 && (
            <div className="ttpm-split-chips">{suggestions.map((c) => <button key={keyOf(c)} type="button" className="ttpm-chip" onClick={() => add(c)}>+ ${c.symbol}</button>)}</div>
          )}
        </div>
      )}
      <div className={`ttpm-split-grid n${Math.max(2, slots.length)}`}>
        {slots.map((c) => <Pane key={keyOf(c)} coin={c} frame={frame} onOpen={onOpen} onRemove={() => setSlots((s) => s.filter((x) => keyOf(x) !== keyOf(c)))} />)}
        {slots.length < 2 && Array.from({ length: 2 - slots.length }, (_, i) => <div key={`e${i}`} className="ttpm-split-empty">Add a coin above</div>)}
      </div>
    </section>
  );
}
