// TC-51: research + safety tooling for the coin page. Link builders (DEX Screener, Bubblemaps, RugCheck, GoPlus,
// explorers, Birdeye, GMGN) and the keyless, browser-safe live safety check (RugCheck summary + GoPlus, both CORS-open).
import { isEvmAddress, isSolanaAddress } from "./coinData.js";

const enc = encodeURIComponent;

// DexScreener chainId -> GoPlus numeric chain id.
export const GOPLUS_CHAIN = { ethereum: "1", bsc: "56", base: "8453", arbitrum: "42161", polygon: "137", avalanche: "43114", optimism: "10", fantom: "250", cronos: "25" };
// DexScreener chainId -> Bubblemaps app slug (app.bubblemaps.io/{slug}/token/{address}).
export const BUBBLEMAPS_SLUG = { solana: "sol", ethereum: "eth", bsc: "bsc", base: "base", arbitrum: "arb", polygon: "poly", avalanche: "avax", optimism: "op", fantom: "ftm", cronos: "cro" };
// Chains the Bubblemaps iframe integration (iframe.bubblemaps.io) can draw.
const BUBBLEMAPS_IFRAME = { solana: "solana", ethereum: "eth", bsc: "bsc", base: "base", arbitrum: "arbitrum", polygon: "polygon", avalanche: "avalanche" };
const EXPLORER = {
  solana: ["Solscan", "https://solscan.io/token/"], ethereum: ["Etherscan", "https://etherscan.io/token/"], base: ["Basescan", "https://basescan.org/token/"],
  bsc: ["BscScan", "https://bscscan.com/token/"], arbitrum: ["Arbiscan", "https://arbiscan.io/token/"], avalanche: ["Snowtrace", "https://snowtrace.io/token/"],
  polygon: ["Polygonscan", "https://polygonscan.com/token/"], optimism: ["Optimism Etherscan", "https://optimistic.etherscan.io/token/"],
  fantom: ["FTMScan", "https://ftmscan.com/token/"], cronos: ["Cronoscan", "https://cronoscan.com/token/"]
};
const BIRDEYE_CHAIN = { solana: "solana", ethereum: "ethereum", bsc: "bsc", base: "base", arbitrum: "arbitrum", avalanche: "avalanche", polygon: "polygon", optimism: "optimism" };
const GMGN_CHAIN = { solana: "sol", ethereum: "eth", bsc: "bsc", base: "base" };

/** "solana" | "evm" | null for a coin with an on-chain contract address. */
export function contractKind(coin) {
  if (!coin || coin.source === "coingecko" || !coin.mint) return null;
  if (coin.chainId === "solana" && isSolanaAddress(coin.mint)) return "solana";
  if (coin.chainId !== "solana" && isEvmAddress(coin.mint)) return "evm";
  return null;
}

export const bubblemapsUrl = (coin) => {
  const slug = BUBBLEMAPS_SLUG[coin?.chainId];
  return contractKind(coin) && slug ? `https://app.bubblemaps.io/${slug}/token/${enc(coin.mint)}` : null;
};
export const bubblemapsEmbedChain = (coin) => (contractKind(coin) ? BUBBLEMAPS_IFRAME[coin.chainId] || null : null);

/** Quick Tools row: DEX Screener, Bubblemaps, a safety scanner, the chain explorer, Birdeye and GMGN. */
export function quickTools(coin) {
  const kind = contractKind(coin);
  const m = coin?.market || {};
  const out = [];
  const addr = coin?.mint ? enc(coin.mint) : "";
  if (coin?.source === "coingecko") {
    if (m.pairUrl) out.push({ id: "coingecko", label: "CoinGecko", href: m.pairUrl });
    return out;
  }
  const dex = m.pairUrl || (kind && coin.chainId ? `https://dexscreener.com/${enc(coin.chainId)}/${addr}` : null);
  if (dex) out.push({ id: "dex", label: "DEX Screener", href: dex });
  if (!kind) return out;
  const bm = bubblemapsUrl(coin);
  if (bm) out.push({ id: "bubblemaps", label: "Bubblemaps", href: bm });
  if (kind === "solana") out.push({ id: "rugcheck", label: "RugCheck", href: `https://rugcheck.xyz/tokens/${addr}` });
  else if (GOPLUS_CHAIN[coin.chainId]) out.push({ id: "goplus", label: "GoPlus", href: `https://gopluslabs.io/token-security/${GOPLUS_CHAIN[coin.chainId]}/${addr}` });
  const ex = EXPLORER[coin.chainId];
  if (ex) out.push({ id: "explorer", label: ex[0], href: `${ex[1]}${addr}` });
  if (BIRDEYE_CHAIN[coin.chainId]) out.push({ id: "birdeye", label: "Birdeye", href: `https://birdeye.so/token/${addr}?chain=${BIRDEYE_CHAIN[coin.chainId]}` });
  if (GMGN_CHAIN[coin.chainId]) out.push({ id: "gmgn", label: "GMGN", href: `https://gmgn.ai/${GMGN_CHAIN[coin.chainId]}/token/${addr}` });
  return out;
}

/* ------------------------------- live safety check ------------------------------ */
const cache = new Map(); // key -> { at, value }
const TTL = 5 * 60_000;
const num = (v) => { const n = Number(v); return v === "" || v == null || !Number.isFinite(n) ? null : n; };

async function fetchJson(url, signal, ms = 9000) {
  const timer = new AbortController();
  const stop = setTimeout(() => timer.abort(), ms);
  const onAbort = () => timer.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(url, { signal: timer.signal, headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(stop); signal?.removeEventListener("abort", onAbort); }
}

const holderRows = (rows, pick) => (Array.isArray(rows) ? rows : [])
  .map((h) => pick(h)).filter((h) => h.address && h.pct != null && h.pct > 0).slice(0, 20);

async function solanaCheck(mint, signal) {
  const [rc, gp] = await Promise.allSettled([
    fetchJson(`https://api.rugcheck.xyz/v1/tokens/${enc(mint)}/report/summary`, signal),
    fetchJson(`https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${enc(mint)}`, signal)
  ]);
  const r = rc.status === "fulfilled" && rc.value && Array.isArray(rc.value.risks) ? rc.value : null;
  const g = gp.status === "fulfilled" ? gp.value?.result?.[mint] : null;
  if (!r && !g) return null;
  const checks = [];
  // RugCheck lists "Mint/Freeze Authority still enabled" as risks; GoPlus reports the authority status directly.
  const risk = (re) => r?.risks?.find((x) => re.test(x.name || ""));
  const mintState = g?.mintable ? (g.mintable.status === "1" ? "active" : "revoked") : r ? (risk(/mint authority/i) ? "active" : "revoked") : null;
  const freezeState = g?.freezable ? (g.freezable.status === "1" ? "active" : "revoked") : r ? (risk(/freeze authority/i) ? "active" : "revoked") : null;
  if (mintState) checks.push({ id: "mint", label: "Mint authority", value: mintState === "revoked" ? "Revoked" : "Active", tone: mintState === "revoked" ? "good" : "bad" });
  if (freezeState) checks.push({ id: "freeze", label: "Freeze authority", value: freezeState === "revoked" ? "Revoked" : "Active", tone: freezeState === "revoked" ? "good" : "bad" });
  const lp = num(r?.lpLockedPct);
  if (lp != null) checks.push({ id: "lp", label: "LP locked", value: `${Math.min(100, lp).toFixed(lp >= 10 ? 0 : 1)}%`, tone: lp >= 80 ? "good" : lp >= 30 ? "warn" : "bad" });
  const holders = holderRows(g?.holders, (h) => ({ address: h.account || h.token_account, pct: num(h.percent) != null ? num(h.percent) * 100 : null, tag: h.tag || "", locked: h.is_locked === 1 }));
  const top10 = holders.length ? holders.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null;
  if (top10 != null) checks.push({ id: "top10", label: "Top 10 holders", value: `${top10.toFixed(top10 >= 10 ? 1 : 2)}%`, tone: top10 >= 50 ? "bad" : top10 >= 30 ? "warn" : "good" });
  let level = null;
  if (r) {
    const levels = r.risks.map((x) => String(x.level || "").toLowerCase());
    level = levels.includes("danger") ? "danger" : levels.includes("warn") ? "warn" : "good";
  } else if (checks.length) level = checks.some((c) => c.tone === "bad") ? "danger" : checks.some((c) => c.tone === "warn") ? "warn" : "good";
  const issues = (r?.risks || []).filter((x) => /^(danger|warn)$/i.test(x.level || "")).slice(0, 4).map((x) => ({ level: String(x.level).toLowerCase(), text: x.name + (x.value ? ` (${x.value})` : "") }));
  return { kind: "solana", level, score: num(r?.score_normalised), checks, issues, holders, holderCount: num(g?.holder_count), totalSupply: num(g?.total_supply), source: r && g ? "RugCheck + GoPlus" : r ? "RugCheck" : "GoPlus" };
}

async function evmCheck(coin, signal) {
  const id = GOPLUS_CHAIN[coin.chainId];
  if (!id) return null;
  const addr = coin.mint.toLowerCase();
  const json = await fetchJson(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${enc(addr)}`, signal);
  const g = json?.result?.[addr];
  if (!g || typeof g !== "object" || !Object.keys(g).length) return null;
  const flag = (v) => (v === "1" ? true : v === "0" ? false : null);
  const checks = [];
  const honey = flag(g.is_honeypot);
  if (honey != null) checks.push({ id: "honeypot", label: "Honeypot", value: honey ? "Yes" : "No", tone: honey ? "bad" : "good" });
  const buy = num(g.buy_tax); const sell = num(g.sell_tax);
  const pctText = (t) => `${(t * 100).toFixed(t * 100 >= 10 ? 0 : 1)}%`;
  if (buy != null) checks.push({ id: "buy", label: "Buy tax", value: pctText(buy), tone: buy > 0.1 ? "bad" : buy > 0.05 ? "warn" : "good" });
  if (sell != null) checks.push({ id: "sell", label: "Sell tax", value: pctText(sell), tone: sell > 0.1 ? "bad" : sell > 0.05 ? "warn" : "good" });
  const open = flag(g.is_open_source);
  if (open != null) checks.push({ id: "open", label: "Open source", value: open ? "Yes" : "No", tone: open ? "good" : "warn" });
  const proxy = flag(g.is_proxy);
  if (proxy != null) checks.push({ id: "proxy", label: "Proxy contract", value: proxy ? "Yes" : "No", tone: proxy ? "warn" : "good" });
  const mintable = flag(g.is_mintable);
  if (mintable != null) checks.push({ id: "mintable", label: "Mintable", value: mintable ? "Yes" : "No", tone: mintable ? "warn" : "good" });
  const holders = holderRows(g.holders, (h) => ({ address: h.address, pct: num(h.percent) != null ? num(h.percent) * 100 : null, tag: h.tag || "", contract: h.is_contract === 1, locked: h.is_locked === 1 }));
  const top10 = holders.length ? holders.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null;
  if (top10 != null) checks.push({ id: "top10", label: "Top 10 holders", value: `${top10.toFixed(top10 >= 10 ? 1 : 2)}%`, tone: top10 >= 70 ? "bad" : top10 >= 40 ? "warn" : "good" });
  if (!checks.length) return null;
  const bad = checks.some((c) => c.tone === "bad" && c.id !== "top10") || honey === true;
  const level = bad ? "danger" : checks.some((c) => c.tone === "bad" || c.tone === "warn") ? "warn" : "good";
  return { kind: "evm", level, score: null, checks, issues: [], holders, holderCount: num(g.holder_count), totalSupply: num(g.total_supply), source: "GoPlus" };
}

/** Resolves a result object, or null when the token isn't covered / the services time out (callers show a link instead). */
export async function loadSafety(coin, { signal } = {}) {
  const kind = contractKind(coin);
  if (!kind) return null;
  const key = `${coin.chainId}:${coin.mint}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.value ? TTL : 30_000)) return hit.value;
  let value = null;
  try { value = kind === "solana" ? await solanaCheck(coin.mint, signal) : await evmCheck(coin, signal); } catch { value = null; }
  if (signal?.aborted) return null;
  cache.set(key, { at: Date.now(), value });
  return value;
}
