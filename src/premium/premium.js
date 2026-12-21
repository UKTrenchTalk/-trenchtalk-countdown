// TC-46: TrenchTalk Premium. Status, perks, limits, codes and admin grants.
// Premium lives on publicProfiles/{uid} (so everyone can see the badge) and is mirrored onto users/{uid}:
//   premiumUntil     Timestamp | null   timed Premium ends here
//   premiumLifetime  bool               never expires
//   premiumSource    "code" | "admin" | "admin_revoke" | "stripe"
//   premiumCodeUsed  "TT-XXXX-XXXX"     last code redeemed
//   premiumSince     Timestamp          when it was last activated/extended
//   premiumBy        uid                admin who granted/revoked (admin grants only)
// firestore.rules only lets a member set these in the same batch that redeems a valid, unused, unrevoked
// premiumCodes/{code} doc, and checks the new expiry against the code's duration. Admins can always set them.
import {
  Timestamp, collection, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, writeBatch,
} from "firebase/firestore";
import { db } from "../firebase.js";

// Prices are grossed up so UK Stripe card + Billing fees still leave £10 / £100 net.
export const PLANS = {
  monthly: { id: "monthly", label: "Monthly", gbp: "£10.49", usd: "$13.49", per: "month", note: "Billed monthly · cancel anytime",
    url: String(import.meta.env.VITE_STRIPE_PREMIUM_MONTHLY_URL || import.meta.env.VITE_STRIPE_PREMIUM_URL || "").trim() },
  annual: { id: "annual", label: "Annual", gbp: "£102.49", usd: "$131.99", per: "year", note: "Save over £23 a year vs monthly", perMonth: "£8.54",
    url: String(import.meta.env.VITE_STRIPE_PREMIUM_ANNUAL_URL || "").trim() },
};
export const PRICE_GBP = PLANS.monthly.gbp;
export const PRICE_USD = PLANS.monthly.usd;

const DAY = 86_400_000;
export const millis = (v) => (v?.toMillis ? v.toMillis() : v instanceof Date ? v.getTime() : typeof v === "number" ? v : v?.seconds ? v.seconds * 1000 : 0);

// TC-100: master switch for TrenchTalk Premium. false = Premium is disabled for now: every member gets
// every Premium feature, and all upgrade / paywall / billing UI is hidden. Stripe checkout, webhook and
// codes stay in the repo. To bring Premium back, set this to true AND restore the Premium checks in
// firebase/firestore.rules (see the TC-100 comments there), then publish the rules.
export const PREMIUM_ENABLED = false;

/** Real paid/granted Premium status (drives the subscriber spark badge and admin views). */
export function isPremiumActive(p, now = Date.now()) {
  if (!p) return false;
  if (p.premiumLifetime === true) return true;
  return millis(p.premiumUntil) > now;
}
export function premiumStatus(p, now = Date.now()) {
  if (!p) return { active: false };
  if (p.premiumLifetime === true) return { active: true, lifetime: true, source: p.premiumSource || "", code: p.premiumCodeUsed || "" };
  const until = millis(p.premiumUntil);
  return { active: until > now, lifetime: false, until, expired: until > 0 && until <= now, source: p.premiumSource || "", code: p.premiumCodeUsed || "" };
}
/** Can this member use Premium features? Everyone can while Premium is disabled. */
export function hasPremiumAccess(p, now = Date.now()) {
  return !PREMIUM_ENABLED || isPremiumActive(p, now);
}
export const sourceLabel = (s) => ({ code: "Redeemed with a Premium code", admin: "Granted by the TrenchTalk team", stripe: "Card subscription" }[s] || "Active");

/* ---------------- limits ---------------- */
export const LIMITS = {
  free: { postChars: 1000, postMedia: 2, watchlist: 3, uploadEdge: 1600, uploadBytes: 8 * 1024 * 1024 },
  premium: { postChars: 2000, postMedia: 4, watchlist: 500, uploadEdge: 4096, uploadBytes: 10 * 1024 * 1024 },
};
export const limitsFor = (premium) => (premium ? LIMITS.premium : LIMITS.free);

/* ---------------- cosmetics: which ones are Premium-only ---------------- */
export const PREMIUM_COSMETICS = {
  decoration: new Set([
    "rainbow", "flame", "diamond", "orbit", "halo", "crown", "rocket", "aurora", "holo", "goldcrest",
    "cyberhalo", "angelwings", "devilhorns", "liquidgold", "plasmavortex", "neoncrown", "saturnrings", "voidportal", "diamondlaurel", "phoenixaura",
  ]),
  profileEffect: new Set([
    "confetti", "embers", "pump", "matrix", "aurora", "gold", "prism",
    "cybergrid", "neonrain", "holowave", "lasergrid", "vortex", "radar", "plasma", "diamonddust", "lava", "eclipse",
  ]),
  nameStyle: new Set([
    "neon", "gold", "chrome", "rainbow", "glitch", "aurora", "holo", "molten",
    "cyberpunk", "vaporwave", "rosegold", "diamond", "inferno", "nebula", "royal", "electric", "phantom", "solarpunk",
  ]),
  bannerGradient: new Set(["aurora", "neon", "gold", "candy", "liveaurora", "liveholo", "livegold"]),
  themePreset: new Set([
    "sunset", "ocean", "royal", "ember", "gold", "candy",
    "cyberpunk", "obsidian", "crimson", "vapor", "nebula", "rosegold", "amethyst", "volcano",
  ]),
};
/** Brand-new cosmetics made only for Premium (shown with a "New" tag). */
export const PREMIUM_NEW = new Set(["aurora", "holo", "goldcrest", "prism", "molten", "liveaurora", "liveholo", "livegold"]);
export const isPremiumCosmetic = (kind, id) => Boolean(PREMIUM_COSMETICS[kind]?.has(id));

/** Strip Premium-only looks from a profile whose Premium isn't active (expired members fall back to free looks). */
export function gateCosmetics(p) {
  if (!p || hasPremiumAccess(p)) return p;
  let out = p;
  for (const kind of ["decoration", "profileEffect", "nameStyle", "bannerGradient"]) {
    if (p[kind] && PREMIUM_COSMETICS[kind].has(p[kind])) { if (out === p) out = { ...p }; out[kind] = "none"; }
  }
  if (p.featuredCoin || p.pinnedPostId) { if (out === p) out = { ...p }; out.featuredCoin = null; out.pinnedPostId = ""; }
  return out;
}

/* ---------------- codes ---------------- */
// 32 unambiguous symbols (no O/0/I/1): 8 random characters = 40 bits per code.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_RE = /^TT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
export function generateCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => CODE_ALPHABET[b & 31]); // 256 % 32 == 0, so no modulo bias
  return `TT-${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
}
/** Case-insensitive, trims, tolerates missing dashes/spaces and the "TT" prefix. Returns "" if it can't be a code. */
export function normalizeCode(input) {
  let s = String(input || "").toUpperCase().replace(/[\s_–—-]+/g, "");
  if (s.startsWith("TT")) s = s.slice(2);
  if (!/^[A-Z0-9]{8}$/.test(s)) return "";
  const code = `TT-${s.slice(0, 4)}-${s.slice(4)}`;
  return CODE_RE.test(code) ? code : "";
}
export const DURATION_PRESETS = [
  [7, "7 days"], [30, "30 days (1 month)"], [90, "90 days (3 months)"], [180, "180 days (6 months)"], [365, "365 days (1 year)"], [0, "Lifetime"],
];
export const durationLabel = (c) => (c?.isLifetime ? "Lifetime" : `${c?.durationDays} day${c?.durationDays === 1 ? "" : "s"}`);

const profRef = (uid) => doc(db, "publicProfiles", uid);
const userRef = (uid) => doc(db, "users", uid);

/** New expiry for a timed code/grant: extends from the current expiry if Premium is still running. */
export function extendFrom(current, days, now = Date.now()) {
  const base = Math.max(now, millis(current?.premiumUntil));
  return base + days * DAY;
}

function friendlyRedeemError(e) {
  const m = String(e?.code || e?.message || "");
  if (/permission|denied/i.test(m)) return "That code can't be redeemed. It may have just been used or revoked.";
  if (/unavailable|network|offline/i.test(m)) return "Couldn't reach TrenchTalk. Check your connection and try again.";
  return e?.message || "Couldn't redeem that code. Try again.";
}

/**
 * Redeem a code for the signed-in member. One atomic batch:
 *   premiumCodes/{code}  redeemedBy = me, redeemedAt = server time
 *   publicProfiles/{me}  premiumUntil / premiumLifetime (+ source, code, since)
 *   users/{me}           the same fields (mirror)
 */
export async function redeemCode(user, profile, input) {
  if (!user?.uid) throw new Error("Log in to redeem a code.");
  const code = normalizeCode(input);
  if (!code) throw new Error("That doesn't look like a TrenchTalk code. Codes look like TT-7K4M-9P2X.");
  const ref = doc(db, "premiumCodes", code);
  let snap;
  try { snap = await getDoc(ref); } catch (e) { throw new Error(friendlyRedeemError(e)); }
  if (!snap.exists()) throw new Error("We couldn't find that code. Check it and try again.");
  const c = snap.data();
  if (c.revoked) throw new Error("This code has been revoked.");
  if (c.redeemedBy) throw new Error(c.redeemedBy === user.uid ? "You've already redeemed this code." : "This code has already been used.");
  const pub = await getDoc(profRef(user.uid)).catch(() => null);
  if (!pub?.exists()) {
    // Older accounts may not have a public profile yet: create the minimal one the rules allow first.
    await setDoc(profRef(user.uid), { uid: user.uid, username: String(profile?.username || "").slice(0, 20) }, { merge: true });
  }
  const current = pub?.exists() ? pub.data() : {};
  const fields = { premiumSource: "code", premiumCodeUsed: code, premiumSince: serverTimestamp() };
  let untilMs = 0;
  if (c.isLifetime) fields.premiumLifetime = true;
  else { untilMs = extendFrom(current, Number(c.durationDays) || 0); fields.premiumUntil = Timestamp.fromMillis(untilMs); }
  const batch = writeBatch(db);
  batch.update(ref, { redeemedBy: user.uid, redeemedAt: serverTimestamp(), redeemedUsername: String(profile?.username || current.username || "").slice(0, 20) });
  batch.update(profRef(user.uid), fields);
  batch.set(userRef(user.uid), mirrorOf(current, fields, untilMs), { merge: true });
  try { await batch.commit(); } catch (e) { throw new Error(friendlyRedeemError(e)); }
  return { code, lifetime: Boolean(c.isLifetime), until: untilMs, days: Number(c.durationDays) || 0, alreadyLifetime: current.premiumLifetime === true };
}

// users/{uid} must hold exactly what publicProfiles/{uid} will hold after the batch (rules compare them).
function mirrorOf(current, fields, untilMs) {
  const keys = ["premiumUntil", "premiumLifetime", "premiumSource", "premiumCodeUsed", "premiumSince", "premiumBy"];
  const out = {};
  for (const k of keys) {
    if (k in fields) out[k] = fields[k];
    else if (current[k] !== undefined) out[k] = current[k];
  }
  if (untilMs && !("premiumUntil" in fields)) out.premiumUntil = Timestamp.fromMillis(untilMs);
  return out;
}

/* ---------------- admin ---------------- */
function audit(batch, actorUid, action, fields = {}) {
  const entry = { actorUid, action, at: serverTimestamp() };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== "") entry[k] = String(v).slice(0, k === "details" ? 600 : 200);
  batch.set(doc(collection(db, "adminAudit")), entry);
}

/** Create 1–10 codes. days = 0 means lifetime. */
export async function createCodes(actor, { days, note = "", count = 1 }) {
  const lifetime = Number(days) === 0;
  const d = lifetime ? 0 : Math.round(Number(days));
  if (!lifetime && !(d >= 1 && d <= 3650)) throw new Error("Pick between 1 and 3650 days.");
  const n = Math.min(10, Math.max(1, Math.round(Number(count) || 1)));
  const codes = new Set();
  while (codes.size < n) codes.add(generateCode());
  const batch = writeBatch(db);
  for (const code of codes) {
    batch.set(doc(db, "premiumCodes", code), {
      code, durationDays: d, isLifetime: lifetime, note: String(note || "").trim().slice(0, 120),
      createdBy: actor.uid, createdByUsername: String(actor.username || "").slice(0, 20), createdAt: serverTimestamp(),
      redeemedBy: null, redeemedAt: null, redeemedUsername: "", revoked: false,
    });
  }
  audit(batch, actor.uid, "premium_codes_create", { targetType: "premium", details: `${n} × ${lifetime ? "Lifetime" : `${d} days`}${note ? ` · ${String(note).slice(0, 200)}` : ""}` });
  await batch.commit();
  return [...codes];
}

export async function revokeCode(actorUid, code) {
  const batch = writeBatch(db);
  batch.update(doc(db, "premiumCodes", code), { revoked: true, revokedBy: actorUid, revokedAt: serverTimestamp() });
  audit(batch, actorUid, "premium_code_revoke", { targetType: "premium", targetId: code });
  await batch.commit();
}

export const watchCodes = (cb) => onSnapshot(
  query(collection(db, "premiumCodes"), orderBy("createdAt", "desc"), limit(300)),
  (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })), null), (error) => cb([], error));

/** Admin grant: days > 0 extends from the current expiry, days = 0 is lifetime. */
export async function grantPremium(actorUid, targetUid, current, days) {
  const lifetime = Number(days) === 0;
  const fields = { premiumSource: "admin", premiumBy: actorUid, premiumSince: serverTimestamp() };
  let untilMs = 0;
  if (lifetime) fields.premiumLifetime = true;
  else { untilMs = extendFrom(current, Number(days)); fields.premiumUntil = Timestamp.fromMillis(untilMs); }
  const batch = writeBatch(db);
  batch.update(profRef(targetUid), fields);
  batch.set(userRef(targetUid), mirrorOf(current || {}, fields, untilMs), { merge: true });
  audit(batch, actorUid, "premium_grant", { targetUid, targetType: "user", details: lifetime ? "Lifetime Premium" : `${days} days of Premium (until ${new Date(untilMs).toLocaleDateString()})` });
  await batch.commit();
}

export async function revokePremium(actorUid, targetUid, current) {
  const fields = { premiumLifetime: false, premiumUntil: null, premiumSource: "admin_revoke", premiumBy: actorUid, premiumSince: serverTimestamp() };
  const batch = writeBatch(db);
  batch.update(profRef(targetUid), fields);
  batch.set(userRef(targetUid), mirrorOf(current || {}, fields, 0), { merge: true });
  audit(batch, actorUid, "premium_revoke", { targetUid, targetType: "user", details: "Premium removed" });
  await batch.commit();
}

/* ---------------- open the Premium page from anywhere ---------------- */
export function openPremium(focus = "") {
  if (!PREMIUM_ENABLED) return; // TC-100: no Premium page while Premium is disabled
  try { window.dispatchEvent(new CustomEvent("tt:open-premium", { detail: { focus } })); } catch { /* ignore */ }
}

/* ---------------- Stripe Checkout & Billing Portal ---------------- */
async function callStripeEndpoint(user, payload) {
  if (!user || typeof user.getIdToken !== "function") {
    throw new Error("Please sign in to continue.");
  }
  const idToken = await user.getIdToken();
  const res = await fetch("/api/stripe-checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (data.unconfigured) return data;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "Could not reach Stripe billing. Please try again.");
  }
  return data;
}

export function startStripeCheckout(user, plan = "monthly") {
  return callStripeEndpoint(user, { action: "checkout", plan });
}

export function startPromoCheckout(user, code, autoRenewAgreed) {
  const normalized = normalizeCode(code);
  if (!normalized) throw new Error("That doesn't look like a TrenchTalk code. Codes look like TT-7K4M-9P2X.");
  return callStripeEndpoint(user, { action: "redeem_code", code: normalized, autoRenewAgreed: Boolean(autoRenewAgreed) });
}

export function openStripePortal(user) {
  return callStripeEndpoint(user, { action: "portal" });
}
