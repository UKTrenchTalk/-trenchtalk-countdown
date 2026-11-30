import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { getApp } from "firebase/app";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebase.js";

const app = getApp();

export const VAPID_KEY = "BAKQPNkEdfjhNx1nBBBJZaEoK3iOjFNZ4LC8f_D9kCa7cqh8mFexV6ij_JW5UaJLJB4mOWhVRrlBYanMrfkMmaU";

let messagingPromise;

async function getSupportedMessaging() {
  if (!(await isSupported())) {
    throw new Error("Push notifications are not supported by this browser.");
  }
  if (!messagingPromise) messagingPromise = Promise.resolve(getMessaging(app));
  return messagingPromise;
}

export async function enablePushNotifications() {
  if (!auth.currentUser) throw new Error("Sign in before enabling notifications.");
  const messaging = await getSupportedMessaging();

  if (Notification.permission === "default") {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notification permission was not granted.");
  } else if (Notification.permission !== "granted") {
    throw new Error("Notifications are blocked for this site. Change the site permission in your browser settings.");
  }

  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
  const activeRegistration = await navigator.serviceWorker.ready;
  if (!activeRegistration?.active) throw new Error("Firebase messaging service worker is not active.");

  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: activeRegistration || registration
  });
  if (!token) throw new Error("Firebase did not return a device token.");

  const tokenId = encodeURIComponent(token);
  await setDoc(doc(db, "users", auth.currentUser.uid, "pushTokens", tokenId), {
    token,
    platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "ios" : "web",
    userAgent: navigator.userAgent,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }, { merge: true });

  return token;
}

export async function listenForForegroundPush(callback) {
  if (typeof callback !== "function") throw new TypeError("A notification callback is required.");
  const messaging = await getSupportedMessaging();
  return onMessage(messaging, payload => callback(payload));
}

/**
 * Sends a notification to a recipient through the same-origin Cloudflare Pages
 * Function. Supports the existing positional calls in App.jsx and Messages.jsx.
 */
export async function sendPushNotification(targetUid, title, body, url = "/", type = "general") {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("You must be signed in to send a notification.");
  if (!targetUid || typeof targetUid !== "string") throw new Error("A recipient is required.");

  const idToken = await currentUser.getIdToken();
  const response = await fetch("/api/push", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ targetUid, title, body, url, type })
  });

  let result = {};
  try { result = await response.json(); } catch {}
  if (!response.ok) {
    throw new Error(result.error || `Push endpoint returned HTTP ${response.status}.`);
  }
  if (result.failed > 0) {
    console.warn(`TrenchTalk push: ${result.sent} sent, ${result.failed} failed.`, result.errors || []);
  }
  return result;
}
