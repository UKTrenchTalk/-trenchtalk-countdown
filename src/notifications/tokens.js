// out16: device tokens, users/{uid}/pushTokens/{sha256(token)}.
import { doc, setDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase.js";

async function tokenId(token) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const KEY = (platform) => `tt-push-token-${platform}`;
const OWNER_KEY = "tt-push-token-owner";

export async function saveToken(uid, token, platform, appVersion = "") {
  const id = await tokenId(token);
  const prev = (() => { try { return localStorage.getItem(KEY(platform)); } catch { return null; } })();
  if (prev && prev !== token) await removeToken(uid, prev).catch(() => {});
  // TC-103: if another account used this browser before, stop sending that account's pushes to this device.
  const prevOwner = (() => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } })();
  if (prevOwner && prevOwner !== uid && prev) {
    await deleteDoc(doc(db, "users", prevOwner, "pushTokens", await tokenId(prev))).catch(() => {});
  }
  try { localStorage.setItem(OWNER_KEY, uid); } catch { /* ignore */ }
  await setDoc(doc(db, "users", uid, "pushTokens", id), {
    token, platform, appVersion: String(appVersion).slice(0, 20),
    userAgent: (navigator.userAgent || "").slice(0, 300), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  try { localStorage.setItem(KEY(platform), token); } catch { /* private mode */ }
}
export async function removeToken(uid, token) {
  await deleteDoc(doc(db, "users", uid, "pushTokens", await tokenId(token)));
  // also clear the legacy id (encodeURIComponent(token)) used before out16
  await deleteDoc(doc(db, "users", uid, "pushTokens", encodeURIComponent(token))).catch(() => {});
}
export const storedToken = (platform) => { try { return localStorage.getItem(KEY(platform)); } catch { return null; } };
export const forgetToken = (platform) => { try { localStorage.removeItem(KEY(platform)); } catch { /* ignore */ } };
