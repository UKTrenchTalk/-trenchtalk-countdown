// Cross-device Solana wallet sync + Browser/Phone Wallet Bridge for PC App & mobile camera -> Phantom.
import "./polyfills.js";
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import { db } from "../firebase.js";
import { makeConnection, toBaseUnits } from "./solanaService.js";

export const USDC_MINT_ADDRESS = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;

export function siteOrigin() {
  if (typeof window !== "undefined" && /trenchtalk.live$/i.test(window.location.hostname)) {
    return window.location.origin;
  }
  return "https://www.trenchtalk.live";
}

export function phantomBrowseUrl(targetUrl) {
  return `https://phantom.app/ul/browse/${encodeURIComponent(targetUrl)}?ref=${encodeURIComponent(siteOrigin())}`;
}

function randomSessionId(prefix = "wl") {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return prefix + "_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------- Cross-device linked wallet on users/{uid} ----------------
export async function saveLinkedWallet(uid, { address, provider = "Solana" }) {
  if (!uid || !address) return;
  try {
    await updateDoc(doc(db, "users", uid), {
      walletAddress: String(address).trim(),
      walletProvider: String(provider || "Solana").slice(0, 40),
      walletLinkedAt: serverTimestamp(),
    });
  } catch {
    // Fallback if rules/doc haven't deployed yet
  }
}

export async function clearLinkedWallet(uid) {
  if (!uid) return;
  try {
    await updateDoc(doc(db, "users", uid), {
      walletAddress: "",
      walletProvider: "",
      walletLinkedAt: serverTimestamp(),
    });
  } catch {
    /* ignore */
  }
}

export async function getLinkedWallet(uid) {
  if (!uid) return { address: "", provider: "" };
  try {
    const snap = await getDoc(doc(db, "users", uid));
    const d = snap.data() || {};
    return { address: d.walletAddress || "", provider: d.walletProvider || "" };
  } catch {
    return { address: "", provider: "" };
  }
}

export function subscribeLinkedWallet(uid, cb) {
  if (!uid) { cb({ address: "", provider: "" }); return () => {}; }
  return onSnapshot(
    doc(db, "users", uid),
    (snap) => {
      const d = snap.data() || {};
      cb({ address: d.walletAddress || "", provider: d.walletProvider || "" });
    },
    () => cb({ address: "", provider: "" })
  );
}

// ---------------- Wallet Link Sessions (PC app / phone camera -> browser / Phantom) ----------------
export async function createWalletLinkSession(uid) {
  if (!uid) throw new Error("Sign in to connect a wallet.");
  const sessionId = randomSessionId("wl");
  await setDoc(doc(db, "walletLinkSessions", sessionId), {
    uid,
    status: "pending",
    address: "",
    provider: "",
    createdAt: serverTimestamp(),
  });
  const bridgeUrl = `${siteOrigin()}/wallet-bridge?session=${encodeURIComponent(sessionId)}`;
  return { sessionId, bridgeUrl, phantomQrUrl: phantomBrowseUrl(bridgeUrl) };
}

export function subscribeWalletLinkSession(sessionId, cb) {
  if (!sessionId) return () => {};
  return onSnapshot(
    doc(db, "walletLinkSessions", sessionId),
    (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    () => {}
  );
}

export async function completeWalletLinkSession(sessionId, { uid = "", address, provider }) {
  if (!sessionId || !address) throw new Error("Missing wallet session details.");
  await updateDoc(doc(db, "walletLinkSessions", sessionId), {
    status: "connected",
    address: String(address).trim(),
    provider: String(provider || "Phantom").slice(0, 40),
    connectedAt: serverTimestamp(),
  });
  if (uid) await saveLinkedWallet(uid, { address, provider });
}

// ---------------- Transaction Sign Sessions (PC app / synced wallet handoff) ----------------
export async function createTxSignSession({ uid, asset, amount, toAddress, feeBufferSol = 0, purpose = "transfer", note = "" }) {
  if (!uid) throw new Error("Sign in required.");
  const txId = randomSessionId("tx");
  await setDoc(doc(db, "txSignSessions", txId), {
    uid,
    asset: String(asset || "SOL").toUpperCase(),
    amount: Number(amount),
    toAddress: String(toAddress || "").trim(),
    feeBufferSol: Number(feeBufferSol || 0),
    purpose: String(purpose || "transfer").slice(0, 40),
    note: String(note || "").slice(0, 140),
    status: "pending",
    signature: "",
    error: "",
    createdAt: serverTimestamp(),
  });
  const bridgeUrl = `${siteOrigin()}/wallet-bridge?sign=${encodeURIComponent(txId)}`;
  return { txId, bridgeUrl, phantomQrUrl: phantomBrowseUrl(bridgeUrl) };
}

export function subscribeTxSignSession(txId, cb) {
  if (!txId) return () => {};
  return onSnapshot(
    doc(db, "txSignSessions", txId),
    (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    () => {}
  );
}

export async function getTxSignSession(txId) {
  if (!txId) return null;
  const snap = await getDoc(doc(db, "txSignSessions", txId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function completeTxSignSession(txId, { signature = "", status = "confirmed", error = "" }) {
  if (!txId) return;
  await updateDoc(doc(db, "txSignSessions", txId), {
    status,
    signature: String(signature || ""),
    error: String(error || "").slice(0, 200),
    completedAt: serverTimestamp(),
  });
}

// ---------------- Injected Browser Wallet Detection & On-Chain Signing ----------------
export function detectInjectedWallets() {
  if (typeof window === "undefined") return [];
  const found = [];
  const seen = new Set();
  const add = (name, provider) => {
    if (!provider || seen.has(provider)) return;
    seen.add(provider);
    found.push({ name, provider });
  };
  if (window.phantom?.solana?.isPhantom) add("Phantom", window.phantom.solana);
  if (window.solflare?.isSolflare) add("Solflare", window.solflare);
  if (window.backpack?.solana) add("Backpack", window.backpack.solana);
  if (window.solana?.isPhantom) add("Phantom", window.solana);
  else if (window.solana?.isSolflare) add("Solflare", window.solana);
  else if (window.solana) add("Solana Wallet", window.solana);
  return found;
}

export async function buildOnChainFundingTx({ connection, fromPubkey, toAddress, asset, amount, feeBufferSol = 0 }) {
  const from = fromPubkey instanceof PublicKey ? fromPubkey : new PublicKey(fromPubkey);
  const to = new PublicKey(toAddress);
  const tx = new Transaction();

  if (asset === "SOL") {
    const totalSol = Number(amount) + Number(feeBufferSol || 0);
    const lamports = Math.round(totalSol * LAMPORTS_PER_SOL);
    if (lamports <= 0) throw new Error("Amount must be greater than 0.");
    tx.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }));
  } else if (asset === "USDC") {
    const mint = new PublicKey(USDC_MINT_ADDRESS);
    const rawAmt = toBaseUnits(String(amount), USDC_DECIMALS);
    if (!rawAmt || rawAmt <= 0n) throw new Error("Enter a valid USDC amount.");
    const fromAta = getAssociatedTokenAddressSync(mint, from, false, TOKEN_PROGRAM_ID);
    const toAta = getAssociatedTokenAddressSync(mint, to, true, TOKEN_PROGRAM_ID);
    tx.add(createAssociatedTokenAccountIdempotentInstruction(from, toAta, to, mint, TOKEN_PROGRAM_ID));
    tx.add(createTransferCheckedInstruction(fromAta, mint, toAta, from, rawAmt, USDC_DECIMALS, [], TOKEN_PROGRAM_ID));
    const bufferLamports = Math.round(Number(feeBufferSol || 0) * LAMPORTS_PER_SOL);
    if (bufferLamports > 0) {
      tx.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports: bufferLamports }));
    }
  } else {
    throw new Error("Only SOL and USDC are supported.");
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = from;
  return { tx, blockhash, lastValidBlockHeight };
}

export async function sendWithInjectedWallet({ provider, asset, amount, toAddress, feeBufferSol = 0 }) {
  if (!provider) throw new Error("No Solana wallet extension found.");
  const res = await provider.connect();
  const pubkey = res?.publicKey || provider.publicKey;
  if (!pubkey) throw new Error("Wallet did not return a public key.");
  const connection = makeConnection();
  const { tx, blockhash, lastValidBlockHeight } = await buildOnChainFundingTx({
    connection,
    fromPubkey: pubkey,
    toAddress,
    asset,
    amount,
    feeBufferSol,
  });

  let signature = "";
  if (typeof provider.signAndSendTransaction === "function") {
    const out = await provider.signAndSendTransaction(tx);
    signature = typeof out === "string" ? out : out?.signature;
  } else if (typeof provider.signTransaction === "function") {
    const signed = await provider.signTransaction(tx);
    signature = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 3 });
  } else {
    throw new Error("Connected wallet does not support transaction signing.");
  }

  if (!signature) throw new Error("Wallet did not return a transaction signature.");
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed").catch(() => {});
  return { signature, address: pubkey.toBase58() };
}
