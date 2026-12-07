// out16: compatibility shim. Notification code now lives in src/notifications/*.
// LEGACY_VAPID_KEY is the public Web Push key that was already shipped here; VITE_FIREBASE_VAPID_KEY overrides it.
import { enableDevice, disableDevice } from "./notifications/deviceState.js";
import { auth } from "./firebase.js";

import { LEGACY_VAPID_KEY } from "./notifications/vapid.js";
export { LEGACY_VAPID_KEY };
export const VAPID_KEY = LEGACY_VAPID_KEY;

export async function enablePushNotifications() {
  if (!auth.currentUser) throw new Error("Sign in before enabling notifications.");
  const state = await enableDevice(auth.currentUser.uid);
  if (state !== "granted") throw new Error("Notification permission was not granted.");
  return state;
}
export const disablePushNotifications = () => disableDevice(auth.currentUser?.uid);
export async function listenForForegroundPush() { return () => {}; }
/** Retired: free-text pushes. Use pushFor(kind, targetUid, ref) from ./notifications/notifyServer.js. */
export async function sendPushNotification() { return { sent: 0, retired: true }; }
