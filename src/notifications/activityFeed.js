// out16: live "something happened" events for the signed-in user, straight from Firestore.
// Drives in-app toasts everywhere and native Windows toasts (the Windows app has no FCM).
// Only changes after the listener starts are reported, never the backlog.
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "../firebase.js";
import { mentionTitle, mentionWhere } from "../mentions/mentionService.js"; // TC-54

const names = new Map();
async function nameOf(uid, fallback) {
  if (fallback) return fallback;
  if (!uid) return "Someone";
  if (names.has(uid)) return names.get(uid);
  let n = "Someone";
  try { const s = await getDoc(doc(db, "publicProfiles", uid)); n = s.data()?.displayName || s.data()?.username || n; } catch { /* ignore */ }
  names.set(uid, n);
  return n;
}
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export function watchActivity(uid, emit) {
  if (!uid) return () => {};
  const offs = [];
  const watch = (q, handle) => {
    let first = true;
    offs.push(onSnapshot(q, (snap) => {
      if (first) { first = false; return; }
      if (snap.metadata?.hasPendingWrites) return;      // our own write
      (snap.docChanges?.() || []).forEach((ch) => { try { handle(ch); } catch { /* ignore */ } });
    }, () => {}));
  };
  const u = (...p) => collection(db, "users", uid, ...p);

  watch(query(u("notifications"), orderBy("createdAt", "desc"), limit(20)), async (ch) => {
    if (ch.type !== "added") return;
    const n = ch.doc.data();
    if (n.type === "mention") { // TC-54: "{user} mentioned you" -> tap jumps straight to the chat
      emit({ id: `m-${ch.doc.id}`, type: "mention", title: mentionTitle(n), body: `${mentionWhere(n)}${n.text ? `: “${clip(n.text, 90)}”` : ""}`, url: `/?page=mention&id=${encodeURIComponent(ch.doc.id)}`, fromUid: n.fromUid });
      return;
    }
    const who = await nameOf(n.fromUid);
    const verb = n.type === "community_reply" || n.type === "post_reply" ? (n.type === "post_reply" && n.replyToId ? "replied to your comment" : "replied to your post") : n.type === "community_mention" ? "mentioned you" : "liked your post";
    const isPost = n.type === "post_like" || n.type === "post_reply"; // out20: home feed posts
    emit({ id: `c-${ch.doc.id}`, type: n.type, title: isPost ? "TrenchTalk" : `c/${n.communityId}`, body: `${who} ${verb}${n.text ? `: ${clip(n.text, 90)}` : ""}`,
      url: isPost ? `/?page=post&id=${encodeURIComponent(n.postId || "")}` : `/?page=communities&c=${encodeURIComponent(n.communityId || "")}${n.postId ? `&p=${encodeURIComponent(n.postId)}` : ""}`, fromUid: n.fromUid });
  });
  watch(u("friendRequestsReceived"), (ch) => {
    if (ch.type !== "added") return;
    const r = ch.doc.data();
    emit({ id: `fr-${ch.doc.id}`, type: "friend_request", title: "Friend request", body: `${clip(r.fromName || "Someone", 50)} sent you a friend request.`, url: "/?page=notifications", fromUid: r.fromUid });
  });
  watch(query(u("followers"), orderBy("createdAt", "desc"), limit(10)), (ch) => {
    if (ch.type !== "added") return;
    const f = ch.doc.data();
    emit({ id: `f-${ch.doc.id}`, type: "follow", title: "New follower", body: `${clip(f.displayName || "Someone", 50)} started following you.`, url: "/?page=notifications", fromUid: ch.doc.id });
  });
  watch(query(u("friends"), orderBy("createdAt", "desc"), limit(10)), (ch) => {
    if (ch.type !== "added") return;
    const f = ch.doc.data();
    emit({ id: `fa-${ch.doc.id}`, type: "friend_accept", title: "Friend request accepted", body: `${clip(f.displayName || "Someone", 50)} is now your friend.`, url: "/?page=messages", fromUid: ch.doc.id });
  });
  const unread = new Map();
  let primed = false;
  offs.push(onSnapshot(u("conversations"), (snap) => {
    (snap.docChanges?.() || []).forEach(async (ch) => {
      const c = ch.doc.data(); const before = unread.get(ch.doc.id) || 0; const now = Number(c.unreadCount) || 0;
      unread.set(ch.doc.id, now);
      if (!primed || snap.metadata?.hasPendingWrites || ch.type === "removed" || now <= before) return;
      const who = await nameOf(c.uid, c.displayName);
      emit({ id: `m-${ch.doc.id}-${now}`, type: "message", title: clip(who, 50), body: clip(c.lastMessage || "Sent you a message", 140), url: "/?page=messages", fromUid: c.uid });
    });
    primed = true;
  }, () => {}));
  return () => offs.forEach((off) => off());
}
