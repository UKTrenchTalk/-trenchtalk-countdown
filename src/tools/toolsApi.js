// Tools Hub data helpers (lazy-loaded with the Tools pages). Free public APIs only, all allowed by the CSP connect-src.

export const SOL_MINT = "So11111111111111111111111111111111111111112";
const RPC = "https://solana-rpc.publicnode.com";

export const isSolanaAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s || "").trim());

export async function getJson(url, { signal, timeout = 12000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

async function rpc(method, params, opts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts?.timeout || 12000);
  const onAbort = () => ctrl.abort();
  opts?.signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.error.message || "RPC error");
    return json.result;
  } finally {
    clearTimeout(timer);
    opts?.signal?.removeEventListener("abort", onAbort);
  }
}

const num = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

export function fmtUsd(v, { compact = true } = {}) {
  const n = num(v);
  if (n == null) return "—";
  const abs = Math.abs(n);
  if (compact && abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (compact && abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (compact && abs >= 1e4) return `$${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
  if (abs === 0) return "$0";
  if (abs >= 0.01) return `$${n.toFixed(4)}`;
  // Tiny prices: $0.0₅123 style
  const s = abs.toExponential(3);
  const [mant, exp] = s.split("e");
  const zeros = Math.abs(Number(exp)) - 1;
  const digits = mant.replace(".", "").replace(/0+$/, "") || "0";
  return `${n < 0 ? "-" : ""}$0.0${subscript(zeros)}${digits}`;
}
function subscript(n) {
  return String(n).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]).join("");
}
export function fmtNum(v, digits = 4) {
  const n = num(v);
  if (n == null) return "—";
  if (Math.abs(n) >= 1e6) return n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}
export function fmtPct(v) {
  const n = num(v);
  if (n == null) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}
export const shortAddr = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || "");

function pairToCoin(p) {
  return {
    mint: p.baseToken?.address || "",
    chainId: p.chainId || "solana",
    name: p.baseToken?.name || "",
    symbol: p.baseToken?.symbol || "",
    logo: p.info?.imageUrl || "",
    priceUsd: num(p.priceUsd),
    change24h: num(p.priceChange?.h24),
    marketCap: num(p.marketCap ?? p.fdv),
    liquidity: num(p.liquidity?.usd),
    volume24h: num(p.volume?.h24),
    dexUrl: p.url || "",
    pairAddress: p.pairAddress || "",
    dexId: p.dexId || "",
  };
}

function bestCoins(pairs, limit = 8) {
  const byMint = new Map();
  for (const p of pairs || []) {
    const c = pairToCoin(p);
    if (!c.mint) continue;
    const prev = byMint.get(c.mint);
    if (!prev || (c.liquidity || 0) > (prev.liquidity || 0)) byMint.set(c.mint, c);
  }
  // Rank by market cap (deep-liquidity copycats sink), weighted by liquidity so dead tokens drop, Solana gets a small boost.
  const rank = (c) => Math.sqrt(Math.max(0, c.marketCap || 0)) * Math.log10(10 + Math.max(0, c.liquidity || 0)) * (c.chainId === "solana" ? 1.3 : 1) * (c.priceUsd ? 1 : 0.2);
  return [...byMint.values()].sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

export async function dexToken(mint, opts) {
  const json = await getJson(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`, opts);
  const pairs = (json?.pairs || []).filter((p) => p.baseToken?.address === mint);
  return bestCoins(pairs.length ? pairs : json?.pairs || [], 1)[0] || null;
}

// Jupiter token search: verified Solana tokens ranked sensibly (DexScreener text search surfaces copycats).
export async function jupSearch(term, opts) {
  const q = String(term || "").trim().replace(/^\$/, "");
  if (!q) return [];
  const json = await getJson(`https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(q)}`, opts);
  return (Array.isArray(json) ? json : []).slice(0, 8).map((t) => {
    const st = t.stats24h || {};
    const vol = (Number(st.buyVolume) || 0) + (Number(st.sellVolume) || 0);
    return {
      mint: t.id, chainId: "solana", name: t.name || "", symbol: String(t.symbol || "").replace(/^\$/, ""),
      logo: t.icon || "", priceUsd: num(t.usdPrice), change24h: num(st.priceChange),
      marketCap: num(t.mcap ?? t.fdv), liquidity: num(t.liquidity), volume24h: vol || null,
      dexUrl: `https://dexscreener.com/solana/${t.id}`, verified: Boolean(t.isVerified),
    };
  }).filter((t) => t.mint);
}

export async function dexSearch(term, opts) {
  const jup = await jupSearch(term, opts).catch(() => []);
  const dex = await dexSearchRaw(term, opts).catch(() => []);
  if (!jup.length) return dex;
  const seen = new Set(jup.map((c) => c.mint));
  return [...jup, ...dex.filter((c) => !seen.has(c.mint))].slice(0, 8);
}

async function dexSearchRaw(term, opts) {
  const q = String(term || "").trim().replace(/^\$/, "");
  if (!q) return [];
  const json = await getJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`, opts);
  const lower = q.toLowerCase();
  const pairs = json?.pairs || [];
  // Prefer exact symbol matches, then anything whose name/symbol contains the query.
  const exact = pairs.filter((p) => String(p.baseToken?.symbol || "").toLowerCase() === lower);
  return bestCoins(exact.length ? exact : pairs, 8);
}

export async function geckoSearch(term, opts) {
  const q = String(term || "").trim().replace(/^\$/, "");
  if (!q) return [];
  const json = await getJson(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`, opts);
  return (json?.coins || []).slice(0, 6).map((c) => ({ id: c.id, name: c.name, symbol: String(c.symbol || "").toUpperCase(), logo: c.thumb || "", rank: c.market_cap_rank || null }));
}

export async function solPrice(opts) {
  try {
    const json = await getJson(`https://lite-api.jup.ag/price/v3?ids=${SOL_MINT}`, opts);
    const p = num(json?.[SOL_MINT]?.usdPrice);
    if (p) return p;
  } catch { /* fall through */ }
  const coin = await dexToken(SOL_MINT, opts);
  return coin?.priceUsd || null;
}

export async function rugcheckReport(mint, opts) {
  return getJson(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report`, { timeout: 15000, ...opts });
}

export async function rugcheckSummary(mint, opts) {
  try {
    return await getJson(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report/summary`, opts);
  } catch { return null; }
}

// ---- Wallet tracker ----
const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];

export async function walletOverview(owner, opts) {
  const [bal, ...tokenLists] = await Promise.all([
    rpc("getBalance", [owner], opts),
    ...TOKEN_PROGRAMS.map((programId) => rpc("getParsedTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }], opts).catch(() => ({ value: [] }))),
  ]);
  const tokens = tokenLists
    .flatMap((r) => r?.value || [])
    .map((acc) => {
      const info = acc?.account?.data?.parsed?.info;
      const amt = info?.tokenAmount;
      return { mint: info?.mint || "", amount: num(amt?.uiAmount) ?? 0, decimals: amt?.decimals ?? 0 };
    })
    .filter((t) => t.mint && t.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  let sigs = [];
  try {
    sigs = (await rpc("getSignaturesForAddress", [owner, { limit: 10 }], opts)) || [];
  } catch { /* activity is optional */ }
  return {
    sol: (num(bal?.value) ?? 0) / 1e9,
    tokens,
    activity: sigs.map((s) => ({ signature: s.signature, time: s.blockTime ? s.blockTime * 1000 : null, failed: Boolean(s.err) })),
  };
}

// Symbols/logos for held mints (DexScreener takes up to 30 comma-separated addresses).
export async function dexTokensMeta(mints, opts) {
  const out = new Map();
  const list = mints.slice(0, 30);
  if (!list.length) return out;
  try {
    const json = await getJson(`https://api.dexscreener.com/tokens/v1/solana/${list.join(",")}`, opts);
    for (const p of Array.isArray(json) ? json : []) {
      const a = p.baseToken?.address;
      if (!a || out.has(a)) continue;
      out.set(a, { symbol: p.baseToken?.symbol || "", name: p.baseToken?.name || "", logo: p.info?.imageUrl || "", priceUsd: num(p.priceUsd) });
    }
  } catch { /* names are optional */ }
  return out;
}

// ---- TrenchTalk search (posts, people, communities) ----
export async function searchTrenchTalk(term) {
  const q = String(term || "").trim().replace(/^[@#$]/, "").toLowerCase();
  if (q.length < 2) return { posts: [], people: [], communities: [] };
  const [{ db }, fs, members, comms] = await Promise.all([
    import("../firebase.js"),
    import("firebase/firestore"),
    import("../mentions/mentionService.js").catch(() => null),
    import("../communities/communityService.js").catch(() => null),
  ]);
  const postsP = fs.getDocs(fs.query(fs.collection(db, "posts"), fs.orderBy("createdAt", "desc"), fs.limit(150)))
    .then((snap) => snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((p) => !p.deleted && (String(p.text || "").toLowerCase().includes(q) || String(p.authorUsername || "").toLowerCase() === q))
      .slice(0, 6))
    .catch(() => []);
  const peopleP = members?.searchMembers ? members.searchMembers(q.replace(/[^a-z0-9_]/g, "")).then((r) => (r || []).slice(0, 5)).catch(() => []) : [];
  const commsP = comms?.searchCommunities ? comms.searchCommunities(q).then((r) => (r || []).slice(0, 5)).catch(() => []) : [];
  const [posts, people, communities] = await Promise.all([postsP, peopleP, commsP]);
  return { posts, people, communities };
}

export async function webSearch(term, opts) {
  const json = await getJson(`/api/trench-search?q=${encodeURIComponent(String(term || "").trim())}`, opts);
  return Array.isArray(json?.results) ? json.results : [];
}
