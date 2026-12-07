// out16: notification preferences, users/{uid}/preferences/notifications (owner-only; the push sender reads it too).
import { doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase.js";

export const PREF_TYPES = [
  ["messages", "Direct messages", "When a friend sends you a message."],
  ["follows", "New followers", "When someone starts following you."],
  ["friendRequests", "Friend requests", "When someone sends or accepts a friend request."],
  ["replies", "Replies", "When someone replies to your posts, on Home or in a community."],
  ["mentions", "Mentions", "When someone @mentions you in a community."],
  ["community", "Likes", "When someone likes your posts, on Home or in a community."],
];
export const DEFAULT_PREFS = { enabled: true, messages: true, follows: true, friendRequests: true, replies: true, mentions: true, community: true };
// in-app type -> pref key
export const TYPE_PREF = { message: "messages", follow: "follows", friend_request: "friendRequests", friend_accept: "friendRequests",
  community_reply: "replies", community_mention: "mentions", community_like: "community",
  post_reply: "replies", post_like: "community" };

const ref = (uid) => doc(db, "users", uid, "preferences", "notifications");
let current = { ...DEFAULT_PREFS };
export const getPrefs = () => current;
export function allowed(type, prefs = current) {
  if (prefs.enabled === false) return false;
  const key = TYPE_PREF[type];
  return !key || prefs[key] !== false;
}
export function watchPrefs(uid, cb) {
  if (!uid) { current = { ...DEFAULT_PREFS }; cb(current); return () => {}; }
  return onSnapshot(ref(uid), (snap) => { current = { ...DEFAULT_PREFS, ...(snap.data() || {}) }; cb(current); },
    () => { current = { ...DEFAULT_PREFS }; cb(current); });
}
export function savePrefs(uid, patch) {
  const clean = {};
  for (const [k, v] of Object.entries(patch)) if (k in DEFAULT_PREFS && typeof v === "boolean") clean[k] = v;
  current = { ...current, ...clean };
  return setDoc(ref(uid), { ...clean, updatedAt: serverTimestamp() }, { merge: true });
}
