// Direct, non-custodial Pump.fun launch.
//  1. Token image + metadata -> IPFS via /api/pump-ipfs (Pages Function; pins on Pinata, key stays server-side).
//  2. Unsigned create (+ optional dev buy) VersionedTransaction from PumpPortal's public trade-local API.
//  3. Fresh mint keypair (made here, in the browser) partially signs; the user's wallet signs + approves.
//  4. Broadcast through TrenchTalk's Solana RPC and wait for confirmation.
// No private key ever leaves this tab, and TrenchTalk's server never sees the transaction.
import "../wallet/polyfills.js";
import { Keypair, LAMPORTS_PER_SOL, VersionedTransaction } from "@solana/web3.js";

export const TRADE_LOCAL_URL = "https://pumpportal.fun/api/trade-local";
export const IPFS_PROXY_URL = "/api/pump-ipfs";
// Pump.fun create needs roughly 0.02 SOL of rent/fees on top of any dev buy.
export const CREATE_COST_SOL = 0.025;

export class LaunchError extends Error {
  constructor(message, stage) { super(message); this.stage = stage; }
}

export function friendlyLaunchError(error) {
  if (error instanceof LaunchError) return error.message;
  const text = String(error?.message || error || "");
  if (/reject|denied|cancel|declined|closed/i.test(text)) return "You cancelled it in your wallet. Nothing was launched.";
  if (/insufficient|0x1\b|lamports/i.test(text)) return "Not enough SOL for the launch, dev buy and network fees. Nothing was launched.";
  if (/simulation failed/i.test(text)) return "The network rejected the launch before sending (often not enough SOL). Nothing was launched.";
  if (/blockhash|expired/i.test(text)) return "The transaction expired before it confirmed. Nothing was launched; try again.";
  if (/429|Too many requests/i.test(text)) return "The Solana network is busy (rate limited). Try again in a moment.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(text)) return "Network error. Check your connection and try again.";
  return text.slice(0, 200) || "Something went wrong. Nothing was launched.";
}

// true / false when the Pages Function answers, null when unknown (e.g. local dev without functions).
export async function launchReady() {
  try {
    const res = await fetch(IPFS_PROXY_URL, { headers: { Accept: "application/json" } });
    const data = await res.json();
    return typeof data?.ready === "boolean" ? data.ready : null;
  } catch { return null; }
}

export async function uploadMetadata({ file, name, symbol, description, twitter, telegram, website }) {
  const form = new FormData();
  form.append("file", file, file.name || "token.png");
  form.append("name", name);
  form.append("symbol", symbol);
  form.append("description", description || "");
  form.append("twitter", twitter || "");
  form.append("telegram", telegram || "");
  form.append("website", website || "");
  form.append("showName", "true");
  let res;
  try { res = await fetch(IPFS_PROXY_URL, { method: "POST", body: form }); }
  catch { throw new LaunchError("Couldn't upload the token image and details. Check your connection and try again.", "upload"); }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.metadataUri) throw new LaunchError(data?.error || `Metadata upload failed (HTTP ${res.status}). Nothing was launched.`, "upload");
  return { metadataUri: data.metadataUri, imageUrl: data.imageUrl || data.metadata?.image || "" };
}

export async function buildCreateTransaction({ owner, mint, name, symbol, metadataUri, devBuySol, slippage, priorityFee }) {
  let res;
  try {
    res = await fetch(TRADE_LOCAL_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        publicKey: owner, action: "create",
        tokenMetadata: { name, symbol, uri: metadataUri },
        mint, denominatedInSol: "true", amount: devBuySol,
        slippage, priorityFee, pool: "pump"
      })
    });
  } catch { throw new LaunchError("Couldn't reach PumpPortal to build the launch transaction. Try again.", "build"); }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 140);
    throw new LaunchError(`PumpPortal couldn't build the launch transaction (HTTP ${res.status})${detail ? `: ${detail}` : ""}. Nothing was launched.`, "build");
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  try { return VersionedTransaction.deserialize(bytes); }
  catch { throw new LaunchError("PumpPortal returned an unreadable transaction. Nothing was launched.", "build"); }
}

const hasSig = (tx, key) => {
  const i = tx.message.staticAccountKeys.findIndex(k => k.equals(key));
  return i >= 0 && tx.signatures[i]?.some(b => b !== 0);
};

// Full launch. onStage(stage) for UI: upload | build | sign | send | confirm.
export async function launchOnPump({ connection, wallet, details, devBuySol, slippage, priorityFee, onStage }) {
  const owner = wallet.publicKey;
  if (!owner) throw new LaunchError("Connect a Solana wallet first.", "wallet");
  if (!wallet.signTransaction && !wallet.sendTransaction) throw new LaunchError("This wallet can't sign transactions here. Use a browser wallet like Phantom, Solflare or Backpack.", "wallet");

  const need = CREATE_COST_SOL + devBuySol + priorityFee;
  const balance = await connection.getBalance(owner, "confirmed").catch(() => null);
  if (balance != null && balance / LAMPORTS_PER_SOL < need) {
    throw new LaunchError(`Not enough SOL. You have ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL, and this launch needs about ${need.toFixed(3)} SOL (launch fee + dev buy + priority fee). Nothing was launched.`, "balance");
  }

  const mintKeypair = Keypair.generate();
  const mint = mintKeypair.publicKey.toBase58();

  onStage?.("upload");
  const { metadataUri, imageUrl } = await uploadMetadata(details);

  onStage?.("build");
  const tx = await buildCreateTransaction({ owner: owner.toBase58(), mint, name: details.name, symbol: details.symbol, metadataUri, devBuySol, slippage, priorityFee });
  if (!tx.message.staticAccountKeys.some(k => k.equals(owner))) throw new LaunchError("The launch transaction wasn't built for your wallet. Nothing was launched.", "build");
  tx.sign([mintKeypair]);

  onStage?.("sign");
  let signature;
  if (wallet.signTransaction) {
    const signed = await wallet.signTransaction(tx);
    // Some wallets (incl. a few mobile ones) return the transaction without the mint's partial signature.
    // The mint keypair was made in this tab, so re-apply its signature if the message is unchanged.
    if (signed && !hasSig(signed, mintKeypair.publicKey) && hasSig(signed, owner)) {
      try {
        const same = (() => { const a = signed.message.serialize(), b = tx.message.serialize(); return a.length === b.length && a.every((v, i) => v === b[i]); })();
        if (same) signed.sign([mintKeypair]);
      } catch { /* checked below */ }
    }
    if (!signed || !hasSig(signed, owner) || !hasSig(signed, mintKeypair.publicKey)) throw new LaunchError("Your wallet didn't fully sign the launch. Nothing was launched.", "sign");
    onStage?.("send");
    signature = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
  } else {
    onStage?.("send");
    signature = await wallet.sendTransaction(tx, connection, { maxRetries: 3 });
  }

  onStage?.("confirm");
  const deadline = Date.now() + 90_000;
  for (;;) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const status = value?.[0];
    if (status?.err) throw new LaunchError(`The launch failed on-chain (${JSON.stringify(status.err).slice(0, 80)}). Your SOL fee may have been used. Tx: ${signature}`, "confirm");
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) break;
    if (Date.now() > deadline) throw new LaunchError(`Sent, but not confirmed after 90s. Check it on Solscan before retrying: ${signature}`, "confirm");
    await new Promise(r => setTimeout(r, 1500));
  }
  return { mint, signature, metadataUri, imageUrl, creatorWallet: owner.toBase58() };
}
