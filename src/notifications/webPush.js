// out16: browser push (FCM web). The VAPID *public* key comes from VITE_FIREBASE_VAPID_KEY
// (Firebase console > Project settings > Cloud Messaging > Web Push certificates); the key already shipped in
// src/pushNotifications.js is the fallback so nothing breaks before the env var is set.
import { getMessaging, getToken, deleteToken, isSupported } from "firebase/messaging";
import { app } from "../firebase.js";
import { LEGACY_VAPID_KEY } from "./vapid.js";
import { saveToken, removeToken, storedToken, forgetToken } from "./tokens.js";

const VAPID = import.meta.env.VITE_FIREBASE_VAPID_KEY || LEGACY_VAPID_KEY;
const SW_URL = "/firebase-messaging-sw.js";

export async function webSupported() {
  try { return typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && (await isSupported()); }
  catch { return false; }
}
export const webPermission = () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

async function registration() {
  // TC-103: look up our own worker by script URL (getRegistration("/") can return a different root-scope worker).
  const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
  const existing = regs.find((r) => [r.active, r.waiting, r.installing].some((w) => w?.scriptURL?.endsWith(SW_URL)));
  const reg = existing || await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  if (!reg.active) await navigator.serviceWorker.ready;
  return reg;
}

/** Registers this browser. `ask` = may show the browser permission prompt (only from a click). */
export async function enableWeb(uid, { ask = false } = {}) {
  if (!(await webSupported())) return { state: "unsupported" };
  let perm = Notification.permission;
  if (perm === "default" && ask) perm = await Notification.requestPermission();
  if (perm !== "granted") return { state: perm };
  const reg = await registration();
  const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
  if (!token) throw new Error("Firebase did not return a device token.");
  // TC-103: always (re)write the token doc. Skipping when localStorage matched meant a token the server had pruned,
  // or a browser previously used by another account, was never registered again for this user.
  void ask;
  await saveToken(uid, token, "web");
  try { await reg.update(); } catch { /* ignore */ }
  return { state: "granted", token };
}

export async function disableWeb(uid) {
  const token = storedToken("web");
  if (token && uid) await removeToken(uid, token).catch(() => {});
  try { if (await webSupported()) await deleteToken(getMessaging(app)); } catch { /* ignore */ }
  forgetToken("web");
}
