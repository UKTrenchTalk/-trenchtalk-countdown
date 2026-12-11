// out32: coin detail sheet: live stats + native chart. Opens from the Coins page (full screen on phones).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import CoinChart from "./CoinChart.jsx";
import { refreshCoin, chainLabel } from "./coinData.js";
import { fmtMoney, fmtPrice, fmtChange, fmtAge } from "./format.js";
import "./coins.css";
import { CoinPremiumBar } from "../premium/CoinTools.jsx"; // TC-46

function Change({ value }) {
  const text = fmtChange(value);
  if (!text) return <span>—</span>;
  return <span className={Number(value) >= 0 ? "is-up" : "is-down"}>{text}</span>;
}

export default function CoinDetail({ coin: initial, onClose }) {
  const [coin, setCoin] = useState(initial);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () => refreshCoin(initial).then(next => { if (live && next) setCoin(next); });
    load();
    const timer = setInterval(load, 30_000);
    return () => { live = false; clearInterval(timer); };
  }, [initial]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  const m = coin.market || {};
  const listed = coin.source === "coingecko";
  const address = listed ? "" : coin.mint;
  const image = coin.imageUrl || m.imageUrl;
  const copy = async () => {
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* ignore */ }
  };
  const valuationLabel = m.valuationType === "FDV" ? "FDV" : "Market cap";
  const stats = [
    [valuationLabel, fmtMoney(m.marketCapOrFdv), m.valuationType === "FDV" ? "Fully diluted: circulating supply not reported" : null],
    ...(m.fdv && m.valuationType === "MC" && Math.abs(m.fdv - m.marketCapOrFdv) / m.fdv > 0.01 ? [["FDV", fmtMoney(m.fdv)]] : []),
    ["24h volume", fmtMoney(m.volume24h)],
    ...(!listed ? [["Liquidity", fmtMoney(m.liquidity)]] : []),
    ...(m.txns24h ? [["24h trades", Number(m.txns24h).toLocaleString()]] : []),
    ...(fmtAge(m.pairCreatedAt) ? [["Age", fmtAge(m.pairCreatedAt)]] : []),
    ...(coin.marketCapRank ? [["Rank", `#${coin.marketCapRank}`]] : [])
  ];
  const links = [
    m.pairUrl && { label: listed ? "CoinGecko" : "DEX Screener", href: m.pairUrl },
    !listed && coin.pool && m.network && { label: "GeckoTerminal", href: `https://www.geckoterminal.com/${m.network}/pools/${coin.pool}` },
    coin.chainId === "solana" && { label: "Solscan", href: `https://solscan.io/token/${coin.mint}` },
    ...(coin.links?.websites || []).slice(0, 1).map(w => ({ label: "Website", href: w.url })),
    ...(coin.links?.socials || []).filter(s => /^(twitter|x|telegram)$/i.test(s.type)).slice(0, 2).map(s => ({ label: /telegram/i.test(s.type) ? "Telegram" : "X", href: s.url }))
  ].filter(link => link && /^https:\/\//.test(link.href));

  return createPortal(
    <div className="tt-coin-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="tt-coin-sheet" role="dialog" aria-modal="true" aria-label={`${coin.name} chart and stats`}>
        <header className="tt-coin-head">
          <button type="button" className="tt-coin-icon-btn" onClick={onClose} aria-label="Back">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <div className="tt-coin-id">
            {image ? <img src={image} alt="" className="tt-coin-logo" /> : <span className="tt-coin-logo is-fallback">{(coin.symbol || "?").slice(0, 3)}</span>}
            <div>
              <h2>{coin.name}</h2>
              <span>${coin.symbol}{coin.chainId ? ` · ${chainLabel(coin.chainId)}` : ""}{coin.protocol && !listed ? ` · ${coin.protocol}` : ""}</span>
            </div>
          </div>
          {address && <button type="button" className="tt-coin-copy" onClick={copy} title={address}>{copied ? "Copied" : `${address.slice(0, 4)}…${address.slice(-4)}`}</button>}
        </header>

        <div className="tt-coin-body">
          <div className="tt-coin-price">
            <strong>{fmtPrice(m.priceUsd)}</strong>
            <Change value={m.priceChange24h} /> <small>24h</small>
            {m.priceChange1h != null && <><Change value={m.priceChange1h} /> <small>1h</small></>}
          </div>

          <CoinPremiumBar coin={coin} />

          <CoinChart key={`${coin.source}:${coin.mint}`} coin={coin} />

          <dl className="tt-coin-stats">
            {stats.map(([label, value, hint]) => <div key={label} title={hint || undefined}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>

          {links.length > 0 && <div className="tt-coin-links">{links.map(link => <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">{link.label} ↗</a>)}</div>}
          <p className="tt-coin-source">Data: {listed ? "CoinGecko" : "DEX Screener · charts by GeckoTerminal"}. Third-party data, can be delayed or wrong.</p>
        </div>
      </section>
    </div>,
    document.body
  );
}
