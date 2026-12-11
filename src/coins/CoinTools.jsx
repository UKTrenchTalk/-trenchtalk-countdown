// TC-51: Quick Tools link row, Live Safety Check card and the Bubblemaps view for the coin page.
import { useMemo, useState } from "react";
import { bubblemapsEmbedChain, bubblemapsUrl, contractKind, GOPLUS_CHAIN, quickTools } from "./coinTools.js";

const PARTNER_ID = String(import.meta.env.VITE_BUBBLEMAPS_PARTNER_ID || "").trim(); // not a secret; unlocks iframe.bubblemaps.io on our domains
const short = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || "");

export function QuickTools({ coin }) {
  const tools = quickTools(coin);
  if (!tools.length) return null;
  return (
    <nav className="tt-coin-tools" aria-label="Research tools">
      {tools.map((t) => <a key={t.id} className={`tt-coin-tool is-${t.id}`} href={t.href} target="_blank" rel="noopener noreferrer">{t.label}<i aria-hidden="true">↗</i></a>)}
    </nav>
  );
}

const LEVEL = { good: "Good", warn: "Warn", danger: "Danger" };

/** safety: undefined = loading, null = not covered / failed. */
export function SafetyCard({ coin, safety }) {
  const kind = contractKind(coin);
  if (!kind) return null;
  const fallback = kind === "solana"
    ? { label: "Check on RugCheck ↗", href: `https://rugcheck.xyz/tokens/${encodeURIComponent(coin.mint)}` }
    : { label: "Check on GoPlus ↗", href: GOPLUS_CHAIN[coin.chainId] ? `https://gopluslabs.io/token-security/${GOPLUS_CHAIN[coin.chainId]}/${encodeURIComponent(coin.mint)}` : "https://gopluslabs.io/token-security" };
  return (
    <section className="tt-coin-safety" aria-label="Live safety check" aria-busy={safety === undefined}>
      <header>
        <strong>Live safety check</strong>
        {safety?.level && <span className={`tt-coin-level is-${safety.level}`}>{LEVEL[safety.level]}{safety.score != null ? <small>{safety.score}/100 risk</small> : null}</span>}
        {safety === undefined && <span className="tt-coin-level is-loading">Scanning…</span>}
      </header>
      {safety === undefined && <div className="tt-coin-safety-grid is-loading" aria-hidden="true">{Array.from({ length: 4 }, (_, i) => <div key={i}><span /><b /></div>)}</div>}
      {safety === null && <p className="tt-coin-safety-miss">No automated report for this token yet. <a href={fallback.href} target="_blank" rel="noopener noreferrer">{fallback.label}</a></p>}
      {safety && (
        <>
          <div className="tt-coin-safety-grid">
            {safety.checks.map((c) => <div key={c.id} className={`is-${c.tone}`}><span>{c.label}</span><b>{c.value}</b></div>)}
          </div>
          {safety.issues?.length > 0 && <ul className="tt-coin-issues">{safety.issues.map((x) => <li key={x.text} className={`is-${x.level}`}>{x.text}</li>)}</ul>}
          <p className="tt-coin-safety-foot">Via {safety.source}. Automated checks miss things. Not a guarantee or advice.</p>
        </>
      )}
    </section>
  );
}

/* ------------------------------- bubble packing ------------------------------- */
function pack(rows) {
  const items = rows.map((h) => ({ ...h, r: Math.sqrt(h.pct) }));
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

function HolderBubbles({ coin, safety }) {
  const [sel, setSel] = useState(0);
  const rows = useMemo(() => (safety?.holders || []).slice(0, 12), [safety]);
  const { placed, box } = useMemo(() => (rows.length ? pack(rows) : { placed: [], box: [0, 0, 1, 1] }), [rows]);
  const total = rows.reduce((s, h) => s + h.pct, 0);
  const tone = (p) => (p >= 20 ? "is-hot" : p >= 5 ? "is-warm" : "is-cool");
  const cur = placed[sel] || placed[0];
  const kind = contractKind(coin);
  return (
    <div className="tt-bm-native">
      <svg viewBox={box.join(" ")} role="img" aria-label={`Top ${rows.length} holders of ${coin.symbol}, sized by share of supply`} preserveAspectRatio="xMidYMid meet">
        {placed.map((p, i) => (
          <g key={p.address} className={`tt-bm-bubble ${tone(p.pct)} ${i === sel ? "is-sel" : ""}`} onClick={() => setSel(i)} tabIndex={0} role="button" aria-label={`${short(p.address)} holds ${p.pct.toFixed(2)}%`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(i); } }}>
            <circle cx={p.x} cy={p.y} r={p.r} />
            {p.r > 2.6 && <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(p.r * 0.42, 2.6)}>{p.pct >= 10 ? p.pct.toFixed(0) : p.pct.toFixed(1)}%</text>}
          </g>
        ))}
      </svg>
      {cur && (
        <p className="tt-bm-sel">
          <b>{short(cur.address)}</b> holds <b>{cur.pct.toFixed(2)}%</b>{cur.tag ? ` · ${cur.tag}` : ""}{cur.contract ? " · contract" : ""}{cur.locked ? " · locked" : ""}
          {kind === "solana" && <a href={`https://solscan.io/account/${encodeURIComponent(cur.address)}`} target="_blank" rel="noopener noreferrer">Solscan ↗</a>}
        </p>
      )}
      <p className="tt-bm-note">Top {rows.length} holders = <b>{total.toFixed(1)}%</b> of supply. Bubble size = share held. For wallet clusters and transfer links, open the full Bubblemaps.</p>
    </div>
  );
}

function EmbedFrame({ src, title }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="tt-bm-frame">
      {!loaded && <div className="tt-bm-loading">Loading Bubblemaps…</div>}
      <iframe title={title} src={src} allow="clipboard-write" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" onLoad={() => setLoaded(true)} />
    </div>
  );
}

export function BubblesPanel({ coin, safety }) {
  const kind = contractKind(coin);
  const href = bubblemapsUrl(coin);
  const embedChain = bubblemapsEmbedChain(coin);
  const embed = PARTNER_ID && embedChain ? `https://iframe.bubblemaps.io/map?chain=${embedChain}&address=${encodeURIComponent(coin.mint)}&partnerId=${encodeURIComponent(PARTNER_ID)}` : null;
  return (
    <section className="tt-bm" aria-label="Bubblemaps">
      <header className="tt-bm-head">
        <div><strong>Bubblemaps</strong><span>See who holds {coin.symbol ? `$${coin.symbol}` : "this coin"} and how wallets connect</span></div>
        {href && <a className="tt-bm-open" href={href} target="_blank" rel="noopener noreferrer">Open in Bubblemaps ↗</a>}
      </header>
      {!kind || !href ? (
        <div className="tt-bm-empty">
          <strong>No bubble map for this one</strong>
          <p>{coin.source === "coingecko" ? "Large listed coins like this don't have a single token contract to map." : "Bubblemaps doesn't cover this chain yet."}</p>
        </div>
      ) : embed ? (
        <EmbedFrame key={embed} src={embed} title={`Bubblemaps for ${coin.name}`} />
      ) : safety === undefined ? (
        <div className="tt-bm-loading is-block">Mapping holders…</div>
      ) : safety?.holders?.length ? (
        <HolderBubbles coin={coin} safety={safety} />
      ) : (
        <div className="tt-bm-empty">
          <strong>Holder data isn't available yet</strong>
          <p>New or low-liquidity tokens can take a while to index. The full Bubblemaps view may have it.</p>
          <a className="tt-bm-open is-big" href={href} target="_blank" rel="noopener noreferrer">Open in Bubblemaps ↗</a>
        </div>
      )}
    </section>
  );
}
