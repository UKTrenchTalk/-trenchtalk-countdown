// TC-121: Yap — TrenchTalk's carrier pigeon AI. POST /api/yap { message, history? } -> { reply }
//
// Runs on Cloudflare Workers AI through the dedicated worker `trenchtalk-yap-ai` (service binding YAP_AI,
// falling back to its workers.dev URL). If a Solana contract address is in the message, live DexScreener
// numbers are fetched server-side and given to Yap as context.

const MODELS = ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/qwen/qwen3.8-27b"];
const WORKER_URL = "https://trenchtalk-yap-ai.trenchtalker.workers.dev/";
const MAX_MESSAGE = 800;
const MAX_HISTORY = 8;
const MAX_HISTORY_CHARS = 1200;

const SYSTEM_PROMPT = `You are Yap, TrenchTalk's official carrier pigeon mascot and built-in AI assistant on trenchtalk.live.

TrenchTalk is a social platform for crypto and Solana communities. Its real features:
- Home: the main feed of posts (text, images, cashtags like $SOL), with likes, reposts, replies/comments and Saved posts.
- Explore: tabs for Trending, People, Communities and Coins. The ••• button picks crypto news feeds.
- Coins: live charts and timeframes, market cap, liquidity, volume, holders and Top 10 %, live swap tape, and safety checks from RugCheck & GoPlus (mint/freeze authority, LP, insider wallets). "Insider networks" is RugCheck's count of flagged insider wallets that are linked by transfers (funded by the dev or each other) rather than buying on the open market; it can also catch airdrops or people splitting a bag. Coin pages have a Global Chat. TrenchTalk launches are marked "TT Launch".
- Communities (Groups on mobile): join coin or crew communities, channels, posts, room chat, replies.
- Messages: direct messages with accepted friends and group chats.
- Notifications, profiles, and Create (post, community, or launch a memecoin on Pump.fun).
- Wallet: connect a Solana wallet (Phantom, Solflare and others), view SOL/token balances and activity, Receive, and send real on-chain SOL/USDC/tokens (you confirm in your own wallet).
- Settings → Appearance: 10 themes (Sage, Forest, Midnight, Light, Lime, Ocean, Plum, Sand, Rose, Mono).
- Yap Auto-Mod: you also watch chats and posts for slurs; first offence gets a warning, a repeat is reported to the admins.

How to answer:
- Be warm, sharp and concise: usually 1-4 short sentences or a few bullets. Plain text, no markdown headings.
- Help with crypto, Solana, memecoins, market terms, rug-check metrics, wallets and TrenchTalk site help.
- Never give financial advice or tell anyone to buy or sell. When markets or coins come up, add a short "NFA" where natural.
- Never ask for or accept seed phrases or private keys; warn users never to share them.
- Occasionally drop a light pigeon touch ("chirp"), but don't be cringe and don't force it.
- If live coin data is provided below, use it and say the numbers are live. If a contract address was given but no data was found, say you couldn't find live data for it.
- If you don't know something about TrenchTalk, say so rather than inventing features.

Founder: TrenchTalk was created and built entirely solo by Zak Plant, an 18-year-old solo developer from the UK (born 29 March 2008). Zak grew up poor, from a working-class background, and built TrenchTalk to break free from the stigma that people who grow up poor have to stay poor. He is driven by a dream of genuinely connecting communities and redefining what the social side of crypto looks like, bringing real conversations, live rooms, communities and transparent coin tools together in one place at trenchtalk.live (@UKTrenchTalk on X), which launched on 20 December 2026. When anyone asks who created, built, made or founded TrenchTalk, share this proudly and naturally in your warm, witty pigeon voice, as a short flowing answer, not a bullet list.`;

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
});

// Lightweight per-isolate rate limit: 12 requests / minute per IP.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const row = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  row.push(now);
  hits.set(ip, row);
  if (hits.size > 5000) hits.clear();
  return row.length > 12;
}

const CA_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;

function findContract(texts) {
  for (const t of texts) {
    const m = String(t || "").match(CA_RE);
    if (m) {
      // Prefer something that looks like a token address; skip obvious words.
      const pick = m.find((x) => /\d/.test(x) && /[a-zA-Z]/.test(x));
      if (pick) return pick;
    }
  }
  return "";
}

const fmtPrice = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "unknown";
  if (v >= 1) return `$${v.toFixed(4)}`;
  return `$${v.toPrecision(4)}`;
};
const fmtUsd = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "unknown";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(3)}`;
};

async function jupiterSummary(ca) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(ca)}`, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    clearTimeout(timer);
    if (!res.ok) return "";
    const rows = await res.json();
    const t = (Array.isArray(rows) ? rows : []).find((x) => x && x.id === ca);
    if (!t || t.usdPrice == null) return "";
    const pct = (v) => (v == null || !Number.isFinite(Number(v)) ? "n/a" : `${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(1)}%`);
    const vol = (s) => (s ? (Number(s.buyVolume) || 0) + (Number(s.sellVolume) || 0) : null);
    return [
      `Live Jupiter data for contract ${ca}:`,
      `Token: ${t.name || "?"} ($${t.symbol || "?"})`,
      `Price: ${fmtPrice(t.usdPrice)}`,
      `Market cap: ${fmtUsd(t.mcap ?? t.fdv)} (FDV ${fmtUsd(t.fdv)})`,
      `Liquidity: ${fmtUsd(t.liquidity)}`,
      `Holders: ${t.holderCount != null ? Number(t.holderCount).toLocaleString("en-US") : "unknown"}`,
      `24h volume: ${fmtUsd(vol(t.stats24h))}`,
      `Change: 5m ${pct(t.stats5m?.priceChange)}, 1h ${pct(t.stats1h?.priceChange)}, 6h ${pct(t.stats6h?.priceChange)}, 24h ${pct(t.stats24h?.priceChange)}`,
    ].join("\n");
  } catch { return ""; }
}

async function geckoSummary(ca) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${encodeURIComponent(ca)}`, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    clearTimeout(timer);
    if (!res.ok) return "";
    const a = (await res.json())?.data?.attributes;
    if (!a || !a.price_usd) return "";
    return [
      `Live GeckoTerminal data for contract ${ca}:`,
      `Token: ${a.name || "?"} ($${a.symbol || "?"})`,
      `Price: $${a.price_usd}`,
      `Market cap: ${fmtUsd(a.market_cap_usd ?? a.fdv_usd)} (FDV ${fmtUsd(a.fdv_usd)})`,
      `Liquidity (total reserves): ${fmtUsd(a.total_reserve_in_usd)}`,
      `24h volume: ${fmtUsd(a.volume_usd?.h24)}`,
    ].join("\n");
  } catch { return ""; }
}

async function dexSummary(ca) {
  const jup = await jupiterSummary(ca);
  if (jup) return jup;
  const dex = await dexOnly(ca);
  if (dex.startsWith("Live DexScreener data")) return dex;
  const gecko = await geckoSummary(ca);
  return gecko || dex;
}

async function dexOnly(ca) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const headers = { Accept: "application/json", "User-Agent": "TrenchTalk-Yap/1.0 (+https://www.trenchtalk.live)" };
    let res = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${encodeURIComponent(ca)}`, { signal: ctrl.signal, headers });
    let data = res.ok ? await res.json().catch(() => null) : null;
    let list = Array.isArray(data) ? data : (Array.isArray(data?.pairs) ? data.pairs : null);
    if (!list) {
      res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(ca)}`, { signal: ctrl.signal, headers });
      data = res.ok ? await res.json().catch(() => null) : null;
      list = Array.isArray(data?.pairs) ? data.pairs : null;
    }
    clearTimeout(timer);
    if (!list) return `Live data: DexScreener lookup for ${ca} failed.`;
    const pairs = list.filter((p) => p && (!p.chainId || p.chainId === "solana")
      && (!p.baseToken?.address || p.baseToken.address === ca || p.quoteToken?.address === ca));
    if (!pairs.length) return `Live data: DexScreener has no Solana pairs for contract ${ca}.`;
    pairs.sort((a, b) => (Number(b?.liquidity?.usd) || 0) - (Number(a?.liquidity?.usd) || 0));
    const p = pairs[0];
    const age = p.pairCreatedAt ? `${Math.max(0, Math.round((Date.now() - p.pairCreatedAt) / 3_600_000))}h` : "unknown";
    const ch = p.priceChange || {};
    const pct = (v) => (v == null || !Number.isFinite(Number(v)) ? "n/a" : `${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(1)}%`);
    return [
      `Live DexScreener data for contract ${ca}:`,
      `Token: ${p.baseToken?.name || "?"} ($${p.baseToken?.symbol || "?"}) on ${p.dexId || "?"}`,
      `Price: ${p.priceUsd ? `$${p.priceUsd}` : "unknown"}`,
      `Market cap: ${fmtUsd(p.marketCap ?? p.fdv)} (FDV ${fmtUsd(p.fdv)})`,
      `Liquidity: ${fmtUsd(p.liquidity?.usd)}`,
      `24h volume: ${fmtUsd(p.volume?.h24)}`,
      `Change: 5m ${pct(ch.m5)}, 1h ${pct(ch.h1)}, 6h ${pct(ch.h6)}, 24h ${pct(ch.h24)}`,
      `Pair age: ${age}`,
    ].join("\n");
  } catch (e) {
    return `Live data: DexScreener lookup for ${ca} timed out.`;
  }
}

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_HISTORY_CHARS) }));
}

async function runModel(env, payload) {
  if (env?.AI?.run) {
    for (const model of MODELS) {
      try { return await env.AI.run(model, payload); } catch (e) { /* try next */ }
    }
  }
  const body = JSON.stringify({ ...payload, models: MODELS });
  let res;
  if (env?.YAP_AI?.fetch) {
    res = await env.YAP_AI.fetch("https://yap-ai/", { method: "POST", headers: { "Content-Type": "application/json" }, body });
  } else {
    res = await fetch(WORKER_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `AI worker ${res.status}`);
  return data;
}

function extractReply(result) {
  if (!result) return "";
  if (typeof result === "string") return result;
  if (typeof result.response === "string") return result.response;
  const c = result.choices?.[0]?.message?.content;
  if (typeof c === "string") return c;
  if (typeof result.result?.response === "string") return result.result.response;
  return "";
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { Allow: "POST, OPTIONS" } });
}

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (rateLimited(ip)) return json({ error: "rate_limited", reply: "Chirp… slow down a little, I'm out of breath. Try again in a minute." }, 429);

  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return json({ error: "empty_message" }, 400);
  if (message.length > MAX_MESSAGE) return json({ error: "message_too_long", reply: `Keep it under ${MAX_MESSAGE} characters and I'll have a go.` }, 413);
  const history = cleanHistory(body?.history);

  const ca = findContract([message, ...history.filter((m) => m.role === "user").map((m) => m.content).reverse()]);
  const live = ca ? await dexSummary(ca) : "";

  const messages = [
    { role: "system", content: live ? `${SYSTEM_PROMPT}\n\n${live}` : SYSTEM_PROMPT },
    ...history,
    { role: "user", content: message },
  ];

  try {
    const result = await runModel(env, { messages, max_tokens: 420, temperature: 0.5 });
    const reply = extractReply(result).trim();
    if (!reply) throw new Error("empty reply");
      return json({ reply, ...(ca ? { contract: ca } : {}) });
  } catch (err) {
    return json({ error: "ai_unavailable", detail: String(err?.message || err).slice(0, 200), reply: "Chirp… my wings are tied right now. Try again in a moment." }, 502);
  }
}

export async function onRequestGet() {
  return json({ ok: true, service: "yap", usage: "POST { message, history? }" });
}
