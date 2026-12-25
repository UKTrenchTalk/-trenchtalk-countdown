// out32: thin compatibility layer over src/coins/coinData.js (DexScreener + GeckoTerminal + CoinGecko majors).
// The old version took market caps from GeckoTerminal pools (often null), gave quote tokens such as SOL the
// pool's memecoin valuation, and downloaded CoinGecko's whole coin list before every first search.
import { discoverTrending, searchCoins, lookupTokens } from "../coins/coinData.js";

export async function discoverSolanaTokens({ force = false, onPartial } = {}) {
  return discoverTrending({ force, onPartial });
}

export async function searchAllCoins(term, options = {}) {
  return searchCoins(term, options);
}

/** Fill in market data for Solana tokens that don't have it yet (one batched DexScreener call per 30 tokens). */
export async function enrichTokens(tokens) {
  if (!Array.isArray(tokens) || !tokens.length) return [];
  const missing = tokens.filter(t => t?.mint && !String(t.mint).startsWith("coingecko:") && (t.chainId || "solana") === "solana" && !(t.market?.marketCapOrFdv && t.market?.priceUsd));
  if (!missing.length) return tokens;
  try {
    const fresh = await lookupTokens("solana", missing.map(t => t.mint));
    const byMint = new Map(fresh.map(t => [t.mint, t]));
    return tokens.map(t => {
      const f = byMint.get(t.mint);
      return f ? { ...t, ...f, imageUrl: t.imageUrl || f.imageUrl, market: f.market } : t;
    });
  } catch {
    return tokens;
  }
}

export function clearMarketCache() {}
export function clearDiscoveryCache() {}
export default { discoverSolanaTokens, searchAllCoins, enrichTokens, clearMarketCache, clearDiscoveryCache };
