// Communities data layer (Firestore). Every count change is written in the same
// batch as the doc it counts, so the security rules can verify it (see README).
//
// communities/{slug}                         community settings + counters
// communities/{slug}                         + out12 structure: roles, permRoles, everyone, categories, channels
// communities/{slug}/members/{uid}           roles [ids] (+ legacy role owner|mod|member), nick, timeoutUntil, holder
// communities/{slug}/bans/{uid}              banned users (Ban Members)
// communities/{slug}/requests/{uid}          join requests for private communities
// communities/{slug}/slow/{channel_uid}      slowmode clock (server-checked)
// communities/{slug}/audit/{id}              audit log
// communities/{slug}/posts/{postId}          channel: channel id (general, announcements, …)
// communities/{slug}/posts/{postId}/likes/{uid}
// communities/{slug}/posts/{postId}/replies/{replyId}
// users/{uid}/communityMemberships/{slug}    "my communities" index (owner-written)
// users/{uid}/notifications/{id}             likes/replies in communities
import {
  collection, doc, getDoc, getDocs, increment, limit, onSnapshot, orderBy, query,
  serverTimestamp, setDoc, startAfter, Timestamp, where, writeBatch, deleteDoc, updateDoc
} from "firebase/firestore";
import { db } from "../firebase.js";
import { checkWithYapMod } from "../yap/yapMod.js"; // TC-121
import { pushFor } from "../notifications/notifyServer.js"; // out16
import { activityPatch } from "./communityUnread.js"; // TC-147
import { DEFAULT_CATEGORIES, DEFAULT_CHANNELS, DEFAULT_EVERYONE, DEFAULT_PERM_ROLES, DEFAULT_ROLES } from "./permissions.js";

export const PAGE_SIZE = 15;
export const MAX_TAGS = 5;
export const MAX_POST = 2000;
export const MAX_REPLY = 1000;
export const MAX_IMAGES = 4;

const POST_CLOUD = "uv53gojj";
const POST_PRESET = "trenchtalk_uploads";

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
    tags: cleanTags(form.tags),
    ...(form.accessMode !== undefined ? { accessMode: ["public", "application", "paywall"].includes(form.accessMode) ? form.accessMode : "public" } : {}),
    ...(form.applicationQuestions !== undefined ? { applicationQuestions: (Array.isArray(form.applicationQuestions) ? form.applicationQuestions : []).map(q => String(q || "").trim().slice(0, 160)).filter(Boolean).slice(0, 3) } : {}),
    ...(form.paywall !== undefined ? { paywall: form.paywall || null } : {}),
    ...(form.bots !== undefined ? { bots: form.bots || {} } : {}),
    ...(form.rulesText !== undefined ? { rulesText: String(form.rulesText || "").trim().slice(0, 2000) } : {})
  };
}

export async function createCommunity(user, form) {
  const slug = form.slug;
  const batch = writeBatch(db);
  batch.set(communityRef(slug), {
    ...settingsPayload(form), slug, ownerUid: user.uid, memberCount: 1, postCount: 0,
    roles: DEFAULT_ROLES, permRoles: DEFAULT_PERM_ROLES, everyone: DEFAULT_EVERYONE, categories: DEFAULT_CATEGORIES, channels: DEFAULT_CHANNELS,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastActivityAt: serverTimestamp()
  });
  batch.set(memberRef(slug, user.uid), { uid: user.uid, role: "owner", joinedAt: serverTimestamp(), holder: false });
  batch.set(indexRef(user.uid, slug), { communityId: slug, joinedAt: serverTimestamp() });
  await batch.commit();
  return slug;
}

export async function updateCommunitySettings(actor, id, form) {
  const batch = writeBatch(db);
  batch.update(communityRef(id), { ...settingsPayload(form), updatedAt: serverTimestamp() });
  audit(batch, actor, id, "community_update", "community", id, "Profile settings");
  await batch.commit();
}

/* ---------- out12: structure (channels, categories, roles, permissions) ---------- */
const STRUCTURE_KEYS = ["channels", "categories", "roles", "permRoles", "everyone"];
/** Audit entry written in the same batch as the change (best effort: never blocks the change). */
function audit(batch, actor, id, action, targetType, targetId, detail = "") {
  if (!actor?.uid || !actor.canAudit) return;
  batch.set(doc(collection(db, "communities", id, "audit")), {
    actorUid: actor.uid, action: String(action).slice(0, 40), targetType: String(targetType).slice(0, 20),
    targetId: String(targetId || "").slice(0, 128), detail: String(detail || "").slice(0, 300), createdAt: serverTimestamp()
  });
}
/** patch: any of channels / categories / roles / permRoles / everyone (whole maps). */
export async function updateStructure(actor, id, patch, log = null) {
  const data = { updatedAt: serverTimestamp() };
  for (const key of STRUCTURE_KEYS) if (patch[key] !== undefined) data[key] = patch[key];
  const batch = writeBatch(db);
  batch.update(communityRef(id), data);
  if (log) audit(batch, actor, id, log.action, log.targetType, log.targetId, log.detail);
  await batch.commit();
}
/** Add or remove ONE role (the rules allow one change per write). Converts old "mod" members. */
export async function setMemberRole(actor, id, member, roleId, on) {
  const current = [...(member.roles || [])];
  if (member.role === "mod" && !current.includes("mod")) current.push("mod");
  const next = on ? [...new Set([...current, roleId])] : current.filter(item => item !== roleId);
  const data = { roles: next };
  if (member.role === "mod") data.role = "member";
  const batch = writeBatch(db);
  batch.update(memberRef(id, member.uid), data);
  audit(batch, actor, id, on ? "role_add" : "role_remove", "member", member.uid, roleId);
  await batch.commit();
  return { ...member, ...data };
}
export async function setNickname(actor, id, uid, nick) {
  const batch = writeBatch(db);
  batch.update(memberRef(id, uid), { nick: String(nick || "").trim().slice(0, 32) });
  if (uid !== actor.uid) audit(batch, actor, id, "nick_change", "member", uid, nick || "(cleared)");
  await batch.commit();
}
export async function setTimeoutFor(actor, id, uid, seconds) {
  const batch = writeBatch(db);
  batch.update(memberRef(id, uid), { timeoutUntil: seconds ? Timestamp.fromMillis(Date.now() + seconds * 1000) : null, timeoutBy: actor.uid });
  audit(batch, actor, id, seconds ? "member_timeout" : "timeout_clear", "member", uid, seconds ? `${Math.round(seconds / 60)} min` : "");
  await batch.commit();
}
export async function listRoleMembers(id, roleId) {
  const lists = await Promise.all([
    getDocs(query(collection(db, "communities", id, "members"), where("roles", "array-contains", roleId), limit(100))),
    roleId === "mod" ? getDocs(query(collection(db, "communities", id, "members"), where("role", "==", "mod"), limit(100))) : null
  ]);
  const seen = new Map();
  lists.filter(Boolean).forEach(snap => rows(snap).forEach(row => seen.set(row.id, row)));
  return [...seen.values()];
}
export async function listAudit(id) {
  return rows(await getDocs(query(collection(db, "communities", id, "audit"), orderBy("createdAt", "desc"), limit(60))));
}
export async function getMember(id, uid) {
  const snap = await getDoc(memberRef(id, uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/* Live member docs for authors (role colour, nickname) — one listener per member, shared. */
const memberCache = new Map();
export function subscribeMember(id, uid, cb) {
  const key = `${id}/${uid}`;
  let entry = memberCache.get(key);
  if (!entry) {
    entry = { value: undefined, subs: new Set(), timer: null, unsub: null };
    entry.unsub = onSnapshot(memberRef(id, uid), snap => { entry.value = snap.exists() ? snap.data() : null; entry.subs.forEach(fn => fn(entry.value)); }, () => { entry.value = null; entry.subs.forEach(fn => fn(null)); });
    memberCache.set(key, entry);
  }
  clearTimeout(entry.timer);
  entry.subs.add(cb);
  if (entry.value !== undefined) cb(entry.value);
  return () => {
    entry.subs.delete(cb);
    if (!entry.subs.size) entry.timer = setTimeout(() => { entry.unsub?.(); memberCache.delete(key); }, 60_000);
  };
}

/* Your settings for a community, stored on your "my communities" entry. */
export function watchMembershipPrefs(uid, id, cb) {
  return onSnapshot(indexRef(uid, id), snap => cb(snap.exists() ? snap.data() : null), () => cb(null));
}
export const setMembershipPrefs = (uid, id, prefs) => updateDoc(indexRef(uid, id), prefs);

/* 18+ channels: one-time self-confirmation (no ID checks). */
const ageRef = (uid) => doc(db, "users", uid, "preferences", "ageGate");
export function watchAgeGate(uid, cb) { return onSnapshot(ageRef(uid), snap => cb(Boolean(snap.exists() && snap.data().adult === true)), () => cb(false)); }
export const confirmAdult = (uid) => setDoc(ageRef(uid), { adult: true, confirmedAt: serverTimestamp() });
/** Age from a date of birth, if the profile has one (null when unknown). */
export function ageFromDob(profile) {
  const raw = profile?.dob || profile?.dateOfBirth || profile?.birthDate || profile?.birthday;
  if (!raw) return null;
  const date = raw?.toDate ? raw.toDate() : new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - date.getFullYear();
  if (now.getMonth() < date.getMonth() || (now.getMonth() === date.getMonth() && now.getDate() < date.getDate())) age -= 1;
  return age;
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

export async function approveRequest(id, uid, actor = null) {
  const batch = writeBatch(db);
  audit(batch, actor, id, "request_approve", "member", uid);
  batch.set(memberRef(id, uid), { uid, role: "member", joinedAt: serverTimestamp(), holder: false });
  batch.update(communityRef(id), { memberCount: increment(1), lastMemberUid: uid });
  batch.delete(doc(db, "communities", id, "requests", uid));
  await batch.commit();
}
export const declineRequest = (id, uid) => deleteDoc(doc(db, "communities", id, "requests", uid));

/** Kick (and optionally ban). Only members below your highest role (rules check it too). */
export async function removeMember(actor, id, uid, { ban = false, reason = "" } = {}) {
  const batch = writeBatch(db);
  const existing = await getDoc(memberRef(id, uid));
  if (existing.exists()) {
    batch.delete(memberRef(id, uid));
    batch.update(communityRef(id), { memberCount: increment(-1), lastMemberUid: uid });
  }
  if (ban) batch.set(doc(db, "communities", id, "bans", uid), { uid, bannedBy: actor.uid, reason: String(reason).slice(0, 200), createdAt: serverTimestamp() });
  audit(batch, actor, id, ban ? "member_ban" : "member_kick", "member", uid, reason);
  await batch.commit();
}
export async function unban(id, uid, actor = null) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "communities", id, "bans", uid));
  audit(batch, actor, id, "member_unban", "member", uid);
  await batch.commit();
}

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
  // Older docs may name the creator ownerId / createdBy: always expose it as ownerUid.
  return onSnapshot(communityRef(id), snap => {
    if (!snap.exists()) { cb(null); return; }
    const data = snap.data();
    cb({ id: snap.id, ...data, ownerUid: data.ownerUid || data.ownerId || data.createdBy || "" });
  }, onError);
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
// Pending serverTimestamp() values read as the local estimate, so a post you just
// sent sorts at the top straight away instead of showing with no time.
const liveRows = (snap) => snap.docs.map(item => ({ id: item.id, ...item.data({ serverTimestamps: "estimate" }), pending: item.metadata.hasPendingWrites }));
const createdMs = (post) => (post.createdAt?.toMillis ? post.createdAt.toMillis() : Date.now());
/** Newest posts in a channel, live. Falls back to an equality-only query (no composite
 *  index needed) if the indexed query fails, e.g. before `firebase deploy --only firestore:indexes`. */
export function watchNewestPosts(id, channel, cb, size = PAGE_SIZE) {
  const posts = collection(db, "communities", id, "posts");
  let stopFallback = null;
  const stop = onSnapshot(query(posts, where("channel", "==", channel), orderBy("createdAt", "desc"), limit(size)), { includeMetadataChanges: true },
    snap => cb(liveRows(snap), snap.docs[snap.docs.length - 1] || null),
    error => {
      console.warn("[communities] live posts query failed; using the fallback listener.", error?.code || error);
      if (stopFallback) return;
      stopFallback = onSnapshot(query(posts, where("channel", "==", channel), limit(Math.max(60, size * 2))),
        snap => {
          const list = liveRows(snap).sort((a, b) => createdMs(b) - createdMs(a));
          cb(list.slice(0, size), null);
        },
        fallbackError => { console.warn("[communities] fallback posts listener failed.", fallbackError?.code || fallbackError); cb([], null); });
    });
  return () => { stop(); stopFallback?.(); };
}
// Per channel (private channels are hidden by the rules). Equality-only: no composite index.
const pinnedMs = (post) => post.pinnedAt?.toMillis ? post.pinnedAt.toMillis() : 0;
export function watchPinned(id, channel, cb) {
  return onSnapshot(query(collection(db, "communities", id, "posts"), where("channel", "==", channel), where("pinned", "==", true), limit(10)),
    snap => cb(rows(snap).sort((a, b) => pinnedMs(b) - pinnedMs(a))), () => cb([]));
}
export async function listMembers(id, cursor = null) {
  const parts = [collection(db, "communities", id, "members"), orderBy("joinedAt", "desc")];
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(30));
  const snap = await getDocs(query(...parts));
  return { items: rows(snap), cursor: snap.docs[snap.docs.length - 1] || null, done: snap.docs.length < 30 };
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

/** slowmode: true when the channel has slowmode and you can't bypass it (writes the server-checked clock). */
export async function createPost(user, id, { channel, title = "", text, imageUrls = [], coinMint = "", slowmode = false, replyTo = null, serverPost = null }, onLocal = null) {
  await checkWithYapMod({ text: `${title || ""}\n${text || ""}`, uid: user?.uid, surface: "community" }); // TC-121
  const batch = writeBatch(db);
  const ref = doc(collection(db, "communities", id, "posts"));
  const data = {
    authorUid: user.uid, channel, text: String(text || "").slice(0, MAX_POST), imageUrls: imageUrls.slice(0, MAX_IMAGES),
    coinMint: BASE58.test(coinMint) ? coinMint : "", likeCount: 0, replyCount: 0, pinned: false, createdAt: serverTimestamp()
  };
  if (String(title).trim()) data.title = String(title).trim().slice(0, 100);
  // out13 chat: inline reply quote (a snapshot, so it still shows if the original is deleted).
  if (replyTo?.id) data.replyTo = { id: String(replyTo.id).slice(0, 40), authorUid: String(replyTo.authorUid || "").slice(0, 128), text: String(replyTo.text || "").slice(0, 140) };
  // Server Post: posted by the owner, shown as the community itself (rules only allow this for the owner).
  if (serverPost) {
    data.isServerPost = true;
    data.serverTitle = String(serverPost.title || "").trim().slice(0, 100);
    data.senderId = user.uid;
    data.senderName = String(serverPost.name || "").slice(0, 100);
    data.senderAvatar = String(serverPost.avatar || "").slice(0, 600);
  }
  batch.set(ref, data);
  if (slowmode) batch.set(doc(db, "communities", id, "slow", `${channel}_${user.uid}`), { at: serverTimestamp() });
  // out13: per-user posting cooldown, checked by firestore.rules (users/{uid}/rate/cpost).
  batch.set(doc(db, "users", user.uid, "rate", "cpost"), { at: serverTimestamp() });
  // TC-147: per-room last message time for unread markers (same write).
  batch.update(communityRef(id), { lastActivityAt: serverTimestamp(), ...activityPatch(channel) });
  const commit = batch.commit();
  // The write is already in the local cache (and on screen); this resolves on server ack.
  onLocal?.({ id: ref.id, ...data, createdAt: Timestamp.now(), pending: true });
  await commit;
  return ref.id;
}
export async function deletePost(id, postId, actor = null, post = null) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "communities", id, "posts", postId));
  if (actor && post && post.authorUid !== actor.uid) audit(batch, actor, id, "post_delete", "post", postId, `#${post.channel}`);
  await batch.commit();
}
/** Your slowmode clock for a channel (ms of your last post there, 0 if none). */
export async function lastPostAt(id, channel, uid) {
  try { const snap = await getDoc(doc(db, "communities", id, "slow", `${channel}_${uid}`)); return snap.exists() && snap.data().at?.toMillis ? snap.data().at.toMillis() : 0; }
  catch { return 0; }
}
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
  await checkWithYapMod({ text, uid: user?.uid, surface: "community_reply" }); // TC-121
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
export async function notify(fromUser, toUid, { type, communityId, communityName = "", postId, text = "", fromName = "", channel = "" }) {
  if (!toUid || toUid === fromUser.uid) return;
  // Respect the recipient's notification settings for this community.
  try {
    const prefs = (await getDoc(indexRef(toUid, communityId))).data() || {};
    if (prefs.notify === "none" || (prefs.notify === "mentions" && type === "community_like")) return;
    if (channel && Array.isArray(prefs.muted) && prefs.muted.includes(channel)) return;
  } catch { /* unreadable: notify as normal */ }
  let notificationId = "";
  try {
    const batch = writeBatch(db);
    const notificationRef = doc(collection(db, "users", toUid, "notifications"));
    notificationId = notificationRef.id;
    batch.set(notificationRef, {
      type, fromUid: fromUser.uid, communityId, postId, text: String(text).slice(0, 140), read: false, createdAt: serverTimestamp()
    });
    await batch.commit();
  } catch (error) { console.warn("Notification write failed:", error?.code || error); return; }
  // out16: the server builds the push text from this notification doc (communityName/fromName are no longer trusted from here).
  void communityName; void fromName;
  pushFor("community", toUid, { notificationId });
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
