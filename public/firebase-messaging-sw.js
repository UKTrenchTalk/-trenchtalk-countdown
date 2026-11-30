/* TrenchTalk Firebase Messaging service worker. */
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyBcTdz7PUBuVrb4t0CZixpokonov9bgemY",
  authDomain: "trenchtalk-fcd4f.firebaseapp.com",
  projectId: "trenchtalk-fcd4f",
  storageBucket: "trenchtalk-fcd4f.firebasestorage.app",
  messagingSenderId: "979427895601",
  appId: "1:979427895601:web:fc307c281e2bbc60d12810"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const title = data.title || payload.notification?.title || "TrenchTalk";
  const body = data.body || payload.notification?.body || "You have a new notification.";
  const options = {
    body,
    icon: "/trenchtalk-notification.svg",
    badge: "/trenchtalk-notification.svg",
    tag: data.type ? `trenchtalk-${data.type}` : "trenchtalk-notification",
    renotify: true,
    data: { url: data.url || "/", type: data.type || "general" }
  };
  return self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data?.url || "/";
  const destination = new URL(raw, self.location.origin);
  if (destination.origin !== self.location.origin) destination.href = self.location.origin;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(destination.href);
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(destination.href);
  })());
});
