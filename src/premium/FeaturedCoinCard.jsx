// TC-46: Premium "Featured coin" callout on a profile, with live market cap + 24h change.
import { useEffect, useState } from "react";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebase.js";
import { refreshCoin } from "../coins/coinData.js";
import { fmtMoney, fmtPrice, fmtChange } from "../coins/format.js";
import { Spark } from "./PremiumLock.jsx";
import CoinLogo from "../coins/CoinLogo.jsx"; // TC-108
import "./premium.css";

const clip = (v, k) => String(v || "").slice(0, k);
export function featuredFromCoin(coin) {
  if (!coin) return null;
  const listed = coin.source === "coingecko";
  return {
    source: listed ? "coingecko" : "dexscreener", chainId: clip(coin.chainId, 32),
    address: listed ? "" : clip(coin.mint, 100), coinId: listed ? clip(coin.coinId || coin.mint, 100) : "",
    symbol: clip(coin.symbol, 20), name: clip(coin.name, 60),
    imageUrl: /^https:\/\//.test(coin.imageUrl || coin.market?.imageUrl || "") ? clip(coin.imageUrl || coin.market?.imageUrl, 600) : "",
  };
}
/** Set (or clear with null) your featured coin on both profile docs. */
export async function setFeaturedCoin(uid, coin) {
  const featuredCoin = featuredFromCoin(coin);
  await updateDoc(doc(db, "users", uid), { featuredCoin });
  await setDoc(doc(db, "publicProfiles", uid), { featuredCoin }, { merge: true });
  return featuredCoin;
}

export default function FeaturedCoinCard({ coin, own = false, uid = "" }) {
  const [live, setLive] = useState(null);
  const [hidden, setHidden] = useState(false);
  const key = `${coin?.source}:${coin?.address || coin?.coinId}`;
  useEffect(() => {
    let on = true;
    const base = coin.source === "coingecko"
      ? { source: "coingecko", coinId: coin.coinId, mint: coin.coinId, market: {} }
      : { source: "dexscreener", chainId: coin.chainId, mint: coin.address, market: {} };
    const load = () => refreshCoin(base).then((c) => { if (on && c?.market) setLive(c); }).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { on = false; clearInterval(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (hidden) return null;
  const m = live?.market || {};
  const ch = Number(m.priceChange24h);
  const href = coin.source === "coingecko" ? `https://www.coingecko.com/en/coins/${encodeURIComponent(coin.coinId)}` : `https://dexscreener.com/${encodeURIComponent(coin.chainId)}/${encodeURIComponent(coin.address)}`;
  const img = coin.imageUrl || m.imageUrl || live?.imageUrl;
  return (
    <div className="ttpm-featured">
      <span className="ttpm-featured-tag"><Spark size={11} /> Featured coin</span>
      <a className="ttpm-featured-main" href={href} target="_blank" rel="noopener noreferrer">
        <CoinLogo src={img} symbol={coin.symbol} alt="" fallbackClassName="ttpm-featured-fallback" />
        <span className="ttpm-featured-id"><strong>${coin.symbol}</strong><small>{coin.name}</small></span>
        <span className="ttpm-featured-stats">
          <span><small>MC</small><b>{fmtMoney(m.marketCapOrFdv) || "—"}</b></span>
          <span><small>Price</small><b>{fmtPrice(m.priceUsd) || "—"}</b></span>
          <span><small>24h</small><b className={Number.isFinite(ch) ? (ch >= 0 ? "is-up" : "is-down") : ""}>{fmtChange(m.priceChange24h) || "—"}</b></span>
        </span>
      </a>
      {own && uid && <button type="button" className="ttpm-featured-x" aria-label="Remove featured coin" title="Remove from profile" onClick={() => setFeaturedCoin(uid, null).then(() => setHidden(true)).catch(() => {})}>×</button>}
    </div>
  );
}
