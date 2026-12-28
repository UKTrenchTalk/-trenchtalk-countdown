// TRENCHSEARCH — crypto-only web results. GET /api/trench-search?q=<query>
// Returns { query, results: [{ title, url, snippet, domain, source }] } from curated crypto sites,
// crypto news RSS feeds and CoinGecko. No ads, no non-crypto domains. Cached at the edge for 10 minutes.

const ALLOWED = [
  "coingecko.com", "solscan.io", "solana.com", "jup.ag", "dexscreener.com", "coindesk.com", "cointelegraph.com",
  "theblock.co", "decrypt.co", "defillama.com", "rugcheck.xyz", "pump.fun", "raydium.io", "birdeye.so",
  "coinmarketcap.com", "bitcoin.org", "ethereum.org", "messari.io", "dune.com", "helius.dev", "phantom.com",
  "orca.so", "meteora.ag", "blockworks.co", "dlnews.com", "coinbase.com", "kraken.com", "binance.com",
];

const CURATED = [
  { title: "Solana Documentation", url: "https://solana.com/docs", snippet: "Official Solana developer docs: accounts, programs, transactions, tokens and RPC.", tags: "solana docs documentation developer rpc program" },
  { title: "Solana — Learn", url: "https://solana.com/learn", snippet: "Guides to wallets, staking, tokens and how Solana works.", tags: "solana learn staking wallet guide" },
  { title: "Jupiter Exchange", url: "https://jup.ag", snippet: "Solana's liquidity aggregator and swap terminal.", tags: "jupiter jup swap aggregator exchange solana" },
  { title: "Jupiter Docs", url: "https://dev.jup.ag", snippet: "Jupiter developer documentation: swap API, price API and integrations.", tags: "jupiter docs api developer" },
  { title: "Solscan — Solana Explorer", url: "https://solscan.io", snippet: "Explore Solana transactions, wallets, tokens and blocks.", tags: "solscan explorer transaction wallet solana" },
  { title: "DexScreener — Solana", url: "https://dexscreener.com/solana", snippet: "Live DEX charts, pairs, liquidity and volume across Solana.", tags: "dexscreener chart pairs dex solana" },
  { title: "RugCheck", url: "https://rugcheck.xyz", snippet: "Solana token safety scanner: authorities, holders, LP locks and risks.", tags: "rugcheck rug check safety scanner scam token" },
  { title: "Pump.fun", url: "https://pump.fun", snippet: "Launch and trade memecoins on Solana.", tags: "pump fun pumpfun memecoin launch" },
  { title: "Raydium", url: "https://raydium.io", snippet: "Solana AMM and liquidity pools.", tags: "raydium amm liquidity pool" },
  { title: "DefiLlama", url: "https://defillama.com", snippet: "DeFi TVL, yields, stablecoins and chain analytics.", tags: "defillama tvl defi yields analytics" },
  { title: "CoinGecko", url: "https://www.coingecko.com", snippet: "Crypto prices, market caps, charts and coin data.", tags: "coingecko price market cap coins crypto" },
  { title: "CoinDesk", url: "https://www.coindesk.com", snippet: "Crypto news, prices and markets.", tags: "coindesk news crypto" },
  { title: "Cointelegraph", url: "https://cointelegraph.com", snippet: "Bitcoin, Ethereum and crypto news.", tags: "cointelegraph news crypto bitcoin" },
  { title: "The Block", url: "https://www.theblock.co", snippet: "Crypto news, research and data.", tags: "the block news research crypto" },
  { title: "Decrypt", url: "https://decrypt.co", snippet: "Crypto, Web3 and AI news and explainers.", tags: "decrypt news web3 crypto" },
  { title: "Bitcoin.org", url: "https://bitcoin.org", snippet: "Bitcoin basics, wallets and getting started.", tags: "bitcoin btc basics" },
  { title: "Phantom Wallet", url: "https://phantom.com", snippet: "Self-custody wallet for Solana and more.", tags: "phantom wallet solana" },
  { title: "Helius Docs", url: "https://www.helius.dev/docs", snippet: "Solana RPC, DAS API and developer infrastructure docs.", tags: "helius rpc docs api solana" },
  { title: "SPL Token Program Docs", url: "https://solana.com/docs/tokens", snippet: "How SPL tokens, mints, token accounts and authorities work on Solana.", tags: "spl token tokens mint authority freeze solana" },
  { title: "Birdeye", url: "https://birdeye.so", snippet: "Solana token charts, traders and market data.", tags: "birdeye chart tokens solana" },
];

const FEEDS = [
  ["Cointelegraph", "https://cointelegraph.com/rss"],
  ["Decrypt", "https://decrypt.co/feed"],
  ["The Block", "https://www.theblock.co/rss.xml"],
  ["CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"],
];

const json = (body, status = 200, cache = "public, max-age=600") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" } });

function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } }
function allowed(url) { const h = hostOf(url); return ALLOWED.some((d) => h === d || h.endsWith("." + d)); }
function decode(s) {
  return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ").trim();
}
const words = (q) => q.toLowerCase().replace(/[^a-z0-9$. ]+/g, " ").split(/\s+/).map((w) => w.replace(/^[$.]/, "")).filter((w) => w.length > 1);

async function fetchText(url, ms = 6000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "TrenchTalkSearch/1.0 (+https://www.trenchtalk.live)", accept: "application/rss+xml, application/xml, text/xml, application/json, */*" } });
    if (!res.ok) return "";
    return await res.text();
  } catch { return ""; } finally { clearTimeout(t); }
}

function parseFeed(xml, source) {
  const items = [];
  const re = /<(item|entry)\b[\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(xml)) && items.length < 60) {
    const block = m[0];
    const title = decode((block.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]);
    let link = decode((block.match(/<link[^>]*>([\s\S]*?)<\/link>/) || [])[1]);
    if (!link) link = (block.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "";
    const desc = decode((block.match(/<(description|summary)[^>]*>([\s\S]*?)<\/\1>/) || [])[2]).slice(0, 180);
    if (title && link && allowed(link)) items.push({ title, url: link, snippet: desc, domain: hostOf(link), source });
  }
  return items;
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 80);
  if (q.length < 2) return json({ query: q, results: [] }, 400, "no-store");

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/api/trench-search?q=${encodeURIComponent(q.toLowerCase())}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const terms = words(q);
  const isAddr = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q);
  const results = [];
  const seen = new Set();
  const add = (r) => { if (r?.url && !seen.has(r.url) && results.length < 14) { seen.add(r.url); results.push(r); } };

  if (isAddr) {
    add({ title: `Solscan: ${q}`, url: `https://solscan.io/account/${q}`, snippet: "Look up this address on the Solscan Solana explorer.", domain: "solscan.io", source: "Explorer" });
    add({ title: `DexScreener: ${q}`, url: `https://dexscreener.com/search?q=${q}`, snippet: "Live chart, liquidity and pairs for this token.", domain: "dexscreener.com", source: "Charts" });
    add({ title: `RugCheck: ${q}`, url: `https://rugcheck.xyz/tokens/${q}`, snippet: "Token safety report for this contract address.", domain: "rugcheck.xyz", source: "Safety" });
    return json({ query: q, results });
  }

  // 1. Curated crypto sites and docs
  for (const c of CURATED) {
    const hay = `${c.title} ${c.tags}`.toLowerCase();
    if (terms.some((t) => hay.includes(t))) add({ title: c.title, url: c.url, snippet: c.snippet, domain: hostOf(c.url), source: "Crypto site" });
  }

  const [gecko, ...feeds] = await Promise.all([
    fetchText(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q.replace(/^[$#]/, ""))}`),
    ...FEEDS.map(([, u]) => fetchText(u)),
  ]);

  // 2. CoinGecko coins
  try {
    const coins = JSON.parse(gecko || "{}")?.coins || [];
    for (const c of coins.slice(0, 4)) add({ title: `${c.name} (${String(c.symbol || "").toUpperCase()}) price, charts and market data`, url: `https://www.coingecko.com/en/coins/${c.id}`, snippet: c.market_cap_rank ? `CoinGecko market cap rank #${c.market_cap_rank}.` : "CoinGecko coin page.", domain: "coingecko.com", source: "CoinGecko" });
  } catch { /* ignore */ }

  // 3. Crypto news headlines matching the query
  const news = [];
  feeds.forEach((xml, i) => { if (xml) news.push(...parseFeed(xml, FEEDS[i][0])); });
  const scored = news.map((n) => {
    const hay = `${n.title} ${n.snippet}`.toLowerCase();
    return { n, score: terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0) };
  }).filter((x) => x.score > 0 && (terms.length < 2 || x.score >= Math.min(2, terms.length))).sort((a, b) => b.score - a.score);
  for (const { n } of scored.slice(0, 8)) add(n);

  // 4. Explorer / chart search links for the query
  const plain = q.replace(/^[$#]/, "");
  add({ title: `DexScreener search: ${plain}`, url: `https://dexscreener.com/search?q=${encodeURIComponent(plain)}`, snippet: "Search DEX pairs and charts.", domain: "dexscreener.com", source: "Charts" });

  const res = json({ query: q, results });
  await cache.put(cacheKey, res.clone());
  return res;
}
