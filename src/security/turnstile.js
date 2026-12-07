// out13: Cloudflare Turnstile "are you human" check, shown only when something looks
// suspicious (see suspicion.js and the login lockout). Tokens are verified server-side by
// the free Cloudflare Pages Function at /api/verify-turnstile (TURNSTILE_SECRET).
// With no VITE_TURNSTILE_SITE_KEY set, everything here is skipped (graceful degrade).
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const VERIFIED_KEY = "tt-human-ok-until";
const VERIFIED_FOR = 30 * 60_000;

export const humanCheckAvailable = () => Boolean(SITE_KEY);
export const turnstileSiteKey = () => SITE_KEY;
export function recentlyVerified() {
  try { return Number(sessionStorage.getItem(VERIFIED_KEY) || 0) > Date.now(); } catch { return false; }
}
function markVerified() { try { sessionStorage.setItem(VERIFIED_KEY, String(Date.now() + VERIFIED_FOR)); } catch { /* ignore */ } }

let scriptPromise = null;
export function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = SCRIPT; tag.async = true; tag.defer = true;
      tag.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile failed to load")));
      tag.onerror = () => { scriptPromise = null; reject(new Error("Turnstile failed to load")); };
      document.head.appendChild(tag);
    });
  }
  return scriptPromise;
}

/** Server-side check. Returns true / false; "unconfigured" (no secret on the server) counts as pass. */
export async function verifyTurnstileToken(token, action = "") {
  try {
    const response = await fetch("/api/verify-turnstile", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, action })
    });
    if (response.status === 404) { console.warn("[turnstile] /api/verify-turnstile not deployed; allowing."); return true; }
    const result = await response.json().catch(() => ({}));
    if (result.unconfigured) { console.warn("[turnstile] TURNSTILE_SECRET not set on Cloudflare Pages; allowing."); return true; }
    if (result.success) markVerified();
    return Boolean(result.success);
  } catch (error) {
    console.warn("[turnstile] verify request failed", error);
    return false;
  }
}

/* ---- a tiny global store so any code can ask for a check and await the answer ---- */
let pending = null;
const listeners = new Set();
export function subscribeHumanCheck(fn) { listeners.add(fn); fn(pending); return () => listeners.delete(fn); }
function emit() { listeners.forEach(fn => fn(pending)); }

/** Shows the check modal; resolves true when Turnstile + server verification pass. */
export function requestHumanCheck(reason = "", action = "app") {
  if (!SITE_KEY) return Promise.resolve(true);
  if (recentlyVerified()) return Promise.resolve(true);
  if (pending) return pending.promise;
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  pending = { reason, action, promise, finish: (ok) => { const p = pending; pending = null; emit(); p?.resolve(ok); }, resolve };
  emit();
  return promise;
}
