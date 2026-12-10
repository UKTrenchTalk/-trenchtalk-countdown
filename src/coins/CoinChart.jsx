// out32: native in-app price chart (TradingView lightweight-charts, Apache-2.0) fed by GeckoTerminal OHLCV
// (CoinGecko OHLC for big listed coins). Candles or line, price or market cap, themed from the app's CSS variables.
import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, CandlestickSeries, AreaSeries, HistogramSeries, CrosshairMode } from "lightweight-charts";
import { loadCandles, timeframesFor } from "./coinData.js";
import { fmtAxis } from "./format.js";

const STORE = "tt-coin-chart";
const readPrefs = () => { try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; } };

function themeColours() {
  const css = getComputedStyle(document.documentElement);
  const pick = (name, fallback) => {
    const value = css.getPropertyValue(name).trim();
    return /^#|^rgb/.test(value) ? value : fallback;
  };
  return {
    text: pick("--tt-text-muted", "#62735c"),
    grid: pick("--tt-border", "#d6ddca"),
    up: pick("--tt-success", "#2f9e5b"),
    down: pick("--tt-danger", "#d6454b"),
    line: pick("--tt-primary", "#254b30"),
    font: css.getPropertyValue("--tt-body").trim() || "system-ui, sans-serif"
  };
}
const alpha = (hex, a) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

export default function CoinChart({ coin }) {
  const frames = timeframesFor(coin);
  const prefs = useMemo(readPrefs, []);
  const [frame, setFrame] = useState(() => (frames.some(f => f.id === prefs.frame) ? prefs.frame : frames[coin.source === "coingecko" ? 0 : 2].id));
  const [style, setStyle] = useState(prefs.style === "line" ? "line" : "candles");
  const [mode, setMode] = useState("price"); // price | mc
  const [candles, setCandles] = useState(null);
  const [error, setError] = useState("");
  const boxRef = useRef(null);
  const chartRef = useRef(null);

  const market = coin.market || {};
  const mcFactor = market.marketCapOrFdv && market.priceUsd ? market.marketCapOrFdv / market.priceUsd : null;
  const mcLabel = market.valuationType === "FDV" ? "FDV" : "MC";

  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify({ frame, style })); } catch { /* ignore */ } }, [frame, style]);

  // Load candles (cached + de-duplicated in coinData).
  useEffect(() => {
    const controller = new AbortController();
    setCandles(null); setError("");
    loadCandles(coin, frame, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setCandles(rows); })
      .catch(err => { if (!controller.signal.aborted) setError(/rate/.test(err.message) ? "Chart data is busy. Try again in a few seconds." : err.message || "Chart unavailable."); });
    return () => controller.abort();
  }, [coin.mint, coin.pool, coin.source, frame]); // eslint-disable-line react-hooks/exhaustive-deps

  // Create the chart once.
  useEffect(() => {
    if (!boxRef.current) return undefined;
    const c = themeColours();
    const chart = createChart(boxRef.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: c.text, fontFamily: c.font, fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: alpha(c.grid, 0.35) }, horzLines: { color: alpha(c.grid, 0.35) } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.22 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 3 },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { priceFormatter: fmtAxis },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }
    });
    chartRef.current = { chart, c, series: null, volume: null };
    const observer = new MutationObserver(() => {
      const next = themeColours();
      chartRef.current.c = next;
      chart.applyOptions({ layout: { textColor: next.text }, grid: { vertLines: { color: alpha(next.grid, 0.35) }, horzLines: { color: alpha(next.grid, 0.35) } } });
      chartRef.current.restyle?.();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tt-theme", "class", "style"] });
    return () => { observer.disconnect(); chart.remove(); chartRef.current = null; };
  }, []);

  // (Re)draw series when data, style or mode change.
  useEffect(() => {
    const ref = chartRef.current;
    if (!ref || !candles) return;
    const { chart } = ref;
    if (ref.series) { chart.removeSeries(ref.series); ref.series = null; }
    if (ref.volume) { chart.removeSeries(ref.volume); ref.volume = null; }
    const k = mode === "mc" && mcFactor ? mcFactor : 1;
    const priceFormat = { type: "custom", formatter: fmtAxis, minMove: 1e-12 };
    const c = ref.c;
    if (style === "line") {
      const last = candles.at(-1)?.close ?? 0; const first = candles[0]?.close ?? 0;
      const colour = last >= first ? c.up : c.down;
      ref.series = chart.addSeries(AreaSeries, { lineColor: colour, topColor: alpha(colour, 0.28), bottomColor: alpha(colour, 0.02), lineWidth: 2, priceFormat, priceLineVisible: true });
      ref.series.setData(candles.map(r => ({ time: r.time, value: r.close * k })));
    } else {
      ref.series = chart.addSeries(CandlestickSeries, { upColor: c.up, downColor: c.down, wickUpColor: c.up, wickDownColor: c.down, borderVisible: false, priceFormat });
      ref.series.setData(candles.map(r => ({ time: r.time, open: r.open * k, high: r.high * k, low: r.low * k, close: r.close * k })));
    }
    if (candles.some(r => r.volume > 0)) {
      ref.volume = chart.addSeries(HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      ref.volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      ref.volume.setData(candles.map(r => ({ time: r.time, value: r.volume, color: alpha(r.close >= r.open ? c.up : c.down, 0.35) })));
    }
    chart.timeScale().fitContent();
  }, [candles, style, mode, mcFactor]);

  return (
    <div className="tt-coin-chart">
      <div className="tt-coin-chart-bar">
        <div className="tt-coin-seg" role="group" aria-label="Timeframe">
          {frames.map(f => <button key={f.id} type="button" className={frame === f.id ? "is-on" : ""} aria-pressed={frame === f.id} onClick={() => setFrame(f.id)}>{f.label}</button>)}
        </div>
        <div className="tt-coin-chart-tools">
          {mcFactor && (
            <div className="tt-coin-seg" role="group" aria-label="Show price or market cap">
              <button type="button" className={mode === "price" ? "is-on" : ""} aria-pressed={mode === "price"} onClick={() => setMode("price")}>Price</button>
              <button type="button" className={mode === "mc" ? "is-on" : ""} aria-pressed={mode === "mc"} onClick={() => setMode("mc")}>{mcLabel}</button>
            </div>
          )}
          <div className="tt-coin-seg" role="group" aria-label="Chart style">
            <button type="button" className={style === "candles" ? "is-on" : ""} aria-pressed={style === "candles"} onClick={() => setStyle("candles")} title="Candles" aria-label="Candles">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 3v4M7 15v6M17 3v6M17 17v4" /><rect x="4.5" y="7" width="5" height="8" rx="1" /><rect x="14.5" y="9" width="5" height="8" rx="1" /></svg>
            </button>
            <button type="button" className={style === "line" ? "is-on" : ""} aria-pressed={style === "line"} onClick={() => setStyle("line")} title="Line" aria-label="Line">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 17 5-6 4 3 4-7 5 5" /></svg>
            </button>
          </div>
        </div>
      </div>
      <div className="tt-coin-chart-canvas" ref={boxRef}>
        {!candles && !error && <div className="tt-coin-chart-msg"><span className="tt-coin-spinner" />Loading chart…</div>}
        {error && <div className="tt-coin-chart-msg">{error}</div>}
        {candles && !candles.length && <div className="tt-coin-chart-msg">No trades in this timeframe yet.</div>}
      </div>
    </div>
  );
}
