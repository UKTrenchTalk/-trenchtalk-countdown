// TC-103: acknowledgement signals for the server's unacknowledged-notification resend check.
//   users/{uid}/notificationAcks/seen    { alertsAt }          you opened the Alerts page (follows / friend requests)
//   users/{uid}/notificationAcks/opened  { tag, at, tags }     you tapped a system notification
// Messages are acknowledged by read receipts / opening the chat, and likes/replies/mentions by their notification
// being marked read, so those need nothing extra here.
import { doc, setDoc } from "firebase/firestore";
import { db, auth } from "../firebase.js";

const ref = (uid, id) => doc(db, "users", uid, "notificationAcks", id);

export function markAlertsSeen(uid) {
  if (!uid) return Promise.resolve();
  return setDoc(ref(uid, "seen"), { alertsAt: Date.now() }, { merge: true }).catch(() => {});
}

export function markPushOpened(tag, uid = auth.currentUser?.uid) {
  if (!uid || !tag) return Promise.resolve();
  const t = String(tag).slice(0, 120);
  return setDoc(ref(uid, "opened"), { tag: t, at: Date.now() }, { merge: true }).catch(() => {});
}

/** Reads ?ttn=<tag> added by the service worker when a notification is tapped (also on a cold start). */
export function consumeOpenedParam() {
  try {
    const u = new URL(window.location.href);
    const tag = u.searchParams.get("ttn");
    if (!tag) return;
    u.searchParams.delete("ttn");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    markPushOpened(tag);
  } catch { /* ignore */ }
}
