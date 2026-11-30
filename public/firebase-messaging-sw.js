/* TrenchTalk Firebase Cloud Messaging service worker. */
importScripts("https://www.gstatic.com/firebasejs/13.2.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.2.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyBcTdz7PUBuVrb4t0CZixpokonov9bgemY",
  authDomain: "trenchtalk-fcd4f.firebaseapp.com",
  projectId: "trenchtalk-fcd4f",
  storageBucket: "trenchtalk-fcd4f.firebasestorage.app",
  messagingSenderId: "979427895601",
  appId: "1:979427895601:web:fc307c281e2bbc60d12810"
});

const messaging = firebase.messaging();
const BRAND_ICON = "/trenchtalk-notification.svg";

messaging.onBackgroundMessage(async payload => {
  const data = payload.data || {};
  const title = data.title || payload.notification?.title || "TrenchTalk";
  const options = {
    body: data.body || payload.notification?.body || "You have a new notification.",
    icon: BRAND_ICON,
    badge: BRAND_ICON,
    tag: data.type ? `trenchtalk-${data.type}-${data.senderUid || "activity"}` : "trenchtalk-notification",
    renotify: true,
    data: { url: data.url || payload.fcmOptions?.link || "/", type: data.type || "general", senderUid: data.senderUid || "" }
  };
  await self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const destination = event.notification.data?.url || "/";
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(destination);
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(destination);
  })());
});
