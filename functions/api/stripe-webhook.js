// Cloudflare Pages Function: POST /api/stripe-webhook
// Verifies Stripe-Signature (HMAC-SHA256) and syncs TrenchTalk Premium status
// to Firestore (publicProfiles/{uid}, users/{uid}, and premiumCodes/{code}).
import { signServiceAccountJwt, fromFields } from "./notify.js";

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const STRIPE_API = "https://api.stripe.com/v1";
const TOLERANCE_SEC = 300; // 5-minute replay window

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

// ---------------- Stripe Signature Verification ----------------
const enc = new TextEncoder();

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

async function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!sigHeader || !secret) return false;
  const parts = sigHeader.split(",").map((s) => s.trim());
  let timestamp = "";
  const v1Sigs = [];
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq);
    const v = part.slice(eq + 1);
    if (k === "t") timestamp = v;
    else if (k === "v1") v1Sigs.push(v);
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || v1Sigs.length === 0) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > TOLERANCE_SEC) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBytes = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  const expected = toHex(sigBytes);
  return v1Sigs.some((sig) => timingSafeEqual(sig, expected));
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
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured.");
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
    async findUidByCustomer(customerId) {
      if (!customerId) return "";
      const res = await fetch(`${base}:runQuery`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: "users" }],
            where: {
              fieldFilter: {
                field: { fieldPath: "stripeCustomerId" },
                op: "EQUAL",
                value: { stringValue: String(customerId) },
              },
            },
            limit: 1,
          },
        }),
      });
      if (!res.ok) return "";
      const rows = await res.json().catch(() => []);
      const docName = rows?.[0]?.document?.name || "";
      return docName ? docName.split("/").pop() : "";
    },
  };
}

async function fetchStripeSubscription(secretKey, subscriptionId) {
  if (!secretKey || !subscriptionId) return null;
  const res = await fetch(`${STRIPE_API}/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

// ---------------- Event Handlers ----------------
async function syncPremiumStatus(fs, uid, {
  untilDate,
  source = "stripe",
  promoCode = "",
  customerId = "",
  subscriptionId = "",
  status = "",
  cancelAtPeriodEnd = false,
  autoRenewAgreedAt = "",
}) {
  const now = new Date();
  const existing = await fs.getDoc("publicProfiles", uid).catch(() => null);
  const isLifetime = existing?.premiumLifetime === true;

  const publicFields = {
    premiumSource: source,
    premiumSince: now,
  };
  if (promoCode) publicFields.premiumCodeUsed = promoCode;
  if (!isLifetime && untilDate !== undefined) {
    publicFields.premiumUntil = untilDate;
  }

  const userFields = {
    ...publicFields,
    ...(customerId ? { stripeCustomerId: customerId } : {}),
    ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
    ...(status ? { stripeSubscriptionStatus: status } : {}),
    stripeCancelAtPeriodEnd: Boolean(cancelAtPeriodEnd),
    ...(autoRenewAgreedAt ? { autoRenewAgreedAt: new Date(autoRenewAgreedAt) } : {}),
  };

  await Promise.all([
    fs.patchDoc("publicProfiles", uid, publicFields),
    fs.patchDoc("users", uid, userFields),
  ]);
}

export async function onRequestPost({ request, env }) {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return json({ ok: false, error: "STRIPE_WEBHOOK_SECRET is not configured." }, 500);
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("Stripe-Signature") || "";
  const valid = await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET);
  if (!valid) {
    return json({ ok: false, error: "Invalid Stripe signature." }, 400);
  }

  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ ok: false, error: "Bad JSON." }, 400); }

  const fs = await getFirestore(env);
  const type = event.type;
  const obj = event.data?.object || {};

  try {
    if (type === "checkout.session.completed") {
      const uid = obj.metadata?.uid || obj.client_reference_id || "";
      if (!uid) return json({ received: true, skipped: "no-uid" });

      const customerId = typeof obj.customer === "string" ? obj.customer : obj.customer?.id || "";
      const subscriptionId = typeof obj.subscription === "string" ? obj.subscription : obj.subscription?.id || "";
      const promoCode = obj.metadata?.promoCode || "";
      const autoRenewAgreedAt = obj.metadata?.autoRenewAgreedAt || "";

      const sub = await fetchStripeSubscription(env.STRIPE_SECRET_KEY, subscriptionId);
      const endSec = sub?.current_period_end || sub?.trial_end || 0;
      const fallbackDays = Number(obj.metadata?.promoDays || (obj.metadata?.plan === "annual" ? 365 : 31));
      const untilDate = endSec > 0 ? new Date(endSec * 1000) : new Date(Date.now() + fallbackDays * 86_400_000);

      await syncPremiumStatus(fs, uid, {
        untilDate,
        source: promoCode ? "code" : "stripe",
        promoCode,
        customerId,
        subscriptionId,
        status: sub?.status || "active",
        cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end),
        autoRenewAgreedAt,
      });

      if (promoCode) {
        const userDoc = await fs.getDoc("users", uid).catch(() => null);
        await fs.patchDoc("premiumCodes", promoCode, {
          redeemedBy: uid,
          redeemedAt: new Date(),
          redeemedUsername: String(userDoc?.username || "").slice(0, 20),
          stripeCheckoutSessionId: obj.id || "",
          stripeSubscriptionId: subscriptionId,
          ...(autoRenewAgreedAt ? { autoRenewAgreedAt: new Date(autoRenewAgreedAt) } : {}),
        }).catch((e) => console.warn("[stripe-webhook] promo patch failed:", e?.message));
      }
    } else if (type === "customer.subscription.updated") {
      const customerId = typeof obj.customer === "string" ? obj.customer : obj.customer?.id || "";
      const uid = obj.metadata?.uid || (await fs.findUidByCustomer(customerId));
      if (!uid) return json({ received: true, skipped: "no-uid" });

      const status = String(obj.status || "");
      const active = status === "active" || status === "trialing";
      const endSec = obj.current_period_end || obj.trial_end || 0;
      const untilDate = active && endSec > 0 ? new Date(endSec * 1000) : (status === "canceled" || status === "unpaid" ? new Date() : undefined);

      await syncPremiumStatus(fs, uid, {
        untilDate,
        source: obj.metadata?.promoCode && status === "trialing" ? "code" : "stripe",
        promoCode: obj.metadata?.promoCode || "",
        customerId,
        subscriptionId: obj.id || "",
        status,
        cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
      });
    } else if (type === "customer.subscription.deleted") {
      const customerId = typeof obj.customer === "string" ? obj.customer : obj.customer?.id || "";
      const uid = obj.metadata?.uid || (await fs.findUidByCustomer(customerId));
      if (!uid) return json({ received: true, skipped: "no-uid" });

      await syncPremiumStatus(fs, uid, {
        untilDate: new Date(),
        source: "stripe",
        customerId,
        subscriptionId: obj.id || "",
        status: "canceled",
        cancelAtPeriodEnd: false,
      });
    } else if (type === "invoice.payment_failed") {
      const customerId = typeof obj.customer === "string" ? obj.customer : obj.customer?.id || "";
      const uid = obj.subscription_details?.metadata?.uid || obj.metadata?.uid || (await fs.findUidByCustomer(customerId));
      if (!uid) return json({ received: true, skipped: "no-uid" });

      await fs.patchDoc("users", uid, {
        stripeSubscriptionStatus: "past_due",
        stripeLastPaymentFailedAt: new Date(),
      });
    }
  } catch (e) {
    console.error("[stripe-webhook] handler error:", type, e?.message);
    return json({ ok: false, error: "Webhook processing failed." }, 500);
  }

  return json({ received: true });
}

export function onRequest() {
  return json({ ok: false, error: "Method not allowed." }, 405);
}
