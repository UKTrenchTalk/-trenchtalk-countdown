// TrenchTalk Send & Claim Money via Chat + Instant Wallet Ledger
// Uses atomic Firestore transactions (enforced by firestore.rules) so balances can never double-spend or double-claim.
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { db } from "../firebase.js";

export const SUPPORTED_ASSETS = [
  { id: "TRENCH", name: "TrenchTalk Credits", symbol: "TRENCH", decimals: 2, badge: "TT", accent: "#c8ff2e" },
  { id: "SOL", name: "Solana", symbol: "SOL", decimals: 4, badge: "SOL", accent: "#9945ff" },
  { id: "USDC", name: "USD Coin", symbol: "USDC", decimals: 2, badge: "USDC", accent: "#2775ca" },
];

export const DEFAULT_BALANCES = { SOL: 0, USDC: 0, TRENCH: 100 };

export function assetMeta(id) {
  return SUPPORTED_ASSETS.find((a) => a.id === id) || SUPPORTED_ASSETS[0];
}

export function formatAssetAmount(amount, asset = "TRENCH") {
  const n = Number(amount) || 0;
  const meta = assetMeta(asset);
  const maxFrac = meta.decimals;
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: maxFrac });
}

export function roundAsset(amount, asset = "TRENCH") {
  const meta = assetMeta(asset);
  const factor = 10 ** meta.decimals;
  return Math.round(Number(amount) * factor) / factor;
}

export async function ensureWalletInitialized(uid, primarySolanaAddress = "") {
  if (!uid) return null;
  const ref = doc(db, "users", uid, "wallet", "main");
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const data = snap.data();
    if (primarySolanaAddress && data.primarySolanaAddress !== primarySolanaAddress) {
      await setDoc(ref, { primarySolanaAddress, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
    }
    return data;
  }
  const initial = {
    balances: { ...DEFAULT_BALANCES },
    primarySolanaAddress: primarySolanaAddress || "",
    walletLabel: "TrenchTalk Instant Wallet",
    preferredChain: "solana",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, initial);
  return initial;
}

export async function saveWalletPreferences(uid, patch) {
  if (!uid) return;
  const ref = doc(db, "users", uid, "wallet", "main");
  await ensureWalletInitialized(uid);
  const allowed = {};
  if (typeof patch.primarySolanaAddress === "string") allowed.primarySolanaAddress = patch.primarySolanaAddress.slice(0, 120);
  if (typeof patch.walletLabel === "string") allowed.walletLabel = patch.walletLabel.slice(0, 60);
  if (typeof patch.preferredChain === "string") allowed.preferredChain = patch.preferredChain.slice(0, 24);
  if (!Object.keys(allowed).length) return;
  await setDoc(ref, { ...allowed, updatedAt: serverTimestamp() }, { merge: true });
}

export function subscribeWalletBalance(uid, onData) {
  if (!uid) {
    onData({ balances: { ...DEFAULT_BALANCES }, ready: false });
    return () => {};
  }
  const ref = doc(db, "users", uid, "wallet", "main");
  ensureWalletInitialized(uid).catch(() => {});
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        onData({
          ...d,
          balances: { ...DEFAULT_BALANCES, ...(d.balances || {}) },
          ready: true,
        });
      } else {
        onData({ balances: { ...DEFAULT_BALANCES }, ready: true });
      }
    },
    () => onData({ balances: { ...DEFAULT_BALANCES }, ready: true })
  );
}

export function subscribeWalletTransactions(uid, onData, max = 30) {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "users", uid, "walletTransactions"), orderBy("createdAt", "desc"), limit(max));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    () => onData([])
  );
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
 * Atomically escrows funds from sender's TrenchTalk wallet, creates chatTransfers/{id},
 * records sender walletTransaction, and posts the transfer message in the conversation.
 */
export async function sendChatTransfer({
  senderUid,
  senderName,
  senderAvatarUrl = "",
  recipientUid = null,
  recipientName = "",
  conversationId,
  isGroup = false,
  asset = "TRENCH",
  amount,
  note = "",
}) {
  const cleanAsset = SUPPORTED_ASSETS.some((a) => a.id === asset) ? asset : "TRENCH";
  const cleanAmount = roundAsset(amount, cleanAsset);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error("Enter a valid amount greater than 0.");
  }
  const cleanNote = String(note || "").trim().slice(0, 120);
  await ensureWalletInitialized(senderUid);

  const transferRef = doc(collection(db, "chatTransfers"));
  const walletRef = doc(db, "users", senderUid, "wallet", "main");
  const txRef = doc(db, "users", senderUid, "walletTransactions", `send_${transferRef.id}`);
  const msgRef = doc(collection(db, "conversations", conversationId, "messages"));
  const convRef = doc(db, "conversations", conversationId);

  await runTransaction(db, async (tx) => {
    const wSnap = await tx.get(walletRef);
    const balances = { ...DEFAULT_BALANCES, ...(wSnap.exists() ? wSnap.data().balances : {}) };
    const current = Number(balances[cleanAsset] || 0);
    if (current + 1e-9 < cleanAmount) {
      throw new Error(`Insufficient ${cleanAsset} balance. You have ${formatAssetAmount(current, cleanAsset)} ${cleanAsset}.`);
    }
    const nextBalances = { ...balances, [cleanAsset]: Math.max(0, roundAsset(current - cleanAmount, cleanAsset)) };

    tx.set(transferRef, {
      senderUid,
      senderName: String(senderName || "Member").slice(0, 60),
      senderAvatarUrl: String(senderAvatarUrl || "").slice(0, 600),
      recipientUid: recipientUid || null,
      recipientName: String(recipientName || (isGroup ? "Group member" : "Member")).slice(0, 60),
      conversationId,
      isGroup: Boolean(isGroup),
      asset: cleanAsset,
      amount: cleanAmount,
      note: cleanNote,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(
      walletRef,
      {
        balances: nextBalances,
        lastTransferId: transferRef.id,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(txRef, {
      type: "chat_send",
      asset: cleanAsset,
      amount: cleanAmount,
      note: cleanNote,
      transferId: transferRef.id,
      conversationId,
      counterpartyUid: recipientUid || "",
      counterpartyName: String(recipientName || (isGroup ? "Group chat" : "Member")).slice(0, 60),
      createdAt: serverTimestamp(),
    });

    const summaryText = `Sent ${formatAssetAmount(cleanAmount, cleanAsset)} ${cleanAsset}${cleanNote ? ` · ${cleanNote}` : ""}`;
    tx.set(msgRef, {
      senderUid,
      senderName: String(senderName || "Member").slice(0, 60),
      senderAvatarUrl: String(senderAvatarUrl || "").slice(0, 600),
      text: summaryText,
      type: "transfer",
      transferId: transferRef.id,
      transferAmount: cleanAmount,
      transferAsset: cleanAsset,
      transferNote: cleanNote,
      recipientUid: recipientUid || null,
      recipientName: String(recipientName || "").slice(0, 60),
      createdAt: serverTimestamp(),
      readBy: [senderUid],
    });

    tx.update(convRef, {
      lastMessage: summaryText.slice(0, 180),
      lastMessageAt: serverTimestamp(),
      lastSenderUid: senderUid,
      updatedAt: serverTimestamp(),
    });
  });

  return { transferId: transferRef.id, messageId: msgRef.id, amount: cleanAmount, asset: cleanAsset };
}

/**
 * Atomically claims a pending chat transfer into the claimer's TrenchTalk wallet.
 */
export async function claimChatTransfer({ transferId, claimerUid, claimerName = "Member" }) {
  if (!transferId || !claimerUid) throw new Error("Missing transfer details.");
  await ensureWalletInitialized(claimerUid);

  const transferRef = doc(db, "chatTransfers", transferId);
  const walletRef = doc(db, "users", claimerUid, "wallet", "main");
  const txRef = doc(db, "users", claimerUid, "walletTransactions", `claim_${transferId}`);

  let claimed = null;
  await runTransaction(db, async (tx) => {
    const [tSnap, wSnap] = await Promise.all([tx.get(transferRef), tx.get(walletRef)]);
    if (!tSnap.exists()) throw new Error("Transfer not found.");
    const t = tSnap.data();
    if (t.status === "claimed") throw new Error("This transfer has already been claimed.");
    if (t.status === "cancelled") throw new Error("This transfer was cancelled by the sender.");
    if (t.status !== "pending") throw new Error("This transfer is no longer claimable.");
    if (t.senderUid === claimerUid) throw new Error("You cannot claim your own transfer.");
    if (t.recipientUid && t.recipientUid !== claimerUid) {
      throw new Error("This transfer is reserved for another member.");
    }

    const balances = { ...DEFAULT_BALANCES, ...(wSnap.exists() ? wSnap.data().balances : {}) };
    const current = Number(balances[t.asset] || 0);
    const nextBalances = { ...balances, [t.asset]: roundAsset(current + Number(t.amount), t.asset) };

    tx.update(transferRef, {
      status: "claimed",
      claimedBy: claimerUid,
      claimedByName: String(claimerName || "Member").slice(0, 60),
      claimedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(
      walletRef,
      {
        balances: nextBalances,
        lastTransferId: transferId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(txRef, {
      type: "chat_claim",
      asset: t.asset,
      amount: Number(t.amount),
      note: t.note || "",
      transferId,
      conversationId: t.conversationId || "",
      counterpartyUid: t.senderUid || "",
      counterpartyName: t.senderName || "Member",
      createdAt: serverTimestamp(),
    });

    claimed = { amount: Number(t.amount), asset: t.asset };
  });

  return claimed;
}

/**
 * Atomically cancels an unclaimed transfer and refunds the sender's TrenchTalk wallet.
 */
export async function cancelChatTransfer({ transferId, senderUid }) {
  if (!transferId || !senderUid) throw new Error("Missing transfer details.");
  await ensureWalletInitialized(senderUid);

  const transferRef = doc(db, "chatTransfers", transferId);
  const walletRef = doc(db, "users", senderUid, "wallet", "main");
  const txRef = doc(db, "users", senderUid, "walletTransactions", `refund_${transferId}`);

  let refunded = null;
  await runTransaction(db, async (tx) => {
    const [tSnap, wSnap] = await Promise.all([tx.get(transferRef), tx.get(walletRef)]);
    if (!tSnap.exists()) throw new Error("Transfer not found.");
    const t = tSnap.data();
    if (t.senderUid !== senderUid) throw new Error("Only the sender can cancel this transfer.");
    if (t.status !== "pending") throw new Error("This transfer has already been resolved.");

    const balances = { ...DEFAULT_BALANCES, ...(wSnap.exists() ? wSnap.data().balances : {}) };
    const current = Number(balances[t.asset] || 0);
    const nextBalances = { ...balances, [t.asset]: roundAsset(current + Number(t.amount), t.asset) };

    tx.update(transferRef, {
      status: "cancelled",
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    tx.set(
      walletRef,
      {
        balances: nextBalances,
        lastTransferId: transferId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(txRef, {
      type: "chat_refund",
      asset: t.asset,
      amount: Number(t.amount),
      note: t.note || "Cancelled chat transfer",
      transferId,
      conversationId: t.conversationId || "",
      counterpartyUid: t.recipientUid || "",
      counterpartyName: t.recipientName || "",
      createdAt: serverTimestamp(),
    });

    refunded = { amount: Number(t.amount), asset: t.asset };
  });

  return refunded;
}
