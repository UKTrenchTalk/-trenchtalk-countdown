import {
  getMessaging,
  getToken,
  deleteToken,
  isSupported,
  onMessage
} from "firebase/messaging";

import {
  doc,
  setDoc,
  serverTimestamp,
  deleteDoc
} from "firebase/firestore";

import { auth, db, app } from "./firebase.js";

export const VAPID_KEY =
  "BAKQPNkEdfjhNx1nBBBJZaEoK3iOjFNZ4LC8f_D9kCa7cqh8mFexV6ij_JW5UaJLJB4mOWhVRrlBYanMrfkMmaU";

const TOKEN_STORAGE_KEY = "trenchtalk_fcm_token";

export async function enablePushNotifications() {
  if (!(await isSupported())) {
    throw new Error("Push notifications are not supported by this browser.");
  }

  if (!auth.currentUser) {
    throw new Error("Sign in before enabling notifications.");
  }

  const permission = await Notification.requestPermission();

  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }

  const registration = await navigator.serviceWorker.register(
    "/firebase-messaging-sw.js",
    { scope: "/" }
  );

  await navigator.serviceWorker.ready;

  if (!registration.active) {
    throw new Error(
      "TrenchTalk's notification service worker is not active yet. Refresh and try again."
    );
  }

  const messaging = getMessaging(app);

  // Remember the previous token so its Firestore record can be removed.
  const previousToken = localStorage.getItem(TOKEN_STORAGE_KEY);

  // Remove the cached FCM token to request a fresh registration.
  try {
    await deleteToken(messaging);
  } catch (error) {
    console.warn("Could not remove previous FCM token:", error);
  }

  // Generate a fresh FCM token.
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration
  });

  if (!token) {
    throw new Error("Firebase did not return a device token.");
  }

  const uid = auth.currentUser.uid;

  // Remove the previous token document if it has changed.
  if (previousToken && previousToken !== token) {
    await deleteDoc(
      doc(
        db,
        "users",
        uid,
        "pushTokens",
        encodeURIComponent(previousToken)
      )
    ).catch(() => {});
  }

  // Save the new token.
  await setDoc(
    doc(
      db,
      "users",
      uid,
      "pushTokens",
      encodeURIComponent(token)
    ),
    {
      token,
      platform: /iPhone|iPad|iPod/i.test(navigator.userAgent)
        ? "ios"
        : "web",
      userAgent: navigator.userAgent,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  localStorage.setItem(TOKEN_STORAGE_KEY, token);

  return token;
}

export async function disablePushNotifications(token) {
  if (!auth.currentUser) return;

  const messaging = getMessaging(app);

  const storedToken =
    token || localStorage.getItem(TOKEN_STORAGE_KEY);

  if (storedToken) {
    await deleteDoc(
      doc(
        db,
        "users",
        auth.currentUser.uid,
        "pushTokens",
        encodeURIComponent(storedToken)
      )
    );
  }

  await deleteToken(messaging);

  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export async function listenForForegroundPush(callback) {
  if (!(await isSupported())) {
    return () => {};
  }

  return onMessage(getMessaging(app), callback);
}

export async function sendPushNotification(
  targetUid,
  title,
  body,
  url = "/",
  type = "general"
) {
  if (
    !auth.currentUser ||
    !targetUid ||
    targetUid === auth.currentUser.uid
  ) {
    return;
  }

  const idToken = await auth.currentUser.getIdToken();

  const response = await fetch("/api/push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({
      targetUid,
      title,
      body,
      url,
      type
    })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      result.error || `Push request failed (${response.status}).`
    );
  }

  if (result.failed > 0) {
    throw new Error(
      result.errors?.[0] ||
      `${result.failed} device notification(s) failed.`
    );
  }

  return result;
}