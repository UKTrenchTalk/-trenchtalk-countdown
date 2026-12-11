// out32 / TC-49: native in-app price chart (TradingView lightweight-charts, Apache-2.0) fed by GeckoTerminal OHLCV
// (CoinGecko OHLC for big listed coins). TC-49 overhaul: one chart + persistent series (no tear-down flashes),
// theme-aware crisp styling, gradient area / candles, volume pane, rAF-throttled crosshair that drives the header
// price, shimmer skeleton while a timeframe loads, and the live price ticking into the last candle.
import { useEffect, useMemo, useRef, useState } from "react";
import { createChart, CandlestickSeries, AreaSeries, HistogramSeries, CrosshairMode, LineStyle } from "lightweight-charts";
import { loadCandles, timeframesFor } from "./coinData.js";
import { fmtAxis } from "./format.js";

const STORE = "tt-coin-chart";
const readPrefs = () => { try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; } };

function toRgb(value) {
  const v = String(value || "").trim();
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) return m[1].split("").map((c) => parseInt(c + c, 16));
  m = /^#([0-9a-f]{6})/i.exec(v);
  if (m) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  m = /^rgba?\(([^)]+)\)/i.exec(v);
  if (m) { const p = m[1].split(/[ ,/]+/).map(Number); if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) return p.slice(0, 3); }
  return null;
}
const alpha = (colour, a) => { const rgb = toRgb(colour); return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})` : colour; };
const luminance = (colour) => { const rgb = toRgb(colour); return rgb ? (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 : 1; };

function themeColours(el) {
  const css = getComputedStyle(el || document.documentElement);
  const pick = (name, fallback) => { const value = css.getPropertyValue(name).trim(); return toRgb(value) ? value : fallback; };
  const surface = pick("--tt-surface", "#ffffff");
  const dark = luminance(surface) < 0.45;
  return {
    dark,
    surface,
    text: pick("--tt-text-muted", dark ? "#94a38f" : "#62735c"),
    strong: pick("--tt-text", dark ? "#e7efe3" : "#16231a"),
    grid: pick("--tt-border", dark ? "#2a3a2c" : "#d6ddca"),
    up: dark ? "#2fd47a" : "#16a34a",
    down: dark ? "#ff5c6c" : "#e5484d",
    accent: pick("--tt-accent", pick("--tt-primary", "#254b30")),
    font: css.getPropertyValue("--tt-font").trim() || css.getPropertyValue("--tt-body").trim() || "system-ui, -apple-system, sans-serif"
  };
}

function chartOptions(c) {
  return {
    layout: { background: { color: "transparent" }, textColor: c.text, fontFamily: c.font, fontSize: 11, attributionLogo: true },
    grid: { vertLines: { visible: false }, horzLines: { color: alpha(c.grid, c.dark ? 0.32 : 0.55), style: LineStyle.Solid } },
    crosshair: {
      mode: CrosshairMode.Magnet,
      vertLine: { color: alpha(c.strong, 0.35), width: 1, style: LineStyle.Dashed, labelBackgroundColor: c.strong },
      horzLine: { color: alpha(c.strong, 0.35), width: 1, style: LineStyle.Dashed, labelBackgroundColor: c.strong }
    }
  };
}

export default function CoinChart({ coin, onHover }) {
  const frames = timeframesFor(coin);
  const prefs = useMemo(readPrefs, []);
  const listed = coin.source === "coingecko";
  const [frame, setFrame] = useState(() => (frames.some(f => f.id === prefs.frame) ? prefs.frame : (listed ? frames[0] : frames.find(f => f.id === "15m") || frames[0]).id));
  const [style, setStyle] = useState(prefs.style === "candles" ? "candles" : prefs.style === "line" ? "line" : "candles");
  const [mode, setMode] = useState(prefs.mode === "mc" ? "mc" : "price"); // price | mc
  const [candles, setCandles] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const boxRef = useRef(null);
  const chartRef = useRef(null);
  const hoverRef = useRef(onHover);
  useEffect(() => { hoverRef.current = onHover; }, [onHover]);

  const market = coin.market || {};
  const mcFactor = market.marketCapOrFdv && market.priceUsd ? market.marketCapOrFdv / market.priceUsd : null;
  const mcLabel = market.valuationType === "FDV" ? "FDV" : "MC";
  const showMc = mode === "mc" && !!mcFactor;

  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify({ frame, style, mode })); } catch { /* ignore */ } }, [frame, style, mode]);

  // Load candles (cached + de-duplicated in coinData). The previous frame stays drawn under a shimmer meanwhile.
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    loadCandles(coin, frame, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) { setCandles(rows); setLoading(false); } })
      .catch(err => {
        if (controller.signal.aborted) return;
        setLoading(false); setCandles(null);
        setError(/rate/.test(err.message) ? "Chart data is busy. Try again in a few seconds." : err.message || "Chart unavailable.");
      });
    return () => controller.abort();
  }, [coin.mint, coin.pool, coin.source, frame]); // eslint-disable-line react-hooks/exhaustive-deps

  // Create the chart + its three series once.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    let c = themeColours(box);
    const chart = createChart(box, {
      autoSize: true,
      ...chartOptions(c),
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.08 }, entireTextOnly: true },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4, barSpacing: 8, minBarSpacing: 2, fixLeftEdge: false, lockVisibleTimeRangeOnResize: true },
      localization: { priceFormatter: fmtAxis },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      kineticScroll: { touch: true, mouse: false }
    });
    const priceFormat = { type: "custom", formatter: fmtAxis, minMove: 1e-12 };
    const area = chart.addSeries(AreaSeries, { lineWidth: 2, priceFormat, visible: false, lastValueVisible: true, priceLineVisible: true, priceLineStyle: LineStyle.Dotted, crosshairMarkerRadius: 4, crosshairMarkerBorderWidth: 2 });
    const candleSeries = chart.addSeries(CandlestickSeries, { borderVisible: false, priceFormat, visible: false, priceLineStyle: LineStyle.Dotted });
    // Volume histogram docked along the bottom 18% on its own hidden scale (TradingView-style overlay).
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, borderVisible: false, visible: false });

    const ref = { chart, area, candleSeries, volume, c, rows: [], k: 1, last: null };
    chartRef.current = ref;

    const paint = () => {
      const { up, down } = ref.c;
      candleSeries.applyOptions({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down });
      const rows = ref.rows;
      const rising = !rows.length || rows.at(-1).close >= rows[0].close;
      const line = rising ? up : down;
      area.applyOptions({ lineColor: line, topColor: alpha(line, ref.c.dark ? 0.32 : 0.24), bottomColor: alpha(line, 0), crosshairMarkerBackgroundColor: line, crosshairMarkerBorderColor: ref.c.surface });
    };
    ref.paint = paint;

    // Crosshair → header price. rAF-throttled so scrubbing never janks; null on release snaps back to live.
    let frameId = 0; let pending;
    const flush = () => { frameId = 0; hoverRef.current?.(pending); };
    chart.subscribeCrosshairMove((param) => {
      let next = null;
      if (param?.time && param.point && param.point.x >= 0) {
        const bar = ref.byTime?.get(param.time);
        if (bar) next = { time: bar.time, price: bar.close, open: bar.open, high: bar.high, low: bar.low, volume: bar.volume };
      }
      if (next?.time === pending?.time && (next === null) === (pending === null)) return;
      pending = next;
      if (!frameId) frameId = requestAnimationFrame(flush);
    });

    const observer = new MutationObserver(() => {
      c = themeColours(box);
      ref.c = c;
      chart.applyOptions(chartOptions(c));
      paint();
      ref.restyleVolume?.();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tt-theme", "class", "style"] });
    return () => { observer.disconnect(); if (frameId) cancelAnimationFrame(frameId); chart.remove(); chartRef.current = null; };
  }, []);

  // Push data into the persistent series whenever data / style / mode change (no series re-creation).
  useEffect(() => {
    const ref = chartRef.current;
    if (!ref || !candles) return;
    const k = showMc ? mcFactor : 1;
    const frameChanged = ref.rows !== candles;
    ref.rows = candles; ref.k = k;
    ref.byTime = new Map(candles.map(r => [r.time, r]));
    ref.paint();
    ref.area.applyOptions({ visible: style === "line" });
    ref.candleSeries.applyOptions({ visible: style === "candles" });
    ref.area.setData(candles.map(r => ({ time: r.time, value: r.close * k })));
    ref.candleSeries.setData(candles.map(r => ({ time: r.time, open: r.open * k, high: r.high * k, low: r.low * k, close: r.close * k })));
    const hasVolume = candles.some(r => r.volume > 0);
    const setVolume = () => {
      const { up, down } = ref.c;
      ref.volume.setData(hasVolume ? candles.map(r => ({ time: r.time, value: r.volume, color: alpha(r.close >= r.open ? up : down, ref.c.dark ? 0.55 : 0.45) })) : []);
    };
    ref.restyleVolume = setVolume;
    setVolume();
    ref.chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.12, bottom: hasVolume ? 0.22 : 0.06 } });
    ref.last = candles.at(-1) ? { ...candles.at(-1) } : null;
    if (frameChanged) {
      const ts = ref.chart.timeScale();
      if (candles.length > 120) ts.setVisibleLogicalRange({ from: candles.length - 120, to: candles.length + 3 });
      else ts.fitContent();
    }
  }, [candles, style, showMc, mcFactor]);

  // Live price ticks into the last candle (DexScreener refresh every 30s in CoinDetail).
  const livePrice = market.priceUsd;
  useEffect(() => {
    const ref = chartRef.current;
    if (!ref?.last || !livePrice || !candles?.length) return;
    const bar = ref.last;
    const ageS = Date.now() / 1000 - bar.time;
    if (ageS > 86400 * 2) return;
    bar.close = livePrice; bar.high = Math.max(bar.high, livePrice); bar.low = Math.min(bar.low, livePrice);
    ref.byTime.set(bar.time, bar);
    const k = ref.k;
    try {
      ref.candleSeries.update({ time: bar.time, open: bar.open * k, high: bar.high * k, low: bar.low * k, close: bar.close * k });
      ref.area.update({ time: bar.time, value: bar.close * k });
    } catch { /* ignore out-of-order */ }
  }, [livePrice, candles]);

  const empty = candles && !candles.length && !loading;
  const firstLoad = loading && !candles;
  return (
    <div className="tt-coin-chart">
      <div className="tt-coin-chart-bar">
        <div className="tt-coin-seg is-frames" role="group" aria-label="Timeframe">
          {frames.map(f => <button key={f.id} type="button" className={frame === f.id ? "is-on" : ""} aria-pressed={frame === f.id} onClick={() => setFrame(f.id)}>{f.label}</button>)}
        </div>
        <div className="tt-coin-chart-tools">
          {mcFactor && (
            <div className="tt-coin-seg" role="group" aria-label="Show price or market cap">
              <button type="button" className={!showMc ? "is-on" : ""} aria-pressed={!showMc} onClick={() => setMode("price")}>Price</button>
              <button type="button" className={showMc ? "is-on" : ""} aria-pressed={showMc} onClick={() => setMode("mc")}>{mcLabel}</button>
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
      <div className={`tt-coin-chart-canvas ${loading ? "is-loading" : ""} ${firstLoad || error || empty ? "is-blank" : ""}`} ref={boxRef}>
        {firstLoad && <div className="tt-coin-chart-skeleton" aria-label="Loading chart">{Array.from({ length: 28 }, (_, i) => <span key={i} style={{ height: `${28 + Math.round(40 * Math.abs(Math.sin(i * 0.7)))}%` }} />)}</div>}
        {loading && candles && <div className="tt-coin-chart-shimmer" aria-hidden="true" />}
        {error && !loading && <div className="tt-coin-chart-msg">{error}</div>}
        {empty && <div className="tt-coin-chart-msg">No trades in this timeframe yet.</div>}
      </div>
    </div>
  );
}
