// Cloudflare Pages Function: POST /api/chat-transfer
// Real on-chain SOL & USDC escrow transfers for TrenchTalk Chat.
// Pure JS + Web Crypto + tweetnacl (zero Node-only imports; runs natively in Cloudflare Workers).
import nacl from "tweetnacl";
import { signServiceAccountJwt, verifyIdToken, fromFields } from "./notify.js";

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const PUBLIC_SOLANA_RPC = "https://solana-rpc.publicnode.com";
const FALLBACK_SOLANA_RPC = "https://api.mainnet-beta.solana.com";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const LAMPORTS_PER_SOL = 1_000_000_000;
const SOL_FEE_BUFFER = 0.00001; // covers claim/refund base tx fee (5000 lamports) with buffer
const USDC_FEE_BUFFER_SOL = 0.0025; // covers recipient ATA creation (~0.002039 SOL) + tx fees

const ASSETS = new Set(["SOL", "USDC"]);
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

// ---------------- Base58 (Bitcoin/Solana alphabet) ----------------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B58_MAP = new Int16Array(128).fill(-1);
for (let i = 0; i < B58.length; i++) B58_MAP[B58.charCodeAt(i)] = i;

export function b58encode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let zeros = 0;
  while (zeros < arr.length && arr[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < arr.length; i++) {
    let carry = arr[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

export function b58decode(str) {
  const s = String(str || "").trim();
  if (!s) throw new Error("Empty base58 string");
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  const bytes = [];
  for (let i = zeros; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const val = code < 128 ? B58_MAP[code] : -1;
    if (val < 0) throw new Error("Invalid base58 character");
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

function isValidSolanaAddress(addr) {
  try {
    const s = String(addr || "").trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
    return b58decode(s).length === 32;
  } catch { return false; }
}

function bytesToBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------- Ed25519 Curve Check & Solana PDA ----------------
const ED_P = (1n << 255n) - 19n;
const ED_D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;

function modPow(base, exp, mod) {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

export function isOnEd25519Curve(bytes32) {
  if (bytes32.length !== 32) return false;
  let y = 0n;
  for (let i = 0; i < 32; i++) {
    const byte = i === 31 ? (bytes32[i] & 0x7f) : bytes32[i];
    y |= BigInt(byte) << BigInt(8 * i);
  }
  if (y >= ED_P) return false;
  const y2 = (y * y) % ED_P;
  const u = (y2 - 1n + ED_P) % ED_P;
  const v = (ED_D * y2 + 1n) % ED_P;
  const v3 = (v * v % ED_P) * v % ED_P;
  const v7 = (v3 * v3 % ED_P) * v % ED_P;
  const uv7 = (u * v7) % ED_P;
  const x = (u * v3 % ED_P) * modPow(uv7, (ED_P - 5n) / 8n, ED_P) % ED_P;
  const vx2 = (v * ((x * x) % ED_P)) % ED_P;
  if (vx2 === u) return true;
  if (vx2 === (ED_P - u) % ED_P) return true;
  return false;
}

function concatBytes(...arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

const PDA_MARKER = new TextEncoder().encode("ProgramDerivedAddress");

export async function findAssociatedTokenAddress(ownerB58, mintB58 = USDC_MINT) {
  const owner = b58decode(ownerB58);
  const tokenProg = b58decode(TOKEN_PROGRAM);
  const mint = b58decode(mintB58);
  const ataProg = b58decode(ASSOCIATED_TOKEN_PROGRAM);
  for (let nonce = 255; nonce >= 0; nonce--) {
    const preimage = concatBytes(owner, tokenProg, mint, new Uint8Array([nonce]), ataProg, PDA_MARKER);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", preimage));
    if (!isOnEd25519Curve(hash)) return b58encode(hash);
  }
  throw new Error("Could not derive Associated Token Address");
}

// ---------------- Pure-JS Solana Legacy Transaction Builder ----------------
function encodeCompactU16(len) {
  const out = [];
  let rem = len;
  while (true) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) { out.push(elem); break; }
    out.push(elem | 0x80);
  }
  return new Uint8Array(out);
}

function u32le(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}

function u64le(big) {
  const b = new Uint8Array(8);
  let v = BigInt(big);
  for (let i = 0; i < 8; i++) { b[i] = Number(v & 0xffn); v >>= 8n; }
  return b;
}

export function buildSignedLegacyTx({ feePayerSecretKey, recentBlockhash, instructions }) {
  const feePayerPub = feePayerSecretKey.slice(32, 64);
  const feePayerB58 = b58encode(feePayerPub);

  const acctMap = new Map();
  const touch = (pubkey, isSigner, isWritable) => {
    const cur = acctMap.get(pubkey) || { pubkey, isSigner: false, isWritable: false };
    cur.isSigner = cur.isSigner || isSigner;
    cur.isWritable = cur.isWritable || isWritable;
    acctMap.set(pubkey, cur);
  };
  touch(feePayerB58, true, true);
  for (const ix of instructions) {
    for (const k of ix.keys) touch(k.pubkey, k.isSigner, k.isWritable);
    touch(ix.programId, false, false);
  }

  const accounts = [...acctMap.values()].sort((a, b) => {
    if (a.pubkey === feePayerB58) return -1;
    if (b.pubkey === feePayerB58) return 1;
    if (a.isSigner !== b.isSigner) return a.isSigner ? -1 : 1;
    if (a.isWritable !== b.isWritable) return a.isWritable ? -1 : 1;
    return a.pubkey < b.pubkey ? -1 : a.pubkey > b.pubkey ? 1 : 0;
  });

  const indexOf = new Map(accounts.map((a, i) => [a.pubkey, i]));
  const numRequiredSignatures = accounts.filter((a) => a.isSigner).length;
  const numReadonlySigned = accounts.filter((a) => a.isSigner && !a.isWritable).length;
  const numReadonlyUnsigned = accounts.filter((a) => !a.isSigner && !a.isWritable).length;

  const header = new Uint8Array([numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned]);
  const keyCount = encodeCompactU16(accounts.length);
  const keyBytes = concatBytes(...accounts.map((a) => b58decode(a.pubkey)));
  const blockhashBytes = b58decode(recentBlockhash);

  const compiledIxs = instructions.map((ix) => {
    const progIdx = new Uint8Array([indexOf.get(ix.programId)]);
    const acctIndices = new Uint8Array(ix.keys.map((k) => indexOf.get(k.pubkey)));
    return concatBytes(
      progIdx,
      encodeCompactU16(acctIndices.length),
      acctIndices,
      encodeCompactU16(ix.data.length),
      ix.data
    );
  });

  const message = concatBytes(
    header,
    keyCount,
    keyBytes,
    blockhashBytes,
    encodeCompactU16(compiledIxs.length),
    ...compiledIxs
  );

  const sig = nacl.sign.detached(message, feePayerSecretKey);
  const wireTx = concatBytes(new Uint8Array([1]), sig, message);
  return { wireTx, base64: bytesToBase64(wireTx), signature: b58encode(sig) };
}

export function ixSystemTransfer(fromB58, toB58, lamports) {
  return {
    programId: SYSTEM_PROGRAM,
    keys: [
      { pubkey: fromB58, isSigner: true, isWritable: true },
      { pubkey: toB58, isSigner: false, isWritable: true },
    ],
    data: concatBytes(u32le(2), u64le(lamports)),
  };
}

export function ixCreateAtaIdempotent(payerB58, ataB58, ownerB58, mintB58 = USDC_MINT) {
  return {
    programId: ASSOCIATED_TOKEN_PROGRAM,
    keys: [
      { pubkey: payerB58, isSigner: true, isWritable: true },
      { pubkey: ataB58, isSigner: false, isWritable: true },
      { pubkey: ownerB58, isSigner: false, isWritable: false },
      { pubkey: mintB58, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: new Uint8Array([1]),
  };
}

export function ixSplTransferChecked(sourceAtaB58, mintB58, destAtaB58, ownerB58, amountBaseUnits, decimals = 6) {
  return {
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: sourceAtaB58, isSigner: false, isWritable: true },
      { pubkey: mintB58, isSigner: false, isWritable: false },
      { pubkey: destAtaB58, isSigner: false, isWritable: true },
      { pubkey: ownerB58, isSigner: true, isWritable: false },
    ],
    data: concatBytes(new Uint8Array([12]), u64le(amountBaseUnits), new Uint8Array([decimals])),
  };
}

// ---------------- AES-GCM Key Encryption (derived from SA private_key) ----------------
async function deriveEscrowKey(saPrivateKey) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tt-chat-escrow-v1:" + String(saPrivateKey)));
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptSecretKey(secretKey64, saPrivateKey) {
  const aesKey = await deriveEscrowKey(saPrivateKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, secretKey64));
  return bytesToBase64(iv) + "." + bytesToBase64(ct);
}

async function decryptSecretKey(encrypted, saPrivateKey) {
  const [ivB64, ctB64] = String(encrypted || "").split(".");
  if (!ivB64 || !ctB64) throw new Error("Corrupted escrow key");
  const aesKey = await deriveEscrowKey(saPrivateKey);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(ivB64) }, aesKey, base64ToBytes(ctB64));
  return new Uint8Array(pt);
}

// ---------------- Solana JSON-RPC Helpers ----------------
async function solanaRpc(env, method, params) {
  const urls = [
    (env.VITE_SOLANA_RPC_URL || "").trim(),
    PUBLIC_SOLANA_RPC,
    FALLBACK_SOLANA_RPC,
  ].filter(Boolean);
  let lastErr = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!res.ok) { lastErr = new Error("RPC " + res.status); continue; }
      const data = await res.json();
      if (data.error) { lastErr = new Error(data.error.message || "RPC error"); continue; }
      return data.result;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Solana RPC unavailable");
}

// ---------------- Firestore REST Helpers ----------------
let cachedToken = null;
async function getAccessToken(sa) {
  const now = Date.now();
  if (cachedToken && cachedToken.email === sa.client_email && cachedToken.exp - 120000 > now) {
    return cachedToken.token;
  }
  const assertion = await signServiceAccountJwt(sa);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error("Google OAuth failed");
  cachedToken = { token: data.access_token, exp: now + (Number(data.expires_in) || 3600) * 1000, email: sa.client_email };
  return data.access_token;
}

function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === "object") {
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, toFsValue(val)])) } };
  }
  return { stringValue: String(v) };
}

function toFsFields(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toFsValue(v)]));
}

const fsBase = (projectId) => "https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents";

async function fsGet(projectId, token, path) {
  const res = await fetch(fsBase(projectId) + "/" + path, { headers: { Authorization: "Bearer " + token } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Firestore read failed (" + res.status + ")");
  const doc = await res.json();
  return { id: path.split("/").pop(), updateTime: doc.updateTime, data: fromFields(doc.fields || {}) };
}

async function fsCreate(projectId, token, collection, docId, data) {
  const res = await fetch(fsBase(projectId) + "/" + collection + "?documentId=" + encodeURIComponent(docId), {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: toFsFields(data) }),
  });
  if (!res.ok) throw new Error("Firestore create failed (" + res.status + ")");
  return res.json();
}

async function fsPatch(projectId, token, path, patch, { updateTime } = {}) {
  const keys = Object.keys(patch);
  const qs = keys.map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&")
    + (updateTime ? "&currentDocument.updateTime=" + encodeURIComponent(updateTime) : "");
  const res = await fetch(fsBase(projectId) + "/" + path + "?" + qs, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: toFsFields(patch) }),
  });
  if (res.status === 409 || res.status === 412) return { conflict: true };
  if (!res.ok) throw new Error("Firestore patch failed (" + res.status + ")");
  return { ok: true, doc: await res.json() };
}

function randomId(prefix = "tr") {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return prefix + "_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------- Sweep On-Chain Funds Out of Escrow ----------------
async function sweepEscrow({ env, secretKey, escrowAddress, asset, destinationAddress }) {
  const bhRes = await solanaRpc(env, "getLatestBlockhash", [{ commitment: "confirmed" }]);
  const recentBlockhash = bhRes?.value?.blockhash;
  if (!recentBlockhash) throw new Error("Could not fetch Solana blockhash");

  const instructions = [];
  if (asset === "SOL") {
    const balRes = await solanaRpc(env, "getBalance", [escrowAddress, { commitment: "confirmed" }]);
    const lamports = Number(balRes?.value || 0);
    const sweepLamports = lamports - 5000;
    if (sweepLamports <= 0) throw new Error("Escrow SOL balance is empty or already claimed.");
    instructions.push(ixSystemTransfer(escrowAddress, destinationAddress, sweepLamports));
  } else if (asset === "USDC") {
    const escrowAta = await findAssociatedTokenAddress(escrowAddress, USDC_MINT);
    const destAta = await findAssociatedTokenAddress(destinationAddress, USDC_MINT);
    const tokRes = await solanaRpc(env, "getTokenAccountBalance", [escrowAta, { commitment: "confirmed" }]).catch(() => null);
    const rawStr = tokRes?.value?.amount;
    const rawBalance = rawStr ? BigInt(rawStr) : 0n;
    if (rawBalance <= 0n) throw new Error("Escrow USDC balance is empty or already claimed.");
    instructions.push(ixCreateAtaIdempotent(escrowAddress, destAta, destinationAddress, USDC_MINT));
    instructions.push(ixSplTransferChecked(escrowAta, USDC_MINT, destAta, escrowAddress, rawBalance, 6));
  } else {
    throw new Error("Unsupported asset");
  }

  const { base64, signature } = buildSignedLegacyTx({
    feePayerSecretKey: secretKey,
    recentBlockhash,
    instructions,
  });

  const sentSig = await solanaRpc(env, "sendTransaction", [
    base64,
    { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 },
  ]);
  return sentSig || signature;
}

// ---------------- Main Handler ----------------
export async function onRequestPost({ request, env }) {
  try {
    const auth = request.headers.get("Authorization") || "";
    const idToken = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!idToken) return json({ error: "Sign in required." }, 401);

    const body = await request.json().catch(() => null);
    if (!body || !body.action) return json({ error: "Invalid request body" }, 400);
    if (body.action === "health") return json({ ok: true, assets: [...ASSETS] });

    const rawSa = env.FIREBASE_SERVICE_ACCOUNT_JSON || env.FCM_SERVICE_ACCOUNT || "";
    if (!rawSa) return json({ error: "Transfer backend not configured yet." }, 503);
    const sa = JSON.parse(rawSa);
    const projectId = sa.project_id || PROJECT_FALLBACK;

    let caller;
    try {
      caller = await verifyIdToken(idToken, projectId);
    } catch {
      return json({ error: "Invalid or expired session. Please refresh and try again." }, 401);
    }
    const uid = caller.sub;
    const token = await getAccessToken(sa);

    // 1. CREATE ESCROW
    if (body.action === "create") {
      const asset = String(body.asset || "").toUpperCase();
      if (!ASSETS.has(asset)) return json({ error: "Only SOL and USDC are supported." }, 400);
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
        return json({ error: "Enter a valid amount." }, 400);
      }
      const conversationId = String(body.conversationId || "").trim();
      if (!conversationId) return json({ error: "Missing conversationId." }, 400);

      const convDoc = await fsGet(projectId, token, "conversations/" + conversationId);
      const participants = Array.isArray(convDoc?.data?.participants) ? convDoc.data.participants : [];
      if (!participants.includes(uid)) return json({ error: "You are not a member of this chat." }, 403);

      const recipientUid = body.recipientUid ? String(body.recipientUid).trim() : null;
      if (recipientUid && recipientUid === uid) return json({ error: "You cannot send to yourself." }, 400);
      if (recipientUid && !participants.includes(recipientUid)) return json({ error: "Recipient is not in this chat." }, 400);

      const kp = nacl.sign.keyPair();
      const escrowAddress = b58encode(kp.publicKey);
      const encryptedKey = await encryptSecretKey(kp.secretKey, sa.private_key);
      const transferId = randomId("tr");
      const now = new Date();
      const feeBufferSol = asset === "SOL" ? SOL_FEE_BUFFER : USDC_FEE_BUFFER_SOL;

      await fsCreate(projectId, token, "chatTransferEscrows", transferId, {
        transferId,
        escrowAddress,
        encryptedKey,
        senderUid: uid,
        asset,
        amount,
        createdAt: now,
      });

      await fsCreate(projectId, token, "chatTransfers", transferId, {
        senderUid: uid,
        senderName: String(body.senderName || "Member").slice(0, 60),
        senderAvatarUrl: String(body.senderAvatarUrl || "").slice(0, 600),
        senderWallet: isValidSolanaAddress(body.senderWallet) ? String(body.senderWallet).trim() : "",
        recipientUid,
        recipientName: String(body.recipientName || (recipientUid ? "Member" : "Anyone in group")).slice(0, 60),
        conversationId,
        isGroup: Boolean(body.isGroup),
        asset,
        amount,
        feeBufferSol,
        note: String(body.note || "").trim().slice(0, 140),
        escrowAddress,
        status: "awaiting_funding",
        createdAt: now,
        updatedAt: now,
      });

      return json({ ok: true, transferId, escrowAddress, feeBufferSol, asset, amount });
    }

    // 2. CONFIRM ON-CHAIN FUNDING
    if (body.action === "confirm") {
      const transferId = String(body.transferId || "").replace(/[^A-Za-z0-9_-]/g, "");
      let fundingSignature = String(body.fundingSignature || "").trim();
      if (!transferId) return json({ error: "Missing transferId." }, 400);

      const trDoc = await fsGet(projectId, token, "chatTransfers/" + transferId);
      if (!trDoc) return json({ error: "Transfer not found." }, 404);
      const tr = trDoc.data;
      if (tr.senderUid !== uid) return json({ error: "Only the sender can confirm funding." }, 403);
      if (tr.status === "pending") return json({ ok: true, transferId, status: "pending", fundingSignature: tr.fundingSignature || fundingSignature });
      if (tr.status !== "awaiting_funding") return json({ error: "Transfer is already " + tr.status + "." }, 409);

      let funded = false;
      for (let attempt = 0; attempt < 6; attempt++) {
        if (tr.asset === "SOL") {
          const balRes = await solanaRpc(env, "getBalance", [tr.escrowAddress, { commitment: "confirmed" }]).catch(() => null);
          const lamports = Number(balRes?.value || 0);
          const minLamports = Math.floor(Number(tr.amount) * LAMPORTS_PER_SOL * 0.99);
          if (lamports >= minLamports && lamports > 5000) { funded = true; break; }
        } else if (tr.asset === "USDC") {
          const escrowAta = await findAssociatedTokenAddress(tr.escrowAddress, USDC_MINT);
          const tokRes = await solanaRpc(env, "getTokenAccountBalance", [escrowAta, { commitment: "confirmed" }]).catch(() => null);
          const uiAmt = Number(tokRes?.value?.uiAmount || 0);
          if (uiAmt >= Number(tr.amount) * 0.99) { funded = true; break; }
        }
        if (attempt < 5) await new Promise((r) => setTimeout(r, 1200));
      }

      if (!funded) {
        return json({ error: "On-chain funding hasn't confirmed on Solana yet. Wait a few seconds and retry." }, 409);
      }

      if (!fundingSignature || fundingSignature === "onchain_detected") {
        const sigs = await solanaRpc(env, "getSignaturesForAddress", [tr.escrowAddress, { limit: 1 }]).catch(() => null);
        fundingSignature = String(sigs?.[0]?.signature || "");
      }

      const now = new Date();
      await fsPatch(projectId, token, "chatTransfers/" + transferId, {
        status: "pending",
        fundingSignature,
        fundedAt: now,
        updatedAt: now,
      });

      return json({ ok: true, transferId, status: "pending", fundingSignature, asset: tr.asset, amount: tr.amount });
    }

    // 3. CLAIM INTO RECIPIENT'S REAL SOLANA WALLET
    if (body.action === "claim") {
      const transferId = String(body.transferId || "").replace(/[^A-Za-z0-9_-]/g, "");
      const destinationAddress = String(body.destinationAddress || "").trim();
      if (!transferId) return json({ error: "Missing transferId." }, 400);
      if (!isValidSolanaAddress(destinationAddress)) {
        return json({ error: "Connect a valid Solana wallet before claiming." }, 400);
      }

      const trDoc = await fsGet(projectId, token, "chatTransfers/" + transferId);
      if (!trDoc) return json({ error: "Transfer not found." }, 404);
      const tr = trDoc.data;
      if (tr.status !== "pending") return json({ error: "Transfer is already " + tr.status + "." }, 409);
      if (tr.senderUid === uid) return json({ error: "You cannot claim your own transfer." }, 403);

      if (tr.recipientUid && tr.recipientUid !== uid) {
        return json({ error: "This transfer is addressed to someone else." }, 403);
      }
      if (!tr.recipientUid) {
        const convDoc = await fsGet(projectId, token, "conversations/" + tr.conversationId);
        const participants = Array.isArray(convDoc?.data?.participants) ? convDoc.data.participants : [];
        if (!participants.includes(uid)) return json({ error: "You are not a member of this group chat." }, 403);
      }

      const lock = await fsPatch(projectId, token, "chatTransfers/" + transferId, {
        status: "claiming",
        claimedBy: uid,
        updatedAt: new Date(),
      }, { updateTime: trDoc.updateTime });
      if (lock.conflict) return json({ error: "Someone else is already claiming this transfer." }, 409);

      try {
        const escrowDoc = await fsGet(projectId, token, "chatTransferEscrows/" + transferId);
        if (!escrowDoc?.data?.encryptedKey) throw new Error("Escrow key missing.");
        const secretKey = await decryptSecretKey(escrowDoc.data.encryptedKey, sa.private_key);
        const claimSignature = await sweepEscrow({
          env,
          secretKey,
          escrowAddress: tr.escrowAddress,
          asset: tr.asset,
          destinationAddress,
        });

        const now = new Date();
        await fsPatch(projectId, token, "chatTransfers/" + transferId, {
          status: "claimed",
          claimedBy: uid,
          claimedByName: String(body.claimerName || "Member").slice(0, 60),
          claimedToAddress: destinationAddress,
          claimSignature,
          claimedAt: now,
          updatedAt: now,
        });

        return json({ ok: true, transferId, claimSignature, asset: tr.asset, amount: tr.amount, destinationAddress });
      } catch (e) {
        await fsPatch(projectId, token, "chatTransfers/" + transferId, {
          status: "pending",
          updatedAt: new Date(),
        }).catch(() => {});
        throw e;
      }
    }

    // 4. CANCEL & REFUND BACK TO SENDER'S SOLANA WALLET
    if (body.action === "cancel") {
      const transferId = String(body.transferId || "").replace(/[^A-Za-z0-9_-]/g, "");
      const refundAddress = String(body.refundAddress || "").trim();
      if (!transferId) return json({ error: "Missing transferId." }, 400);
      if (!isValidSolanaAddress(refundAddress)) {
        return json({ error: "Connect a valid Solana wallet to receive the refund." }, 400);
      }

      const trDoc = await fsGet(projectId, token, "chatTransfers/" + transferId);
      if (!trDoc) return json({ error: "Transfer not found." }, 404);
      const tr = trDoc.data;
      if (tr.senderUid !== uid) return json({ error: "Only the sender can cancel this transfer." }, 403);
      if (tr.status !== "pending") return json({ error: "Transfer is already " + tr.status + "." }, 409);

      const lock = await fsPatch(projectId, token, "chatTransfers/" + transferId, {
        status: "cancelling",
        updatedAt: new Date(),
      }, { updateTime: trDoc.updateTime });
      if (lock.conflict) return json({ error: "Transfer state changed. Refresh and try again." }, 409);

      try {
        const escrowDoc = await fsGet(projectId, token, "chatTransferEscrows/" + transferId);
        if (!escrowDoc?.data?.encryptedKey) throw new Error("Escrow key missing.");
        const secretKey = await decryptSecretKey(escrowDoc.data.encryptedKey, sa.private_key);
        const refundSignature = await sweepEscrow({
          env,
          secretKey,
          escrowAddress: tr.escrowAddress,
          asset: tr.asset,
          destinationAddress: refundAddress,
        });

        const now = new Date();
        await fsPatch(projectId, token, "chatTransfers/" + transferId, {
          status: "cancelled",
          refundToAddress: refundAddress,
          refundSignature,
          cancelledAt: now,
          updatedAt: now,
        });

        return json({ ok: true, transferId, refundSignature, asset: tr.asset, amount: tr.amount });
      } catch (e) {
        await fsPatch(projectId, token, "chatTransfers/" + transferId, {
          status: "pending",
          updatedAt: new Date(),
        }).catch(() => {});
        throw e;
      }
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: e?.message || "Transfer service error" }, 500);
  }
}
