// TC-47: Premium call tracking. A post can carry an immutable `callData` stamp (entry price + market cap at
// publish time). Everyone sees the live multiple on the post and the author's call record on their profile.
import { useEffect, useMemo, useState } from "react";
import { isEvmAddress, isSolanaAddress, lookupToken, refreshCoin, searchCoins } from "../coins/coinData.js";

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

/** First Solana / EVM contract address in a post's text (ignores links). */
export function detectAddress(text) {
  for (const raw of String(text || "").split(/\s+/)) {
    if (!raw || /^https?:|\//i.test(raw)) continue;
    const t = raw.replace(/^[^0-9A-Za-z]+|[^0-9A-Za-z]+$/g, "");
    if (isEvmAddress(t)) return t;
    if (t.length >= 32 && isSolanaAddress(t) && /\d/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t)) return t;
  }
  return "";
}

/** Resolve a pasted contract address to a coin with live market data (or null). */
export async function resolveAddress(address) {
  if (!address) return null;
  try {
    if (isSolanaAddress(address) && !isEvmAddress(address)) {
      const coin = await lookupToken("solana", address);
      if (coin) return coin;
    }
    const list = await searchCoins(address);
    const lower = address.toLowerCase();
    return list.find((c) => String(c.mint || "").toLowerCase() === lower) || null;
  } catch { return null; }
}

/** What gets stamped on the post (calledAt is added as the server time in createPost). */
export function callFromCoin(coin) {
  if (!coin) return null;
  const m = coin.market || {};
  const listed = coin.source === "coingecko";
  const address = listed ? String(coin.coinId || "").slice(0, 100) : String(coin.mint || "").slice(0, 100);
  const entryMcap = num(m.marketCapOrFdv);
  const entryPriceUsd = num(m.priceUsd);
  if (!address || (!entryMcap && !entryPriceUsd)) return null;
  const logo = String(coin.imageUrl || m.imageUrl || "");
  return {
    address,
    chain: listed ? "listed" : String(coin.chainId || "solana").slice(0, 32),
    source: listed ? "coingecko" : "dexscreener",
    symbol: String(coin.symbol || "?").replace(/^\$/, "").slice(0, 20),
    name: String(coin.name || coin.symbol || "").slice(0, 60),
    logoUrl: /^https:\/\//.test(logo) ? logo.slice(0, 600) : "",
    entryPriceUsd,
    entryMcap,
  };
}

export function coinFromCall(call) {
  if (!call) return null;
  const listed = call.source === "coingecko";
  return {
    mint: listed ? `coingecko:${call.address}` : call.address,
    coinId: listed ? call.address : undefined,
    chainId: listed ? null : call.chain,
    source: listed ? "coingecko" : "dexscreener",
    symbol: call.symbol, name: call.name, imageUrl: call.logoUrl || null,
    market: { priceUsd: call.entryPriceUsd || null, marketCapOrFdv: call.entryMcap || null, imageUrl: call.logoUrl || null },
  };
}
export const callKey = (call) => `${call?.source || ""}:${call?.chain || ""}:${call?.address || ""}`;

/** Current value ÷ entry value (market cap first, price as the fallback). */
export function callMultiple(call, coin) {
  const m = coin?.market || {};
  const nowMc = num(m.marketCapOrFdv), nowPx = num(m.priceUsd);
  if (num(call?.entryMcap) && nowMc) return nowMc / call.entryMcap;
  if (num(call?.entryPriceUsd) && nowPx) return nowPx / call.entryPriceUsd;
  return null;
}
export function fmtMultiple(x) {
  if (x == null || !Number.isFinite(x)) return "";
  if (x >= 2) return `${x >= 100 ? Math.round(x) : x >= 10 ? x.toFixed(0) : x.toFixed(1)}x`;
  const pct = (x - 1) * 100;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct) >= 10 ? Math.abs(pct).toFixed(0) : Math.abs(pct).toFixed(1)}%`;
}

/* ---------- shared live cache (one fetch per coin per minute across the whole feed) ---------- */
const TTL = 60_000;
const cache = new Map(); // key -> { coin, at, p }
function loadLive(call) {
  const key = callKey(call);
  const hit = cache.get(key);
  if (hit && (hit.p || Date.now() - hit.at < TTL)) return hit.p || Promise.resolve(hit.coin);
  const base = hit?.coin || coinFromCall(call);
  const p = refreshCoin(base).then((coin) => {
    const ok = coin && coin !== base ? coin : hit?.coin || null;
    cache.set(key, { coin: ok, at: Date.now(), p: null });
    return ok;
  }).catch(() => { cache.set(key, { coin: hit?.coin || null, at: Date.now(), p: null }); return hit?.coin || null; });
  cache.set(key, { coin: hit?.coin || null, at: hit?.at || 0, p });
  return p;
}

/** Live coins for a list of calls: { [callKey]: coin }. Refreshes every minute while mounted. */
export function useLiveCalls(calls) {
  const key = (calls || []).map(callKey).join("|");
  const [map, setMap] = useState(() => {
    const out = {};
    for (const c of calls || []) { const hit = cache.get(callKey(c)); if (hit?.coin) out[callKey(c)] = hit.coin; }
    return out;
  });
  useEffect(() => {
    let on = true;
    const unique = [...new Map((calls || []).filter(Boolean).map((c) => [callKey(c), c])).values()].slice(0, 60);
    const run = () => Promise.all(unique.map((c) => loadLive(c).then((coin) => [callKey(c), coin])))
      .then((rows) => { if (on) setMap(Object.fromEntries(rows.filter(([, coin]) => coin))); });
    if (unique.length) run();
    const t = setInterval(run, TTL);
    return () => { on = false; clearInterval(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}
export function useLiveCall(call) {
  const k = call ? callKey(call) : "";
  const list = useMemo(() => (call ? [call] : []), [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return useLiveCalls(list)[k] || null;
}

/** Calls summary for a profile. A "win" is a call trading above its entry. */
export function callStats(posts, live) {
  const rows = posts.map((p) => ({ post: p, x: callMultiple(p.callData, live[callKey(p.callData)]) }));
  const known = rows.filter((r) => r.x != null);
  const best = known.reduce((b, r) => (b == null || r.x > b.x ? r : b), null);
  const wins = known.filter((r) => r.x >= 1).length;
  return { rows, total: posts.length, best, winRate: known.length ? Math.round((wins / known.length) * 100) : null };
}

export function openCoin(coin) {
  if (coin) window.dispatchEvent(new CustomEvent("tt:open-coin", { detail: coin }));
}
