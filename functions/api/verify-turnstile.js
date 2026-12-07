// Cloudflare Pages Function (free plan): POST /api/verify-turnstile
// Verifies a Turnstile token with Cloudflare's siteverify API using the TURNSTILE_SECRET
// environment variable (Cloudflare dashboard → Pages → your project → Settings → Variables and secrets).
// The secret never reaches the browser.
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  if (!env.TURNSTILE_SECRET) return json({ success: false, unconfigured: true });
  let body = {};
  try { body = await request.json(); } catch { return json({ success: false, error: "bad-request" }, 400); }
  const token = typeof body.token === "string" ? body.token : "";
  if (!token || token.length > 2048) return json({ success: false, error: "missing-token" }, 400);
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.append("remoteip", ip);
  form.append("idempotency_key", crypto.randomUUID());
  try {
    const result = await (await fetch(SITEVERIFY, { method: "POST", body: form })).json();
    // Only accept tokens minted for this site (www and bare domain both count). Extra hostnames,
    // e.g. a custom preview domain, can be listed in the optional TURNSTILE_ALLOWED_HOSTS variable
    // (comma-separated). Cloudflare's test keys report "example.com".
    const host = new URL(request.url).hostname.replace(/^www\./, "");
    const extra = String(env.TURNSTILE_ALLOWED_HOSTS || "").split(",").map((h) => h.trim()).filter(Boolean);
    const got = String(result.hostname || "").replace(/^www\./, "");
    const hostOk = !got || got === host || extra.includes(got);
    return json({ success: Boolean(result.success) && hostOk, action: result.action || "", errors: result["error-codes"] || [] });
  } catch {
    return json({ success: false, error: "siteverify-failed" }, 502);
  }
}

export function onRequest() { return json({ success: false, error: "method-not-allowed" }, 405); }
