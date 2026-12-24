// out32 / TC-49 / TC-111: native in-app price chart (TradingView lightweight-charts, Apache-2.0).
// Adds controlled timeframe switching (for keyboard shortcuts 1-6) and ATH / ATL / My Bag Entry reference overlays.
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
const TERMINAL = {
  bg: "#090a0d", text: "#9aa3b2", strong: "#f4f6fa", grid: "rgba(255, 255, 255, 0.06)",
  cross: "rgba(255, 255, 255, 0.32)", up: "#22e07a", down: "#ff4d5e",
  font: "Inter, system-ui, -apple-system, Segoe UI, sans-serif"
};

function chartOptions(c) {
  return {
    layout: { background: { type: "solid", color: c.bg }, textColor: c.text, fontFamily: c.font, fontSize: 11, attributionLogo: true },
    grid: { vertLines: { visible: false }, horzLines: { color: c.grid, style: LineStyle.Solid } },
    crosshair: {
      mode: CrosshairMode.Magnet,
      vertLine: { color: c.cross, width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#262b36" },
      horzLine: { color: c.cross, width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#262b36" }
    }
  };
}

export default function CoinChart({
  coin,
  onHover,
  frame: controlledFrame,
  onFrameChange,
  athPrice = null,
  atlPrice = null,
  entryPrice = null,
}) {
  const frames = timeframesFor(coin);
  const prefs = useMemo(readPrefs, []);
  const listed = coin.source === "coingecko";
  const [innerFrame, setInnerFrame] = useState(() => (frames.some(f => f.id === prefs.frame) ? prefs.frame : (listed ? frames[0] : frames.find(f => f.id === "15m") || frames[0]).id));
  const frame = controlledFrame && frames.some(f => f.id === controlledFrame) ? controlledFrame : innerFrame;
  const setFrame = (id) => { setInnerFrame(id); onFrameChange?.(id); };

  const [style, setStyle] = useState(prefs.style === "line" ? "line" : "candles");
  const [mode, setMode] = useState(prefs.mode === "mc" ? "mc" : "price"); // price | mc
  const [ovAth, setOvAth] = useState(!!prefs.ovAth);
  const [ovAtl, setOvAtl] = useState(!!prefs.ovAtl);
  const [ovEntry, setOvEntry] = useState(prefs.ovEntry !== false); // default ON when user has logged a bag
  const [candles, setCandles] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const boxRef = useRef(null);
  const chartRef = useRef(null);
  const linesRef = useRef([]);
  const hoverRef = useRef(onHover);
  useEffect(() => { hoverRef.current = onHover; }, [onHover]);

  const market = coin.market || {};
  const mcFactor = market.marketCapOrFdv && market.priceUsd ? market.marketCapOrFdv / market.priceUsd : null;
  const mcLabel = market.valuationType === "FDV" ? "FDV" : "MC";
  const showMc = mode === "mc" && !!mcFactor;

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ frame, style, mode, ovAth, ovAtl, ovEntry })); } catch { /* ignore */ }
  }, [frame, style, mode, ovAth, ovAtl, ovEntry]);

  // Load candles (cached + de-duplicated in coinData).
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

  // Create the chart + persistent series once.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const c = TERMINAL;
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
      area.applyOptions({ lineColor: line, topColor: alpha(line, 0.34), bottomColor: alpha(line, 0), crosshairMarkerBackgroundColor: line, crosshairMarkerBorderColor: c.bg });
    };
    ref.paint = paint;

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

    return () => { if (frameId) cancelAnimationFrame(frameId); chart.remove(); chartRef.current = null; linesRef.current = []; };
  }, []);

  // Push data into persistent series.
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
      ref.volume.setData(hasVolume ? candles.map(r => ({ time: r.time, value: r.volume, color: alpha(r.close >= r.open ? up : down, 0.5) })) : []);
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

  // ATH / ATL / My Bag Entry reference line overlays.
  useEffect(() => {
    const ref = chartRef.current;
    if (!ref) return;
    for (const { series, line } of linesRef.current) {
      try { series.removePriceLine(line); } catch { /* ignore */ }
    }
    linesRef.current = [];
    const target = style === "line" ? ref.area : ref.candleSeries;
    const k = showMc ? mcFactor : 1;
    const add = (price, title, color, lineStyle) => {
      if (!price || !Number.isFinite(price) || price <= 0) return;
      try {
        const line = target.createPriceLine({
          price: price * k,
          color,
          lineWidth: 1,
          lineStyle,
          axisLabelVisible: true,
          title,
        });
        linesRef.current.push({ series: target, line });
      } catch { /* ignore */ }
    };
    if (ovAth && athPrice) add(athPrice, "ATH", "#f5b83d", LineStyle.Dashed);
    if (ovAtl && atlPrice) add(atlPrice, "ATL", "#94a3b8", LineStyle.Dashed);
    if (ovEntry && entryPrice) add(entryPrice, "ENTRY", "#c5ff4a", LineStyle.Solid);
  }, [style, showMc, mcFactor, ovAth, ovAtl, ovEntry, athPrice, atlPrice, entryPrice, candles]);

  // Live price ticks into the last candle.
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
  const hasAnyOverlay = !!(athPrice || atlPrice || entryPrice);

  return (
    <div className="tt-coin-chart">
      <div className="tt-coin-chart-bar">
        <div className="tt-coin-seg is-frames" role="group" aria-label="Timeframe">
          {frames.map((f, idx) => (
            <button key={f.id} type="button" className={frame === f.id ? "is-on" : ""} aria-pressed={frame === f.id} title={`${f.label} (shortcut ${idx + 1})`} onClick={() => setFrame(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="tt-coin-chart-tools">
          {hasAnyOverlay && (
            <div className="tt-coin-seg is-overlays" role="group" aria-label="Reference line overlays">
              {athPrice && (
                <button type="button" className={`is-ov-ath ${ovAth ? "is-on" : ""}`} aria-pressed={ovAth} onClick={() => setOvAth(v => !v)} title="Toggle ATH line">ATH</button>
              )}
              {atlPrice && (
                <button type="button" className={`is-ov-atl ${ovAtl ? "is-on" : ""}`} aria-pressed={ovAtl} onClick={() => setOvAtl(v => !v)} title="Toggle ATL line">ATL</button>
              )}
              {entryPrice && (
                <button type="button" className={`is-ov-entry ${ovEntry ? "is-on" : ""}`} aria-pressed={ovEntry} onClick={() => setOvEntry(v => !v)} title="Toggle My Bag entry line">Entry</button>
              )}
            </div>
          )}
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
