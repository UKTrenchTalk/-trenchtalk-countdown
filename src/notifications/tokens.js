// out16: device tokens, users/{uid}/pushTokens/{sha256(token)}.
import { doc, setDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase.js";

async function tokenId(token) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const KEY = (platform) => `tt-push-token-${platform}`;

export async function saveToken(uid, token, platform, appVersion = "") {
  const id = await tokenId(token);
  const prev = (() => { try { return localStorage.getItem(KEY(platform)); } catch { return null; } })();
  if (prev && prev !== token) await removeToken(uid, prev).catch(() => {});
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
