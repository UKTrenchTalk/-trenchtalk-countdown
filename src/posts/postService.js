// out20: the home feed backend. Everything lives in Firestore under the schema firestore.rules already had:
//   posts/{postId}                     { authorUid, authorName, authorUsername, authorAvatarUrl, text, media[], coinTags[], createdAt,
//                                        likeCount, replyCount, repostCount (counters move by exactly 1, checked by the rules) }
//   posts/{postId}/replies/{replyId}   { authorUid, text, createdAt }
//   users/{uid}/likedPosts/{postId}    your likes (owner-only)        -> likeCount
//   users/{uid}/reposts/{postId}       your reposts (public)          -> repostCount, profile Reposts tab
//   users/{uid}/bookmarks/{postId}     your saved posts (owner-only)
//   users/{uid}/notifications/{id}     post_like / post_reply for the post's author (+ /api/notify push)
import { collection, deleteDoc, doc, getDoc, increment, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase.js";
import { addRateStamp } from "../security/rateStamp.js";
import { pushFor } from "../notifications/notifyServer.js";

export const MAX_POST = 1000;
export const MAX_REPLY = 500;
export const MAX_MEDIA = 4;

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === "number" ? v : Date.now());
export const byNewest = (a, b) => ms(b.createdAt) - ms(a.createdAt);
const postRef = (id) => doc(db, "posts", id);

/** $TICKER cash tags in a post (max 5, upper-case, 2-10 chars). */
export function extractCashtags(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/(^|[^\w$])\$([A-Za-z][A-Za-z0-9]{1,9})\b/g)) {
    const t = m[2].toUpperCase();
    if (!out.includes(t)) out.push(t);
    if (out.length >= 5) break;
  }
  return out;
}

export const MAX_POST_PREMIUM = 2000; // TC-46
export async function createPost(user, profile, { text, media = [], premium = false, callData = null }) {
  const clean = String(text || "").trim().slice(0, premium ? MAX_POST_PREMIUM : MAX_POST);
  if (!clean) throw new Error("Write something first.");
  const batch = writeBatch(db);
  const ref = doc(collection(db, "posts"));
  const data = {
    authorUid: user.uid,
    authorName: String(profile?.displayName || user.displayName || profile?.username || "TrenchTalk member").slice(0, 60),
    authorUsername: String(profile?.username || "").slice(0, 20),
    authorAvatarUrl: String(profile?.avatarUrl || "").slice(0, 600),
    text: clean,
    media: media.filter(Boolean).slice(0, premium ? MAX_MEDIA : 2),
    coinTags: extractCashtags(clean),
    createdAt: serverTimestamp(),
  };
  // TC-47: Premium call stamp (entry price + market cap at publish). The rules make it immutable.
  if (premium && callData?.address) data.callData = { ...callData, calledAt: serverTimestamp() };
  batch.set(ref, data);
  addRateStamp(batch, db, user.uid, "post");
  await batch.commit();
  return ref.id;
}

export const deletePost = (id) => deleteDoc(postRef(id));

/* ---------- feeds ---------- */
export function watchLatest(cb, n = 40) {
  return onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(n)),
    (snap) => cb(rows(snap), null), (error) => cb([], error));
}
/** Posts by a set of people (Following). `in` takes 30 ids per query; no orderBy, so no composite index is needed. */
export function watchByAuthors(uids, cb, per = 40) {
  const list = [...new Set(uids)].filter(Boolean).slice(0, 150);
  if (!list.length) { cb([], null); return () => {}; }
  const chunks = []; for (let i = 0; i < list.length; i += 30) chunks.push(list.slice(i, i + 30));
  const parts = new Map();
  const emit = () => cb([...parts.values()].flat().sort(byNewest).slice(0, 80), null);
  const offs = chunks.map((chunk, i) => onSnapshot(query(collection(db, "posts"), where("authorUid", "in", chunk), limit(per)),
    (snap) => { parts.set(i, rows(snap)); emit(); }, (error) => cb([], error)));
  return () => offs.forEach((off) => off());
}
export function watchAuthor(uid, cb) { return watchByAuthors([uid], cb, 100); }
export function watchPost(id, cb) {
  return onSnapshot(postRef(id), (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null, null), (error) => cb(null, error));
}

/** A live Set of post ids from one of your own lists (likedPosts / reposts / bookmarks). */
export function watchMine(uid, list, cb) {
  if (!uid) { cb(new Set()); return () => {}; }
  return onSnapshot(query(collection(db, "users", uid, list), orderBy("createdAt", "desc"), limit(500)),
    (snap) => cb(new Set(snap.docs.map((d) => d.id)), rows(snap)), () => cb(new Set(), []));
}
export function watchFollowing(uid, cb) {
  if (!uid) { cb([]); return () => {}; }
  return onSnapshot(collection(db, "users", uid, "following"), (snap) => cb(snap.docs.map((d) => d.id)), () => cb([]));
}
/** Resolve a list of post ids (saved / reposts) to posts, newest saved first. Missing (deleted) posts are dropped. */
const cache = new Map();
export async function loadPosts(ids) {
  const out = await Promise.all(ids.slice(0, 60).map(async (id) => {
    try { const s = await getDoc(postRef(id)); const p = s.exists() ? { id, ...s.data() } : null; cache.set(id, p); return p; }
    catch { return cache.get(id) || null; }
  }));
  return out.filter(Boolean);
}
export function watchUserReposts(uid, cb) {
  if (!uid) { cb([]); return () => {}; }
  return onSnapshot(query(collection(db, "users", uid, "reposts"), orderBy("createdAt", "desc"), limit(60)),
    (snap) => cb(snap.docs.map((d) => d.id)), () => cb([]));
}

/* ---------- actions (counter + your marker doc in one batch, as the rules require) ---------- */
async function notifyAuthor(user, post, type, text = "", id = null) {
  if (!post?.authorUid || post.authorUid === user.uid) return;
  try {
    const ref = id ? doc(db, "users", post.authorUid, "notifications", id) : doc(collection(db, "users", post.authorUid, "notifications"));
    const batch = writeBatch(db);
    batch.set(ref, { type, fromUid: user.uid, postId: post.id, text: String(text || post.text || "").slice(0, 140), read: false, createdAt: serverTimestamp() });
    await batch.commit();
    pushFor("post", post.authorUid, { notificationId: ref.id });
  } catch (error) { /* an older like notification is still there, or the author blocked it */ void error; }
}

export async function toggleLike(user, post, liked) {
  const batch = writeBatch(db);
  const mine = doc(db, "users", user.uid, "likedPosts", post.id);
  if (liked) { batch.delete(mine); batch.update(postRef(post.id), { likeCount: increment(-1) }); }
  else { batch.set(mine, { postId: post.id, createdAt: serverTimestamp() }); batch.update(postRef(post.id), { likeCount: increment(1) }); }
  await batch.commit();
  if (!liked) notifyAuthor(user, post, "post_like", post.text, `like_${post.id}_${user.uid}`.slice(0, 120));
}

export async function toggleRepost(user, post, reposted) {
  const batch = writeBatch(db);
  const mine = doc(db, "users", user.uid, "reposts", post.id);
  if (reposted) { batch.delete(mine); batch.update(postRef(post.id), { repostCount: increment(-1) }); }
  else { batch.set(mine, { postId: post.id, createdAt: serverTimestamp() }); batch.update(postRef(post.id), { repostCount: increment(1) }); }
  await batch.commit();
}

export async function toggleBookmark(user, post, saved) {
  const ref = doc(db, "users", user.uid, "bookmarks", post.id);
  if (saved) return deleteDoc(ref);
  const batch = writeBatch(db);
  batch.set(ref, { postId: post.id, createdAt: serverTimestamp() });
  return batch.commit();
}

export function watchReplies(postId, cb) {
  return onSnapshot(query(collection(db, "posts", postId, "replies"), orderBy("createdAt", "asc"), limit(200)),
    (snap) => cb(rows(snap)), () => cb([]));
}
export async function addReply(user, post, text) {
  const clean = String(text || "").trim().slice(0, MAX_REPLY);
  if (!clean) return null;
  const batch = writeBatch(db);
  const ref = doc(collection(db, "posts", post.id, "replies"));
  batch.set(ref, { authorUid: user.uid, text: clean, createdAt: serverTimestamp() });
  batch.update(postRef(post.id), { replyCount: increment(1), lastReplyId: ref.id, lastReplyAt: serverTimestamp() });
  addRateStamp(batch, db, user.uid, "preply");
  await batch.commit();
  notifyAuthor(user, post, "post_reply", clean);
  return ref.id;
}
export async function deleteReply(postId, replyId) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "posts", postId, "replies", replyId));
  batch.update(postRef(postId), { replyCount: increment(-1), lastReplyId: replyId });
  await batch.commit();
}

/** out21: pin one of your own posts to the top of your profile ("" to unpin). */
export async function setProfilePin(uid, postId) {
  const pinnedPostId = /^[A-Za-z0-9]{0,40}$/.test(postId || "") ? (postId || "") : "";
  await updateDoc(doc(db, "users", uid), { pinnedPostId, updatedAt: serverTimestamp() });
  // Public copy is best effort (older accounts may not have one yet).
  try { await setDoc(doc(db, "publicProfiles", uid), { uid, pinnedPostId, updatedAt: serverTimestamp() }, { merge: true }); } catch { /* optional */ }
  return pinnedPostId;
}

/* ---------- TC-46: Premium post editing + view counts ---------- */
export async function editPost(post, text) {
  const clean = String(text || "").trim().slice(0, MAX_POST_PREMIUM);
  if (!clean) throw new Error("A post can't be empty.");
  await updateDoc(postRef(post.id), { text: clean, coinTags: extractCashtags(clean), edited: true, editedAt: serverTimestamp() });
}
// One view per post per device per day; your own posts don't count. The rules only allow +1 steps.
const VIEW_KEY = "tt-post-views-v1";
let viewed = null;
function viewedMap() {
  if (viewed) return viewed;
  try { viewed = JSON.parse(localStorage.getItem(VIEW_KEY) || "{}"); } catch { viewed = {}; }
  const today = new Date().toISOString().slice(0, 10);
  if (viewed.day !== today) viewed = { day: today, ids: {} };
  return viewed;
}
export function recordView(post, viewerUid) {
  if (!post?.id || !viewerUid || post.authorUid === viewerUid) return;
  const m = viewedMap();
  if (m.ids[post.id]) return;
  m.ids[post.id] = 1;
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(m)); } catch { /* private mode */ }
  updateDoc(postRef(post.id), { viewCount: increment(1) }).catch(() => { /* best effort */ });
}
