// Read-only Solana helpers + transaction builders for the TrenchTalk wallet.
// Non-custodial: nothing here ever sees a private key. Transactions are built
// here and signed by the user's own wallet (Phantom / Solflare / Backpack).
import {
  Connection, PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL, ComputeBudgetProgram
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction
} from "@solana/spl-token";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
// Free public mainnet RPC (no key, browser-friendly). api.mainnet-beta.solana.com
// often returns 403 to websites, so it is not used as the fallback.
export const PUBLIC_RPC = "https://solana-rpc.publicnode.com";
export const RPC_URL = (import.meta.env.VITE_SOLANA_RPC_URL || "").trim() || PUBLIC_RPC;
export const USING_PUBLIC_RPC = RPC_URL === PUBLIC_RPC;
export const solscanTx = (sig) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (address) => `https://solscan.io/account/${address}`;
export const solscanToken = (mint) => `https://solscan.io/token/${mint}`;

const JUP_TOKENS = "https://lite-api.jup.ag/tokens/v2/search?query=";
const metaCache = new Map();

/** Returns a PublicKey or null. */
export function parseAddress(value) {
  try {
    const text = String(value || "").trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return null;
    return new PublicKey(text);
  } catch { return null; }
}

export const shortAddress = (address, size = 4) => {
  const text = String(address || "");
  return text.length > size * 2 + 3 ? `${text.slice(0, size)}…${text.slice(-size)}` : text;
};

/** Converts a decimal string to base units (BigInt) without float rounding. */
export function toBaseUnits(amount, decimals) {
  const text = String(amount || "").trim();
  if (!/^\d*\.?\d*$/.test(text) || text === "" || text === ".") return null;
  const [whole = "0", fraction = ""] = text.split(".");
  if (fraction.length > decimals) return null;
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export function fromBaseUnits(raw, decimals) {
  const value = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** Token name/symbol/logo/price from Jupiter's free token API (batched, cached). */
export async function fetchTokenMeta(mints) {
  const wanted = [...new Set(mints)].filter(mint => !metaCache.has(mint));
  for (let i = 0; i < wanted.length; i += 100) {
    const chunk = wanted.slice(i, i + 100);
    try {
      const response = await fetch(JUP_TOKENS + chunk.join(","));
      if (!response.ok) throw new Error(`Token API ${response.status}`);
      const list = await response.json();
      for (const token of Array.isArray(list) ? list : []) {
        metaCache.set(token.id, {
          symbol: token.symbol || "", name: token.name || "", logo: token.icon || "",
          price: Number(token.usdPrice) || 0, verified: Boolean(token.isVerified)
        });
      }
    } catch { /* prices are optional; balances still show */ }
  }
  return Object.fromEntries(mints.map(mint => [mint, metaCache.get(mint) || null]));
}

/** Clears cached prices so Refresh pulls new ones. */
export function clearPriceCache() { metaCache.clear(); }

export function makeConnection() {
  return new Connection(RPC_URL, { commitment: "confirmed" });
}

/** SOL + every SPL / Token-2022 balance above zero, with USD values. */
export async function loadPortfolio(connection, owner) {
  let tokensUnavailable = false;
  const [lamports, classic, t22] = await Promise.all([
    connection.getBalance(owner),
    // Free public RPCs often block token lookups; SOL still shows if they do.
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }).catch(() => { tokensUnavailable = true; return { value: [] }; }),
    connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }).catch(() => ({ value: [] }))
  ]);
  const byMint = new Map();
  for (const [list, programId] of [[classic.value, TOKEN_PROGRAM_ID], [t22.value, TOKEN_2022_PROGRAM_ID]]) {
    for (const { pubkey, account } of list) {
      const info = account.data?.parsed?.info;
      const amount = info?.tokenAmount;
      if (!info || !amount || amount.amount === "0") continue;
      const existing = byMint.get(info.mint);
      if (existing) { existing.raw += BigInt(amount.amount); continue; }
      byMint.set(info.mint, {
        mint: info.mint, decimals: amount.decimals, raw: BigInt(amount.amount),
        programId: programId.toBase58(), account: pubkey.toBase58()
      });
    }
  }
  const tokens = [...byMint.values()];
  const meta = await fetchTokenMeta([SOL_MINT, ...tokens.map(token => token.mint)]);
  const solPrice = meta[SOL_MINT]?.price || 0;
  const sol = {
    mint: SOL_MINT, isSol: true, symbol: "SOL", name: "Solana", decimals: 9, raw: BigInt(lamports),
    logo: meta[SOL_MINT]?.logo || "", price: solPrice
  };
  sol.uiAmount = lamports / LAMPORTS_PER_SOL;
  sol.usd = sol.uiAmount * solPrice;
  const enriched = tokens.map(token => {
    const info = meta[token.mint] || {};
    const uiAmount = Number(fromBaseUnits(token.raw, token.decimals));
    return {
      ...token, uiAmount, symbol: info.symbol || shortAddress(token.mint, 4), name: info.name || "Unknown token",
      logo: info.logo || "", price: info.price || 0, usd: uiAmount * (info.price || 0), verified: info.verified
    };
  }).sort((a, b) => b.usd - a.usd || b.uiAmount - a.uiAmount);
  const total = sol.usd + enriched.reduce((sum, token) => sum + token.usd, 0);
  return { sol, tokens: enriched, total, tokensUnavailable };
}

/** Last N transactions (signature, time, status). Amount details are best-effort. */
export async function loadActivity(connection, owner, limit = 15) {
  const signatures = await connection.getSignaturesForAddress(owner, { limit });
  let parsed = [];
  try {
    parsed = await connection.getParsedTransactions(signatures.map(item => item.signature), { maxSupportedTransactionVersion: 0 });
  } catch { parsed = []; }
  const me = owner.toBase58();
  return signatures.map((item, index) => {
    const tx = parsed[index];
    let solChange = null;
    if (tx?.meta && tx.transaction) {
      const keys = tx.transaction.message.accountKeys.map(key => (key.pubkey || key).toBase58());
      const at = keys.indexOf(me);
      if (at >= 0) solChange = (tx.meta.postBalances[at] - tx.meta.preBalances[at]) / LAMPORTS_PER_SOL;
    }
    return {
      signature: item.signature, time: item.blockTime ? item.blockTime * 1000 : null,
      failed: Boolean(item.err), memo: item.memo || "", solChange
    };
  });
}

/**
 * Builds an unsigned transfer. Returns { transaction, fee, createsAccount, rentLamports, warnings }.
 * asset: portfolio item (SOL or token). amountRaw: BigInt base units.
 */
export async function buildTransfer(connection, { from, to, asset, amountRaw }) {
  const warnings = [];
  const transaction = new Transaction();
  transaction.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }));
  let createsAccount = false;
  let rentLamports = 0;

  const toInfo = await connection.getAccountInfo(to);
  if (toInfo && !toInfo.owner.equals(SystemProgram.programId)) {
    const owner = toInfo.owner.toBase58();
    if (owner === TOKEN_PROGRAM_ID.toBase58() || owner === TOKEN_2022_PROGRAM_ID.toBase58()) {
      warnings.push("This address is a token account or a token mint, not a wallet. Funds sent here are usually lost.");
    } else {
      warnings.push("This address is a program-owned account, not a normal wallet. Double-check it.");
    }
  }
  if (!PublicKey.isOnCurve(to.toBytes())) warnings.push("This address isn't a normal wallet address (it's off-curve). Only continue if you're sure.");

  if (asset.isSol) {
    if (!toInfo) {
      const rentMin = await connection.getMinimumBalanceForRentExemption(0);
      if (amountRaw < BigInt(rentMin)) {
        throw new Error(`This address is empty, so the first transfer must be at least ${rentMin / LAMPORTS_PER_SOL} SOL.`);
      }
    }
    transaction.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports: amountRaw }));
  } else {
    const programId = new PublicKey(asset.programId);
    const mint = new PublicKey(asset.mint);
    const source = getAssociatedTokenAddressSync(mint, from, true, programId);
    const destination = getAssociatedTokenAddressSync(mint, to, true, programId);
    const sourceInfo = await connection.getAccountInfo(source);
    const sourceAccount = sourceInfo ? source : new PublicKey(asset.account);
    const destinationInfo = await connection.getAccountInfo(destination);
    if (!destinationInfo) {
      createsAccount = true;
      rentLamports = await connection.getMinimumBalanceForRentExemption(programId.equals(TOKEN_2022_PROGRAM_ID) ? 182 : 165);
      transaction.add(createAssociatedTokenAccountIdempotentInstruction(from, destination, to, mint, programId));
    }
    transaction.add(createTransferCheckedInstruction(sourceAccount, mint, destination, from, amountRaw, asset.decimals, [], programId));
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = blockhash;
  transaction.feePayer = from;
  const feeResult = await connection.getFeeForMessage(transaction.compileMessage(), "confirmed").catch(() => null);
  const fee = feeResult?.value ?? 5000 + 4000;
  return { transaction, fee, createsAccount, rentLamports, warnings, blockhash, lastValidBlockHeight };
}

/** Network fee for a plain SOL send, used by the Max button. */
export async function estimateSolFee(connection, from) {
  const transaction = new Transaction()
    .add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }))
    .add(SystemProgram.transfer({ fromPubkey: from, toPubkey: from, lamports: 1 }));
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = blockhash;
  transaction.feePayer = from;
  const result = await connection.getFeeForMessage(transaction.compileMessage(), "confirmed").catch(() => null);
  return result?.value ?? 10000;
}

export { LAMPORTS_PER_SOL };
