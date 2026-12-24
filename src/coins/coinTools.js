// TC-51 / TC-111: 100% native on-chain security, holder intelligence & composite Trench Score.
// Keyless, browser-safe CORS-open APIs (RugCheck + GoPlus). ZERO external outbound links rendered by the coin page.
import { isEvmAddress, isSolanaAddress } from "./coinData.js";

const enc = encodeURIComponent;

// DexScreener chainId -> GoPlus numeric chain id.
export const GOPLUS_CHAIN = {
  ethereum: "1", bsc: "56", base: "8453", arbitrum: "42161",
  polygon: "137", avalanche: "43114", optimism: "10", fantom: "250", cronos: "25"
};
// Kept exported for compatibility with any external imports.
export const BUBBLEMAPS_SLUG = {
  solana: "sol", ethereum: "eth", bsc: "bsc", base: "base",
  arbitrum: "arb", polygon: "poly", avalanche: "avax", optimism: "op", fantom: "ftm", cronos: "cro"
};

/** "solana" | "evm" | null for a coin with an on-chain contract address. */
export function contractKind(coin) {
  if (!coin || coin.source === "coingecko" || !coin.mint) return null;
  if (coin.chainId === "solana" && isSolanaAddress(coin.mint)) return "solana";
  if (coin.chainId !== "solana" && isEvmAddress(coin.mint)) return "evm";
  return null;
}

/* ------------------------------- live safety check ------------------------------ */
const cache = new Map(); // key -> { at, value }
const TTL = 5 * 60_000;
const num = (v) => { const n = Number(v); return v === "" || v == null || !Number.isFinite(n) ? null : n; };
const LP_TAG_RE = /(raydium|orca|meteora|pumpswap|pump.fun|pumpfun|lp|pool|amm|vault|bonding|uniswap|pancake|aerodrome|liquidity|dlmm|clmm)/i;
const BURN_TAG_RE = /(burn|dead|incinerator|null|0x0000)/i;
const BURN_ADDRS = new Set([
  "1nc1nerator11111111111111111111111111111111",
  "0x000000000000000000000000000000000000dead",
  "0x0000000000000000000000000000000000000000"
]);

function classifyAddress(address, tag = "") {
  const addr = String(address || "").trim();
  const t = String(tag || "").trim();
  const isBurn = BURN_ADDRS.has(addr.toLowerCase()) || BURN_TAG_RE.test(t);
  const isLp = !isBurn && LP_TAG_RE.test(t);
  return { isBurn, isLp };
}

async function fetchJson(url, signal, ms = 9000) {
  const timer = new AbortController();
  const stop = setTimeout(() => timer.abort(), ms);
  const onAbort = () => timer.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(url, { signal: timer.signal, headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(stop);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Optional text-bounded fetch so huge RugCheck /report payloads (like BONK) never choke low-end phones. */
async function fetchJsonCapped(url, signal, ms = 7000, maxBytes = 650_000) {
  const timer = new AbortController();
  const stop = setTimeout(() => timer.abort(), ms);
  const onAbort = () => timer.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(url, { signal: timer.signal, headers: { accept: "application/json" } });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") || 0);
    if (len && len > maxBytes) return null;
    const text = await res.text();
    if (text.length > maxBytes) return null;
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    clearTimeout(stop);
    signal?.removeEventListener("abort", onAbort);
  }
}

const cleanHolders = (rows) => (Array.isArray(rows) ? rows : [])
  .filter((h) => h && h.address && h.pct != null && Number.isFinite(h.pct) && h.pct > 0)
  .sort((a, b) => b.pct - a.pct)
  .slice(0, 20);

function fmtPct(p) {
  const v = Number(p);
  if (!Number.isFinite(v)) return "N/A";
  const c = Math.max(0, Math.min(100, v));
  return `${c.toFixed(c >= 10 ? 1 : 2)}%`;
}

async function solanaCheck(mint, signal) {
  const [rcSum, gp, rcFull] = await Promise.allSettled([
    fetchJson(`https://api.rugcheck.xyz/v1/tokens/${enc(mint)}/report/summary`, signal, 9000),
    fetchJson(`https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${enc(mint)}`, signal, 9000),
    fetchJsonCapped(`https://api.rugcheck.xyz/v1/tokens/${enc(mint)}/report`, signal, 6500, 650_000),
  ]);
  const r = rcSum.status === "fulfilled" && rcSum.value && Array.isArray(rcSum.value.risks) ? rcSum.value : null;
  const rf = rcFull.status === "fulfilled" && rcFull.value && typeof rcFull.value === "object" ? rcFull.value : null;
  const g = gp.status === "fulfilled" ? gp.value?.result?.[mint] : null;
  if (!r && !g && !rf) return null;

  const risks = Array.isArray(rf?.risks) && rf.risks.length >= (r?.risks?.length || 0) ? rf.risks : (r?.risks || []);
  const hasRisk = (re) => risks.find((x) => re.test(x?.name || ""));
  const checks = [];
  const push = (id, category, label, value, tone, hint = "") => checks.push({ id, category, label, value, tone, hint });

  // 1. Authorities
  const mintState = g?.mintable ? (g.mintable.status === "1" ? "active" : "revoked")
    : rf?.token ? (rf.token.mintAuthority ? "active" : "revoked")
    : r ? (hasRisk(/mint authority/i) ? "active" : "revoked") : null;
  push("mint", "Authorities", "Mint authority", mintState ? (mintState === "revoked" ? "Revoked" : "Active") : "N/A",
    mintState === "revoked" ? "good" : mintState === "active" ? "bad" : "neutral",
    "Ability to mint new tokens out of thin air");

  const freezeState = g?.freezable ? (g.freezable.status === "1" ? "active" : "revoked")
    : rf?.token ? (rf.token.freezeAuthority ? "active" : "revoked")
    : r ? (hasRisk(/freeze authority/i) ? "active" : "revoked") : null;
  push("freeze", "Authorities", "Freeze authority", freezeState ? (freezeState === "revoked" ? "Revoked" : "Active") : "N/A",
    freezeState === "revoked" ? "good" : freezeState === "active" ? "bad" : "neutral",
    "Ability to freeze holder wallets from selling");

  const metaMut = g?.metadata_mutable ? g.metadata_mutable.status === "1"
    : typeof rf?.tokenMeta?.mutable === "boolean" ? rf.tokenMeta.mutable
    : r ? !!hasRisk(/mutable metadata/i) : null;
  push("metadata", "Authorities", "Metadata", metaMut == null ? "N/A" : metaMut ? "Mutable" : "Immutable",
    metaMut == null ? "neutral" : metaMut ? "warn" : "good",
    "Whether name, symbol or logo can be edited later");

  const closable = g?.closable ? g.closable.status === "1" : null;
  if (closable != null) {
    push("closable", "Authorities", "Closable", closable ? "Active" : "Disabled", closable ? "bad" : "good",
      "Token-2022 close authority can destroy the mint");
  }

  const balMut = g?.balance_mutable_authority ? g.balance_mutable_authority.status === "1" : null;
  if (balMut != null) {
    push("balmut", "Authorities", "Balance mutable", balMut ? "Yes" : "No", balMut ? "bad" : "good",
      "Permanent delegate able to alter user balances");
  }

  const tokenProg = r?.tokenProgram || rf?.tokenProgram || "";
  if (tokenProg) {
    const is2022 = /TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb/.test(tokenProg);
    push("program", "Authorities", "Token standard", is2022 ? "Token-2022" : "SPL Token", "neutral",
      is2022 ? "Supports extensions like transfer fees & hooks" : "Classic Solana SPL program");
  }

  // 2. Fees & Tradeability
  let transferFeePct = null;
  if (rf?.transferFee?.pct != null && Number.isFinite(Number(rf.transferFee.pct))) {
    transferFeePct = Number(rf.transferFee.pct);
  } else if (g?.transfer_fee?.current_fee_rate?.fee_rate != null) {
    transferFeePct = Number(g.transfer_fee.current_fee_rate.fee_rate) * 100;
  } else if (g?.transfer_fee && Object.keys(g.transfer_fee).length === 0) {
    transferFeePct = 0;
  }
  push("txfee", "Tradeability", "Transfer fee", transferFeePct == null ? "N/A" : `${transferFeePct.toFixed(transferFeePct > 0 ? 2 : 0)}%`,
    transferFeePct == null ? "neutral" : transferFeePct > 5 ? "bad" : transferFeePct > 0 ? "warn" : "good",
    "On-chain fee taken on every transfer or swap");

  const nonTx = g?.non_transferable === "1" ? true : g?.non_transferable === "0" ? false : null;
  if (nonTx != null) {
    push("nontx", "Tradeability", "Sellable / Transferable", nonTx ? "Blocked" : "Yes", nonTx ? "bad" : "good",
      "Non-transferable tokens cannot be sold or moved");
  }

  const hasHook = Array.isArray(g?.transfer_hook) ? g.transfer_hook.length > 0 : null;
  if (hasHook != null) {
    push("hook", "Tradeability", "Transfer hook", hasHook ? "Active" : "None", hasHook ? "warn" : "good",
      "Custom program invoked during transfers");
  }

  if (g?.default_account_state != null && g.default_account_state !== "") {
    const frozenDef = String(g.default_account_state) === "2";
    push("defstate", "Tradeability", "Default account", frozenDef ? "Frozen" : "Normal", frozenDef ? "bad" : "good");
  }

  if (typeof rf?.rugged === "boolean") {
    push("rugged", "Tradeability", "RugCheck flag", rf.rugged ? "RUGGED" : "Not flagged", rf.rugged ? "bad" : "good");
  }

  // 3. Liquidity & Pool
  const lpLocked = num(r?.lpLockedPct ?? rf?.markets?.reduce((s, m) => Math.max(s, num(m?.lp?.lpLockedPct) || 0), 0));
  push("lp", "Liquidity", "LP locked / burned", lpLocked == null ? "N/A" : `${Math.min(100, lpLocked).toFixed(lpLocked >= 10 ? 0 : 1)}%`,
    lpLocked == null ? "neutral" : lpLocked >= 80 ? "good" : lpLocked >= 30 ? "warn" : "bad",
    "Share of pool liquidity locked or permanently burned");

  const bestBurn = Array.isArray(g?.dex)
    ? g.dex.reduce((mx, d) => { const bp = num(d?.burn_percent); return bp != null && bp > mx ? bp : mx; }, -1)
    : -1;
  if (bestBurn >= 0) {
    push("lpburn", "Liquidity", "Max pool burn", `${Math.min(100, bestBurn).toFixed(bestBurn >= 10 ? 0 : 1)}%`,
      bestBurn >= 80 ? "good" : bestBurn >= 30 ? "warn" : "bad");
  }

  const lpProviders = num(rf?.totalLPProviders);
  if (lpProviders != null) {
    push("lpp", "Liquidity", "LP providers", lpProviders.toLocaleString(), lpProviders >= 5 ? "good" : "neutral");
  }

  // 4. Holders & Insiders
  const known = rf?.knownAccounts || {};
  const creatorAddr = String(rf?.creator || g?.creators?.[0]?.address || "").trim();
  const rawSupply = num(rf?.token?.supply) != null && rf?.token?.decimals != null
    ? Number(rf.token.supply) / Math.pow(10, Number(rf.token.decimals))
    : num(g?.total_supply);

  let holders = [];
  if (Array.isArray(rf?.topHolders) && rf.topHolders.length) {
    holders = rf.topHolders.map((h) => {
      const owner = h.owner || h.address || "";
      const kInfo = known[owner] || known[h.address] || null;
      const tag = kInfo?.name || h.tag || (kInfo?.type === "AMM" ? "Pool / AMM" : kInfo?.type || "");
      const cls = classifyAddress(owner, tag);
      const isAmm = kInfo?.type === "AMM" || cls.isLp;
      return {
        address: owner || h.address,
        tokenAccount: h.address || "",
        owner,
        pct: num(h.pct) ?? (rawSupply && num(h.uiAmount) ? (Number(h.uiAmount) / rawSupply) * 100 : null),
        tag,
        locked: false,
        isLp: isAmm,
        isBurn: cls.isBurn,
        isInsider: !!h.insider,
        isCreator: !!(creatorAddr && (owner === creatorAddr || h.address === creatorAddr)),
      };
    });
  } else if (Array.isArray(g?.holders) && g.holders.length) {
    holders = g.holders.map((h) => {
      const owner = h.account || h.token_account || "";
      const tag = h.tag || "";
      const cls = classifyAddress(owner, tag);
      return {
        address: owner,
        tokenAccount: h.token_account || "",
        owner,
        pct: num(h.percent) != null ? Number(h.percent) * 100 : null,
        tag,
        locked: h.is_locked === 1,
        isLp: cls.isLp,
        isBurn: cls.isBurn,
        isInsider: false,
        isCreator: !!(creatorAddr && owner === creatorAddr),
      };
    });
  }
  holders = cleanHolders(holders);

  const nonLpHolders = holders.filter((h) => !h.isLp && !h.isBurn);
  const top10Pct = nonLpHolders.length ? nonLpHolders.slice(0, 10).reduce((s, h) => s + h.pct, 0) : (holders.length ? holders.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null);
  const top1NonLp = nonLpHolders[0] || null;
  const insiderCount = num(rf?.graphInsidersDetected) ?? holders.filter((h) => h.isInsider).length;
  let creatorPct = null;
  if (rf?.creatorBalance != null && rawSupply > 0) {
    const dec = Number(rf?.token?.decimals || 0);
    const bal = dec > 0 && Number(rf.creatorBalance) > rawSupply ? Number(rf.creatorBalance) / Math.pow(10, dec) : Number(rf.creatorBalance);
    if (Number.isFinite(bal) && bal >= 0) creatorPct = Math.min(100, (bal / rawSupply) * 100);
  } else if (creatorAddr) {
    const ch = holders.find((h) => h.isCreator);
    if (ch) creatorPct = ch.pct;
  }

  push("top10", "Holders", "Top 10 holders", top10Pct != null ? fmtPct(top10Pct) : "N/A",
    top10Pct == null ? "neutral" : top10Pct >= 50 ? "bad" : top10Pct >= 30 ? "warn" : "good",
    "Combined share held by largest non-LP wallets");

  if (top1NonLp) {
    push("top1", "Holders", "Largest wallet", fmtPct(top1NonLp.pct),
      top1NonLp.pct >= 15 ? "bad" : top1NonLp.pct >= 7 ? "warn" : "good",
      "Single largest non-LP/non-burn holder");
  }

  push("creator", "Holders", "Creator / dev hold", creatorPct != null ? fmtPct(creatorPct) : "N/A",
    creatorPct == null ? "neutral" : creatorPct >= 10 ? "bad" : creatorPct >= 3 ? "warn" : "good",
    creatorAddr ? `Deployer wallet: ${creatorAddr.slice(0, 4)}…${creatorAddr.slice(-4)}` : "Deployer balance share");

  if (rf) {
    push("insiders", "Holders", "Insider networks", insiderCount > 0 ? String(insiderCount) : "None",
      insiderCount >= 3 ? "bad" : insiderCount > 0 ? "warn" : "good",
      "Linked wallet clusters flagged by RugCheck");
  }

  const normalizedScore = num(r?.score_normalised ?? rf?.score_normalised);
  let level = null;
  if (risks.length) {
    const levels = risks.map((x) => String(x?.level || "").toLowerCase());
    level = rf?.rugged || levels.includes("danger") || levels.includes("critical") ? "danger" : levels.includes("warn") ? "warn" : "good";
  } else if (checks.length) {
    level = checks.some((c) => c.tone === "bad") ? "danger" : checks.some((c) => c.tone === "warn") ? "warn" : "good";
  }

  const issues = risks
    .map((x) => ({
      level: String(x?.level || "info").toLowerCase(),
      name: String(x?.name || "Notice"),
      value: x?.value ? String(x.value) : "",
      description: x?.description ? String(x.description) : "",
      score: num(x?.score),
      text: String(x?.name || "Notice") + (x?.value ? ` (${x.value})` : ""),
    }))
    .sort((a, b) => {
      const rank = { critical: 0, danger: 1, warn: 2, info: 3 };
      return (rank[a.level] ?? 4) - (rank[b.level] ?? 4);
    });

  return {
    kind: "solana",
    level,
    score: normalizedScore,
    rawScore: num(r?.score ?? rf?.score),
    lpLockedPct: lpLocked,
    top10Pct,
    top1NonLpPct: top1NonLp?.pct ?? null,
    creatorAddress: creatorAddr || null,
    creatorPct,
    insiderCount: rf ? insiderCount : null,
    rugged: typeof rf?.rugged === "boolean" ? rf.rugged : null,
    checks,
    issues,
    holders,
    holderCount: num(g?.holder_count ?? rf?.totalHolders),
    totalSupply: rawSupply || null,
    source: [r || rf ? "RugCheck" : "", g ? "GoPlus" : ""].filter(Boolean).join(" + "),
  };
}

async function evmCheck(coin, signal) {
  const id = GOPLUS_CHAIN[coin.chainId];
  if (!id) return null;
  const addr = coin.mint.toLowerCase();
  const json = await fetchJson(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${enc(addr)}`, signal, 9000);
  const g = json?.result?.[addr];
  if (!g || typeof g !== "object" || !Object.keys(g).length) return null;
  const flag = (v) => (v === "1" ? true : v === "0" ? false : null);
  const checks = [];
  const push = (idKey, category, label, value, tone, hint = "") => checks.push({ id: idKey, category, label, value, tone, hint });

  const honey = flag(g.is_honeypot);
  push("honeypot", "Tradeability", "Honeypot", honey == null ? "N/A" : honey ? "Yes" : "No", honey ? "bad" : honey === false ? "good" : "neutral");

  const cantBuy = flag(g.cannot_buy);
  if (cantBuy != null) push("cantbuy", "Tradeability", "Buyable", cantBuy ? "Blocked" : "Yes", cantBuy ? "bad" : "good");
  const cantSellAll = flag(g.cannot_sell_all);
  if (cantSellAll != null) push("cantsell", "Tradeability", "Sell all allowed", cantSellAll ? "No" : "Yes", cantSellAll ? "bad" : "good");

  const buy = num(g.buy_tax); const sell = num(g.sell_tax);
  const taxTxt = (t) => `${(t * 100).toFixed(t * 100 >= 10 ? 0 : 1)}%`;
  push("buy", "Tradeability", "Buy tax", buy == null ? "N/A" : taxTxt(buy), buy == null ? "neutral" : buy > 0.1 ? "bad" : buy > 0.05 ? "warn" : "good");
  push("sell", "Tradeability", "Sell tax", sell == null ? "N/A" : taxTxt(sell), sell == null ? "neutral" : sell > 0.1 ? "bad" : sell > 0.05 ? "warn" : "good");

  const slipMod = flag(g.slippage_modifiable);
  if (slipMod != null) push("slipmod", "Tradeability", "Modifiable tax", slipMod ? "Yes" : "No", slipMod ? "warn" : "good");
  const cooldown = flag(g.trading_cooldown);
  if (cooldown != null) push("cooldown", "Tradeability", "Trading cooldown", cooldown ? "Yes" : "No", cooldown ? "warn" : "good");
  const pausable = flag(g.transfer_pausable);
  if (pausable != null) push("pausable", "Tradeability", "Transfer pausable", pausable ? "Yes" : "No", pausable ? "bad" : "good");

  // Contract / Authorities
  const open = flag(g.is_open_source);
  push("open", "Authorities", "Open source", open == null ? "N/A" : open ? "Verified" : "Unverified", open == null ? "neutral" : open ? "good" : "warn");
  const proxy = flag(g.is_proxy);
  if (proxy != null) push("proxy", "Authorities", "Proxy contract", proxy ? "Yes" : "No", proxy ? "warn" : "good");
  const mintable = flag(g.is_mintable);
  if (mintable != null) push("mintable", "Authorities", "Mintable", mintable ? "Yes" : "No", mintable ? "bad" : "good");
  const takeBack = flag(g.can_take_back_ownership);
  if (takeBack != null) push("takeback", "Authorities", "Reclaim ownership", takeBack ? "Yes" : "No", takeBack ? "bad" : "good");
  const hidden = flag(g.hidden_owner);
  if (hidden != null) push("hidden", "Authorities", "Hidden owner", hidden ? "Yes" : "No", hidden ? "warn" : "good");
  const ownerBal = flag(g.owner_change_balance);
  if (ownerBal != null) push("ownerbal", "Authorities", "Change balances", ownerBal ? "Yes" : "No", ownerBal ? "bad" : "good");
  const selfDest = flag(g.selfdestruct);
  if (selfDest != null) push("selfdest", "Authorities", "Self-destruct", selfDest ? "Yes" : "No", selfDest ? "bad" : "good");
  const blacklisted = flag(g.is_blacklisted);
  if (blacklisted != null) push("blacklist", "Authorities", "Blacklist func", blacklisted ? "Yes" : "No", blacklisted ? "warn" : "good");

  // LP Locked/Burned
  const lpHolders = Array.isArray(g.lp_holders) ? g.lp_holders : [];
  const lpLockedPct = lpHolders.length
    ? lpHolders.reduce((s, h) => s + ((h.is_locked === 1 || classifyAddress(h.address, h.tag).isBurn) ? (num(h.percent) || 0) * 100 : 0), 0)
    : null;
  push("lp", "Liquidity", "LP locked / burned", lpLockedPct == null ? "N/A" : fmtPct(lpLockedPct),
    lpLockedPct == null ? "neutral" : lpLockedPct >= 80 ? "good" : lpLockedPct >= 30 ? "warn" : "bad");

  // Holders
  const creatorAddr = g.creator_address || "";
  const holders = cleanHolders((g.holders || []).map((h) => {
    const cls = classifyAddress(h.address, h.tag);
    return {
      address: h.address,
      owner: h.address,
      pct: num(h.percent) != null ? Number(h.percent) * 100 : null,
      tag: h.tag || "",
      contract: h.is_contract === 1,
      locked: h.is_locked === 1,
      isLp: cls.isLp || h.is_contract === 1 && /pair|pool|lp/i.test(h.tag || ""),
      isBurn: cls.isBurn,
      isInsider: false,
      isCreator: !!(creatorAddr && String(h.address || "").toLowerCase() === creatorAddr.toLowerCase()),
    };
  }));
  const nonLp = holders.filter((h) => !h.isLp && !h.isBurn);
  const top10Pct = nonLp.length ? nonLp.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null;
  const top1NonLp = nonLp[0] || null;
  const creatorPct = num(g.creator_percent) != null ? Number(g.creator_percent) * 100 : null;

  push("top10", "Holders", "Top 10 holders", top10Pct != null ? fmtPct(top10Pct) : "N/A",
    top10Pct == null ? "neutral" : top10Pct >= 70 ? "bad" : top10Pct >= 40 ? "warn" : "good");
  if (top1NonLp) {
    push("top1", "Holders", "Largest wallet", fmtPct(top1NonLp.pct), top1NonLp.pct >= 15 ? "bad" : top1NonLp.pct >= 7 ? "warn" : "good");
  }
  push("creator", "Holders", "Creator / dev hold", creatorPct != null ? fmtPct(creatorPct) : "N/A",
    creatorPct == null ? "neutral" : creatorPct >= 10 ? "bad" : creatorPct >= 3 ? "warn" : "good");

  if (!checks.length) return null;
  const issues = checks
    .filter((c) => c.tone === "bad" || c.tone === "warn")
    .map((c) => ({ level: c.tone === "bad" ? "danger" : "warn", name: c.label, value: c.value, description: c.hint || "", text: `${c.label}: ${c.value}` }));
  const bad = checks.some((c) => c.tone === "bad" && c.id !== "top10") || honey === true;
  const level = bad ? "danger" : checks.some((c) => c.tone === "bad" || c.tone === "warn") ? "warn" : "good";
  const warnCount = checks.filter((c) => c.tone === "warn").length;
  const badCount = checks.filter((c) => c.tone === "bad").length;
  const score = Math.min(100, badCount * 28 + warnCount * 10);

  return {
    kind: "evm",
    level,
    score,
    lpLockedPct,
    top10Pct,
    top1NonLpPct: top1NonLp?.pct ?? null,
    creatorAddress: creatorAddr || null,
    creatorPct,
    insiderCount: null,
    rugged: honey === true ? true : null,
    checks,
    issues,
    holders,
    holderCount: num(g.holder_count),
    totalSupply: num(g.total_supply),
    source: "GoPlus",
  };
}

/** Resolves enriched safety object, or null when unsupported / unreachable. */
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

/* ------------------------------- TC-111: Composite Trench Score ------------------------------- */
/**
 * Transparent weighted score (0–100, grade A+ to F) built ONLY from real available metrics.
 * Weights normalize cleanly when an optional signal (e.g. safety report on CoinGecko majors) isn't present.
 */
export function computeTrenchScore({ coin, safety, holders }) {
  const m = coin?.market || {};
  const listed = coin?.source === "coingecko";
  const factors = [];

  // 1. Security / Authorities (weight 35)
  if (safety) {
    let sec = 100;
    if (safety.rugged) sec = 0;
    else if (safety.score != null) sec = Math.max(0, 100 - Math.min(100, safety.score));
    else {
      const bads = safety.checks.filter((c) => c.tone === "bad").length;
      const warns = safety.checks.filter((c) => c.tone === "warn").length;
      sec = Math.max(0, 100 - bads * 28 - warns * 10);
    }
    const detail = safety.score != null ? `${safety.score}/100 risk via ${safety.source}` : `${safety.source} · ${safety.checks.filter((c) => c.tone === "good").length} passed`;
    factors.push({ id: "security", label: "Security", weight: 35, pct: Math.round(sec), detail, tone: sec >= 75 ? "good" : sec >= 45 ? "warn" : "bad" });
  } else if (listed) {
    factors.push({ id: "security", label: "Market tier", weight: 30, pct: coin.marketCapRank && coin.marketCapRank <= 100 ? 95 : coin.marketCapRank && coin.marketCapRank <= 500 ? 80 : 65, detail: coin.marketCapRank ? `Listed rank #${coin.marketCapRank}` : "Listed market asset", tone: "good" });
  }

  // 2. Liquidity & Liq/MC ratio (weight 20)
  const liq = Number(m.liquidity) || 0;
  const mc = Number(m.marketCapOrFdv) || 0;
  if (!listed && liq > 0 && mc > 0) {
    const ratio = (liq / mc) * 100;
    let pts = 30;
    if (ratio >= 15) pts = 100;
    else if (ratio >= 8) pts = 88;
    else if (ratio >= 4) pts = 72;
    else if (ratio >= 2) pts = 52;
    else if (ratio >= 1) pts = 36;
    else pts = 18;
    if (liq < 5_000) pts = Math.min(pts, 25);
    else if (liq < 15_000) pts = Math.min(pts, 50);
    factors.push({ id: "liq", label: "Liquidity / MC", weight: 20, pct: pts, detail: `${ratio.toFixed(1)}% ratio`, tone: pts >= 70 ? "good" : pts >= 45 ? "warn" : "bad" });
  } else if (listed && Number(m.volume24h) > 0 && mc > 0) {
    const volRatio = (Number(m.volume24h) / mc) * 100;
    const pts = volRatio >= 5 ? 92 : volRatio >= 1 ? 76 : 55;
    factors.push({ id: "liq", label: "Volume / MC", weight: 20, pct: pts, detail: `${volRatio.toFixed(1)}% turnover`, tone: pts >= 70 ? "good" : "warn" });
  }

  // 3. Holder Distribution (weight 20)
  const top10 = safety?.top10Pct ?? holders?.top10 ?? null;
  if (top10 != null && Number.isFinite(top10)) {
    let pts = 100;
    if (top10 >= 75) pts = 12;
    else if (top10 >= 55) pts = 32;
    else if (top10 >= 40) pts = 55;
    else if (top10 >= 25) pts = 78;
    else pts = 96;
    if (holders?.count && holders.count >= 5000) pts = Math.min(100, pts + 6);
    else if (holders?.count && holders.count < 100) pts = Math.max(10, pts - 18);
    factors.push({ id: "holders", label: "Distribution", weight: 20, pct: pts, detail: `Top 10 hold ${top10.toFixed(1)}%`, tone: pts >= 70 ? "good" : pts >= 45 ? "warn" : "bad" });
  }

  // 4. Buy Pressure & Activity (weight 15)
  const buys = Number(m.buys24h) || 0;
  const sells = Number(m.sells24h) || 0;
  if (buys + sells > 0) {
    const buyPct = (buys / (buys + sells)) * 100;
    let pts = buyPct >= 58 ? 92 : buyPct >= 50 ? 78 : buyPct >= 44 ? 58 : buyPct >= 35 ? 38 : 22;
    if (buys + sells < 20) pts = Math.min(pts, 45);
    factors.push({ id: "flow", label: "Buy pressure", weight: 15, pct: pts, detail: `${Math.round(buyPct)}% buys (${(buys + sells).toLocaleString()} txns)`, tone: pts >= 70 ? "good" : pts >= 45 ? "warn" : "bad" });
  }

  // 5. Pair Age / Maturity (weight 10)
  if (m.pairCreatedAt) {
    const days = (Date.now() - Number(m.pairCreatedAt)) / 86_400_000;
    const pts = days >= 180 ? 100 : days >= 60 ? 88 : days >= 14 ? 72 : days >= 3 ? 54 : days >= 1 ? 38 : 22;
    const labelAge = days >= 60 ? `${Math.round(days / 30)}mo live` : days >= 1 ? `${Math.round(days)}d live` : `${Math.max(1, Math.round(days * 24))}h live`;
    factors.push({ id: "age", label: "Maturity", weight: 10, pct: pts, detail: labelAge, tone: pts >= 70 ? "good" : pts >= 45 ? "warn" : "bad" });
  }

  if (!factors.length) return null;
  const totalWeight = factors.reduce((s, f) => s + f.weight, 0);
  const score = Math.round(factors.reduce((s, f) => s + f.pct * f.weight, 0) / totalWeight);
  const grade = score >= 92 ? "A+" : score >= 84 ? "A" : score >= 76 ? "B+" : score >= 68 ? "B" : score >= 58 ? "C+" : score >= 48 ? "C" : score >= 36 ? "D" : "F";
  const tone = score >= 72 ? "good" : score >= 48 ? "warn" : "bad";
  return { score, grade, tone, factors };
}
