import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { doc, setDoc, serverTimestamp, deleteDoc } from "firebase/firestore";
import { auth, db, app } from "./firebase.js";

export const VAPID_KEY = "BAKQPNkEdfjhNx1nBBBJZaEoK3iOjFNZ4LC8f_D9kCa7cqh8mFexV6ij_JW5UaJLJB4mOWhVRrlBYanMrfkMmaU";
export const NOTIFICATION_ICON = "/trenchtalk-notification.svg";

let messagingInstance;
async function getSupportedMessaging() {
  if (!(await isSupported())) throw new Error("Push notifications are not supported by this browser.");
  if (!messagingInstance) messagingInstance = getMessaging(app);
  return messagingInstance;
}

export async function enablePushNotifications() {
  if (!auth.currentUser) throw new Error("Sign in before enabling notifications.");
  const messaging = await getSupportedMessaging();
  if (Notification.permission === "default") {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notification permission was not granted.");
  } else if (Notification.permission !== "granted") {
    throw new Error("Notifications are blocked for this site. Change the permission in your browser settings.");
  }
  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
  const activeRegistration = await navigator.serviceWorker.ready;
  if (!activeRegistration?.active) throw new Error("The TrenchTalk notification service worker is not active.");
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: activeRegistration || registration });
  if (!token) throw new Error("Firebase did not return a device token.");
  await setDoc(doc(db, "users", auth.currentUser.uid, "pushTokens", encodeURIComponent(token)), {
    token,
    platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "ios" : "web",
    userAgent: navigator.userAgent,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }, { merge: true });
  return token;
}

export async function disablePushNotifications(token) {
  if (!auth.currentUser || !token) return;
  await deleteDoc(doc(db, "users", auth.currentUser.uid, "pushTokens", encodeURIComponent(token)));
}

export async function listenForForegroundPush(callback) {
  if (typeof callback !== "function") throw new TypeError("A notification callback is required.");
  const messaging = await getSupportedMessaging();
  return onMessage(messaging, callback);
}

export async function sendPushNotification(targetUid, title, body, url = "/", type = "general") {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("You must be signed in to send a notification.");
  if (!targetUid || typeof targetUid !== "string") throw new Error("A notification recipient is required.");
  if (targetUid === currentUser.uid && type !== "test") return { sent: 0, failed: 0, message: "Self-notifications are skipped." };
  const idToken = await currentUser.getIdToken();
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ targetUid, title, body, url, type })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Push endpoint returned HTTP ${response.status}.`);
  if (result.failed > 0) throw new Error(`Firebase rejected ${result.failed} device notification(s): ${(result.errors || []).map(e => e.code || e.message || e.status).join(", ")}`);
  if (!result.sent) throw new Error(result.message || "No registered devices received the notification request.");
  return result;
}
