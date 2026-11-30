import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { doc, setDoc, serverTimestamp, deleteDoc } from "firebase/firestore";
import { auth, db, app } from "./firebase.js";

// Public Firebase Web Push certificate. This is not a secret.
const VAPID_KEY = "BAKQPNkEdfjhNx1nBBBJZaEoK3iOjFNZ4LC8f_D9kCa7cqh8mFexV6ij_JW5UaJLJB4mOWhVRrlBYanMrfkMmaU";

export async function enablePushNotifications() {
  if (!(await isSupported())) throw new Error("Push notifications are not supported by this browser.");
  if (!auth.currentUser) throw new Error("Sign in before enabling notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");
  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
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
