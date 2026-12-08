// out25: online / last online. A heartbeat stamps `lastActive` (server time) on the user's own
// publicProfiles doc on focus and every 2 minutes while the app is visible.
import { useEffect } from "react";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "./firebase.js";

const BEAT_MS = 2 * 60 * 1000;
export const ONLINE_MS = 3 * 60 * 1000;
let lastBeat = 0;

async function beat(uid, force = false) {
  if (!uid || document.visibilityState === "hidden") return;
  const now = Date.now();
  if (!force && now - lastBeat < BEAT_MS - 5000) return;
  lastBeat = now;
  try { await updateDoc(doc(db, "publicProfiles", uid), { lastActive: serverTimestamp() }); } catch { /* offline or profile missing */ }
}

export function usePresenceHeartbeat(uid) {
  useEffect(() => {
    if (!uid) return undefined;
    beat(uid, true);
    const timer = setInterval(() => beat(uid), BEAT_MS);
    const onFocus = () => beat(uid);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [uid]);
}

const msOf = (v) => (v?.toMillis ? v.toMillis() : typeof v === "number" ? v : v instanceof Date ? v.getTime() : 0);

/** "Online" / "Last online 5m ago" / "" when unknown. */
export function presenceLabel(lastActive, now = Date.now()) {
  const ms = msOf(lastActive);
  if (!ms) return "";
  const diff = Math.max(0, now - ms);
  if (diff < ONLINE_MS) return "Online";
  const m = Math.floor(diff / 60000);
  if (m < 60) return `Last online ${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Last online ${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `Last online ${d}d ago`;
  return `Last online ${new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" })}`;
}
export const isOnline = (lastActive, now = Date.now()) => { const ms = msOf(lastActive); return Boolean(ms) && now - ms < ONLINE_MS; };
