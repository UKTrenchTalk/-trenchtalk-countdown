// Communities data layer (Firestore). Every count change is written in the same
// batch as the doc it counts, so the security rules can verify it (see README).
//
// communities/{slug}                         community settings + counters
// communities/{slug}/members/{uid}           role: owner | mod | member (+ holder flag)
// communities/{slug}/bans/{uid}              banned users (mods only)
// communities/{slug}/requests/{uid}          join requests for private communities
// communities/{slug}/posts/{postId}          channel: general | announcements
// communities/{slug}/posts/{postId}/likes/{uid}
// communities/{slug}/posts/{postId}/replies/{replyId}
// users/{uid}/communityMemberships/{slug}    "my communities" index (owner-written)
// users/{uid}/notifications/{id}             likes/replies in communities
import {
  collection, doc, getDoc, getDocs, increment, limit, onSnapshot, orderBy, query,
  serverTimestamp, startAfter, where, writeBatch, deleteDoc, updateDoc
} from "firebase/firestore";
import { db } from "../firebase.js";
import { sendPushNotification } from "../pushNotifications.js";

export const PAGE_SIZE = 15;
export const CHANNELS = [
  { id: "general", label: "general", description: "Chat, charts and calls" },
  { id: "announcements", label: "announcements", description: "Mods post updates here", modOnly: true }
];
export const MAX_TAGS = 5;
export const MAX_POST = 2000;
export const MAX_REPLY = 1000;
export const MAX_IMAGES = 4;

const POST_CLOUD = "uv53gojj";
const POST_PRESET = "trenchtalk_uploads";

export const isStaff = (role) => role === "owner" || role === "mod";
export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,30})[a-z0-9]$/;
export const RESERVED_SLUGS = new Set(["new", "create", "admin", "trenchtalk", "official", "support", "settings", "explore", "mod", "mods"]);

export function slugify(text) {
  return String(text || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "")
    .trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
}
export function cleanTags(input) {
  const list = Array.isArray(input) ? input : String(input || "").split(/[,\s#]+/);
  return [...new Set(list.map(tag => slugify(tag).slice(0, 20)).filter(tag => tag.length >= 2))].slice(0, MAX_TAGS);
}

const communityRef = (id) => doc(db, "communities", id);
const memberRef = (id, uid) => doc(db, "communities", id, "members", uid);
const indexRef = (uid, id) => doc(db, "users", uid, "communityMemberships", id);

export async function slugAvailable(slug) {
  if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) return false;
  try { return !(await getDoc(communityRef(slug))).exists(); }
  catch { return false; } // unreadable → treat as taken
}

/** Settings fields shared by create + edit (validated again by the rules). */
export function settingsPayload(form) {
  const mint = String(form.tokenMint || "").trim();
  return {
    name: String(form.name || "").trim().slice(0, 40),
    nameLower: String(form.name || "").trim().toLowerCase().slice(0, 40),
    description: String(form.description || "").trim().slice(0, 300),
    iconUrl: form.iconUrl || "",
    bannerUrl: form.bannerUrl || "",
    visibility: form.visibility === "private" ? "private" : "public",
    tokenMint: BASE58.test(mint) ? mint : "",
    tokenSymbol: BASE58.test(mint) ? String(form.tokenSymbol || "").slice(0, 16) : "",
    tokenName: BASE58.test(mint) ? String(form.tokenName || "").slice(0, 40) : "",
    holderMinAmount: BASE58.test(mint) ? Math.max(0, Number(form.holderMinAmount) || 0) : 0,
    tags: cleanTags(form.tags)
  };
}

export async function createCommunity(user, form) {
  const slug = form.slug;
  const batch = writeBatch(db);
  batch.set(communityRef(slug), {
    ...settingsPayload(form), slug, ownerUid: user.uid, memberCount: 1, postCount: 0,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastActivityAt: serverTimestamp()
  });
  batch.set(memberRef(slug, user.uid), { uid: user.uid, role: "owner", joinedAt: serverTimestamp(), holder: false });
  batch.set(indexRef(user.uid, slug), { communityId: slug, joinedAt: serverTimestamp() });
  await batch.commit();
  return slug;
}

export async function updateCommunitySettings(id, form) {
  await updateDoc(communityRef(id), { ...settingsPayload(form), updatedAt: serverTimestamp() });
}

export async function joinCommunity(user, id) {
  const batch = writeBatch(db);
  batch.set(memberRef(id, user.uid), { uid: user.uid, role: "member", joinedAt: serverTimestamp(), holder: false });
  batch.update(communityRef(id), { memberCount: increment(1), lastMemberUid: user.uid });
  batch.set(indexRef(user.uid, id), { communityId: id, joinedAt: serverTimestamp() });
  await batch.commit();
}

export async function leaveCommunity(user, id) {
  const batch = writeBatch(db);
  batch.delete(memberRef(id, user.uid));
  batch.update(communityRef(id), { memberCount: increment(-1), lastMemberUid: user.uid });
  batch.delete(indexRef(user.uid, id));
  await batch.commit();
}

export async function requestToJoin(user, id, note = "") {
  const batch = writeBatch(db);
  batch.set(doc(db, "communities", id, "requests", user.uid), { uid: user.uid, note: String(note).slice(0, 140), createdAt: serverTimestamp() });
  await batch.commit();
}
export const cancelRequest = (user, id) => deleteDoc(doc(db, "communities", id, "requests", user.uid));

export async function approveRequest(id, uid) {
  const batch = writeBatch(db);
  batch.set(memberRef(id, uid), { uid, role: "member", joinedAt: serverTimestamp(), holder: false });
  batch.update(communityRef(id), { memberCount: increment(1), lastMemberUid: uid });
  batch.delete(doc(db, "communities", id, "requests", uid));
  await batch.commit();
}
export const declineRequest = (id, uid) => deleteDoc(doc(db, "communities", id, "requests", uid));

/** Kick (and optionally ban). Mods can remove members; the owner can remove mods. */
export async function removeMember(actor, id, uid, { ban = false, reason = "" } = {}) {
  const batch = writeBatch(db);
  const existing = await getDoc(memberRef(id, uid));
  if (existing.exists()) {
    batch.delete(memberRef(id, uid));
    batch.update(communityRef(id), { memberCount: increment(-1), lastMemberUid: uid });
  }
  if (ban) batch.set(doc(db, "communities", id, "bans", uid), { uid, bannedBy: actor.uid, reason: String(reason).slice(0, 200), createdAt: serverTimestamp() });
  await batch.commit();
}
export const unban = (id, uid) => deleteDoc(doc(db, "communities", id, "bans", uid));
export const setRole = (id, uid, role) => updateDoc(memberRef(id, uid), { role });

// Only a yes/no flag is stored: the wallet address and amount stay on the
// device so member lists never leak anyone's holdings.
export async function setHolder(user, id, { holder }) {
  await updateDoc(memberRef(id, user.uid), { holder: Boolean(holder), holderCheckedAt: serverTimestamp() });
}

export async function deleteCommunity(id) {
  // Owner only. Subcollections are left for a scheduled cleanup (see README).
  await deleteDoc(communityRef(id));
}

/* ---------- reads ---------- */
export function watchCommunity(id, cb, onError) {
  return onSnapshot(communityRef(id), snap => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null), onError);
}
export function watchMembership(id, uid, cb) {
  return onSnapshot(memberRef(id, uid), snap => cb(snap.exists() ? snap.data() : null), () => cb(null));
}
export function watchBan(id, uid, cb) {
  return onSnapshot(doc(db, "communities", id, "bans", uid), snap => cb(snap.exists()), () => cb(false));
}
export function watchRequest(id, uid, cb) {
  return onSnapshot(doc(db, "communities", id, "requests", uid), snap => cb(snap.exists()), () => cb(false));
}

const rows = (snap) => snap.docs.map(item => ({ id: item.id, ...item.data() }));

/** Browse: sort = "trending" (recent activity) | "members". Cursor-paginated. */
export async function listCommunities({ sort = "trending", tag = "", cursor = null } = {}) {
  const parts = [collection(db, "communities")];
  if (tag) parts.push(where("tags", "array-contains", tag));
  parts.push(orderBy(sort === "members" || tag ? "memberCount" : "lastActivityAt", "desc"));
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(PAGE_SIZE));
  const snap = await getDocs(query(...parts));
  return { items: rows(snap), cursor: snap.docs[snap.docs.length - 1] || null, done: snap.docs.length < PAGE_SIZE };
}

/** Prefix search on the lower-cased name (single-field index, no composite). */
export async function searchCommunities(text) {
  const q = String(text || "").trim().toLowerCase();
  if (!q) return [];
  const [byName, bySlug] = await Promise.all([
    getDocs(query(collection(db, "communities"), where("nameLower", ">=", q), where("nameLower", "<=", `${q}\uf8ff`), orderBy("nameLower"), limit(20))),
    getDoc(communityRef(slugify(q))).catch(() => null)
  ]);
  const list = rows(byName);
  if (bySlug?.exists?.() && !list.some(item => item.id === bySlug.id)) list.unshift({ id: bySlug.id, ...bySlug.data() });
  return list;
}

export async function listMyCommunities(uid) {
  const snap = await getDocs(query(collection(db, "users", uid, "communityMemberships"), orderBy("joinedAt", "desc"), limit(50)));
  const ids = snap.docs.map(item => item.id);
  const docs = await Promise.all(ids.map(id => getDoc(communityRef(id)).catch(() => null)));
  return docs.filter(item => item?.exists()).map(item => ({ id: item.id, ...item.data() }));
}

/** Removes "my communities" entries for communities you were removed from. */
export async function pruneMyCommunities(uid, list) {
  const stale = [];
  await Promise.all(list.map(async community => {
    try { if (!(await getDoc(memberRef(community.id, uid))).exists()) stale.push(community.id); } catch { /* private + kicked */ stale.push(community.id); }
  }));
  await Promise.all(stale.map(id => deleteDoc(indexRef(uid, id)).catch(() => {})));
  return list.filter(item => !stale.includes(item.id));
}

export async function listPosts(id, channel, cursor = null) {
  const parts = [collection(db, "communities", id, "posts"), where("channel", "==", channel), orderBy("createdAt", "desc")];
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(PAGE_SIZE));
  const snap = await getDocs(query(...parts));
  return { items: rows(snap), cursor: snap.docs[snap.docs.length - 1] || null, done: snap.docs.length < PAGE_SIZE };
}
export function watchNewestPosts(id, channel, cb) {
  return onSnapshot(query(collection(db, "communities", id, "posts"), where("channel", "==", channel), orderBy("createdAt", "desc"), limit(PAGE_SIZE)), snap => cb(rows(snap), snap.docs[snap.docs.length - 1] || null), () => {});
}
export function watchPinned(id, cb) {
  return onSnapshot(query(collection(db, "communities", id, "posts"), where("pinned", "==", true), orderBy("pinnedAt", "desc"), limit(5)), snap => cb(rows(snap)), () => cb([]));
}
export async function listMembers(id, cursor = null) {
  const parts = [collection(db, "communities", id, "members"), orderBy("joinedAt", "desc")];
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(30));
  const snap = await getDocs(query(...parts));
  return { items: rows(snap), cursor: snap.docs[snap.docs.length - 1] || null, done: snap.docs.length < 30 };
}
export async function listStaff(id) {
  return rows(await getDocs(query(collection(db, "communities", id, "members"), where("role", "in", ["owner", "mod"]), limit(30))));
}
export async function listRequests(id) {
  return rows(await getDocs(query(collection(db, "communities", id, "requests"), orderBy("createdAt", "desc"), limit(50))));
}
export async function listBans(id) {
  return rows(await getDocs(query(collection(db, "communities", id, "bans"), orderBy("createdAt", "desc"), limit(50))));
}

/* ---------- posts ---------- */
export async function uploadPostImage(file) {
  if (!file?.type?.startsWith("image/")) throw new Error("Images only (JPG, PNG, WEBP or GIF).");
  if (file.size > 8 * 1024 * 1024) throw new Error("Images must be smaller than 8 MB.");
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", POST_PRESET);
  form.append("folder", "trenchtalk/communities");
  const response = await fetch(`https://api.cloudinary.com/v1_1/${POST_CLOUD}/image/upload`, { method: "POST", body: form });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || "Image upload failed.");
  return result.secure_url;
}

export function extractMint(text) {
  const match = String(text || "").match(/(?:^|[\s(])([1-9A-HJ-NP-Za-km-z]{32,44})(?=$|[\s).,!?])/);
  return match ? match[1] : "";
}

export async function createPost(user, id, { channel, text, imageUrls = [], coinMint = "" }) {
  const batch = writeBatch(db);
  const ref = doc(collection(db, "communities", id, "posts"));
  batch.set(ref, {
    authorUid: user.uid, channel, text: String(text || "").slice(0, MAX_POST), imageUrls: imageUrls.slice(0, MAX_IMAGES),
    coinMint: BASE58.test(coinMint) ? coinMint : "", likeCount: 0, replyCount: 0, pinned: false, createdAt: serverTimestamp()
  });
  batch.update(communityRef(id), { lastActivityAt: serverTimestamp() });
  await batch.commit();
  return ref.id;
}
export const deletePost = (id, postId) => deleteDoc(doc(db, "communities", id, "posts", postId));
export function setPinned(actor, id, postId, pinned) {
  return updateDoc(doc(db, "communities", id, "posts", postId), pinned
    ? { pinned: true, pinnedAt: serverTimestamp(), pinnedBy: actor.uid }
    : { pinned: false, pinnedAt: null, pinnedBy: "" });
}

export function watchLiked(id, postId, uid, cb) {
  return onSnapshot(doc(db, "communities", id, "posts", postId, "likes", uid), snap => cb(snap.exists()), () => cb(false));
}
export async function toggleLike(user, id, post, liked) {
  const batch = writeBatch(db);
  const likeRef = doc(db, "communities", id, "posts", post.id, "likes", user.uid);
  const postRef = doc(db, "communities", id, "posts", post.id);
  if (liked) { batch.delete(likeRef); batch.update(postRef, { likeCount: increment(-1) }); }
  else { batch.set(likeRef, { uid: user.uid, createdAt: serverTimestamp() }); batch.update(postRef, { likeCount: increment(1) }); }
  await batch.commit();
}

export function watchReplies(id, postId, cb) {
  return onSnapshot(query(collection(db, "communities", id, "posts", postId, "replies"), orderBy("createdAt", "asc"), limit(100)), snap => cb(rows(snap)), () => cb([]));
}
export async function addReply(user, id, post, text) {
  const batch = writeBatch(db);
  const ref = doc(collection(db, "communities", id, "posts", post.id, "replies"));
  batch.set(ref, { authorUid: user.uid, text: String(text).slice(0, MAX_REPLY), createdAt: serverTimestamp() });
  batch.update(doc(db, "communities", id, "posts", post.id), { replyCount: increment(1), lastReplyId: ref.id, lastReplyAt: serverTimestamp() });
  await batch.commit();
  return ref.id;
}
export async function deleteReply(id, postId, replyId) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "communities", id, "posts", postId, "replies", replyId));
  batch.update(doc(db, "communities", id, "posts", postId), { replyCount: increment(-1), lastReplyId: replyId });
  await batch.commit();
}

/* ---------- notifications ---------- */
export async function notify(fromUser, toUid, { type, communityId, communityName = "", postId, text = "", fromName = "" }) {
  if (!toUid || toUid === fromUser.uid) return;
  try {
    const batch = writeBatch(db);
    batch.set(doc(collection(db, "users", toUid, "notifications")), {
      type, fromUid: fromUser.uid, communityId, postId, text: String(text).slice(0, 140), read: false, createdAt: serverTimestamp()
    });
    await batch.commit();
  } catch (error) { console.warn("Notification write failed:", error?.code || error); }
  const verb = type === "community_reply" ? "replied to your post" : "liked your post";
  sendPushNotification(toUid, communityName ? `c/${communityId}` : "TrenchTalk", `${fromName || "Someone"} ${verb}${text ? `: ${text.slice(0, 80)}` : ""}`, `/?page=communities&c=${encodeURIComponent(communityId)}`, "community")
    .catch(() => {});
}

export function watchNotifications(uid, cb) {
  return onSnapshot(query(collection(db, "users", uid, "notifications"), orderBy("createdAt", "desc"), limit(30)), snap => cb(rows(snap)), () => cb([]));
}
export async function markNotificationsRead(uid, list) {
  const unread = list.filter(item => !item.read).slice(0, 400);
  if (!unread.length) return;
  const batch = writeBatch(db);
  unread.forEach(item => batch.update(doc(db, "users", uid, "notifications", item.id), { read: true }));
  await batch.commit().catch(() => {});
}
export const deleteNotification = (uid, nid) => deleteDoc(doc(db, "users", uid, "notifications", nid));
