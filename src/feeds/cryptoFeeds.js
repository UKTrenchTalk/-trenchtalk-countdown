// TC-50: per-user "Crypto feeds" choice for the Home feed. We store the HIDDEN mirrored account uids per uid, so any
// new mirrored crypto account added later is ON by default. Normal TrenchTalk posts are never filtered.
import { useEffect, useSyncExternalStore } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../firebase.js";

const key = (uid) => `tt-crypto-feeds-hidden:${uid || "anon"}`;
const cache = new Map(); // uid -> Set(hidden)
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

function read(uid) {
  if (!cache.has(uid)) {
    let list = [];
    try { const raw = JSON.parse(localStorage.getItem(key(uid)) || "[]"); if (Array.isArray(raw)) list = raw.filter((x) => typeof x === "string"); } catch { /* ignore */ }
    cache.set(uid, new Set(list));
  }
  return cache.get(uid);
}
function write(uid, set) {
  cache.set(uid, new Set(set));
  try { localStorage.setItem(key(uid), JSON.stringify([...set])); } catch { /* ignore */ }
  emit();
}

if (typeof window !== "undefined") window.addEventListener("storage", (event) => {
  if (event.key?.startsWith("tt-crypto-feeds-hidden:")) { cache.delete(event.key.slice("tt-crypto-feeds-hidden:".length)); emit(); }
});

export const isMirrorPost = (post) => post?.mirrorSource === "x" || String(post?.authorUid || "").startsWith("xmirror_");

export function useHiddenCryptoFeeds(uid) {
  const hidden = useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    () => read(uid),
    () => read(uid)
  );
  return hidden;
}

export function setCryptoFeedVisible(uid, accountUid, visible) {
  const next = new Set(read(uid));
  if (visible) next.delete(accountUid); else next.add(accountUid);
  write(uid, next);
}
export function showAllCryptoFeeds(uid) { write(uid, new Set()); }
export function hideAllCryptoFeeds(uid, accountUids) { write(uid, new Set([...read(uid), ...accountUids])); }

/** Posts a member wants to see: every normal post, plus mirrored posts whose account isn't hidden. */
export function filterCryptoFeeds(posts, hidden) {
  if (!hidden?.size) return posts;
  return posts.filter((post) => !isMirrorPost(post) || !hidden.has(post.authorUid));
}

// Known mirrored accounts: live from publicProfiles (mirrorAccount == true; list is allowed for signed-in members),
// plus any xmirror_* author seen in loaded posts as a fallback. Held in a module store shared by every picker.
const accounts = new Map(); // uid -> { uid, username, displayName, avatarUrl }
let accountSnapshot = [];
const accountListeners = new Set();
function publishAccounts() {
  accountSnapshot = [...accounts.values()].sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
  accountListeners.forEach((fn) => fn());
}
const subscribeAccounts = (fn) => { accountListeners.add(fn); return () => accountListeners.delete(fn); };
const getAccounts = () => accountSnapshot;

export function noteMirrorAuthors(posts) {
  let changed = false;
  for (const post of posts || []) {
    if (!isMirrorPost(post) || !post.authorUid || accounts.has(post.authorUid)) continue;
    accounts.set(post.authorUid, { uid: post.authorUid, username: post.authorUsername || "", displayName: post.authorName || post.authorUsername || "Crypto feed", avatarUrl: post.authorAvatarUrl || "" });
    changed = true;
  }
  if (changed) publishAccounts();
}

let loaded = false;
let loading = null;
export function loadMirrorAccounts() {
  if (loaded) return Promise.resolve();
  if (!loading) {
    loading = getDocs(query(collection(db, "publicProfiles"), where("mirrorAccount", "==", true), limit(200)))
      .then((snap) => {
        snap.forEach((d) => {
          const p = d.data();
          accounts.set(d.id, { uid: d.id, username: p.username || "", displayName: p.displayName || p.username || "Crypto feed", avatarUrl: p.avatarUrl || "" });
        });
        loaded = true;
        publishAccounts();
      })
      .catch(() => { /* post-author fallback still lists the accounts */ })
      .finally(() => { loading = null; });
  }
  return loading;
}

export function useMirrorAccounts(active) {
  useEffect(() => { if (active) loadMirrorAccounts(); }, [active]);
  return useSyncExternalStore(subscribeAccounts, getAccounts, getAccounts);
}
