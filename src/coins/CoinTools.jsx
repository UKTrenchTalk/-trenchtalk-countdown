// TC-51 / TC-111: 100% NATIVE Security & Risk Intelligence Panel + Interactive Holder Breakdown & Whale Inspector.
// ZERO external outbound links anywhere in this module.
import { useMemo, useState } from "react";
import { contractKind } from "./coinTools.js";
import { fmtAge, fmtMoney } from "./format.js";

const short = (a) => (a && a.length > 12 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a || "—");
const LEVEL = { good: "Low risk", warn: "Moderate", danger: "High risk" };
const CATEGORY_ORDER = ["Authorities", "Tradeability", "Liquidity", "Holders"];

function copyText(text, onDone) {
  if (!text) return;
  try {
    navigator.clipboard.writeText(text).then(() => onDone?.(text)).catch(() => {});
  } catch { /* ignore */ }
}

/** Expanded native Security & Risk Intelligence panel. */
export function SafetyPanel({ coin, safety, holders, expanded = true }) {
  const kind = contractKind(coin);
  const m = coin?.market || {};
  const [openIssue, setOpenIssue] = useState(null);

  const grouped = useMemo(() => {
    const map = new Map();
    const list = [...(safety?.checks || [])];
    // Append derived native on-chain market health checks (always real, zero fake values).
    const liq = Number(m.liquidity) || 0;
    const mc = Number(m.marketCapOrFdv) || 0;
    if (liq > 0 && mc > 0) {
      const ratio = (liq / mc) * 100;
      list.push({
        id: "liqmc",
        category: "Liquidity",
        label: "Liq / MC ratio",
        value: `${ratio.toFixed(ratio >= 10 ? 1 : 2)}%`,
        tone: ratio >= 8 ? "good" : ratio >= 3 ? "warn" : "bad",
        hint: "Higher ratio means lower slippage and harder to manipulate",
      });
    }
    const age = fmtAge(m.pairCreatedAt);
    if (age) {
      const days = (Date.now() - Number(m.pairCreatedAt)) / 86_400_000;
      list.push({
        id: "maturity",
        category: "Liquidity",
        label: "Pool age",
        value: age,
        tone: days >= 14 ? "good" : days >= 2 ? "warn" : "bad",
        hint: "Age of the oldest indexed liquidity pool",
      });
    }
    const buys = Number(m.buys24h) || 0;
    const sells = Number(m.sells24h) || 0;
    if (buys + sells > 0) {
      const ratio = buys / Math.max(1, sells);
      list.push({
        id: "bsratio",
        category: "Tradeability",
        label: "24h buy/sell ratio",
        value: `${ratio.toFixed(2)}×`,
        tone: ratio >= 1.05 ? "good" : ratio >= 0.75 ? "neutral" : "warn",
        hint: `${buys.toLocaleString()} buys vs ${sells.toLocaleString()} sells in 24h`,
      });
    }
    if (holders?.count && !list.some((c) => c.id === "hcount")) {
      list.push({
        id: "hcount",
        category: "Holders",
        label: "Total holders",
        value: Number(holders.count).toLocaleString(),
        tone: holders.count >= 1000 ? "good" : holders.count >= 200 ? "neutral" : "warn",
      });
    }
    for (const c of list) {
      const cat = c.category || "General";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(c);
    }
    return [...map.entries()].sort((a, b) => {
      const ai = CATEGORY_ORDER.indexOf(a[0]);
      const bi = CATEGORY_ORDER.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
  }, [safety, m.liquidity, m.marketCapOrFdv, m.pairCreatedAt, m.buys24h, m.sells24h, holders]);

  const goodCount = (safety?.checks || []).filter((c) => c.tone === "good").length;
  const warnCount = (safety?.checks || []).filter((c) => c.tone === "warn").length;
  const badCount = (safety?.checks || []).filter((c) => c.tone === "bad").length;
  const riskScore = safety?.score != null ? Math.min(100, Math.max(0, Math.round(safety.score))) : null;
  const riskTone = safety?.level === "danger" ? "danger" : safety?.level === "warn" ? "warn" : "good";

  return (
    <section className="tt-coin-safety" aria-label="Security and risk intelligence" aria-busy={safety === undefined && !!kind}>
      <header className="tt-safety-head">
        <div>
          <strong>Security &amp; risk intelligence</strong>
          <span>
            {safety?.source ? `Live scan via ${safety.source}` : kind ? "Automated contract & pool audit" : "Major listed asset (no single DEX contract)"}
          </span>
        </div>
        {safety?.level && (
          <span className={`tt-coin-level is-${riskTone}`}>
            {LEVEL[safety.level] || safety.level}
            {riskScore != null && <small>{riskScore}/100 risk</small>}
          </span>
        )}
        {kind && safety === undefined && <span className="tt-coin-level is-loading">Scanning…</span>}
      </header>

      {safety && (
        <div className="tt-safety-summary">
          <div className="tt-safety-counts">
            <span className="is-good"><b>{goodCount}</b> passed</span>
            <span className="is-warn"><b>{warnCount}</b> warning{warnCount === 1 ? "" : "s"}</span>
            <span className="is-bad"><b>{badCount}</b> critical</span>
          </div>
          {riskScore != null && (
            <div className="tt-safety-meter" aria-label={`Risk score ${riskScore} out of 100`}>
              <i className={`is-${riskTone}`} style={{ width: `${Math.max(4, riskScore)}%` }} />
            </div>
          )}
        </div>
      )}

      {kind && safety === undefined && (
        <div className="tt-coin-safety-grid is-loading" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => <div key={i}><span /><b /></div>)}
        </div>
      )}

      {kind && safety === null && (
        <p className="tt-coin-safety-miss">
          Automated contract scan is unavailable for this token right now. Pool liquidity, age, and buy/sell checks are shown below.
        </p>
      )}

      {grouped.length > 0 && (
        <div className="tt-safety-groups">
          {(expanded ? grouped : grouped.slice(0, 2)).map(([cat, items]) => (
            <div key={cat} className="tt-safety-group">
              <h4>{cat}</h4>
              <div className="tt-coin-safety-grid">
                {items.map((c) => (
                  <div key={c.id} className={`is-${c.tone || "neutral"}`} title={c.hint || undefined}>
                    <span>{c.label}</span>
                    <b>{c.value}</b>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {expanded && safety?.issues?.length > 0 && (
        <div className="tt-safety-issues-wrap">
          <h4>All flagged risks ({safety.issues.length})</h4>
          <ul className="tt-coin-issues">
            {safety.issues.map((x, idx) => {
              const isOpen = openIssue === idx;
              return (
                <li key={`${x.text}-${idx}`} className={`is-${x.level}`}>
                  <button type="button" className="tt-issue-btn" onClick={() => setOpenIssue(isOpen ? null : idx)} aria-expanded={isOpen}>
                    <span className="tt-issue-badge">{x.level}</span>
                    <span className="tt-issue-text">{x.text}</span>
                    {x.description && <span className="tt-issue-chev">{isOpen ? "−" : "+"}</span>}
                  </button>
                  {isOpen && x.description && <p className="tt-issue-desc">{x.description}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {expanded && Array.isArray(coin?.pools) && coin.pools.length > 0 && (
        <div className="tt-safety-pools">
          <h4>Indexed pools ({coin.poolCount || coin.pools.length})</h4>
          <div className="tt-pools-list">
            {coin.pools.slice(0, 5).map((p) => (
              <div key={p.pairAddress} className="tt-pool-row">
                <div>
                  <strong>{p.dexLabel}</strong>
                  <span>{coin.symbol}/{p.quoteSymbol || "?"}{p.labels?.length ? ` · ${p.labels.join(" ")}` : ""}</span>
                </div>
                <div className="tt-pool-nums">
                  <span><small>Liq</small> <b>{fmtMoney(p.liquidity)}</b></span>
                  <span><small>24h Vol</small> <b>{fmtMoney(p.volume24h)}</b></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="tt-coin-safety-foot">
        {safety?.source ? `Checks sourced natively from ${safety.source} & DEX pool feeds.` : "Derived from live market & pool feeds."} Automated checks can miss things. Not financial advice.
      </p>
    </section>
  );
}

/* ------------------------------- Native Bubble Packing & Whale Inspector ------------------------------- */
function pack(rows) {
  const items = rows.map((h) => ({ ...h, r: Math.max(1.2, Math.sqrt(h.pct)) }));
  const placed = [];
  for (const it of items) {
    if (!placed.length) { it.x = 0; it.y = 0; placed.push(it); continue; }
    let t = 0;
    for (;;) {
      const ang = t * 0.9; const dist = t * 0.22;
      const x = Math.cos(ang) * dist; const y = Math.sin(ang) * dist * 0.78;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + it.r + 0.35)) { it.x = x; it.y = y; placed.push(it); break; }
      t += 0.35;
      if (t > 4000) { it.x = x; it.y = y; placed.push(it); break; }
    }
  }
  const minX = Math.min(...placed.map((p) => p.x - p.r)); const maxX = Math.max(...placed.map((p) => p.x + p.r));
  const minY = Math.min(...placed.map((p) => p.y - p.r)); const maxY = Math.max(...placed.map((p) => p.y + p.r));
  return { placed, box: [minX - 1, minY - 1, maxX - minX + 2, maxY - minY + 2] };
}

function holderTone(h) {
  if (h.isBurn) return "is-burn";
  if (h.isLp) return "is-lp";
  if (h.isInsider) return "is-insider";
  if (h.isCreator) return "is-creator";
  if (h.pct >= 15) return "is-hot";
  if (h.pct >= 5) return "is-warm";
  return "is-cool";
}

function holderBadges(h) {
  const b = [];
  if (h.isLp) b.push({ cls: "is-lp", label: "LP / Pool" });
  if (h.isBurn) b.push({ cls: "is-burn", label: "Burn" });
  if (h.isCreator) b.push({ cls: "is-creator", label: "Dev" });
  if (h.isInsider) b.push({ cls: "is-insider", label: "Insider" });
  if (h.locked) b.push({ cls: "is-locked", label: "Locked" });
  if (!b.length && h.pct >= 5) b.push({ cls: "is-whale", label: "Whale" });
  if (h.contract && !h.isLp) b.push({ cls: "is-contract", label: "Contract" });
  return b;
}

export function BubblesPanel({ coin, safety, holders }) {
  const [sel, setSel] = useState(0);
  const [copiedAddr, setCopiedAddr] = useState("");
  const kind = contractKind(coin);
  const mc = Number(coin?.market?.marketCapOrFdv) || 0;
  const rows = useMemo(() => (safety?.holders || []).slice(0, 20), [safety]);
  const bubbleRows = useMemo(() => rows.slice(0, 14), [rows]);
  const { placed, box } = useMemo(() => (bubbleRows.length ? pack(bubbleRows) : { placed: [], box: [0, 0, 1, 1] }), [bubbleRows]);

  const nonLpRows = rows.filter((h) => !h.isLp && !h.isBurn);
  const top10Pct = nonLpRows.slice(0, 10).reduce((s, h) => s + h.pct, 0);
  const lpPct = rows.filter((h) => h.isLp).reduce((s, h) => s + h.pct, 0);
  const burnPct = rows.filter((h) => h.isBurn).reduce((s, h) => s + h.pct, 0);
  const restPct = Math.max(0, 100 - top10Pct - lpPct - burnPct);
  const cur = placed[sel] || placed[0];

  const onCopy = (addr) => copyText(addr, (a) => { setCopiedAddr(a); setTimeout(() => setCopiedAddr(""), 1300); });

  return (
    <section className="tt-bm" aria-label="Native holder map and whale inspector">
      <header className="tt-bm-head">
        <div>
          <strong>Holder map &amp; whale inspector</strong>
          <span>Native supply distribution for {coin.symbol ? `$${coin.symbol}` : "this coin"} — tap any bubble or wallet to copy</span>
        </div>
        {holders?.count ? <span className="tt-bm-count">{Number(holders.count).toLocaleString()} holders</span> : safety?.holderCount ? <span className="tt-bm-count">{Number(safety.holderCount).toLocaleString()} holders</span> : null}
      </header>

      {!kind ? (
        <div className="tt-bm-empty">
          <strong>No holder map for this asset</strong>
          <p>Large listed coins trade across centralized venues and don&apos;t have a single token contract to map.</p>
        </div>
      ) : safety === undefined ? (
        <div className="tt-bm-empty"><strong>Mapping top holders…</strong><p>Scanning on-chain supply distribution.</p></div>
      ) : !rows.length ? (
        <div className="tt-bm-empty"><strong>Holder list unavailable</strong><p>On-chain holder data wasn&apos;t returned for this token right now.</p></div>
      ) : (
        <div className="tt-bm-native">
          {/* Supply concentration stacked gauge */}
          <div className="tt-bm-gauge-wrap">
            <div className="tt-bm-gauge" role="img" aria-label="Supply distribution breakdown">
              {top10Pct > 0 && <i className="is-top10" style={{ width: `${Math.min(100, top10Pct)}%` }} title={`Top 10 wallets: ${top10Pct.toFixed(1)}%`} />}
              {lpPct > 0 && <i className="is-lp" style={{ width: `${Math.min(100, lpPct)}%` }} title={`LP / Pools: ${lpPct.toFixed(1)}%`} />}
              {burnPct > 0 && <i className="is-burn" style={{ width: `${Math.min(100, burnPct)}%` }} title={`Burned: ${burnPct.toFixed(1)}%`} />}
              {restPct > 0 && <i className="is-rest" style={{ width: `${Math.min(100, restPct)}%` }} title={`Other holders: ${restPct.toFixed(1)}%`} />}
            </div>
            <div className="tt-bm-legend">
              <span><em className="is-top10" />Top 10 wallets <b>{top10Pct.toFixed(1)}%</b></span>
              {lpPct > 0 && <span><em className="is-lp" />LP/Pools <b>{lpPct.toFixed(1)}%</b></span>}
              {burnPct > 0 && <span><em className="is-burn" />Burned <b>{burnPct.toFixed(1)}%</b></span>}
              <span><em className="is-rest" />Everyone else <b>{restPct.toFixed(1)}%</b></span>
            </div>
          </div>

          {/* Interactive SVG Bubble Map */}
          <div className="tt-bm-svg-box">
            <svg viewBox={box.join(" ")} role="img" aria-label={`Top ${bubbleRows.length} holders of ${coin.symbol}`} preserveAspectRatio="xMidYMid meet">
              {placed.map((p, i) => (
                <g
                  key={`${p.address}-${i}`}
                  className={`tt-bm-bubble ${holderTone(p)} ${i === sel ? "is-sel" : ""}`}
                  onClick={() => setSel(i)}
                  tabIndex={0}
                  role="button"
                  aria-label={`${short(p.address)} holds ${p.pct.toFixed(2)}%`}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(i); } }}
                >
                  <circle cx={p.x} cy={p.y} r={p.r} />
                  {p.r > 2.3 && (
                    <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(p.r * 0.42, 2.4)}>
                      {p.pct >= 10 ? p.pct.toFixed(0) : p.pct.toFixed(1)}%
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>

          {/* Selected wallet detail strip (copy address, ZERO external links) */}
          {cur && (
            <div className="tt-bm-sel">
              <div className="tt-bm-sel-main">
                <button type="button" className="tt-bm-copyaddr" onClick={() => onCopy(cur.address)} title="Copy full wallet address">
                  {copiedAddr === cur.address ? "Copied!" : short(cur.address)}
                </button>
                <span>holds <b>{cur.pct.toFixed(2)}%</b></span>
                {mc > 0 && <span className="tt-bm-usd">≈ {fmtMoney((cur.pct / 100) * mc)}</span>}
                {cur.tag && <span className="tt-bm-tag">{cur.tag}</span>}
              </div>
              <div className="tt-bm-sel-badges">
                {holderBadges(cur).map((b) => <span key={b.label} className={`tt-hbadge ${b.cls}`}>{b.label}</span>)}
              </div>
            </div>
          )}

          {/* Clickable Top Holders Table */}
          <div className="tt-htable-wrap">
            <div className="tt-htable-head">
              <span>#</span><span>Wallet</span><span>Share</span><span>Est. value</span>
            </div>
            <div className="tt-htable-body">
              {rows.map((h, i) => {
                const badges = holderBadges(h);
                const estUsd = mc > 0 ? (h.pct / 100) * mc : null;
                return (
                  <button
                    key={`${h.address}-${i}`}
                    type="button"
                    className={`tt-hrow ${i === sel ? "is-sel" : ""}`}
                    onClick={() => { setSel(i < bubbleRows.length ? i : sel); onCopy(h.address); }}
                    title="Click to inspect & copy address"
                  >
                    <span className="tt-hrank">{i + 1}</span>
                    <span className="tt-haddr">
                      <b>{copiedAddr === h.address ? "Copied!" : short(h.address)}</b>
                      <span className="tt-hbadges">
                        {h.tag && <em className="tt-hbadge is-tag">{h.tag.slice(0, 18)}</em>}
                        {badges.slice(0, 2).map((b) => <em key={b.label} className={`tt-hbadge ${b.cls}`}>{b.label}</em>)}
                      </span>
                    </span>
                    <span className="tt-hshare">
                      <b>{h.pct.toFixed(2)}%</b>
                      <span className="tt-hbar"><i className={holderTone(h)} style={{ width: `${Math.min(100, (h.pct / Math.max(rows[0].pct, 1)) * 100)}%` }} /></span>
                    </span>
                    <span className="tt-hval">{estUsd ? fmtMoney(estUsd) : "—"}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="tt-bm-note">
            Bubble size = share of supply. Est. value uses current live {coin.market?.valuationType || "MC"}. Tap any wallet row to copy its full address.
          </p>
        </div>
      )}
    </section>
  );
}
