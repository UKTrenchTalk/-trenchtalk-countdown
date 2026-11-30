/* Firebase Messaging background service worker. */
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
  const title = payload.notification?.title || payload.data?.title || "TrenchTalk";
  const options = {
    body: payload.notification?.body || payload.data?.body || "You have a new notification.",
    icon: "/favicon.ico",
    badge: "/favicon.ico",
    data: payload.data || {}
  };
  self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destination = event.notification.data?.url || "/";
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) { await client.focus(); if ("navigate" in client) await client.navigate(destination); return; }
    }
    if (clients.openWindow) await clients.openWindow(destination);
  })());
});
