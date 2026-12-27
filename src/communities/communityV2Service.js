// Communities v2 services: Featured Community config, Application-Only workflow,
// Ownership Transfer, Attached Community Feed, Alpha Calls & PnL Leaderboard,
// Live Sentiment Meter, Coordinated Raid Board, Polls, and DM Community Invites.
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, increment,
  limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc,
  writeBatch, arrayUnion
} from "firebase/firestore";
import { db } from "../firebase.js";
import { checkWithYapMod } from "../yap/yapMod.js"; // TC-121
import { addRateStamp } from "../security/rateStamp.js";

const SOLANA_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;
const EVM_RE = /\b0x[a-fA-F0-9]{40}\b/;

export function extractContractAddress(text) {
  const s = String(text || "");
  return s.match(SOLANA_RE)?.[0] || s.match(EVM_RE)?.[0] || "";
}

/* ==================== Featured Community (Admin Config) ==================== */
export function watchFeaturedConfig(cb) {
  return onSnapshot(doc(db, "siteConfig", "communities"),
    snap => cb(snap.exists() ? snap.data() : null),
    () => cb(null));
}

export async function getFeaturedConfig() {
  try {
    const snap = await getDoc(doc(db, "siteConfig", "communities"));
    return snap.exists() ? snap.data() : null;
  } catch { return null; }
}

export async function setFeaturedCommunity(actor, { featuredCommunityId, featuredTagline = "" }) {
  await setDoc(doc(db, "siteConfig", "communities"), {
    featuredCommunityId: String(featuredCommunityId || "").trim(),
    featuredTagline: String(featuredTagline || "").trim().slice(0, 180),
    updatedBy: actor?.uid || "",
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

// TC-82: separate Frontpage (login page) featured slot. Field absent -> login falls back to the
// Communities-tab featured community; "" -> explicitly cleared (login shows its default card).
export async function setLoginFeaturedCommunity(actor, { loginFeaturedCommunityId, loginFeaturedTagline = "" }) {
  await setDoc(doc(db, "siteConfig", "communities"), {
    loginFeaturedCommunityId: String(loginFeaturedCommunityId || "").trim(),
    loginFeaturedTagline: String(loginFeaturedTagline || "").trim().slice(0, 180),
    loginUpdatedBy: actor?.uid || "",
    loginUpdatedAt: serverTimestamp(),
  }, { merge: true });
}

/* ==================== Application-Only Communities ==================== */
export async function submitApplication(user, communityId, answers = [], note = "") {
  const cleanAnswers = (answers || []).slice(0, 3).map(a => ({
    question: String(a.question || "").slice(0, 160),
    answer: String(a.answer || "").trim().slice(0, 500),
  }));
  await setDoc(doc(db, "communities", communityId, "applications", user.uid), {
    uid: user.uid,
    answers: cleanAnswers,
    note: String(note || "").trim().slice(0, 400),
    status: "pending",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function watchMyApplication(communityId, uid, cb) {
  if (!uid) { cb(null); return () => {}; }
  return onSnapshot(doc(db, "communities", communityId, "applications", uid),
    snap => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    () => cb(null));
}

export async function listApplications(communityId) {
  const snap = await getDocs(query(
    collection(db, "communities", communityId, "applications"),
    orderBy("createdAt", "desc"),
    limit(60)
  ));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function approveApplication(actor, communityId, appUid) {
  const batch = writeBatch(db);
  batch.set(doc(db, "communities", communityId, "members", appUid), {
    uid: appUid, role: "member", joinedAt: serverTimestamp(), holder: false,
  });
  batch.delete(doc(db, "communities", communityId, "applications", appUid));
  batch.update(doc(db, "communities", communityId), {
    memberCount: increment(1),
    lastMemberUid: appUid,
  });
  batch.set(doc(db, "communities", communityId, "audit", `app_${Date.now()}_${appUid.slice(0, 6)}`), {
    action: "application_approve", actorUid: actor.uid, targetType: "member", targetId: appUid,
    detail: "Approved community application", createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function declineApplication(actor, communityId, appUid) {
  await deleteDoc(doc(db, "communities", communityId, "applications", appUid));
}

/* ==================== Transfer Ownership ==================== */
export async function transferOwnership(actor, communityId, targetUid) {
  if (!actor?.uid || !targetUid || actor.uid === targetUid) {
    throw new Error("Pick another member to transfer ownership to.");
  }
  const targetRef = doc(db, "communities", communityId, "members", targetUid);
  const targetSnap = await getDoc(targetRef);
  if (!targetSnap.exists()) throw new Error("Selected user is not a member of this community.");

  const batch = writeBatch(db);
  batch.update(doc(db, "communities", communityId), {
    ownerUid: targetUid,
    updatedAt: serverTimestamp(),
  });
  batch.update(targetRef, { role: "owner" });
  batch.update(doc(db, "communities", communityId, "members", actor.uid), { role: "member" });
  batch.set(doc(db, "communities", communityId, "audit", `xfer_${Date.now()}`), {
    action: "ownership_transfer", actorUid: actor.uid, targetType: "member", targetId: targetUid,
    detail: `Transferred ownership to ${targetUid}`, createdAt: serverTimestamp(),
  });
  await batch.commit();
}

/* ==================== Attached Community Feed ==================== */
export function watchFeedPosts(communityId, cb) {
  return onSnapshot(query(
    collection(db, "communities", communityId, "feedPosts"),
    orderBy("createdAt", "desc"),
    limit(50)
  ), snap => {
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    rows.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    cb(rows);
  }, () => cb([]));
}

export async function createFeedPost(user, communityId, { text, imageUrls = [], coinMint = "", pinned = false, raidData = null }) {
  const clean = String(text || "").trim().slice(0, 2000);
  if (!clean && !imageUrls.length && !raidData) throw new Error("Write something or attach an image.");
  await checkWithYapMod({ text: clean, uid: user?.uid, surface: "community_feed" }); // TC-121
  const ca = coinMint || extractContractAddress(clean);
  const payload = {
    authorUid: user.uid,
    text: clean,
    imageUrls: (imageUrls || []).slice(0, 4),
    coinMint: ca,
    likeCount: 0,
    commentCount: 0,
    pinned: Boolean(pinned),
    createdAt: serverTimestamp(),
  };
  if (raidData) payload.raidData = raidData;
  const ref = await addDoc(collection(db, "communities", communityId, "feedPosts"), payload);
  return ref.id;
}

export async function deleteFeedPost(communityId, postId) {
  await deleteDoc(doc(db, "communities", communityId, "feedPosts", postId));
}

export async function togglePinFeedPost(communityId, postId, pinned) {
  await updateDoc(doc(db, "communities", communityId, "feedPosts", postId), { pinned: Boolean(pinned) });
}

export function watchFeedLiked(communityId, postId, uid, cb) {
  if (!uid) { cb(false); return () => {}; }
  return onSnapshot(doc(db, "communities", communityId, "feedPosts", postId, "likes", uid),
    snap => cb(snap.exists()), () => cb(false));
}

export async function toggleFeedLike(user, communityId, postId, liked) {
  const likeRef = doc(db, "communities", communityId, "feedPosts", postId, "likes", user.uid);
  const postRef = doc(db, "communities", communityId, "feedPosts", postId);
  const batch = writeBatch(db);
  if (liked) {
    batch.delete(likeRef);
    batch.update(postRef, { likeCount: increment(-1) });
  } else {
    batch.set(likeRef, { uid: user.uid, createdAt: serverTimestamp() });
    batch.update(postRef, { likeCount: increment(1) });
  }
  await batch.commit();
}

export function watchFeedComments(communityId, postId, cb) {
  return onSnapshot(query(
    collection(db, "communities", communityId, "feedPosts", postId, "comments"),
    orderBy("createdAt", "asc"),
    limit(60)
  ), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => cb([]));
}

export async function addFeedComment(user, communityId, postId, text) {
  const clean = String(text || "").trim().slice(0, 1000);
  if (!clean) return;
  await checkWithYapMod({ text: clean, uid: user?.uid, surface: "community_comment" }); // TC-121
  const col = collection(db, "communities", communityId, "feedPosts", postId, "comments");
  await addDoc(col, { authorUid: user.uid, text: clean, createdAt: serverTimestamp() });
  await updateDoc(doc(db, "communities", communityId, "feedPosts", postId), { commentCount: increment(1) }).catch(() => {});
}

export async function deleteFeedComment(communityId, postId, commentId) {
  await deleteDoc(doc(db, "communities", communityId, "feedPosts", postId, "comments", commentId));
  await updateDoc(doc(db, "communities", communityId, "feedPosts", postId), { commentCount: increment(-1) }).catch(() => {});
}

/* ==================== DexScreener Helper (Live Token Data) ==================== */
export async function fetchDexToken(queryOrCa) {
  const q = String(queryOrCa || "").trim().replace(/^\$/, "");
  if (!q) return null;
  const isAddress = SOLANA_RE.test(q) || EVM_RE.test(q);
  const url = isAddress
    ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(q)}`
    : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
  if (!pairs.length) return null;
  // Pick highest liquidity pair
  pairs.sort((a, b) => (Number(b?.liquidity?.usd) || 0) - (Number(a?.liquidity?.usd) || 0));
  const p = pairs[0];
  return {
    address: p.baseToken?.address || q,
    symbol: p.baseToken?.symbol || q.toUpperCase().slice(0, 8),
    name: p.baseToken?.name || p.baseToken?.symbol || "Token",
    chainId: p.chainId || "solana",
    priceUsd: Number(p.priceUsd) || 0,
    mcap: Number(p.marketCap || p.fdv) || 0,
    liquidityUsd: Number(p.liquidity?.usd) || 0,
    change24h: Number(p.priceChange?.h24) || 0,
    volume24h: Number(p.volume?.h24) || 0,
    imageUrl: p.info?.imageUrl || "",
    pairUrl: p.url || `https://dexscreener.com/${p.chainId || "solana"}/${p.baseToken?.address || q}`,
  };
}

export async function fetchLivePricesBatch(addresses = []) {
  const unique = [...new Set(addresses.filter(Boolean))].slice(0, 25);
  if (!unique.length) return {};
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${unique.map(encodeURIComponent).join(",")}`);
    if (!res.ok) return {};
    const data = await res.json();
    const map = {};
    for (const p of data?.pairs || []) {
      const addr = p.baseToken?.address;
      if (!addr) continue;
      const liq = Number(p.liquidity?.usd) || 0;
      if (!map[addr] || liq > map[addr].liquidityUsd) {
        map[addr] = {
          priceUsd: Number(p.priceUsd) || 0,
          mcap: Number(p.marketCap || p.fdv) || 0,
          change24h: Number(p.priceChange?.h24) || 0,
          liquidityUsd: liq,
        };
      }
    }
    return map;
  } catch { return {}; }
}

/* ==================== Alpha Calls & PnL Leaderboard ==================== */
export function watchAlphaCalls(communityId, cb) {
  return onSnapshot(query(
    collection(db, "communities", communityId, "alphaCalls"),
    orderBy("createdAt", "desc"),
    limit(60)
  ), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => cb([]));
}

export async function createAlphaCall(user, communityId, { ca, note = "" }) {
  const token = await fetchDexToken(ca);
  if (!token) throw new Error("Token not found on DexScreener. Check the CA or ticker.");
  const ref = await addDoc(collection(db, "communities", communityId, "alphaCalls"), {
    callerUid: user.uid,
    address: token.address,
    symbol: token.symbol,
    name: token.name,
    chainId: token.chainId,
    imageUrl: token.imageUrl,
    pairUrl: token.pairUrl,
    entryPriceUsd: token.priceUsd,
    entryMcap: token.mcap,
    note: String(note || "").trim().slice(0, 280),
    createdAt: serverTimestamp(),
  });
  return { id: ref.id, token };
}

export async function deleteAlphaCall(communityId, callId) {
  await deleteDoc(doc(db, "communities", communityId, "alphaCalls", callId));
}

/* ==================== Live Community Sentiment Meter ==================== */
export function watchSentiment(communityId, cb) {
  return onSnapshot(collection(db, "communities", communityId, "sentiment"), snap => {
    let bullish = 0, bearish = 0;
    const byUid = {};
    snap.docs.forEach(d => {
      const s = d.data()?.stance;
      if (s === "bullish") bullish++;
      else if (s === "bearish") bearish++;
      byUid[d.id] = s;
    });
    cb({ bullish, bearish, total: bullish + bearish, byUid });
  }, () => cb({ bullish: 0, bearish: 0, total: 0, byUid: {} }));
}

export async function voteSentiment(user, communityId, stance) {
  await setDoc(doc(db, "communities", communityId, "sentiment", user.uid), {
    uid: user.uid,
    stance,
    updatedAt: serverTimestamp(),
  });
}

/* ==================== Coordinated Raid Board ==================== */
export function watchRaids(communityId, cb) {
  return onSnapshot(query(
    collection(db, "communities", communityId, "raids"),
    orderBy("createdAt", "desc"),
    limit(30)
  ), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => cb([]));
}

export async function createRaid(user, communityId, { url, target = 25, note = "", skipGeneral = false }) {
  const cleanUrl = String(url || "").trim();
  if (!/^https?:\/\//i.test(cleanUrl)) throw new Error("Enter a valid https:// post URL.");
  const safeTarget = Math.max(5, Math.min(10000, Number(target) || 25));
  const safeNote = String(note || "").trim().slice(0, 200);
  const ref = await addDoc(collection(db, "communities", communityId, "raids"), {
    createdBy: user.uid,
    url: cleanUrl.slice(0, 500),
    target: safeTarget,
    note: safeNote,
    engageCount: 1,
    engagedUids: [user.uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const raidData = {
    kind: "raid",
    botName: "Raid Bot",
    raidId: ref.id,
    url: cleanUrl.slice(0, 500),
    target: safeTarget,
    note: safeNote,
  };
  // Post a simple Raid Started card to Community Feed
  createFeedPost(user, communityId, {
    text: safeNote ? `A new raid has started: ${safeNote}` : "A new raid has started!",
    raidData,
  }).catch(() => {});
  // Post a simple Raid Started card to #general (unless already posted there via /raid)
  if (!skipGeneral) {
    (async () => {
      try {
        let targetChannel = "general";
        const cSnap = await getDoc(doc(db, "communities", communityId));
        const channels = cSnap.exists() ? (cSnap.data()?.channels || {}) : {};
        if (!channels.general) {
          const first = Object.keys(channels).find(k => channels[k]?.type !== "voice");
          if (first) targetChannel = first;
        }
        const raidBatch = writeBatch(db);
        addRateStamp(raidBatch, db, user.uid, "cpost");
        const postRef = doc(collection(db, "communities", communityId, "posts"));
        raidBatch.set(postRef, {
          authorUid: user.uid,
          channel: targetChannel,
          title: "",
          text: safeNote ? `Raid started: ${safeNote}` : "A raid has started!",
          imageUrls: [],
          coinMint: "",
          likeCount: 0,
          replyCount: 0,
          pinned: false,
          createdAt: serverTimestamp(),
          botData: raidData,
        });
        await raidBatch.commit();
      } catch {}
    })();
  }
  return ref.id;
}

export async function engageRaid(user, communityId, raidId) {
  const ref = doc(db, "communities", communityId, "raids", raidId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const uids = snap.data()?.engagedUids || [];
  if (uids.includes(user.uid)) return;
  await updateDoc(ref, {
    engagedUids: arrayUnion(user.uid),
    engageCount: increment(1),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteRaid(communityId, raidId) {
  await deleteDoc(doc(db, "communities", communityId, "raids", raidId));
}

/* ==================== Live Polls ==================== */
export function watchPolls(communityId, cb) {
  return onSnapshot(query(
    collection(db, "communities", communityId, "polls"),
    orderBy("createdAt", "desc"),
    limit(20)
  ), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => cb([]));
}

export async function createPoll(user, communityId, { question, options, durationHours = 24 }) {
  const cleanOpts = options.map(o => String(o || "").trim().slice(0, 80)).filter(Boolean).slice(0, 6);
  if (cleanOpts.length < 2) throw new Error("Polls need at least 2 options.");
  const hrs = Math.max(1, Math.min(168, Number(durationHours) || 24));
  const endsAt = Date.now() + hrs * 3600 * 1000;
  const ref = await addDoc(collection(db, "communities", communityId, "polls"), {
    createdBy: user.uid,
    question: String(question || "").trim().slice(0, 180),
    options: cleanOpts,
    endsAt,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deletePoll(communityId, pollId) {
  await deleteDoc(doc(db, "communities", communityId, "polls", pollId));
}

export async function setCommunityAnnouncement(communityId, text) {
  const clean = String(text || "").trim().slice(0, 280);
  await updateDoc(doc(db, "communities", communityId), {
    pinnedAnnouncement: clean,
    pinnedAnnouncementAt: clean ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });
}

export function watchPollVotes(communityId, pollId, cb) {
  if (!pollId) { cb({}); return () => {}; }
  return onSnapshot(collection(db, "communities", communityId, "polls", pollId, "votes"), snap => {
    const votes = {};
    snap.docs.forEach(d => { votes[d.id] = d.data()?.optionIndex; });
    cb(votes);
  }, () => cb({}));
}

export async function votePoll(user, communityId, pollId, optionIndex) {
  await setDoc(doc(db, "communities", communityId, "polls", pollId, "votes", user.uid), {
    uid: user.uid,
    optionIndex: Number(optionIndex),
    updatedAt: serverTimestamp(),
  });
}

/* ==================== Send Community Invite to DM ==================== */
export async function listFriendsForInvite(uid) {
  try {
    const snap = await getDocs(collection(db, "users", uid, "friends"));
    const uids = snap.docs.map(d => d.id);
    if (!uids.length) return [];
    const profiles = await Promise.all(uids.slice(0, 40).map(async fuid => {
      try {
        const p = await getDoc(doc(db, "publicProfiles", fuid));
        return p.exists() ? { uid: fuid, ...p.data() } : { uid: fuid, displayName: "User", username: "" };
      } catch { return { uid: fuid, displayName: "User", username: "" }; }
    }));
    return profiles;
  } catch { return []; }
}

export async function sendCommunityInviteToDm(user, myProfile, targetUser, community) {
  const targetUid = targetUser.uid;
  const convId = [user.uid, targetUid].sort().join("_");
  const convRef = doc(db, "conversations", convId);
  const existing = await getDoc(convRef);
  if (!existing.exists()) {
    await setDoc(convRef, {
      participants: [user.uid, targetUid].sort(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastMessage: "",
    });
  }

  const inviteText = `Invited you to join ${community.name} (c/${community.id})`;
  const msgRef = doc(collection(db, "conversations", convId, "messages"));
  const batch = writeBatch(db);
  addRateStamp(batch, db, user.uid, "dm");
  batch.set(msgRef, {
    senderUid: user.uid,
    senderName: myProfile?.displayName || user.displayName || "Member",
    senderAvatarUrl: myProfile?.avatarUrl || "",
    text: inviteText,
    type: "invite",
    inviteKind: "community",
    inviteId: community.id,
    inviteName: String(community.name || community.id).slice(0, 80),
    inviteDescription: String(community.description || "").slice(0, 220),
    inviteAvatarUrl: community.iconUrl || "",
    inviteMemberCount: Number(community.memberCount) || 1,
    communityId: community.id,
    title: String(community.name || community.id).slice(0, 80),
    description: String(community.description || "").slice(0, 220),
    avatarUrl: community.iconUrl || "",
    bannerUrl: community.bannerUrl || "",
    memberCount: Number(community.memberCount) || 1,
    createdAt: serverTimestamp(),
    readBy: [user.uid],
  });
  batch.set(convRef, { lastMessage: inviteText.slice(0, 120), updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, "users", user.uid, "conversations", targetUid), {
    uid: targetUid,
    displayName: targetUser.displayName || targetUser.username || "User",
    username: targetUser.username || "",
    avatarUrl: targetUser.avatarUrl || "",
    conversationId: convId,
    lastMessage: inviteText.slice(0, 120),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  batch.set(doc(db, "users", targetUid, "conversations", user.uid), {
    uid: user.uid,
    displayName: myProfile?.displayName || user.displayName || "User",
    username: myProfile?.username || "",
    avatarUrl: myProfile?.avatarUrl || "",
    conversationId: convId,
    lastMessage: inviteText.slice(0, 120),
    unreadCount: increment(1),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  await batch.commit();
}
