/* TrenchTalk push service worker (out16).
 * Handles FCM web pushes directly from the Push API, so it needs no Firebase SDK or config here.
 * /api/notify sends data-only messages: { title, body, url, type, tag }.
 * No fetch handler on purpose: this worker never touches page loads or caching. */
const ICON = "/icons/icon-192.png";
const BADGE = "/icons/badge-96.png";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function readPayload(event) {
  try {
    const raw = event.data ? event.data.json() : {};
    const d = raw.data || raw.notification || raw || {};
    return { title: String(d.title || "TrenchTalk").slice(0, 80), body: String(d.body || "You have a new notification.").slice(0, 200),
      url: typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/", type: String(d.type || "general"), tag: String(d.tag || "trenchtalk"), nid: typeof d.nid === "string" ? d.nid.slice(0, 64) : "" };
  } catch { return { title: "TrenchTalk", body: "You have a new notification.", url: "/", type: "general", tag: "trenchtalk", nid: "" }; }
}

self.addEventListener("push", (event) => {
  const p = readPayload(event);
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const focused = wins.find((w) => w.focused && w.visibilityState === "visible");
    if (focused) { focused.postMessage({ type: "tt-push", payload: p }); return; } // the open tab shows its own toast
    await self.registration.showNotification(p.title, {
      body: p.body, icon: ICON, badge: BADGE, tag: p.tag, renotify: true, timestamp: Date.now(), data: { url: p.url, type: p.type, tag: p.tag },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) url.href = self.location.origin + "/";
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = wins.find((w) => new URL(w.url).origin === self.location.origin);
    // TC-103: tell the app which notification was tapped so the server stops re-sending it.
    const tag = String(event.notification.data?.tag || "");
    if (tab) { await tab.focus(); tab.postMessage({ type: "tt-open", url: url.pathname + url.search, tag }); return; }
    if (tag) url.searchParams.set("ttn", tag);
    await self.clients.openWindow(url.href);
  })());
});

// FCM may rotate the subscription; the page re-registers its token on the next visit (refreshDevice).
// TC-103: tell any open TrenchTalk tab to re-register this browser's token straight away.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    wins.forEach((w) => w.postMessage({ type: "tt-push-refresh" }));
  })());
});
