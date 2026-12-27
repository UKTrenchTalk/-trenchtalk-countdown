// TC-49: per-coin Global Chat + live viewer presence (Firestore).
//   coinChats/{coinKey}/messages/{id}  { uid, text<=500, sentiment?: bull|bear, replyTo?: {id,uid,name,text},  createdAt, name, username, avatarUrl }
//   coinChats/{coinKey}/viewers/{uid}  { at }  heartbeat every 30s; "watching" = seen in the last 90s.
import { collection, deleteDoc, doc, getCountFromServer, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, startAfter, Timestamp, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase.js";
import { checkWithYapMod } from "../yap/yapMod.js"; // TC-121
import { addRateStamp } from "../security/rateStamp.js";

export const CHAT_PAGE = 50;
export const CHAT_MAX = 500;
const HEARTBEAT_MS = 30_000;
const ACTIVE_MS = 90_000;

const messagesCol = (key) => collection(db, "coinChats", key, "messages");
const viewersCol = (key) => collection(db, "coinChats", key, "viewers");
const rowOf = (snap) => ({ id: snap.id, ...snap.data({ serverTimestamps: "estimate" }), pending: snap.metadata.hasPendingWrites });

/** Live newest-N messages (oldest first). cb(rows, oldestSnapshot, full) */
export function watchMessages(key, cb, onError) {
  if (!key) return () => {};
  return onSnapshot(query(messagesCol(key), orderBy("createdAt", "desc"), limit(CHAT_PAGE)), { includeMetadataChanges: true }, (snap) => {
    const docs = snap.docs;
    cb(docs.map(rowOf).reverse(), docs.at(-1) || null, docs.length >= CHAT_PAGE);
  }, (error) => onError?.(error));
}

/** Older page before `cursor` (a DocumentSnapshot). Resolves { rows (oldest first), cursor, more } */
export async function loadOlder(key, cursor) {
  if (!key || !cursor) return { rows: [], cursor: null, more: false };
  const snap = await getDocs(query(messagesCol(key), orderBy("createdAt", "desc"), startAfter(cursor), limit(30)));
  return { rows: snap.docs.map(rowOf).reverse(), cursor: snap.docs.at(-1) || cursor, more: snap.docs.length >= 30 };
}

export async function sendMessage(key, { uid, name, username, avatarUrl }, text, sentiment, replyTo) {
  const body = String(text || "").replace(/\s+$/g, "").replace(/^\s+/g, "").slice(0, CHAT_MAX);
  if (!key || !uid || !body) return;
  await checkWithYapMod({ text: body, uid, username, surface: "coin_chat" }); // TC-121
  const batch = writeBatch(db);
  const ref = doc(messagesCol(key));
  batch.set(ref, {
    uid,
    text: body,
    ...(sentiment === "bull" || sentiment === "bear" ? { sentiment } : {}),
    ...(replyTo?.id ? { replyTo: { id: String(replyTo.id).slice(0, 40), uid: String(replyTo.uid || "").slice(0, 128), name: String(replyTo.name || "").slice(0, 60), text: String(replyTo.text || "").slice(0, 140) } } : {}),
    createdAt: serverTimestamp(),
    name: String(name || "").slice(0, 60),
    username: String(username || "").slice(0, 32),
    avatarUrl: /^https:\/\/[^\s<>"]+$/.test(avatarUrl || "") && avatarUrl.length <= 600 ? avatarUrl : ""
  });
  addRateStamp(batch, db, uid, "coinchat");
  await batch.commit();
  return ref.id;
}

export const deleteMessage = (key, id) => deleteDoc(doc(messagesCol(key), id));

/** Heartbeat this viewer into coinChats/{key}/viewers while visible. Returns a cleanup fn. */
export function startPresence(key, uid) {
  if (!key || !uid) return () => {};
  const ref = doc(viewersCol(key), uid);
  const beat = () => { if (document.visibilityState !== "hidden") setDoc(ref, { at: serverTimestamp() }).catch(() => {}); };
  beat();
  const timer = setInterval(beat, HEARTBEAT_MS);
  const onVis = () => { if (document.visibilityState === "visible") beat(); };
  document.addEventListener("visibilitychange", onVis);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVis);
    deleteDoc(ref).catch(() => {});
  };
}

/** Number of viewers seen in the last 90s (aggregate count: one cheap read). */
export async function countViewers(key) {
  if (!key) return 0;
  const snap = await getCountFromServer(query(viewersCol(key), where("at", ">=", Timestamp.fromMillis(Date.now() - ACTIVE_MS))));
  return snap.data().count || 0;
}
