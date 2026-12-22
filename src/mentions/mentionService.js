// TC-54: @mentions everywhere you can chat (coin Global Chat, community rooms, DMs).
//   users/{uid}/notifications/{id}  { type: "mention", fromUid, fromName, fromUsername, fromAvatar, surface: coin|community|dm,
//     text, coinKey, coinSymbol, coinAddress, coinChain | communityId, communityName, channelId, channelName | chatId, messageId, read, createdAt }
// One live listener (unread mentions only) feeds every red dot through a tiny external store.
import { useSyncExternalStore } from "react";
import { collection, doc, endAt, getDoc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, startAt, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase.js";
import { pushFor } from "../notifications/notifyServer.js"; // TC-103: push for @mentions

export const MENTION_RE = /(?:^|[\s(])@([a-z0-9_]{2,24})/gi;
const MAX_TARGETS = 8;
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const str = (v, n) => String(v || "").slice(0, n);

/** Unique lower-case handles mentioned in a message. */
export function parseMentions(text) {
  const out = new Set();
  for (const m of String(text || "").matchAll(MENTION_RE)) out.add(m[1].toLowerCase());
  return [...out].slice(0, MAX_TARGETS);
}

const handleCache = new Map();
export async function resolveHandle(handle, known) {
  const h = String(handle || "").toLowerCase();
  if (known?.get?.(h)) return known.get(h);
  if (handleCache.has(h)) return handleCache.get(h);
  let uid = "";
  try { const s = await getDoc(doc(db, "usernames", h)); uid = s.exists() ? s.data()?.uid || "" : ""; } catch { /* ignore */ }
  handleCache.set(h, uid);
  return uid;
}

/**
 * After a message is saved, notify everyone it @mentions (never yourself).
 * from: { uid, name, username, avatarUrl }; ctx: { surface, messageId, ...target coordinates }
 */
export async function dispatchMentions(text, from, ctx, { known, only } = {}) {
  const handles = parseMentions(text);
  if (!handles.length || !from?.uid || !ctx?.messageId) return 0;
  const uids = [...new Set((await Promise.all(handles.map((h) => resolveHandle(h, known))).catch(() => [])).filter((u) => u && u !== from.uid))];
  const targets = only ? uids.filter((u) => only.includes(u)) : uids;
  if (!targets.length) return 0;
  const base = {
    type: "mention", fromUid: from.uid, fromName: str(from.name, 60), fromUsername: str(from.username, 32),
    fromAvatar: /^https:\/\/[^\s<>"]+$/.test(from.avatarUrl || "") && from.avatarUrl.length <= 600 ? from.avatarUrl : "",
    surface: ctx.surface, text: clip(text, 140), messageId: str(ctx.messageId, 64), read: false, createdAt: serverTimestamp()
  };
  if (ctx.surface === "coin") Object.assign(base, { coinKey: str(ctx.coinKey, 120), coinSymbol: str(ctx.coinSymbol, 24), coinAddress: str(ctx.coinAddress, 120), coinChain: str(ctx.coinChain, 40) });
  if (ctx.surface === "community") Object.assign(base, { communityId: str(ctx.communityId, 32), communityName: str(ctx.communityName, 60), channelId: str(ctx.channelId, 64), channelName: str(ctx.channelName, 60) });
  if (ctx.surface === "dm") Object.assign(base, { chatId: str(ctx.chatId, 140) });
  if (ctx.surface === "post") Object.assign(base, { postId: str(ctx.postId, 64) }); // TC-104: comments on home-feed posts
  // One write per person so one blocked recipient can't sink the rest.
  const results = await Promise.allSettled(targets.map(async (uid) => {
    const batch = writeBatch(db);
    const ref = doc(collection(db, "users", uid, "notifications"));
    batch.set(ref, base);
    await batch.commit();
    pushFor("mention", uid, { notificationId: ref.id }); // TC-103: @mentions now send a push too
  }));
  results.forEach((r) => { if (r.status === "rejected") console.warn("Mention notify failed:", r.reason?.code || r.reason); });
  return results.filter((r) => r.status === "fulfilled").length;
}

/** Display copy for a mention notification. */
export function mentionTitle(n) { return `${n.fromName || (n.fromUsername ? `@${n.fromUsername}` : "Someone")} mentioned you`; }
export function mentionWhere(n) {
  if (n.surface === "coin") return `in $${n.coinSymbol || "coin"} chat`;
  if (n.surface === "post") return "in a comment"; // TC-104
  if (n.surface === "community") return `in c/${n.communityId}${n.channelName ? ` · #${n.channelName}` : ""}`;
  return "in your DMs";
}

/* ---------- live unread store ---------- */
let state = { uid: "", items: [] };
const subs = new Set();
let off = null;
const emit = () => subs.forEach((fn) => fn());
export function startMentionFeed(uid) {
  if (state.uid === uid && off) return () => {};
  off?.(); off = null;
  state = { uid: uid || "", items: [] }; emit();
  if (!uid) return () => {};
  off = onSnapshot(query(collection(db, "users", uid, "notifications"), where("type", "==", "mention"), where("read", "==", false), limit(100)),
    (snap) => { state = { uid, items: snap.docs.map((d) => ({ id: d.id, ...d.data() })) }; emit(); },
    () => { state = { uid, items: [] }; emit(); });
  return () => { off?.(); off = null; state = { uid: "", items: [] }; emit(); };
}
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const snapshot = () => state;
/** All unread mentions for the signed-in user (live). */
export function useUnreadMentions() { return useSyncExternalStore(subscribe, snapshot, snapshot).items; }
export const getUnreadMentions = () => state.items;

/** Mark matching unread mentions read (e.g. when that chat is opened). */
export async function markMentionsRead(match) {
  const { uid, items } = state;
  const list = items.filter(match);
  if (!uid || !list.length) return;
  // Optimistic: drop the dots right away.
  const ids = new Set(list.map((n) => n.id));
  state = { uid, items: items.filter((n) => !ids.has(n.id)) }; emit();
  const batch = writeBatch(db);
  list.slice(0, 400).forEach((n) => batch.update(doc(db, "users", uid, "notifications", n.id), { read: true }));
  await batch.commit().catch(() => {});
}
export const markMentionRead = (uid, id) => {
  if (!uid || !id) return Promise.resolve();
  const batch = writeBatch(db);
  batch.update(doc(db, "users", uid, "notifications", id), { read: true });
  state = { ...state, items: state.items.filter((n) => n.id !== id) }; emit();
  return batch.commit().catch(() => {});
};

/** Live-ish member search for the @ picker: prefix match on publicProfiles.username. */
const searchCache = new Map();
export async function searchMembers(prefix) {
  const q = String(prefix || "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (searchCache.has(q)) return searchCache.get(q);
  let rows = [];
  try {
    const snap = await getDocs((q ? query(collection(db, "publicProfiles"), orderBy("username"), startAt(q), endAt(`${q}\uf8ff`), limit(8)) : query(collection(db, "publicProfiles"), orderBy("username"), limit(8))));
    // TC-102: hide incognito accounts from the @ picker.
    rows = snap.docs.filter((d) => d.data()?.incognitoMode !== true).map((d) => ({ uid: d.id, username: d.data()?.username || "", displayName: d.data()?.displayName || "", avatarUrl: d.data()?.avatarUrl || "" })).filter((r) => r.username);
  } catch { /* ignore */ }
  searchCache.set(q, rows);
  return rows;
}

/** Ask App to open a mention's chat (used by toasts and notification cards). */
export function requestOpenMention(n) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("tt:open-mention", { detail: n }));
}
