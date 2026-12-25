// out32: coin market data. Free, keyless public APIs, cached and de-duplicated to stay inside rate limits.
//   DexScreener  (api.dexscreener.com, ~300 req/min): search, token pairs, market cap / FDV, liquidity,
//                volume, price change, pair age. Primary source for every on-chain coin.
//   GeckoTerminal (api.geckoterminal.com, ~30 req/min): Solana trending pools (discovery) and OHLCV candles
//                for the in-app chart.
//   CoinGecko    (api.coingecko.com public, low limits): only for big listed coins (BTC, ETH, SOL...) that
//                don't live on one DEX pool. Never blocks search results.
// Market cap rule: DexScreener `marketCap` (circulating) when present, else FDV, always labelled "MC" / "FDV".

const DS = "https://api.dexscreener.com";
const GT = "https://api.geckoterminal.com/api/v2";
const CG = "https://api.coingecko.com/api/v3";
const TIMEOUT_MS = 8000;

/* ------------------------------ fetch + cache ------------------------------ */
const cache = new Map();    // url -> { at, data }
const inflight = new Map(); // url -> Promise
const cooldown = new Map(); // host -> until (after a 429)

async function getJson(url, { ttl = 60_000, signal } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  const host = new URL(url).host;
  if ((cooldown.get(host) || 0) > Date.now()) {
    if (hit) return hit.data;
    throw new Error("rate-limited");
  }
  let request = inflight.get(url);
  if (!request) {
    request = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
        if (response.status === 429) { cooldown.set(host, Date.now() + 20_000); throw new Error("rate-limited"); }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        cache.set(url, { at: Date.now(), data });
        if (cache.size > 400) cache.delete(cache.keys().next().value);
        return data;
      } catch (error) {
        if (hit) return hit.data; // stale is better than nothing
        throw error;
      } finally {
        clearTimeout(timer);
        inflight.delete(url);
      }
    })();
    inflight.set(url, request);
  }
  if (!signal) return request;
  // A caller abort (stale search) stops waiting but lets the shared request finish into the cache.
  return Promise.race([request, new Promise((_, reject) => {
    if (signal.aborted) reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  })]);
}

const num = (value) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };
const chg = (value) => { const n = Number(value); return value == null || value === "" || !Number.isFinite(n) ? null : n; };

/* ------------------------------ address helpers ---------------------------- */
export const isSolanaAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s || "").trim());
export const isEvmAddress = (s) => /^0x[a-fA-F0-9]{40}$/.test(String(s || "").trim());

// DexScreener chainId -> GeckoTerminal network id (for charts).
const GT_NETWORK = {
  solana: "solana", ethereum: "eth", bsc: "bsc", base: "base", arbitrum: "arbitrum", polygon: "polygon_pos",
  avalanche: "avax", optimism: "optimism", sui: "sui-network", ton: "ton", tron: "tron", blast: "blast",
  linea: "linea", sonic: "sonic", abstract: "abstract", hyperevm: "hyperevm", unichain: "unichain", berachain: "berachain"
};
const CHAIN_LABEL = { solana: "Solana", ethereum: "Ethereum", bsc: "BNB Chain", base: "Base", arbitrum: "Arbitrum", polygon: "Polygon", avalanche: "Avalanche", optimism: "Optimism", sui: "Sui", ton: "TON", tron: "Tron" };
export const chainLabel = (id) => CHAIN_LABEL[id] || (id ? id[0].toUpperCase() + id.slice(1) : "");
const DEX_LABEL = { raydium: "Raydium", orca: "Orca", meteora: "Meteora", pumpswap: "PumpSwap", pumpfun: "Pump.fun", uniswap: "Uniswap", pancakeswap: "PancakeSwap", aerodrome: "Aerodrome", launchlab: "LaunchLab", fluxbeam: "FluxBeam" };
const dexLabel = (id) => DEX_LABEL[id] || (id ? id[0].toUpperCase() + id.slice(1).replace(/[-_]/g, " ") : "");

/* --------------------------------- mapping --------------------------------- */
// One coin per (chain, token). `pairs` is every DexScreener pair whose base token is this coin.
function coinFromPairs(pairs) {
  const best = [...pairs].sort((a, b) => (num(b.liquidity?.usd) || 0) - (num(a.liquidity?.usd) || 0) || (num(b.volume?.h24) || 0) - (num(a.volume?.h24) || 0))[0];
  const base = best.baseToken || {};
  // DexScreener reports whatever a pool implies; clones sometimes claim trillions on a few $K of liquidity.
  const liq = num(best.liquidity?.usd) || 0;
  // A valuation below half the pool's own liquidity means the supply data is wrong (common for bridged and
  // tokenised-stock tokens), so it's hidden rather than shown as a misleading tiny number.
  const sane = (v) => (v && v < 5e12 && !(v > 1e10 && liq < 50_000) && !(liq && v / liq > 20_000) && !(liq && v < liq * 0.5) ? v : null);
  const marketCap = sane(num(best.marketCap));
  const fdv = sane(num(best.fdv));
  const sumVol = (k) => pairs.reduce((sum, p) => sum + (num(p.volume?.[k]) || 0), 0) || null;
  const sumTx = (k, side) => pairs.reduce((sum, p) => sum + (Number(p.txns?.[k]?.[side]) || 0), 0);
  const volume24h = sumVol("h24") || 0;
  const liquidity = pairs.reduce((sum, p) => sum + (num(p.liquidity?.usd) || 0), 0);
  const created = pairs.map(p => Number(p.pairCreatedAt) || 0).filter(Boolean);
  const image = best.info?.imageUrl || pairs.find(p => p.info?.imageUrl)?.info.imageUrl || null;
  const sortedPools = [...pairs]
    .sort((a, b) => (num(b.liquidity?.usd) || 0) - (num(a.liquidity?.usd) || 0))
    .slice(0, 8)
    .map(p => ({
      pairAddress: p.pairAddress || "",
      dexId: p.dexId || "",
      dexLabel: dexLabel(p.dexId) || chainLabel(p.chainId),
      quoteSymbol: p.quoteToken?.symbol || "",
      liquidity: num(p.liquidity?.usd) || 0,
      volume24h: num(p.volume?.h24) || 0,
      labels: Array.isArray(p.labels) ? p.labels : [],
      txns24h: p.txns?.h24 ? (p.txns.h24.buys || 0) + (p.txns.h24.sells || 0) : 0,
      pairCreatedAt: Number(p.pairCreatedAt) || null,
    }));
  const tfStats = (k) => {
    const buys = sumTx(k, "buys");
    const sells = sumTx(k, "sells");
    return { buys, sells, txns: buys + sells, volume: sumVol(k) };
  };
  const h24 = tfStats("h24");
  return {
    mint: base.address,
    chainId: best.chainId,
    name: base.name || base.symbol || "Unknown",
    symbol: base.symbol || "?",
    nameLower: (base.name || "").toLowerCase(),
    symbolLower: (base.symbol || "").toLowerCase(),
    imageUrl: image,
    protocol: dexLabel(best.dexId) || chainLabel(best.chainId),
    pool: best.pairAddress,
    source: "dexscreener",
    links: { websites: best.info?.websites || [], socials: best.info?.socials || [] },
    poolCount: pairs.length,
    pools: sortedPools,
    market: {
      priceUsd: num(best.priceUsd),
      primaryLiquidity: liq || null,
      marketCap: marketCap || fdv,
      fdv,
      valuationType: marketCap ? "MC" : fdv ? "FDV" : null,
      marketCapOrFdv: marketCap || fdv,
      liquidity: liquidity || null,
      volume24h: volume24h || null,
      volume: { m5: sumVol("m5"), h1: sumVol("h1"), h6: sumVol("h6"), h24: volume24h || null },
      txns: { m5: tfStats("m5"), h1: tfStats("h1"), h6: tfStats("h6"), h24 },
      priceChange5m: chg(best.priceChange?.m5),
      priceChange1h: chg(best.priceChange?.h1),
      priceChange6h: chg(best.priceChange?.h6),
      priceChange24h: chg(best.priceChange?.h24),
      txns24h: h24.txns || null,
      buys24h: h24.buys || null,
      sells24h: h24.sells || null,
      pairCreatedAt: created.length ? Math.min(...created) : null,
      pairUrl: best.url || null,
      dexId: best.dexId || null,
      quoteSymbol: best.quoteToken?.symbol || null,
      network: GT_NETWORK[best.chainId] || null,
      imageUrl: image,
      updatedAt: Date.now()
    }
  };
}

function coinsFromPairs(pairs, { minLiquidity = 0, minVolume = 0 } = {}) {
  const groups = new Map();
  for (const pair of pairs || []) {
    const address = pair?.baseToken?.address;
    if (!address || !pair.chainId) continue;
    const key = `${pair.chainId}:${address}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(pair);
  }
  return [...groups.values()].map(coinFromPairs).filter(coin => {
    const m = coin.market;
    if ((m.liquidity || 0) < minLiquidity || (m.volume24h || 0) < minVolume) return false;
    // Search only: clones whose "liquidity" equals their market cap and barely trade are fake pools.
    if (minVolume && m.marketCapOrFdv > 1e6 && (m.liquidity || 0) > 0.6 * m.marketCapOrFdv && (m.volume24h || 0) < 0.01 * m.marketCapOrFdv) return false;
    return true;
  });
}

function coinFromCoinGecko(row) {
  return {
    mint: `coingecko:${row.id}`,
    coinId: row.id,
    chainId: null,
    name: row.name || row.id,
    symbol: String(row.symbol || "").toUpperCase(),
    nameLower: String(row.name || "").toLowerCase(),
    symbolLower: String(row.symbol || "").toLowerCase(),
    imageUrl: row.image || row.large || row.thumb || null,
    marketCapRank: Number(row.market_cap_rank) || null,
    protocol: "CoinGecko",
    source: "coingecko",
    market: {
      priceUsd: num(row.current_price),
      marketCap: num(row.market_cap) || num(row.fully_diluted_valuation),
      fdv: num(row.fully_diluted_valuation),
      valuationType: num(row.market_cap) ? "MC" : num(row.fully_diluted_valuation) ? "FDV" : null,
      marketCapOrFdv: num(row.market_cap) || num(row.fully_diluted_valuation),
      liquidity: null,
      volume24h: num(row.total_volume),
      priceChange24h: chg(row.price_change_percentage_24h),
      ath: num(row.ath),
      athDate: row.ath_date || null,
      atl: num(row.atl),
      atlDate: row.atl_date || null,
      pairCreatedAt: null,
      pairUrl: `https://www.coingecko.com/en/coins/${row.id}`,
      imageUrl: row.image || null,
      updatedAt: Date.now()
    }
  };
}

/* ------------------------ persistent trending cache ------------------------ */
const TRENDING_CACHE_KEY = "tt-trending-coins-v1";
const TRENDING_CACHE_MAX_AGE = 24 * 60 * 60 * 1000;

export function readTrendingCache() {
  try {
    const raw = localStorage.getItem(TRENDING_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.coins) || Date.now() - (parsed.at || 0) > TRENDING_CACHE_MAX_AGE) return [];
    return parsed.coins;
  } catch {
    return [];
  }
}

export function writeTrendingCache(coins) {
  try {
    if (!Array.isArray(coins) || !coins.length) return;
    localStorage.setItem(TRENDING_CACHE_KEY, JSON.stringify({ at: Date.now(), coins: coins.slice(0, 60) }));
  } catch { /* storage full or blocked */ }
}

/* ------------------------------ token lookups ------------------------------ */
/** Fresh DexScreener data for up to 30 tokens per request (one chain), fetched in parallel. */
export async function lookupTokens(chainId, addresses, { signal, ttl = 45_000 } = {}) {
  const unique = [...new Set(addresses.filter(Boolean))];
  if (!unique.length) return [];
  const batches = [];
  for (let i = 0; i < unique.length; i += 30) batches.push(unique.slice(i, i + 30));
  const results = await Promise.allSettled(batches.map(async (batch) => {
    const pairs = await getJson(`${DS}/tokens/v1/${chainId}/${batch.join(",")}`, { signal, ttl });
    const wanted = new Set(batch);
    return coinsFromPairs((Array.isArray(pairs) ? pairs : []).filter(p => wanted.has(p.baseToken?.address)));
  }));
  const out = [];
  for (const r of results) if (r.status === "fulfilled") out.push(...r.value);
  return out;
}

/** One token with ALL its pools (summed volume + liquidity). Used for the detail view and address search. */
export async function lookupToken(chainId, address, { signal, ttl = 30_000 } = {}) {
  const pairs = await getJson(`${DS}/token-pairs/v1/${chainId}/${address}`, { signal, ttl });
  return coinsFromPairs((Array.isArray(pairs) ? pairs : []).filter(p => p.baseToken?.address === address))[0] || null;
}

/* -------------------------------- discovery -------------------------------- */
// Trending Solana coins: GeckoTerminal trending pools (what is moving) -> DexScreener for accurate MC/FDV,
// summed liquidity/volume and logos. Falls back to GeckoTerminal's own numbers if DexScreener is down.
export async function discoverTrending({ force = false, onPartial } = {}) {
  const ttl = force ? 0 : 90_000;
  const pages = await Promise.allSettled([1, 2].map(page => getJson(`${GT}/networks/solana/trending_pools?include=base_token&page=${page}&duration=24h`, { ttl })));
  const pools = [];
  const included = new Map();
  for (const result of pages) {
    if (result.status !== "fulfilled") continue;
    pools.push(...(result.value?.data || []));
    for (const item of result.value?.included || []) included.set(item.id, item.attributes || {});
  }
  if (!pools.length && pages.every(r => r.status === "rejected")) throw new Error("Trending coins are unavailable right now.");
  const SKIP = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);
  const fallback = new Map();
  for (const pool of pools) {
    const ref = pool.relationships?.base_token?.data?.id;
    const t = included.get(ref) || {};
    const a = pool.attributes || {};
    const address = t.address || (ref || "").replace(/^solana_/, "");
    if (!address || SKIP.has(address) || fallback.has(address)) continue;
    const mc = num(a.market_cap_usd); const fdv = num(a.fdv_usd);
    fallback.set(address, {
      mint: address, chainId: "solana", name: t.name || "Unknown", symbol: t.symbol || "?",
      nameLower: (t.name || "").toLowerCase(), symbolLower: (t.symbol || "").toLowerCase(),
      imageUrl: t.image_url && t.image_url !== "missing.png" ? t.image_url : null, protocol: "Solana", pool: a.address, source: "gecko",
      market: {
        priceUsd: num(a.base_token_price_usd), marketCap: mc || fdv, fdv, valuationType: mc ? "MC" : fdv ? "FDV" : null, marketCapOrFdv: mc || fdv,
        liquidity: num(a.reserve_in_usd), volume24h: num(a.volume_usd?.h24), priceChange1h: chg(a.price_change_percentage?.h1), priceChange24h: chg(a.price_change_percentage?.h24),
        pairCreatedAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null, pairUrl: `https://www.geckoterminal.com/solana/pools/${a.address}`,
        network: "solana", imageUrl: null, updatedAt: Date.now()
      }
    });
  }
  const order = [...fallback.keys()];
  // TC-113: stream GeckoTerminal's prices/MCs/volumes/logos right away so Coins never waits on DexScreener.
  if (typeof onPartial === "function" && order.length) {
    const initial = order.map(address => fallback.get(address));
    const initialUsable = initial.filter(coin => coin.market?.marketCapOrFdv);
    onPartial(initialUsable.length >= 8 ? initialUsable : initial);
  }
  let fresh = [];
  try { fresh = await lookupTokens("solana", order, { ttl }); } catch { /* use GeckoTerminal numbers */ }
  const byMint = new Map(fresh.map(coin => [coin.mint, coin]));
  const coins = order.map(address => {
    const ds = byMint.get(address);
    const gt = fallback.get(address);
    if (!ds) return gt;
    return { ...ds, imageUrl: ds.imageUrl || gt.imageUrl, market: { ...ds.market, imageUrl: ds.imageUrl || gt.imageUrl } };
  });
  // Trending is for coins people trade: skip bridged assets, tokenised stocks and stablecoins whose
  // supply data on this chain gives no usable market cap (they'd only show "MC unavailable").
  const usable = coins.filter(coin => coin.market?.marketCapOrFdv);
  const finalList = usable.length >= 8 ? usable : coins;
  writeTrendingCache(finalList);
  return finalList;
}

/* ---------------------------------- search --------------------------------- */
const searchCache = new Map(); // query -> { at, data }

function rank(coin, q) {
  const m = coin.market || {};
  let score = 0;
  if (coin.symbolLower === q) score += 60;
  else if (coin.symbolLower.startsWith(q)) score += 25;
  if (coin.nameLower === q) score += 40;
  else if (coin.nameLower.startsWith(q)) score += 15;
  // Real trading counts most: fake "SOL"/"BTC" clones often show huge liquidity and market cap but no volume.
  score += Math.log10((m.volume24h || 0) + 1) * 6;
  score += Math.log10((m.liquidity || 0) + 1) * 2;
  score += Math.log10((m.marketCapOrFdv || 0) + 1) * 2;
  if (coin.source === "coingecko" && coin.marketCapRank) score += coin.marketCapRank <= 100 ? 30 : coin.marketCapRank <= 500 ? 15 : 0;
  return score;
}

function mergeResults(lists, q) {
  const dex = lists.flatMap(list => list.filter(c => c.source !== "coingecko"));
  const seen = new Set();
  const out = [];
  for (const coin of dex) { const key = `${coin.chainId}:${coin.mint}`; if (!seen.has(key)) { seen.add(key); out.push(coin); } }
  // A listed coin that is clearly the same as a DEX result (same symbol, similar MC) is dropped:
  // the DEX version has a pool, so it gets the native chart.
  for (const coin of lists.flatMap(list => list.filter(c => c.source === "coingecko"))) {
    const twin = out.find(d => d.symbolLower === coin.symbolLower && d.market.marketCapOrFdv && coin.market.marketCapOrFdv
      && Math.abs(Math.log10(d.market.marketCapOrFdv / coin.market.marketCapOrFdv)) < 0.3);
    if (!twin && !seen.has(coin.mint)) { seen.add(coin.mint); out.push(coin); }
  }
  return out.sort((a, b) => rank(b, q) - rank(a, q)).slice(0, 40);
}

/**
 * Fast coin search. Calls onUpdate(results) as each source answers (DexScreener first, usually < 400 ms).
 * Contract addresses are looked up directly. Pass an AbortSignal to drop stale searches.
 */
export async function searchCoins(term, { signal, onUpdate } = {}) {
  const raw = String(term || "").trim();
  const q = raw.toLowerCase().replace(/^\$/, "");
  if (q.length < 2) return [];
  const cached = searchCache.get(q);
  if (cached && Date.now() - cached.at < 60_000) { onUpdate?.(cached.data); return cached.data; }

  const lists = [];
  let latest = [];
  const push = (coins) => {
    if (signal?.aborted) return;
    lists.push(coins);
    latest = mergeResults(lists, q);
    onUpdate?.(latest);
  };

  if (isSolanaAddress(raw) || isEvmAddress(raw)) {
    const direct = isSolanaAddress(raw)
      ? lookupToken("solana", raw, { signal }).then(coin => (coin ? [coin] : []))
      : getJson(`${DS}/latest/dex/tokens/${raw}`, { signal }).then(json => coinsFromPairs(json?.pairs || []));
    // Also matches pair/pool addresses and tokens on other chains.
    const bySearch = getJson(`${DS}/latest/dex/search?q=${encodeURIComponent(raw)}`, { signal }).then(json => coinsFromPairs(json?.pairs || []));
    const results = await Promise.allSettled([direct.then(push), bySearch.then(push)]);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!latest.length && results.every(r => r.status === "rejected")) throw new Error("Search is unavailable right now. Try again in a moment.");
    searchCache.set(q, { at: Date.now(), data: latest });
    return latest;
  }

  const dexSearch = getJson(`${DS}/latest/dex/search?q=${encodeURIComponent(q)}`, { signal })
    .then(json => push(coinsFromPairs(json?.pairs || [], { minLiquidity: 1000, minVolume: 500 })));
  // Big listed coins (BTC, ETH, SOL...): CoinGecko search -> market data for the top few. Never blocks the DEX results.
  const listed = getJson(`${CG}/search?query=${encodeURIComponent(q)}`, { signal, ttl: 10 * 60_000 })
    .then(async json => {
      const ids = (json?.coins || []).filter(c => c.market_cap_rank && c.market_cap_rank <= 1500).slice(0, 8).map(c => c.id);
      if (!ids.length) return;
      const rows = await getJson(`${CG}/coins/markets?vs_currency=usd&ids=${ids.join(",")}&sparkline=false&price_change_percentage=24h`, { signal, ttl: 120_000 });
      push((Array.isArray(rows) ? rows : []).map(coinFromCoinGecko));
    });
  const results = await Promise.allSettled([dexSearch, listed]);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (!latest.length && results.every(r => r.status === "rejected")) throw new Error("Search is unavailable right now. Try again in a moment.");
  searchCache.set(q, { at: Date.now(), data: latest });
  if (searchCache.size > 100) searchCache.delete(searchCache.keys().next().value);
  return latest;
}

/* ------------------------------ detail + chart ----------------------------- */
/** Refresh one coin (detail view). */
export async function refreshCoin(coin) {
  if (!coin) return coin;
  try {
    if (coin.source === "coingecko") {
      const rows = await getJson(`${CG}/coins/markets?vs_currency=usd&ids=${coin.coinId}&sparkline=false`, { ttl: 60_000 });
      return rows?.[0] ? coinFromCoinGecko(rows[0]) : coin;
    }
    if (!coin.chainId) return coin;
    const fresh = await lookupToken(coin.chainId, coin.mint);
    return fresh ? { ...fresh, imageUrl: fresh.imageUrl || coin.imageUrl } : coin;
  } catch { return coin; }
}

export const DEX_TIMEFRAMES = [
  { id: "1m", label: "1m", path: "minute", aggregate: 1 }, // TC-49
  { id: "5m", label: "5m", path: "minute", aggregate: 5 },
  { id: "15m", label: "15m", path: "minute", aggregate: 15 },
  { id: "1h", label: "1H", path: "hour", aggregate: 1 },
  { id: "4h", label: "4H", path: "hour", aggregate: 4 },
  { id: "1d", label: "1D", path: "day", aggregate: 1 }
];
export const LISTED_TIMEFRAMES = [
  { id: "1d", label: "24H", days: 1 },
  { id: "7d", label: "7D", days: 7 },
  { id: "30d", label: "1M", days: 30 },
  { id: "365d", label: "1Y", days: 365 }
];
export const timeframesFor = (coin) => (coin?.source === "coingecko" ? LISTED_TIMEFRAMES : DEX_TIMEFRAMES);

/** Candles [{time (s), open, high, low, close, volume}] oldest first. */
export async function loadCandles(coin, timeframeId, { signal } = {}) {
  if (coin.source === "coingecko") {
    const tf = LISTED_TIMEFRAMES.find(t => t.id === timeframeId) || LISTED_TIMEFRAMES[0];
    const rows = await getJson(`${CG}/coins/${coin.coinId}/ohlc?vs_currency=usd&days=${tf.days}`, { signal, ttl: 5 * 60_000 });
    return (Array.isArray(rows) ? rows : []).map(([t, o, h, l, c]) => ({ time: Math.floor(t / 1000), open: o, high: h, low: l, close: c, volume: 0 }));
  }
  const network = coin.market?.network || GT_NETWORK[coin.chainId];
  if (!network || !coin.pool) throw new Error("No chart for this coin yet.");
  const tf = DEX_TIMEFRAMES.find(t => t.id === timeframeId) || DEX_TIMEFRAMES[3];
  const ttl = tf.path === "minute" ? 60_000 : 5 * 60_000;
  const json = await getJson(`${GT}/networks/${network}/pools/${coin.pool}/ohlcv/${tf.path}?aggregate=${tf.aggregate}&limit=300&currency=usd&token=${encodeURIComponent(coin.mint)}`, { signal, ttl });
  const list = json?.data?.attributes?.ohlcv_list || [];
  const seen = new Set();
  return list
    .map(([t, o, h, l, c, v]) => ({ time: Number(t), open: +o, high: +h, low: +l, close: +c, volume: +v || 0 }))
    .filter(row => row.time && Number.isFinite(row.close) && !seen.has(row.time) && seen.add(row.time))
    .sort((a, b) => a.time - b.time);
}

/* ------------------------------ TC-49: holders + chat key ------------------------------ */
/** Normalised id for a coin's chat room / viewer presence: `{chain}_{address}` (EVM lower-cased) or `cg_{id}`. */
export function coinKey(coin) {
  if (!coin) return "";
  const raw = coin.source === "coingecko" ? `cg_${coin.coinId || coin.mint || ""}` : `${coin.chainId || "x"}_${isEvmAddress(coin.mint) ? String(coin.mint).toLowerCase() : coin.mint || ""}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
}

/**
 * Holder count + top-10 concentration from GeckoTerminal's keyless token info endpoint (CORS *).
 * Resolves null when the network/token isn't covered (big listed coins, unsupported chains): show "—", never a guess.
 */
export async function loadHolders(coin, { signal } = {}) {
  if (!coin || coin.source === "coingecko" || !coin.mint) return null;
  const network = coin.market?.network || GT_NETWORK[coin.chainId];
  if (!network) return null;
  try {
    const json = await getJson(`${GT}/networks/${network}/tokens/${encodeURIComponent(coin.mint)}/info`, { signal, ttl: 5 * 60_000 });
    const holders = json?.data?.attributes?.holders;
    const count = Number(holders?.count);
    if (!Number.isFinite(count) || count <= 0) return null;
    const top10 = Number(holders?.distribution_percentage?.top_10);
    return { count, top10: Number.isFinite(top10) ? top10 : null };
  } catch {
    return null;
  }
}

/* ------------------------------ TC-111: ATH/ATL, live trades & SOL price ------------------------------ */
/**
 * Computes ATH & ATL from the broadest real OHLCV history available for this coin.
 * Returns { athPrice, athTime, atlPrice, atlTime, candleCount, rangeLabel, isListedExact } or null.
 * Timestamps are Unix seconds (or null if unavailable).
 */
export async function loadAthAtl(coin, { signal } = {}) {
  if (!coin) return null;
  if (coin.source === "coingecko") {
    const m = coin.market || {};
    if (m.ath && m.atl) {
      return {
        athPrice: m.ath,
        athTime: m.athDate ? Math.floor(Date.parse(m.athDate) / 1000) : null,
        atlPrice: m.atl,
        atlTime: m.atlDate ? Math.floor(Date.parse(m.atlDate) / 1000) : null,
        candleCount: null,
        rangeLabel: "All-time (CoinGecko)",
        isListedExact: true,
      };
    }
    try {
      const rows = await getJson(`${CG}/coins/${coin.coinId}/ohlc?vs_currency=usd&days=365`, { signal, ttl: 10 * 60_000 });
      if (!Array.isArray(rows) || !rows.length) return null;
      let athPrice = -Infinity, athTime = null, atlPrice = Infinity, atlTime = null;
      for (const [t, , h, l] of rows) {
        if (Number.isFinite(+h) && +h > 0 && +h > athPrice) { athPrice = +h; athTime = Math.floor(Number(t) / 1000); }
        if (Number.isFinite(+l) && +l > 0 && +l < atlPrice) { atlPrice = +l; atlTime = Math.floor(Number(t) / 1000); }
      }
      if (!Number.isFinite(athPrice) || !Number.isFinite(atlPrice) || athPrice <= 0 || atlPrice === Infinity) return null;
      return { athPrice, athTime, atlPrice, atlTime, candleCount: rows.length, rangeLabel: "1Y OHLC range", isListedExact: false };
    } catch {
      return null;
    }
  }
  const network = coin.market?.network || GT_NETWORK[coin.chainId];
  if (!network || !coin.pool) return null;
  try {
    let json = await getJson(`${GT}/networks/${network}/pools/${coin.pool}/ohlcv/day?aggregate=1&limit=1000&currency=usd&token=${encodeURIComponent(coin.mint)}`, { signal, ttl: 5 * 60_000 });
    let list = json?.data?.attributes?.ohlcv_list || [];
    let rangeLabel = list.length >= 2 ? `${list.length}d pool history` : "";
    if (list.length < 3) {
      try {
        const hJson = await getJson(`${GT}/networks/${network}/pools/${coin.pool}/ohlcv/hour?aggregate=1&limit=1000&currency=usd&token=${encodeURIComponent(coin.mint)}`, { signal, ttl: 3 * 60_000 });
        const hList = hJson?.data?.attributes?.ohlcv_list || [];
        if (hList.length >= list.length) {
          list = hList;
          rangeLabel = hList.length >= 48 ? `${Math.round(hList.length / 24)}d hourly history` : `${hList.length}h pool history`;
        }
      } catch { /* keep daily if hourly fails */ }
    }
    if (list.length < 2) {
      try {
        const mJson = await getJson(`${GT}/networks/${network}/pools/${coin.pool}/ohlcv/minute?aggregate=15&limit=300&currency=usd&token=${encodeURIComponent(coin.mint)}`, { signal, ttl: 2 * 60_000 });
        const mList = mJson?.data?.attributes?.ohlcv_list || [];
        if (mList.length > list.length) {
          list = mList;
          rangeLabel = `${Math.max(1, Math.round((mList.length * 15) / 60))}h 15m history`;
        }
      } catch { /* ignore */ }
    }
    if (!list.length) return null;
    let athPrice = -Infinity, athTime = null, atlPrice = Infinity, atlTime = null;
    for (const [t, o, h, l, c] of list) {
      const hi = Math.max(+o || 0, +h || 0, +c || 0);
      const loCand = [+o, +l, +c].map(Number).filter(v => Number.isFinite(v) && v > 0);
      const lo = loCand.length ? Math.min(...loCand) : Infinity;
      if (hi > 0 && hi > athPrice) { athPrice = hi; athTime = Number(t); }
      if (lo > 0 && lo < atlPrice) { atlPrice = lo; atlTime = Number(t); }
    }
    if (!Number.isFinite(athPrice) || athPrice <= 0 || !Number.isFinite(atlPrice) || atlPrice === Infinity) return null;
    return { athPrice, athTime, atlPrice, atlTime, candleCount: list.length, rangeLabel: rangeLabel || "Pool history", isListedExact: false };
  } catch {
    return null;
  }
}

/** Recent on-chain swaps from GeckoTerminal (CORS-open, cached 20s). Throws on rate-limit/network errors. */
export async function loadTrades(coin, { signal, force = false } = {}) {
  if (!coin || coin.source === "coingecko" || !coin.pool || !coin.mint) return [];
  const network = coin.market?.network || GT_NETWORK[coin.chainId];
  if (!network) return [];
  const ttl = force ? 0 : 20_000;
  const json = await getJson(`${GT}/networks/${network}/pools/${coin.pool}/trades?token=${encodeURIComponent(coin.mint)}`, { signal, ttl });
  const rows = Array.isArray(json?.data) ? json.data : [];
  const mintLower = String(coin.mint).toLowerCase();
  return rows.map((item, idx) => {
    const a = item?.attributes || {};
    const fromAddr = String(a.from_token_address || "").toLowerCase();
    const toAddr = String(a.to_token_address || "").toLowerCase();
    let kind = String(a.kind || "").toLowerCase();
    if (toAddr && toAddr === mintLower) kind = "buy";
    else if (fromAddr && fromAddr === mintLower) kind = "sell";
    else if (kind !== "buy" && kind !== "sell") kind = "buy";
    const usd = Number(a.volume_in_usd);
    const tokenAmount = kind === "buy" ? Number(a.to_token_amount) : Number(a.from_token_amount);
    const priceUsd = kind === "buy" ? Number(a.price_to_in_usd) : Number(a.price_from_in_usd);
    const timeMs = a.block_timestamp ? Date.parse(a.block_timestamp) : 0;
    return {
      id: item?.id || `${a.tx_hash || idx}-${idx}`,
      txHash: a.tx_hash || "",
      wallet: a.tx_from_address || "",
      kind,
      usd: Number.isFinite(usd) && usd > 0 ? usd : 0,
      tokenAmount: Number.isFinite(tokenAmount) && tokenAmount > 0 ? tokenAmount : 0,
      priceUsd: Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : null,
      timeMs: Number.isFinite(timeMs) ? timeMs : 0,
    };
  }).filter(t => t.usd > 0).sort((a, b) => b.timeMs - a.timeMs);
}

const WSOL_MINT = "So11111111111111111111111111111111111111112";
/** Live SOL/USD price via DexScreener (fast, high limit, cached 2 min). Returns null if unavailable. */
export async function loadSolPrice({ signal } = {}) {
  try {
    const pairs = await getJson(`${DS}/tokens/v1/solana/${WSOL_MINT}`, { signal, ttl: 2 * 60_000 });
    const list = Array.isArray(pairs) ? pairs : [];
    const best = list
      .filter(p => p.baseToken?.address === WSOL_MINT && num(p.priceUsd) > 5 && num(p.priceUsd) < 5000)
      .sort((a, b) => (num(b.liquidity?.usd) || 0) - (num(a.liquidity?.usd) || 0))[0];
    return best ? num(best.priceUsd) : null;
  } catch {
    return null;
  }
}
