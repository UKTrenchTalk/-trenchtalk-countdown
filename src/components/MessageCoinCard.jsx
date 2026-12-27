// Compact Live Solana CA / Coin Preview Card rendered inside Messages bubbles.
// Uses module-level memory caching + in-flight deduplication so scrolling/re-rendering is instant.
import { memo, useEffect, useMemo, useState } from "react";
import Icon from "./Icon.jsx";

const BASE58_RE = /(?<![A-Za-z0-9/._-])([1-9A-HJ-NP-Za-km-z]{32,44})(?![A-Za-z0-9/._-])/g;
const CACHE_TTL_MS = 90_000;
const coinCache = new Map(); // ca -> { data, at }
const inflight = new Map(); // ca -> Promise

export function extractSolanaAddresses(text) {
  if (!text || typeof text !== "string") return [];
  // Strip URLs first so long URL slugs don't trigger false positives, while keeping ?ca= or /solana/<ca>
  const stripped = text.replace(/https?:\/\/[^\s]+/g, (url) => {
    const m = url.match(/solana\/([1-9A-HJ-NP-Za-km-z]{32,44})/);
    return m ? ` ${m[1]} ` : " ";
  });
  const found = [];
  const seen = new Set();
  let match;
  BASE58_RE.lastIndex = 0;
  while ((match = BASE58_RE.exec(stripped)) !== null) {
    const ca = match[1];
    // Require a mix of upper, lower, and digits (real base58 Solana pubkeys)
    if (seen.has(ca)) continue;
    if (!/[0-9]/.test(ca) || !/[a-z]/.test(ca) || !/[A-Z]/.test(ca)) continue;
    seen.add(ca);
    found.push(ca);
    if (found.length >= 2) break; // cap at 2 cards per message
  }
  return found;
}

export function fmtUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "$0.00";
  if (v >= 1) return `$${v.toLocaleString(undefined, { maximumFractionDigits: v >= 100 ? 2 : 4 })}`;
  if (v >= 0.001) return `$${v.toFixed(5)}`;
  return `$${v.toPrecision(3)}`;
}

export function fmtCompact(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${Math.round(v)}`;
}

export async function fetchCoinMeta(ca) {
  const cached = coinCache.get(ca);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;
  if (inflight.has(ca)) return inflight.get(ca);

  const req = (async () => {
    try {
      const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(ca)}`);
      if (!res.ok) return null;
      const json = await res.json();
      const pairs = Array.isArray(json?.pairs) ? json.pairs : [];
      const solPairs = pairs.filter((p) => p.chainId === "solana");
      const list = solPairs.length ? solPairs : pairs;
      if (!list.length) {
        coinCache.set(ca, { data: null, at: Date.now() });
        return null;
      }
      list.sort((a, b) => (Number(b.liquidity?.usd) || 0) - (Number(a.liquidity?.usd) || 0));
      const best = list[0];
      const base = best.baseToken || {};
      const data = {
        mint: base.address || ca,
        chainId: best.chainId || "solana",
        symbol: base.symbol || "TOKEN",
        name: base.name || base.symbol || "Solana Token",
        imageUrl: best.info?.imageUrl || "",
        priceUsd: Number(best.priceUsd) || 0,
        change24h: Number(best.priceChange?.h24 ?? 0),
        marketCap: Number(best.marketCap || best.fdv || 0),
        liquidity: Number(best.liquidity?.usd || 0),
        pairUrl: best.url || `https://dexscreener.com/${best.chainId || "solana"}/${base.address || ca}`,
      };
      coinCache.set(ca, { data, at: Date.now() });
      return data;
    } catch {
      return null;
    } finally {
      inflight.delete(ca);
    }
  })();

  inflight.set(ca, req);
  return req;
}

const SingleCoinCard = memo(function SingleCoinCard({ ca, onOpenCoin }) {
  const [coin, setCoin] = useState(() => coinCache.get(ca)?.data ?? undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    const cached = coinCache.get(ca);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setCoin(cached.data);
      return undefined;
    }
    fetchCoinMeta(ca).then((d) => { if (alive) setCoin(d); });
    return () => { alive = false; };
  }, [ca]);

  if (coin === null || coin === undefined) return null;

  const up = coin.change24h >= 0;
  const open = (e) => {
    e.stopPropagation();
    if (onOpenCoin) {
      onOpenCoin({
        source: "dexscreener",
        chainId: coin.chainId || "solana",
        mint: coin.mint,
        symbol: coin.symbol,
        name: coin.name,
        imageUrl: coin.imageUrl,
        market: {
          priceUsd: coin.priceUsd,
          change24h: coin.change24h,
          marketCap: coin.marketCap,
          liquidityUsd: coin.liquidity,
        },
      });
    } else if (coin.pairUrl) {
      window.open(coin.pairUrl, "_blank", "noopener,noreferrer");
    }
  };

  const copyCa = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(coin.mint).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="ttdm-coin-card" role="group" aria-label={`${coin.symbol} live price card`}>
      <div className="ttdm-coin-top">
        <div className="ttdm-coin-id">
          {coin.imageUrl
            ? <img className="ttdm-coin-logo" src={coin.imageUrl} alt="" loading="lazy" />
            : <span className="ttdm-coin-logo is-fallback">{(coin.symbol || "?").slice(0, 2).toUpperCase()}</span>}
          <div className="ttdm-coin-names">
            <strong>${coin.symbol}</strong>
            <span>{coin.name}</span>
          </div>
        </div>
        <div className="ttdm-coin-price-col">
          <strong>{fmtUsd(coin.priceUsd)}</strong>
          <span className={`ttdm-coin-chg ${up ? "is-up" : "is-down"}`}>
            {up ? "+" : ""}{coin.change24h.toFixed(1)}%
          </span>
        </div>
      </div>
      <div className="ttdm-coin-foot">
        <span className="ttdm-coin-mcap">MCap <b>{fmtCompact(coin.marketCap)}</b></span>
        <div className="ttdm-coin-actions">
          <button type="button" className="ttdm-coin-copy" onClick={copyCa} title="Copy contract address">
            <Icon name={copied ? "check" : "copy"} size={12} />
            <span>{copied ? "Copied" : `${coin.mint.slice(0, 4)}…${coin.mint.slice(-4)}`}</span>
          </button>
          <button type="button" className="ttdm-coin-open" onClick={open}>
            <span>Open Coin</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </div>
  );
});

export const MessageCoinCards = memo(function MessageCoinCards({ text, onOpenCoin }) {
  const cas = useMemo(() => extractSolanaAddresses(text), [text]);
  if (!cas.length) return null;
  return (
    <div className="ttdm-coin-cards">
      {cas.map((ca) => (
        <SingleCoinCard key={ca} ca={ca} onOpenCoin={onOpenCoin} />
      ))}
    </div>
  );
});
