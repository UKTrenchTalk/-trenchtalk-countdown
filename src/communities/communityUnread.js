// TC-147: community pings (@you / @everyone) and unread markers for community rooms.
//
// Reads stay low: one listener on your "my communities" index, one on your private read state
// (users/{uid}/communityReads/{communityId}) and one "documentId in [...]" query per 30 joined
// communities for the community docs, which carry channelActivity.{room} (last message time) and
// everyonePings.{room} (latest @everyone). No listener per room or per message.
// Unread @you mentions come from the existing TC-54 mention feed (no extra listener).
import { useSyncExternalStore } from "react";
import {
  collection, doc, documentId, getDoc, limit, onSnapshot, query, serverTimestamp, setDoc, where, writeBatch
} from "firebase/firestore";
import { db } from "../firebase.js";
import { useUnreadMentions } from "../mentions/mentionService.js";

export const EVERYONE_RE = /(?:^|[\s(])@everyone\b/i;
export const hasEveryone = (text) => EVERYONE_RE.test(String(text || ""));
const ROOM_RE = /^[A-Za-z0-9-]{1,40}$/;
const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === "number" ? v : 0);

/* ---------------- sender side ---------------- */

/** Fields merged into the community update that createPost already makes (same write, no extra cost). */
export function activityPatch(channel) {
  return ROOM_RE.test(String(channel || "")) ? { [`channelActivity.${channel}`]: serverTimestamp() } : {};
}

/**
 * Record an @everyone for a room after the message was saved. Rules allow this only for members with
 * "Mention @everyone" and at most once per 10 minutes per community; returns false when refused.
 */
export async function sendEveryonePing(user, communityId, channel, messageId, text) {
  if (!ROOM_RE.test(String(channel || "")) || !messageId) return false;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "communities", communityId), {
      [`everyonePings.${channel}`]: { at: serverTimestamp(), messageId: String(messageId).slice(0, 64), by: user.uid, text: String(text || "").replace(/\s+/g, " ").trim().slice(0, 140) },
      everyonePingAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (error) {
    console.warn("@everyone ping not sent:", error?.code || error);
    return false;
  }
}

/* ---------------- live store ---------------- */
let state = { uid: "", ready: false, memberships: {}, communities: {}, reads: {} };
const subs = new Set();
let offs = [];
let communityOffs = [];
let communityKey = "";
const emit = () => subs.forEach((fn) => fn());
const set = (patch) => { state = { ...state, ...patch }; emit(); };

function watchCommunities(ids) {
  const key = ids.join(",");
  if (key === communityKey) return;
  communityKey = key;
  communityOffs.forEach((off) => off());
  communityOffs = [];
  const keep = new Set(ids);
  const next = {};
  Object.entries(state.communities).forEach(([id, c]) => { if (keep.has(id)) next[id] = c; });
  state = { ...state, communities: next };
  for (let i = 0; i < ids.length; i += 30) {
    const chunk = ids.slice(i, i + 30);
    communityOffs.push(onSnapshot(query(collection(db, "communities"), where(documentId(), "in", chunk)), (snap) => {
      const map = { ...state.communities };
      snap.docs.forEach((d) => { map[d.id] = { id: d.id, ...d.data() }; });
      set({ communities: map });
    }, () => {}));
  }
  emit();
}

const baselined = new Set();
async function ensureBaseline(uid, ids) {
  for (const id of ids) {
    const key = `${uid}/${id}`;
    if (baselined.has(key) || state.reads[id]) continue;
    baselined.add(key);
    try {
      const ref = doc(db, "users", uid, "communityReads", id);
      const snap = await getDoc(ref);
      // First time we see this community for you: start counting from now, so old history is never "unread".
      if (!snap.exists()) await setDoc(ref, { baselineAt: Date.now(), channels: {}, pings: {} });
    } catch { baselined.delete(key); }
  }
}

export function startCommunityUnread(uid) {
  offs.forEach((off) => off()); offs = [];
  communityOffs.forEach((off) => off()); communityOffs = []; communityKey = "";
  state = { uid: uid || "", ready: false, memberships: {}, communities: {}, reads: {} }; emit();
  if (!uid) return () => {};
  offs.push(onSnapshot(query(collection(db, "users", uid, "communityMemberships"), limit(60)), (snap) => {
    const memberships = {};
    snap.docs.forEach((d) => { memberships[d.id] = d.data() || {}; });
    set({ memberships });
    const ids = Object.keys(memberships).sort();
    watchCommunities(ids);
    ensureBaseline(uid, ids);
  }, () => {}));
  offs.push(onSnapshot(collection(db, "users", uid, "communityReads"), (snap) => {
    const reads = {};
    snap.docs.forEach((d) => { reads[d.id] = d.data() || {}; });
    set({ reads, ready: true });
  }, () => set({ ready: true })));
  return () => { offs.forEach((off) => off()); offs = []; communityOffs.forEach((off) => off()); communityOffs = []; communityKey = ""; };
}

const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const snapshot = () => state;
export function useCommunityUnreadState() { return useSyncExternalStore(subscribe, snapshot, snapshot); }

/* ---------------- derived markers ---------------- */
const localReads = new Map(); // optimistic "just opened" marks, key community/room/kind

/** Mark a room read (messages + pings) for the signed-in user. */
export async function markRoomRead(communityId, channel) {
  const { uid } = state;
  if (!uid || !communityId || !ROOM_RE.test(String(channel || ""))) return;
  const now = Date.now();
  localReads.set(`${communityId}/${channel}/c`, now);
  localReads.set(`${communityId}/${channel}/p`, now);
  emit();
  try {
    await setDoc(doc(db, "users", uid, "communityReads", communityId), { channels: { [channel]: now }, pings: { [channel]: now } }, { merge: true });
  } catch { /* offline: local mark still hides the dot */ }
}

/** When you last read a room's messages (ms). Used for the "New messages" divider. */
/** Resolves once your read state has loaded (or after a timeout), so the divider isn't computed too early. */
export function whenReadsReady(timeout = 4000) {
  if (state.ready || !state.uid) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => { unsub(); resolve(); }, timeout);
    const unsub = subscribe(() => { if (state.ready) { clearTimeout(t); unsub(); resolve(); } });
  });
}

export function lastReadAt(communityId, channel) {
  const r = state.reads[communityId];
  if (!r) return 0;
  return Math.max(Number(r.channels?.[channel]) || 0, Number(r.baselineAt) || 0);
}

export function computeMarkers(st, mentions) {
  const rooms = {};
  const communities = {};
  let anyUnread = false;
  let pings = 0;
  const mentionCount = new Map();
  (mentions || []).forEach((n) => {
    if (n.surface !== "community" || !n.communityId || !n.channelId) return;
    const k = `${n.communityId}/${n.channelId}`;
    mentionCount.set(k, (mentionCount.get(k) || 0) + 1);
  });
  Object.entries(st.memberships).forEach(([cid, prefs]) => {
    const c = st.communities[cid];
    const r = st.reads[cid];
    const out = { unread: false, pings: 0 };
    communities[cid] = out;
    if (!c || !r) return; // not loaded / not baselined yet: show nothing rather than false unreads
    const level = prefs?.notify || "all";
    const muted = Array.isArray(prefs?.muted) ? prefs.muted : [];
    const base = Number(r.baselineAt) || 0;
    const roomIds = new Set([...Object.keys(c.channels || {}), ...Object.keys(c.channelActivity || {}), ...Object.keys(c.everyonePings || {})]);
    if (!c.channels) { roomIds.add("general"); roomIds.add("announcements"); }
    const counted = new Set();
    roomIds.forEach((room) => {
      if (!ROOM_RE.test(room)) return;
      const k = `${cid}/${room}`;
      const silenced = level === "none" || muted.includes(room);
      const last = ms(c.channelActivity?.[room]);
      const readAt = Math.max(Number(r.channels?.[room]) || 0, localReads.get(`${k}/c`) || 0, base);
      const unread = !silenced && level !== "mentions" && last > readAt;
      const ep = c.everyonePings?.[room];
      const epAt = ms(ep?.at);
      const pingSeen = Math.max(Number(r.pings?.[room]) || 0, localReads.get(`${k}/p`) || 0, base);
      const everyone = !silenced && epAt > pingSeen && ep?.by !== st.uid ? 1 : 0;
      const mine = silenced ? 0 : (mentionCount.get(k) || 0);
      counted.add(k);
      const p = mine + everyone;
      rooms[k] = { unread, pings: p };
      if (unread) { out.unread = true; anyUnread = true; }
      out.pings += p;
    });
    mentionCount.forEach((n, k) => { if (k.startsWith(`${cid}/`) && !counted.has(k)) out.pings += n; });
    pings += out.pings;
  });
  return { rooms, communities, anyUnread, pings };
}

export function useCommunityMarkers() {
  const st = useCommunityUnreadState();
  const mentions = useUnreadMentions();
  return computeMarkers(st, mentions);
}

/** Unread @everyone entries for the Notifications page (synthesised from the broadcast records). */
export function useEveryoneNotifications() {
  const st = useCommunityUnreadState();
  const out = [];
  Object.entries(st.memberships).forEach(([cid, prefs]) => {
    const c = st.communities[cid];
    const r = st.reads[cid];
    if (!c || !r || prefs?.notify === "none") return;
    const muted = Array.isArray(prefs?.muted) ? prefs.muted : [];
    Object.entries(c.everyonePings || {}).forEach(([room, ep]) => {
      const at = ms(ep?.at);
      if (!at || muted.includes(room) || ep?.by === st.uid) return;
      const seen = Math.max(Number(r.pings?.[room]) || 0, localReads.get(`${cid}/${room}/p`) || 0, Number(r.baselineAt) || 0);
      out.push({ id: `everyone-${cid}-${room}-${at}`, type: "everyone", communityId: cid, communityName: c.name || cid, channelId: room,
        channelName: c.channels?.[room]?.name || room, messageId: ep?.messageId || "", fromUid: ep?.by || "", text: ep?.text || "",
        read: at <= seen, createdAt: ep.at, atMs: at });
    });
  });
  return out.sort((a, b) => b.atMs - a.atMs).slice(0, 20);
}
