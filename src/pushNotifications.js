```javascript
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

  await navigator.serviceWorker.register(
    "/firebase-messaging-sw.js",
    { scope: "/" }
  );

  await navigator.serviceWorker.ready;

  const activeRegistration =
    await navigator.serviceWorker.getRegistration("/");

  if (!activeRegistration?.active) {
    throw new Error("Firebase messaging service worker is not active.");
  }

  const token = await getToken(getMessaging(app), {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: activeRegistration
  });

  if (!token) {
    throw new Error("Firebase did not return a device token.");
  }

  await setDoc(
    doc(db, "users", auth.currentUser.uid, "pushTokens", encodeURIComponent(token)),
    {
      token,
      platform: /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "ios" : "web",
      userAgent: navigator.userAgent,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  return token;
}
```