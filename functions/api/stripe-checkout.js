// Cloudflare Pages Function: POST /api/stripe-checkout
// Creates Stripe Checkout sessions (Monthly/Annual subscriptions + Free-Month Promo Codes with
// mandatory card-on-file auto-renewal) and Stripe Billing Portal sessions.
// Pure fetch to Stripe REST API (no Node SDK required).
import { signServiceAccountJwt, verifyIdToken, fromFields } from "./notify.js";

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const STRIPE_API = "https://api.stripe.com/v1";
const CODE_RE = /^TT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function normalizeCode(input) {
  let s = String(input || "").toUpperCase().replace(/[\s_–—-]+/g, "");
  if (s.startsWith("TT")) s = s.slice(2);
  if (!/^[A-Z0-9]{8}$/.test(s)) return "";
  const code = `TT-${s.slice(0, 4)}-${s.slice(4)}`;
  return CODE_RE.test(code) ? code : "";
}

// ---------------- Firestore REST helpers ----------------
function parseServiceAccount(env) {
  const raw = env.FIREBASE_SERVICE_ACCOUNT_JSON || env.FIREBASE_SERVICE_ACCOUNT || env.FCM_SERVICE_ACCOUNT;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function getAccessToken(sa) {
  const assertion = await signServiceAccountJwt(sa);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token failed (${res.status})`);
  return (await res.json()).access_token;
}

function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === "object") {
    const fields = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function toFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toValue(v);
  }
  return fields;
}

async function getFirestore(env) {
  const sa = parseServiceAccount(env);
  if (!sa) return null;
  const projectId = sa.project_id || env.FIREBASE_PROJECT_ID || PROJECT_FALLBACK;
  const token = await getAccessToken(sa);
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  return {
    async getDoc(col, id) {
      const res = await fetch(`${base}/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, { headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Firestore GET ${res.status}`);
      const doc = await res.json();
      return fromFields(doc.fields || {});
    },
    async patchDoc(col, id, data) {
      const keys = Object.keys(data).filter((k) => data[k] !== undefined);
      const qs = keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join("&");
      const res = await fetch(`${base}/${encodeURIComponent(col)}/${encodeURIComponent(id)}?${qs}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ fields: toFields(data) }),
      });
      if (!res.ok) throw new Error(`Firestore PATCH ${res.status}`);
    },
  };
}

// ---------------- Stripe REST helper ----------------
async function stripePost(secretKey, path, params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") body.append(k, String(v));
  }
  const res = await fetch(`${STRIPE_API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Stripe request failed (${res.status})`);
  }
  return data;
}

// ---------------- Request handler ----------------
export async function onRequestPost({ request, env }) {
  // 1. Authenticate caller with Firebase ID token
  const authHeader = request.headers.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) return json({ ok: false, error: "Please sign in first." }, 401);

  const sa = parseServiceAccount(env);
  const projectId = sa?.project_id || env.FIREBASE_PROJECT_ID || PROJECT_FALLBACK;

  let decoded;
  try {
    decoded = await verifyIdToken(idToken, projectId);
  } catch {
    return json({ ok: false, error: "Session expired. Please sign in again." }, 401);
  }

  const uid = decoded.user_id || decoded.sub;
  const email = decoded.email || "";
  if (!uid) return json({ ok: false, error: "Invalid user token." }, 401);

  let body = {};
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON body." }, 400); }

  const action = String(body.action || "checkout").trim();
  const origin = new URL(request.url).origin;

  // 2. Billing Portal session (manage / cancel subscription)
  if (action === "portal") {
    if (!env.STRIPE_SECRET_KEY) {
      return json({ ok: false, unconfigured: true, error: "Stripe billing isn't configured yet." }, 200);
    }
    const fs = await getFirestore(env).catch(() => null);
    if (!fs) return json({ ok: false, error: "Billing lookup is unavailable right now." }, 503);
    const userDoc = await fs.getDoc("users", uid).catch(() => null);
    const customerId = userDoc?.stripeCustomerId;
    if (!customerId) {
      return json({ ok: false, error: "No active Stripe billing profile found for your account." }, 404);
    }
    try {
      const portal = await stripePost(env.STRIPE_SECRET_KEY, "/billing_portal/sessions", {
        customer: customerId,
        return_url: `${origin}/?premium=portal`,
      });
      return json({ ok: true, url: portal.url });
    } catch (e) {
      return json({ ok: false, error: e?.message || "Could not open billing portal." }, 502);
    }
  }

  // 3. Standard Monthly / Annual subscription checkout
  if (action === "checkout") {
    const plan = body.plan === "annual" ? "annual" : "monthly";
    const priceId = plan === "annual" ? env.STRIPE_PRICE_ANNUAL : env.STRIPE_PRICE_MONTHLY;

    if (!env.STRIPE_SECRET_KEY || !priceId) {
      return json({
        ok: false,
        unconfigured: true,
        error: "Stripe checkout isn't live yet. Add STRIPE_SECRET_KEY and STRIPE_PRICE_MONTHLY / STRIPE_PRICE_ANNUAL in Cloudflare Pages.",
      }, 200);
    }

    const fs = await getFirestore(env).catch(() => null);
    const userDoc = fs ? await fs.getDoc("users", uid).catch(() => null) : null;

    const params = {
      mode: "subscription",
      "line_items[0][price]": priceId,
      "line_items[0][quantity]": "1",
      allow_promotion_codes: "true",
      client_reference_id: uid,
      "metadata[uid]": uid,
      "metadata[plan]": plan,
      "subscription_data[metadata][uid]": uid,
      "subscription_data[metadata][plan]": plan,
      success_url: `${origin}/?premium=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?premium=cancelled`,
    };
    if (userDoc?.stripeCustomerId) params.customer = userDoc.stripeCustomerId;
    else if (email) params.customer_email = email;

    try {
      const session = await stripePost(env.STRIPE_SECRET_KEY, "/checkout/sessions", params);
      return json({ ok: true, url: session.url, sessionId: session.id });
    } catch (e) {
      return json({ ok: false, error: e?.message || "Could not start Stripe checkout." }, 502);
    }
  }

  // 4. Free 1-Month Premium Promo Code with Mandatory Auto-Renewal Agreement
  if (action === "redeem_code") {
    const code = normalizeCode(body.code);
    if (!code) {
      return json({ ok: false, error: "That doesn't look like a TrenchTalk code. Codes look like TT-7K4M-9P2X." }, 400);
    }

    const fs = await getFirestore(env).catch(() => null);
    if (!fs) {
      return json({ ok: false, error: "Code redemption requires FIREBASE_SERVICE_ACCOUNT_JSON on Cloudflare Pages." }, 503);
    }

    const promo = await fs.getDoc("premiumCodes", code).catch(() => null);
    if (!promo) return json({ ok: false, error: "We couldn't find that code. Check it and try again." }, 404);
    if (promo.revoked) return json({ ok: false, error: "This code has been revoked." }, 400);
    if (promo.redeemedBy) {
      return json({
        ok: false,
        error: promo.redeemedBy === uid ? "You've already redeemed this code." : "This code has already been used.",
      }, 400);
    }

    const userDoc = await fs.getDoc("users", uid).catch(() => null);
    const username = String(userDoc?.username || "").slice(0, 20);

    // Lifetime admin codes don't auto-renew — activate immediately in Firestore
    if (promo.isLifetime === true) {
      const now = new Date();
      const fields = {
        premiumLifetime: true,
        premiumSource: "code",
        premiumCodeUsed: code,
        premiumSince: now,
      };
      await Promise.all([
        fs.patchDoc("premiumCodes", code, {
          redeemedBy: uid,
          redeemedAt: now,
          redeemedUsername: username,
        }),
        fs.patchDoc("publicProfiles", uid, fields),
        fs.patchDoc("users", uid, fields),
      ]);
      return json({ ok: true, lifetime: true, code });
    }

    // Timed free promo codes (e.g. 30 days) REQUIRE the auto-renewal agreement & card on file in Stripe
    if (body.autoRenewAgreed !== true) {
      return json({
        ok: false,
        error: "Please tick the auto-renewal agreement checkbox to claim your free Premium period.",
      }, 400);
    }

    if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_MONTHLY) {
      return json({
        ok: false,
        unconfigured: true,
        error: "Stripe isn't configured yet — add STRIPE_SECRET_KEY and STRIPE_PRICE_MONTHLY in Cloudflare Pages to activate auto-renewing free Premium codes.",
      }, 200);
    }

    const trialDays = Math.max(1, Math.min(365, Number(promo.durationDays) || 30));
    const agreedAt = new Date().toISOString();

    const params = {
      mode: "subscription",
      "line_items[0][price]": env.STRIPE_PRICE_MONTHLY,
      "line_items[0][quantity]": "1",
      payment_method_collection: "always",
      "subscription_data[trial_period_days]": String(trialDays),
      client_reference_id: uid,
      "metadata[uid]": uid,
      "metadata[plan]": "monthly",
      "metadata[promoCode]": code,
      "metadata[promoDays]": String(trialDays),
      "metadata[autoRenewAgreed]": "true",
      "metadata[autoRenewAgreedAt]": agreedAt,
      "subscription_data[metadata][uid]": uid,
      "subscription_data[metadata][plan]": "monthly",
      "subscription_data[metadata][promoCode]": code,
      "subscription_data[metadata][autoRenewAgreed]": "true",
      "subscription_data[metadata][autoRenewAgreedAt]": agreedAt,
      "custom_text[submit][message]": `£0.00 due today. After your ${trialDays}-day free Premium period ends, your subscription automatically renews monthly unless you cancel beforehand.`,
      success_url: `${origin}/?premium=success&code=${encodeURIComponent(code)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?premium=cancelled`,
    };
    if (userDoc?.stripeCustomerId) params.customer = userDoc.stripeCustomerId;
    else if (email) params.customer_email = email;

    try {
      const session = await stripePost(env.STRIPE_SECRET_KEY, "/checkout/sessions", params);
      return json({ ok: true, url: session.url, sessionId: session.id, trialDays, code });
    } catch (e) {
      return json({ ok: false, error: e?.message || "Could not start free trial checkout." }, 502);
    }
  }

  return json({ ok: false, error: "Unknown action." }, 400);
}

export function onRequest() {
  return json({ ok: false, error: "Method not allowed." }, 405);
}
