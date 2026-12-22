// TC-105: recover from stalled loads without the user having to restart the app.
//  1. Firestore listeners/reads can stop delivering after a phone sleeps, a tab is backgrounded for a while, or the
//     network drops and comes back. Cycling the Firestore network forces every listener and pending read to reconnect.
//  2. After a new deploy, an app that is still open asks for lazy chunks (Communities, Wallet, coin page...) whose old
//     hashed files no longer exist, so that page never finishes loading. Reload once to pick up the new build.
import { disableNetwork, enableNetwork } from "firebase/firestore";
import { db } from "./firebase.js";

const BACKGROUND_RECONNECT_MS = 60_000;
let hiddenAt = 0;
let lastReconnect = 0;
let cycling = false;

async function reconnectFirestore(reason) {
  if (cycling || Date.now() - lastReconnect < 15_000) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  cycling = true;
  lastReconnect = Date.now();
  try {
    await disableNetwork(db);
    await enableNetwork(db);
  } catch (error) {
    console.warn("Firestore reconnect (" + reason + ") failed:", error);
  } finally {
    cycling = false;
  }
}

function reloadOnceForNewBuild() {
  const key = "tt-chunk-reload-at";
  try {
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 60_000) return false; // already reloaded: don't loop if the chunk is really broken
    sessionStorage.setItem(key, String(Date.now()));
  } catch { /* storage blocked: still try one reload */ }
  window.location.reload();
  return true;
}

export function installLoadRecovery() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (away >= BACKGROUND_RECONNECT_MS) reconnectFirestore("resume");
  });
  window.addEventListener("pageshow", (event) => { if (event.persisted) reconnectFirestore("bfcache"); });
  window.addEventListener("online", () => reconnectFirestore("online"));

  window.addEventListener("vite:preloadError", (event) => {
    // Only swallow the error when we are reloading; otherwise let it surface as usual.
    if (reloadOnceForNewBuild()) event.preventDefault();
  });
}

/** Resolve with the promise's value, or reject after ms so a wedged read can't block the UI forever. */
export function withTimeout(promise, ms, label = "Timed out") {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
