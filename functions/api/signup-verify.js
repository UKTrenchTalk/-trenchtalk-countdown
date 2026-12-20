// Cloudflare Pages Function: POST /api/signup-verify
// Handles pre-signup anti-bot captcha (Turnstile or built-in signed slider challenge)
// and 6-digit email verification codes before a Firebase account is created.
// Pure Web Crypto + Fetch (zero Node-only imports).
import { signServiceAccountJwt, fromFields } from "./notify.js";

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const VERIFIED_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SEND_COOLDOWN_MS = 60 * 1000; // 60 seconds between sends
const MAX_SENDS_PER_HOUR = 6;
const MAX_VERIFY_ATTEMPTS = 5;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

// ---------------- Web Crypto helpers ----------------
const enc = new TextEncoder();

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(String(text)));
  return toHex(digest);
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(message)));
  return toHex(sig);
}

function timingSafeEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

function signingSecret(env) {
  return (
    env.SIGNUP_VERIFY_SECRET ||
    env.TURNSTILE_SECRET ||
    env.STRIPE_WEBHOOK_SECRET ||
    env.FIREBASE_SERVICE_ACCOUNT_JSON ||
    env.FIREBASE_SERVICE_ACCOUNT ||
    "trenchtalk-signup-verify-v1-fallback"
  );
}

function generateSixDigitCode() {
  // Rejection sampling over 32-bit unsigned int to avoid modulo bias
  const limit = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return String(val % 1_000_000).padStart(6, "0");
}

function randomInt(min, max) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return min + (buf[0] % (max - min + 1));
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
  const data = await res.json();
  return data.access_token;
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
    async setDoc(col, id, data) {
      const res = await fetch(`${base}/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ fields: toFields(data) }),
      });
      if (!res.ok) throw new Error(`Firestore PATCH ${res.status}`);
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

// ---------------- Captcha verification ----------------
async function verifyCaptcha(captcha, request, env) {
  if (!captcha || typeof captcha !== "object") {
    return { ok: false, error: "Please complete the human check first." };
  }

  // Path A: Cloudflare Turnstile token
  if (captcha.type === "turnstile") {
    const token = typeof captcha.token === "string" ? captcha.token.trim() : "";
    if (!token || token.length > 2048) return { ok: false, error: "Please complete the captcha check." };
    if (!env.TURNSTILE_SECRET) {
      return { ok: true }; // graceful degrade when Turnstile secret isn't set
    }
    const form = new FormData();
    form.append("secret", env.TURNSTILE_SECRET);
    form.append("response", token);
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) form.append("remoteip", ip);
    form.append("idempotency_key", crypto.randomUUID());
    const res = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!data.success) return { ok: false, error: "Captcha verification failed. Please try again." };
    return { ok: true };
  }

  // Path B: Built-in signed interactive slider challenge (works out of the box with zero external keys)
  if (captcha.type === "slider") {
    const { challengeId, targetX, expiresAt, signature, userX, durationMs } = captcha;
    if (!challengeId || typeof signature !== "string") {
      return { ok: false, error: "Please complete the slide-to-verify check." };
    }
    const exp = Number(expiresAt);
    const target = Number(targetX);
    const pos = Number(userX);
    const dur = Number(durationMs);
    if (!Number.isFinite(exp) || Date.now() > exp) {
      return { ok: false, error: "Human check expired. Please slide to verify again." };
    }
    if (!Number.isFinite(target) || !Number.isFinite(pos) || Math.abs(pos - target) > 8) {
      return { ok: false, error: "Slider didn't align with the target. Please try again." };
    }
    if (!Number.isFinite(dur) || dur < 140) {
      return { ok: false, error: "Please slide the handle smoothly into the target zone." };
    }
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    const expected = await hmacHex(signingSecret(env), `challenge:${challengeId}:${target}:${exp}:${ip}`);
    if (!timingSafeEqual(signature, expected)) {
      return { ok: false, error: "Invalid human check token. Please try again." };
    }
    return { ok: true };
  }

  return { ok: false, error: "Unsupported captcha type." };
}

// ---------------- Email delivery ----------------
function buildEmailContent(code) {
  const subject = `${code} is your TrenchTalk verification code`;
  const text = [
    "Welcome to TrenchTalk!",
    "",
    `Your 6-digit verification code is: ${code}`,
    "",
    "This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.",
  ].join("\n");
  const html = `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#0a0b0d;color:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:460px;margin:0 auto;background:#121418;border:1px solid #242830;border-radius:16px;padding:28px;">
    <div style="font-size:13px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#D4FB0C;margin-bottom:10px;">TRENCHTALK</div>
    <h1 style="margin:0 0 10px;font-size:22px;line-height:1.25;color:#ffffff;">Verify your email</h1>
    <p style="margin:0 0 22px;font-size:14px;line-height:1.5;color:#a5adb8;">Enter this 6-digit code on the signup page to finish creating your TrenchTalk account:</p>
    <div style="background:#0a0b0d;border:1px solid #2c313b;border-radius:12px;padding:18px;text-align:center;font-size:32px;font-weight:800;letter-spacing:8px;color:#D4FB0C;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${code}</div>
    <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#7a8290;">This code expires in 10 minutes. If you didn't try to sign up for TrenchTalk, you can ignore this email.</p>
  </div>
</body>
</html>`;
  return { subject, text, html };
}

async function sendVerificationEmail(env, toEmail, code) {
  const from = (env.EMAIL_FROM || "TrenchTalk <noreply@trenchtalk.live>").trim();
  const { subject, text, html } = buildEmailContent(code);

  // 1. Resend (recommended — free 3,000 emails/month)
  if (env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [toEmail], subject, html, text }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Resend email failed (${res.status}): ${detail.slice(0, 160)}`);
    }
    return { sent: true, provider: "resend" };
  }

  // 2. Brevo (Sendinblue)
  if (env.BREVO_API_KEY) {
    const m = from.match(/^(.*?)\s*<([^>]+)>$/);
    const sender = m ? { name: m[1].trim() || "TrenchTalk", email: m[2].trim() } : { name: "TrenchTalk", email: from };
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender,
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Brevo email failed (${res.status}): ${detail.slice(0, 160)}`);
    }
    return { sent: true, provider: "brevo" };
  }

  // 3. MailChannels (if API key configured)
  if (env.MAILCHANNELS_API_KEY) {
    const m = from.match(/^(.*?)\s*<([^>]+)>$/);
    const fromObj = m ? { name: m[1].trim() || "TrenchTalk", email: m[2].trim() } : { name: "TrenchTalk", email: from };
    const res = await fetch("https://api.mailchannels.net/tx/v1/send", {
      method: "POST",
      headers: {
        "X-Api-Key": env.MAILCHANNELS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: toEmail }] }],
        from: fromObj,
        subject,
        content: [
          { type: "text/plain", value: text },
          { type: "text/html", value: html },
        ],
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`MailChannels email failed (${res.status}): ${detail.slice(0, 160)}`);
    }
    return { sent: true, provider: "mailchannels" };
  }

  return { sent: false, unconfigured: true };
}

// ---------------- Request handler ----------------
export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON body." }, 400); }

  const action = String(body.action || "").trim();
  const secret = signingSecret(env);

  // 1. Issue a signed slider captcha challenge
  if (action === "challenge") {
    const challengeId = crypto.randomUUID();
    const targetX = randomInt(32, 82);
    const expiresAt = Date.now() + CHALLENGE_TTL_MS;
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    const signature = await hmacHex(secret, `challenge:${challengeId}:${targetX}:${expiresAt}:${ip}`);
    return json({ ok: true, challengeId, targetX, expiresAt, signature });
  }

  // 2. Send a 6-digit verification code to the signup email
  if (action === "send_code") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return json({ ok: false, error: "Please enter a valid email address." }, 400);
    }

    const cap = await verifyCaptcha(body.captcha, request, env);
    if (!cap.ok) return json({ ok: false, error: cap.error }, 400);

    const emailHash = await sha256Hex(email);
    const now = Date.now();
    let fs = null;
    try { fs = await getFirestore(env); } catch (e) { console.warn("[signup-verify] Firestore unavailable:", e?.message); }

    let sendCount = 0;
    let windowStart = now;

    if (fs) {
      try {
        const existing = await fs.getDoc("emailVerifications", emailHash);
        if (existing) {
          const lastSent = Number(existing.lastSentAt || 0);
          if (lastSent && now - lastSent < SEND_COOLDOWN_MS) {
            const waitSec = Math.ceil((SEND_COOLDOWN_MS - (now - lastSent)) / 1000);
            return json({ ok: false, error: `Please wait ${waitSec}s before requesting another code.`, retryAfter: waitSec }, 429);
          }
          const prevWindow = Number(existing.windowStart || 0);
          if (prevWindow && now - prevWindow < 3600_000) {
            windowStart = prevWindow;
            sendCount = Number(existing.sendCount || 0);
            if (sendCount >= MAX_SENDS_PER_HOUR) {
              return json({ ok: false, error: "Too many verification codes requested. Please try again in an hour." }, 429);
            }
          }
        }
      } catch (e) {
        console.warn("[signup-verify] Firestore read failed:", e?.message);
      }
    }

    const code = generateSixDigitCode();
    const codeHash = await hmacHex(secret, `code:${emailHash}:${code}`);
    const expiresAt = now + CODE_TTL_MS;

    let mail;
    try {
      mail = await sendVerificationEmail(env, email, code);
    } catch (e) {
      console.error("[signup-verify] email send error:", e?.message);
      return json({ ok: false, error: "Could not send verification email right now. Please try again." }, 502);
    }

    if (mail.unconfigured) {
      return json({
        ok: false,
        unconfigured: true,
        fallbackAllowed: true,
        error: "6-digit email verification isn't configured yet (add RESEND_API_KEY in Cloudflare Pages).",
      }, 200);
    }

    if (fs) {
      try {
        await fs.setDoc("emailVerifications", emailHash, {
          emailHash,
          codeHash,
          expiresAt,
          attempts: 0,
          verified: false,
          lastSentAt: now,
          windowStart,
          sendCount: sendCount + 1,
          updatedAt: new Date(now),
        });
      } catch (e) {
        console.warn("[signup-verify] Firestore write failed:", e?.message);
      }
    }

    const sessionSig = await hmacHex(secret, `session:${emailHash}:${codeHash}:${expiresAt}`);
    const verifySessionToken = `${expiresAt}.${codeHash}.${sessionSig}`;

    return json({
      ok: true,
      expiresInSeconds: Math.round(CODE_TTL_MS / 1000),
      cooldownSeconds: Math.round(SEND_COOLDOWN_MS / 1000),
      verifySessionToken,
    });
  }

  // 3. Verify the 6-digit code before account creation
  if (action === "verify_code") {
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\s+/g, "");
    const verifySessionToken = String(body.verifySessionToken || "").trim();

    if (!EMAIL_RE.test(email)) return json({ ok: false, error: "Invalid email address." }, 400);
    if (!/^\d{6}$/.test(code)) return json({ ok: false, error: "Please enter the 6-digit code from your email." }, 400);

    const emailHash = await sha256Hex(email);
    const candidateHash = await hmacHex(secret, `code:${emailHash}:${code}`);
    const now = Date.now();

    let fs = null;
    try { fs = await getFirestore(env); } catch { /* fallback to stateless token */ }

    let matched = false;

    if (fs) {
      const record = await fs.getDoc("emailVerifications", emailHash).catch(() => null);
      if (record && record.codeHash) {
        if (record.verified) {
          return json({ ok: false, error: "This code has already been used. Request a new code." }, 400);
        }
        if (now > Number(record.expiresAt || 0)) {
          return json({ ok: false, error: "That code has expired. Please request a new one." }, 400);
        }
        const attempts = Number(record.attempts || 0);
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          return json({ ok: false, error: "Too many wrong attempts. Please request a new code." }, 429);
        }
        if (timingSafeEqual(candidateHash, record.codeHash)) {
          matched = true;
          await fs.patchDoc("emailVerifications", emailHash, {
            verified: true,
            verifiedAt: new Date(now),
            updatedAt: new Date(now),
          }).catch(() => {});
        } else {
          await fs.patchDoc("emailVerifications", emailHash, {
            attempts: attempts + 1,
            updatedAt: new Date(now),
          }).catch(() => {});
          const left = Math.max(0, MAX_VERIFY_ATTEMPTS - (attempts + 1));
          return json({
            ok: false,
            error: left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} remaining.` : "Too many wrong attempts. Please request a new code.",
          }, 400);
        }
      }
    }

    // Stateless signed session fallback (if Firestore wasn't available or doc wasn't persisted)
    if (!matched && verifySessionToken) {
      const parts = verifySessionToken.split(".");
      if (parts.length === 3) {
        const [expStr, expectedCodeHash, sig] = parts;
        const exp = Number(expStr);
        const expectedSig = await hmacHex(secret, `session:${emailHash}:${expectedCodeHash}:${exp}`);
        if (Number.isFinite(exp) && now <= exp && timingSafeEqual(sig, expectedSig)) {
          if (timingSafeEqual(candidateHash, expectedCodeHash)) {
            matched = true;
          } else {
            return json({ ok: false, error: "Incorrect verification code. Please check and try again." }, 400);
          }
        } else if (Number.isFinite(exp) && now > exp) {
          return json({ ok: false, error: "That code has expired. Please request a new one." }, 400);
        }
      }
    }

    if (!matched) {
      return json({ ok: false, error: "Verification code not found or expired. Please request a new one." }, 400);
    }

    const verifiedUntil = now + VERIFIED_TTL_MS;
    const verifiedSig = await hmacHex(secret, `verified:${emailHash}:${verifiedUntil}`);
    return json({ ok: true, verifiedToken: `${verifiedUntil}.${verifiedSig}` });
  }

  return json({ ok: false, error: "Unknown action." }, 400);
}

export function onRequest() {
  return json({ ok: false, error: "Method not allowed." }, 405);
}
