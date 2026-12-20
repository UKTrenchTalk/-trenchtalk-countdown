// TrenchTalk Real On-Chain SOL & USDC Chat Transfers (backed by /api/chat-transfer escrow).
// Zero fake credits: every transfer comes from the sender's connected Solana wallet and claims on-chain into the recipient's wallet.
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db } from "../firebase.js";

export const SUPPORTED_ASSETS = [
  { id: "SOL", name: "Solana", symbol: "SOL", decimals: 4, badge: "SOL", accent: "#9945ff" },
  { id: "USDC", name: "USD Coin", symbol: "USDC", decimals: 2, badge: "USDC", accent: "#2775ca" },
];

export function assetMeta(id) {
  return SUPPORTED_ASSETS.find((a) => a.id === id) || SUPPORTED_ASSETS[0];
}

export function formatAssetAmount(amount, asset = "SOL") {
  const n = Number(amount) || 0;
  const meta = assetMeta(asset);
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: meta.decimals });
}

export function roundAsset(amount, asset = "SOL") {
  const meta = assetMeta(asset);
  const factor = 10 ** meta.decimals;
  return Math.round(Number(amount) * factor) / factor;
}

async function callTransferApi(payload) {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in required.");
  const idToken = await user.getIdToken();
  const res = await fetch("/api/chat-transfer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Transfer request failed (${res.status})`);
  }
  return data;
}

export function subscribeChatTransfer(transferId, onData) {
  if (!transferId) return () => {};
  return onSnapshot(
    doc(db, "chatTransfers", transferId),
    (snap) => onData(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    () => onData(null)
  );
}

/**
 * Subscribes to all real on-chain chatTransfers involving uid (as sender or recipient).
 * Returns { sent, received, pendingClaims, totals: { sentSol, sentUsdc, receivedSol, receivedUsdc } }.
 */
export function subscribeUserChatTransfers(uid, onData) {
  if (!uid) {
    onData({ sent: [], received: [], pendingClaims: [], totals: { sentSol: 0, sentUsdc: 0, receivedSol: 0, receivedUsdc: 0 } });
    return () => {};
  }
  let sentDocs = [];
  let recvDocs = [];
  const emit = () => {
    const validSent = sentDocs.filter((t) => t.status === "pending" || t.status === "claimed");
    const claimedRecv = recvDocs.filter((t) => t.status === "claimed" && t.claimedBy === uid);
    const pendingClaims = recvDocs.filter((t) => t.status === "pending" && t.senderUid !== uid);
    const sum = (list, asset) => list.filter((t) => t.asset === asset).reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    onData({
      sent: sentDocs,
      received: recvDocs,
      pendingClaims,
      totals: {
        sentSol: sum(validSent, "SOL"),
        sentUsdc: sum(validSent, "USDC"),
        receivedSol: sum(claimedRecv, "SOL"),
        receivedUsdc: sum(claimedRecv, "USDC"),
      },
    });
  };
  const unsub1 = onSnapshot(
    query(collection(db, "chatTransfers"), where("senderUid", "==", uid)),
    (snap) => { sentDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); },
    () => {}
  );
  const unsub2 = onSnapshot(
    query(collection(db, "chatTransfers"), where("recipientUid", "==", uid)),
    (snap) => { recvDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); },
    () => {}
  );
  return () => { unsub1(); unsub2(); };
}

/** Step 1: Create server-side escrow keypair & chatTransfers doc (status: awaiting_funding). */
export async function createOnChainChatTransfer({
  senderName,
  senderAvatarUrl = "",
  senderWallet = "",
  recipientUid = null,
  recipientName = "",
  conversationId,
  isGroup = false,
  asset = "SOL",
  amount,
  note = "",
}) {
  const cleanAsset = asset === "USDC" ? "USDC" : "SOL";
  const cleanAmount = roundAsset(amount, cleanAsset);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error("Enter a valid amount greater than 0.");
  }
  return callTransferApi({
    action: "create",
    senderName,
    senderAvatarUrl,
    senderWallet,
    recipientUid: recipientUid || null,
    recipientName,
    conversationId,
    isGroup: Boolean(isGroup),
    asset: cleanAsset,
    amount: cleanAmount,
    note: String(note || "").trim().slice(0, 120),
  });
}

/** Step 2: Verify on-chain funding arrived at escrow, flip transfer to pending, and post transfer card into chat. */
export async function confirmOnChainChatTransfer({
  transferId,
  fundingSignature,
  senderUid,
  senderName,
  senderAvatarUrl = "",
  recipientUid = null,
  recipientName = "",
  conversationId,
  asset,
  amount,
  note = "",
}) {
  const confirmed = await callTransferApi({
    action: "confirm",
    transferId,
    fundingSignature,
  });

  const cleanAsset = confirmed.asset || asset;
  const cleanAmount = confirmed.amount || amount;
  const cleanNote = String(note || "").trim().slice(0, 120);
  const summaryText = `Sent ${formatAssetAmount(cleanAmount, cleanAsset)} ${cleanAsset}${cleanNote ? ` · ${cleanNote}` : ""}`;

  await addDoc(collection(db, "conversations", conversationId, "messages"), {
    senderUid,
    senderName: String(senderName || "Member").slice(0, 60),
    senderAvatarUrl: String(senderAvatarUrl || "").slice(0, 600),
    text: summaryText,
    type: "transfer",
    transferId,
    transferAmount: cleanAmount,
    transferAsset: cleanAsset,
    transferNote: cleanNote,
    recipientUid: recipientUid || null,
    recipientName: String(recipientName || "").slice(0, 60),
    createdAt: serverTimestamp(),
    readBy: [senderUid],
  });

  await updateDoc(doc(db, "conversations", conversationId), {
    lastMessage: summaryText.slice(0, 180),
    lastMessageAt: serverTimestamp(),
    lastSenderUid: senderUid,
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  return { transferId, fundingSignature, asset: cleanAsset, amount: cleanAmount };
}

/** Step 3: Sweep real on-chain SOL/USDC from escrow into recipient's Solana wallet. */
export async function claimChatTransfer({ transferId, claimerName = "Member", destinationAddress }) {
  if (!transferId) throw new Error("Missing transferId.");
  if (!destinationAddress) throw new Error("Connect a Solana wallet to claim.");
  return callTransferApi({
    action: "claim",
    transferId,
    claimerName,
    destinationAddress,
  });
}

/** Step 4: Sweep real on-chain SOL/USDC from escrow back to sender's Solana wallet. */
export async function cancelChatTransfer({ transferId, refundAddress }) {
  if (!transferId) throw new Error("Missing transferId.");
  if (!refundAddress) throw new Error("Connect a Solana wallet to receive the refund.");
  return callTransferApi({
    action: "cancel",
    transferId,
    refundAddress,
  });
}
