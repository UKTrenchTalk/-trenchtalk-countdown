// Read-only token checks for communities. Never asks for keys or signatures
// that move funds: it only reads the connected wallet's PUBLIC address and asks
// the RPC how much of the community's token that address holds.
// Kept free of @solana/web3.js so the main bundle stays small (wallet page is lazy).
const PUBLIC_RPC = "https://solana-rpc.publicnode.com";
const RPC_URL = (import.meta.env.VITE_SOLANA_RPC_URL || "").trim() || PUBLIC_RPC;
const JUP_SEARCH = "https://lite-api.jup.ag/tokens/v2/search?query=";
const metaCache = new Map();

export function detectWallets() {
  if (typeof window === "undefined") return [];
  const found = [];
  const phantom = window.phantom?.solana;
  if (phantom?.isPhantom) found.push({ id: "phantom", name: "Phantom", provider: phantom });
  if (window.solflare?.isSolflare) found.push({ id: "solflare", name: "Solflare", provider: window.solflare });
  if (window.backpack?.solana || window.backpack?.isBackpack) found.push({ id: "backpack", name: "Backpack", provider: window.backpack.solana || window.backpack });
  if (!found.length && window.solana?.connect) found.push({ id: "injected", name: "Solana wallet", provider: window.solana });
  return found;
}

/** Connects (read-only) and returns the base58 public key. */
export async function connectForAddress(wallet) {
  const provider = wallet?.provider;
  if (!provider) throw new Error("No Solana wallet found in this browser.");
  const result = await provider.connect();
  const key = result?.publicKey || provider.publicKey;
  const address = key?.toBase58 ? key.toBase58() : String(key || "");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw new Error("The wallet didn't share an address.");
  return address;
}

/** Sum of the owner's balance of `mint` (SPL and Token-2022), in whole tokens. */
export async function tokenBalance(owner, mint) {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [owner, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }] })
  });
  if (!response.ok) throw new Error(response.status === 403 || response.status === 429 ? "The balance service is busy. Try again in a minute." : `RPC error ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(body.error.message || "Couldn't read the token balance.");
  return (body.result?.value || []).reduce((sum, account) => sum + (Number(account.account?.data?.parsed?.info?.tokenAmount?.uiAmount) || 0), 0);
}

/** Name, symbol, logo and USD price for a mint (Jupiter, cached 60s). */
export async function tokenInfo(mint) {
  if (!mint) return null;
  const hit = metaCache.get(mint);
  if (hit && Date.now() - hit.at < 60_000) return hit.data;
  try {
    const response = await fetch(JUP_SEARCH + encodeURIComponent(mint));
    if (!response.ok) throw new Error(String(response.status));
    const list = await response.json();
    const token = (Array.isArray(list) ? list : []).find(item => item.id === mint);
    const data = token ? {
      mint, name: token.name || "", symbol: token.symbol || "", logo: token.icon || "",
      price: Number(token.usdPrice) || 0, change24h: Number(token.stats24h?.priceChange) || null,
      mcap: Number(token.mcap) || Number(token.fdv) || 0, holders: Number(token.holderCount) || 0, verified: Boolean(token.isVerified)
    } : null;
    metaCache.set(mint, { at: Date.now(), data });
    return data;
  } catch {
    return hit?.data || null;
  }
}

export function formatUsd(value) {
  const n = Number(value);
  if (!n) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(3)}`;
}
