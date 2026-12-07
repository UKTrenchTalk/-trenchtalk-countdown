// out13: spot bot-like behaviour on this device and ask for a human check (Turnstile).
// Signals: bursts of follows / friend requests, and repeated identical or near-identical
// posts or messages. Nothing here is sent anywhere; it only decides when to show the check.
import { requestHumanCheck, humanCheckAvailable, recentlyVerified } from "./turnstile.js";

const BURSTS = {
  follow: { max: 12, windowMs: 60_000 },
  friendRequest: { max: 6, windowMs: 120_000 },
  post: { max: 8, windowMs: 120_000 },
  message: { max: 25, windowMs: 60_000 }
};
const events = new Map();      // kind -> [timestamps]
const recentText = new Map();  // scope -> [{ norm, grams, at }]
const DUP_WINDOW = 10 * 60_000;

export function normalizeText(text) {
  return String(text || "").toLowerCase().normalize("NFKD")
    .replace(/https?:\/\/\S+/g, "link").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}
function trigrams(norm) {
  const s = ` ${norm} `; const out = new Set();
  for (let i = 0; i < s.length - 2; i += 1) out.add(s.slice(i, i + 3));
  return out;
}
export function similarity(a, b) {
  if (!a.size && !b.size) return 1;
  let both = 0; for (const g of a) if (b.has(g)) both += 1;
  return both / (a.size + b.size - both);
}

/** Records an action; true when it looks like a burst. */
export function noteBurst(kind, now = Date.now()) {
  const rule = BURSTS[kind]; if (!rule) return false;
  const list = (events.get(kind) || []).filter(at => now - at < rule.windowMs);
  list.push(now); events.set(kind, list);
  return list.length > rule.max;
}
/** Records a post/message; true when it's the 3rd (or more) near-identical one in 10 minutes. */
export function noteDuplicate(scope, text, now = Date.now()) {
  const norm = normalizeText(text);
  if (norm.length < 4) return false; // "gm", "lol", emoji: fine to repeat
  const grams = trigrams(norm);
  const list = (recentText.get(scope) || []).filter(item => now - item.at < DUP_WINDOW);
  const similar = list.filter(item => item.norm === norm || similarity(item.grams, grams) >= 0.85).length;
  list.push({ norm, grams, at: now }); recentText.set(scope, list.slice(-20));
  return similar >= 2;
}

/**
 * Call before a follow / friend request / post / message. Resolves when it's fine to continue;
 * throws { code: "human-check" } if the person fails or closes the check.
 */
export async function guardHuman(kind, text = null) {
  const burst = noteBurst(kind);
  const dup = text != null && noteDuplicate(kind === "message" ? "message" : "post", text);
  if (!burst && !dup) return;
  if (!humanCheckAvailable() || recentlyVerified()) return; // no site key configured, or passed recently
  const ok = await requestHumanCheck(dup ? "You've sent the same thing a few times." : "You're going a bit fast.");
  if (!ok) { const error = new Error("Please complete the quick human check to continue."); error.code = "human-check"; throw error; }
}

export const __test = { reset: () => { events.clear(); recentText.clear(); } };
