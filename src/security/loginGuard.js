// out13: client-side login lockout with escalating backoff, per email AND per device.
// 5 failed attempts -> 30 s lockout, then 2 min, then 10 min (and 10 min after that).
// Emails are hashed before they touch localStorage. Firebase Auth also throttles on its side.
const PREFIX = "tt-login-guard:";
const THRESHOLD = 5;          // fails before the first lockout (per email)
const DEVICE_THRESHOLD = 10;  // fails across all emails on this device
const STEPS = [30_000, 120_000, 600_000];

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text || "").trim().toLowerCase()) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const keyFor = (email) => `${PREFIX}e:${hash(email)}`;
const DEVICE = `${PREFIX}device`;
function read(key) { try { return JSON.parse(localStorage.getItem(key) || "null") || { fails: 0, level: 0, until: 0 }; } catch { return { fails: 0, level: 0, until: 0 }; } }
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } }

function state(key, now) {
  const s = read(key);
  return { ...s, waitMs: Math.max(0, (s.until || 0) - now) };
}
/** { locked, waitMs, needsHuman } for this email on this device. */
export function loginStatus(email, now = Date.now()) {
  const e = state(keyFor(email), now), d = state(DEVICE, now);
  const waitMs = Math.max(e.waitMs, d.waitMs);
  return { locked: waitMs > 0, waitMs, needsHuman: e.level > 0 || d.level > 0 };
}
function bump(key, threshold, now) {
  const s = read(key);
  s.fails = (s.fails || 0) + 1;
  // After a lockout has been served, every further failure escalates straight away.
  if (s.fails >= threshold || s.level > 0) {
    s.until = now + STEPS[Math.min(s.level || 0, STEPS.length - 1)];
    s.level = Math.min((s.level || 0) + 1, STEPS.length);
    s.fails = 0;
  }
  write(key, s);
}
export function recordLoginFailure(email, now = Date.now()) {
  bump(keyFor(email), THRESHOLD, now);
  bump(DEVICE, DEVICE_THRESHOLD, now);
  return loginStatus(email, now);
}
export function recordLoginSuccess(email) {
  try { localStorage.removeItem(keyFor(email)); } catch { /* ignore */ }
  const d = read(DEVICE); write(DEVICE, { ...d, fails: 0 });
}
export function formatWait(ms) {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s}s`;
}
/** Password reset sends: max 3 per 15 minutes per device. */
export function resetAllowed(now = Date.now()) {
  const key = `${PREFIX}reset`;
  let list = []; try { list = JSON.parse(localStorage.getItem(key) || "[]"); } catch { list = []; }
  list = list.filter(at => now - at < 15 * 60_000);
  if (list.length >= 3) return false;
  list.push(now); try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* ignore */ }
  return true;
}
