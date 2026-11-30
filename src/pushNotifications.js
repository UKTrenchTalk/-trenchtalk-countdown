import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { doc, setDoc, serverTimestamp, deleteDoc } from "firebase/firestore";
import { auth, db, app } from "./firebase.js";

export const VAPID_KEY = "BAKQPNkEdfjhNx1nBBBJZaEoK3iOjFNZ4LC8f_D9kCa7cqh8mFexV6ij_JW5UaJLJB4mOWhVRrlBYanMrfkMmaU";

export async function enablePushNotifications() {
  if (!(await isSupported())) throw new Error("Push notifications are not supported by this browser.");
  if (!auth.currentUser) throw new Error("Sign in before enabling notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");
  await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.active) throw new Error("TrenchTalk's notification service worker is not active yet. Refresh and try again.");
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
  if (!token) throw new Error("Firebase did not return a device token.");
  await setDoc(doc(db, "users", auth.currentUser.uid, "pushTokens", encodeURIComponent(token)), {
    token, platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "ios" : "web",
    userAgent: navigator.userAgent, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }, { merge: true });
  return token;
}

export async function disablePushNotifications(token) {
  if (!auth.currentUser || !token) return;
  await deleteDoc(doc(db, "users", auth.currentUser.uid, "pushTokens", encodeURIComponent(token)));
}

export async function listenForForegroundPush(callback) {
  if (!(await isSupported())) return () => {};
  return onMessage(getMessaging(app), callback);
}

export async function sendPushNotification(targetUid, title, body, url = "/", type = "general") {
  if (!auth.currentUser || !targetUid || targetUid === auth.currentUser.uid) return;
  const idToken = await auth.currentUser.getIdToken();
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ targetUid, title, body, url, type })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Push request failed (${response.status}).`);
  if (result.failed > 0) {
    throw new Error(result.errors?.[0] || `${result.failed} device notification(s) failed.`);
  }
  return result;
}
