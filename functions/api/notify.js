// out16: TrenchTalk push sender (Cloudflare Pages Function, free; no Firebase Blaze plan needed).
//
//   POST /api/notify   Authorization: Bearer <Firebase ID token>
//   body: { kind, targetUid, ref? }
//     kind "follow"         -> users/{target}/followers/{sender} must exist and be new
//     kind "friend_request" -> users/{target}/friendRequestsReceived/{sender}
//     kind "friend_accept"  -> users/{target}/friends/{sender}
//     kind "message"        -> conversations/{ref.conversationId}/messages/{ref.messageId} sent by the caller to target
//     kind "community"      -> users/{target}/notifications/{ref.notificationId} written by the caller
//     kind "test"           -> a test push to your own devices
//
// The caller never supplies the text: title/body/link are built here from the Firestore document that the
// caller's own (rules-checked) write created, so the endpoint can't be used to spam arbitrary messages.
// It respects users/{target}/preferences/notifications and per-community mute settings, sends via FCM HTTP v1
// to every token in users/{target}/pushTokens (web + android), and deletes tokens FCM says are dead.
//
// Secret (Cloudflare Pages > Settings > Variables and Secrets, type "Secret"):
//   FIREBASE_SERVICE_ACCOUNT_JSON  (already used by the old /api/push)  or  FCM_SERVICE_ACCOUNT
// = the whole service-account JSON from Firebase console > Project settings > Service accounts.

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const SITE = "https://www.trenchtalk.live";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const FRESH_MS = 3 * 60 * 1000;          // the source doc must be this new
const MAX_TOKENS = 20;                    // devices per user we deliver to
const KINDS = ["follow", "friend_request", "friend_accept", "message", "community", "post", "test"];
// pref key in users/{uid}/preferences/notifications for each push type
const PREF_KEY = { follow: "follows", friend_request: "friendRequests", friend_accept: "friendRequests", message: "messages",
  community_reply: "replies", community_like: "community", community_mention: "mentions", post_reply: "replies", post_like: "community", test: null };

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// ---------------------------------------------------------------- base64url / crypto helpers (WebCrypto only)
const enc = new TextEncoder();
export function b64url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = ""; for (let i = 0; i < arr.length; i += 1) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64urlDecode(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
const jsonPart = (obj) => b64url(enc.encode(JSON.stringify(obj)));

function pemToPkcs8(pem) {
  const body = String(pem).replace(/-----[^-]+-----/g, "").replace(/\\n/g, "").replace(/\s+/g, "");
  return b64urlDecode(body.replace(/\+/g, "-").replace(/\//g, "_"));
}

/** Signs the OAuth2 JWT assertion for a Google service account (RS256). Exported for tests. */
export async function signServiceAccountJwt(sa, nowSec = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const header = { alg: "RS256", typ: "JWT", ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) };
  const claims = { iss: sa.client_email, sub: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: nowSec, exp: nowSec + 3600,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging" };
  const input = `${jsonPart(header)}.${jsonPart(claims)}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(input));
  return `${input}.${b64url(sig)}`;
}

let cachedAccess = null; // { token, exp, email }
async function googleAccessToken(sa, fetchImpl = fetch) {
  const now = Date.now();
  if (cachedAccess && cachedAccess.email === sa.client_email && cachedAccess.exp - 120000 > now) return cachedAccess.token;
  const assertion = await signServiceAccountJwt(sa);
  const res = await fetchImpl("https://oauth2.googleapis.com/token", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error("Google auth failed");
  cachedAccess = { token: data.access_token, exp: now + (Number(data.expires_in) || 3600) * 1000, email: sa.client_email };
  return data.access_token;
}

// ---------------------------------------------------------------- Firebase ID token verification
let jwksCache = { keys: null, exp: 0 };
async function firebaseKeys(fetchImpl = fetch) {
  if (jwksCache.keys && jwksCache.exp > Date.now()) return jwksCache.keys;
  const res = await fetchImpl(JWKS_URL);
  if (!res.ok) throw new Error("Could not load Firebase keys");
  const { keys } = await res.json();
  const maxAge = Number((/max-age=(\d+)/.exec(res.headers.get("cache-control") || "") || [])[1]) || 3600;
  jwksCache = { keys, exp: Date.now() + Math.min(maxAge, 21600) * 1000 };
  return keys;
}

/** Verifies a Firebase Auth ID token (RS256, iss/aud/exp/iat/sub). Returns the payload or throws. Exported for tests. */
export async function verifyIdToken(idToken, projectId, { keys, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const header = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
  if (header.alg !== "RS256" || !header.kid) throw new Error("bad alg");
  const jwk = (keys || await firebaseKeys()).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("unknown key");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new Error("bad signature");
  if (payload.iss !== `https://securetoken.google.com/${projectId}` || payload.aud !== projectId) throw new Error("wrong project");
  if (!(payload.exp > nowSec - 30) || !(payload.iat <= nowSec + 300)) throw new Error("expired");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) throw new Error("bad sub");
  return payload;
}

// ---------------------------------------------------------------- Firestore REST helpers
export function fromValue(v) {
  if (!v || typeof v !== "object") return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromValue);
  if ("mapValue" in v) return fromFields(v.mapValue.fields || {});
  return undefined;
}
export const fromFields = (fields) => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, fromValue(v)]));
const seg = (s) => encodeURIComponent(s);
const ID = /^[A-Za-z0-9_-]{1,128}$/;

function firestore(projectId, token, fetchImpl = fetch) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const auth = { Authorization: `Bearer ${token}` };
  return {
    async get(path) {
      const res = await fetchImpl(`${base}/${path.map(seg).join("/")}`, { headers: auth });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Firestore ${res.status}`);
      const doc = await res.json();
      return { ...fromFields(doc.fields), _path: doc.name, _createTime: Date.parse(doc.createTime) };
    },
    async list(path, pageSize = MAX_TOKENS) {
      const res = await fetchImpl(`${base}/${path.map(seg).join("/")}?pageSize=${pageSize}`, { headers: auth });
      if (!res.ok) throw new Error(`Firestore ${res.status}`);
      const data = await res.json();
      return (data.documents || []).map((d) => ({ ...fromFields(d.fields), _path: d.name }));
    },
    async remove(name) {
      await fetchImpl(`https://firestore.googleapis.com/v1/${name}`, { method: "DELETE", headers: auth }).catch(() => {});
    },
  };
}

// ---------------------------------------------------------------- rate limiting / de-duplication
// Per-isolate memory plus the colo-local Cache API, so a flood is cut off even across isolates.
const memo = new Map();
async function hit(key, limit, windowSec) {
  const now = Date.now();
  const m = memo.get(key);
  let count = m && m.exp > now ? m.count + 1 : 1;
  try {
    if (typeof caches !== "undefined" && caches.default) {
      const req = new Request(`https://rate.trenchtalk.internal/${encodeURIComponent(key)}`);
      const prev = await caches.default.match(req);
      const prevCount = prev ? Number(await prev.text()) || 0 : 0;
      count = Math.max(count, prevCount + 1);
      await caches.default.put(req, new Response(String(count), { headers: { "Cache-Control": `max-age=${windowSec}` } }));
    }
  } catch { /* cache unavailable: memory only */ }
  memo.set(key, { count, exp: m && m.exp > now ? m.exp : now + windowSec * 1000 });
  if (memo.size > 5000) for (const [k, v] of memo) if (v.exp <= now) memo.delete(k);
  return count <= limit;
}

// ---------------------------------------------------------------- content
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const fresh = (doc, field = "createdAt") => {
  const at = Number(doc?.[field]) || Number(doc?._createTime) || 0;
  return at > 0 && Date.now() - at < FRESH_MS;
};

async function displayName(fs, uid, fallback = "Someone") {
  try { const p = await fs.get(["publicProfiles", uid]); return clip(p?.displayName || p?.username || fallback, 50); }
  catch { return fallback; }
}

/** Works out what to send, or returns { skip: reason }. Exported for tests. */
export async function buildPush(fs, sender, kind, targetUid, ref = {}) {
  if (kind === "test") return { type: "test", title: "Notifications are on", body: "This device will get TrenchTalk alerts.", url: "/?page=notifications", tag: "tt-test" };
  if (kind === "follow") {
    const d = await fs.get(["users", targetUid, "followers", sender]);
    if (!d || !fresh(d)) return { skip: "no-follow" };
    const name = clip(d.displayName || await displayName(fs, sender), 50);
    return { type: "follow", title: "New follower", body: `${name} started following you.`, url: "/?page=notifications", tag: `tt-follow-${sender}` };
  }
  if (kind === "friend_request") {
    const d = await fs.get(["users", targetUid, "friendRequestsReceived", sender]);
    if (!d || d.fromUid !== sender || !fresh(d)) return { skip: "no-request" };
    return { type: "friend_request", title: "Friend request", body: `${clip(d.fromName || "Someone", 50)} sent you a friend request.`, url: "/?page=notifications", tag: `tt-fr-${sender}` };
  }
  if (kind === "friend_accept") {
    const d = await fs.get(["users", targetUid, "friends", sender]);
    if (!d || !fresh(d)) return { skip: "no-friend" };
    return { type: "friend_accept", title: "Friend request accepted", body: `${clip(d.displayName || "Someone", 50)} accepted your friend request.`, url: "/?page=messages", tag: `tt-fa-${sender}` };
  }
  if (kind === "message") {
    const cid = String(ref.conversationId || ""), mid = String(ref.messageId || "");
    if (!/^[A-Za-z0-9_-]{1,260}$/.test(cid) || !ID.test(mid)) return { skip: "bad-ref" };
    const convo = await fs.get(["conversations", cid]);
    const people = Array.isArray(convo?.participants) ? convo.participants : [];
    if (!people.includes(sender) || !people.includes(targetUid)) return { skip: "not-participants" };
    const msg = await fs.get(["conversations", cid, "messages", mid]);
    if (!msg || msg.senderUid !== sender || !fresh(msg)) return { skip: "no-message" };
    const text = msg.text ? clip(msg.text, 140) : msg.attachment ? "Sent an attachment" : "Sent a message";
    return { type: "message", title: clip(msg.senderName || await displayName(fs, sender), 50), body: text, url: "/?page=messages", tag: `tt-dm-${cid}` };
  }
  if (kind === "community") {
    const nid = String(ref.notificationId || "");
    if (!ID.test(nid)) return { skip: "bad-ref" };
    const n = await fs.get(["users", targetUid, "notifications", nid]);
    if (!n || n.fromUid !== sender || !fresh(n)) return { skip: "no-notification" };
    if (!["community_like", "community_reply", "community_mention"].includes(n.type)) return { skip: "bad-type" };
    const cid = String(n.communityId || "");
    const membership = await fs.get(["users", targetUid, "communityMemberships", cid]).catch(() => null);
    if (membership?.notify === "none" || (membership?.notify === "mentions" && n.type === "community_like")) return { skip: "community-muted" };
    let communityName = "";
    try { communityName = clip((await fs.get(["communities", cid]))?.name || "", 40); } catch { /* optional */ }
    const who = await displayName(fs, sender);
    const verb = n.type === "community_reply" ? "replied to your post" : n.type === "community_mention" ? "mentioned you" : "liked your post";
    return { type: n.type, title: communityName || `c/${cid}`, body: `${who} ${verb}${n.text ? `: ${clip(n.text, 90)}` : ""}`,
      url: `/?page=communities&c=${encodeURIComponent(cid)}${n.postId ? `&p=${encodeURIComponent(String(n.postId).slice(0, 64))}` : ""}`, tag: `tt-c-${cid}-${n.postId || nid}` };
  }
  if (kind === "post") {
    // out20: likes / replies on a home-feed post. Same checks as community: the caller wrote it, it is fresh,
    // and the post really belongs to the person we push to.
    const nid = String(ref.notificationId || "");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(nid)) return { skip: "bad-ref" };
    const n = await fs.get(["users", targetUid, "notifications", nid]);
    if (!n || n.fromUid !== sender || !fresh(n)) return { skip: "no-notification" };
    if (!["post_like", "post_reply"].includes(n.type)) return { skip: "bad-type" };
    const pid = String(n.postId || "");
    if (!/^[A-Za-z0-9]{1,64}$/.test(pid)) return { skip: "bad-ref" };
    const post = await fs.get(["posts", pid]).catch(() => null);
    if (!post || post.authorUid !== targetUid) return { skip: "no-post" };
    const who = await displayName(fs, sender);
    const verb = n.type === "post_reply" ? "replied to your post" : "liked your post";
    return { type: n.type, title: n.type === "post_reply" ? "New reply" : "New like", body: `${who} ${verb}${n.text ? `: ${clip(n.text, 90)}` : ""}`,
      url: `/?page=post&id=${encodeURIComponent(pid)}`, tag: `tt-p-${pid}-${n.type}` };
  }
  return { skip: "unknown-kind" };
}

export function allowedByPrefs(prefs, type) {
  if (!prefs) return true;
  if (prefs.enabled === false) return false;
  const key = PREF_KEY[type];
  return !key || prefs[key] !== false;
}

/** FCM HTTP v1 message for one device. Web gets data-only (our service worker draws it); Android gets a real notification. */
export function fcmMessage(device, push) {
  const link = new URL(push.url || "/", SITE).toString();
  const data = { title: push.title, body: push.body, url: push.url || "/", type: push.type, tag: push.tag || "trenchtalk" };
  if (device.platform === "android") {
    return { token: device.token, data,
      notification: { title: push.title, body: push.body },
      android: { priority: "HIGH", ttl: "86400s", collapse_key: push.tag,
        notification: { channel_id: push.type === "message" ? "tt_messages" : "tt_activity", icon: "ic_stat_trenchtalk", color: "#D4FB0C", tag: push.tag, notification_priority: "PRIORITY_HIGH" } } };
  }
  return { token: device.token, data, webpush: { headers: { Urgency: "high", TTL: "86400" }, fcm_options: { link } } };
}

const DEAD = /UNREGISTERED|registration-token-not-registered|NOT_FOUND|Requested entity was not found|not a valid FCM registration token/i;

// ---------------------------------------------------------------- handlers
export async function onRequestGet() { return json({ ok: true, service: "trenchtalk-notify" }); }

export async function onRequestPost({ request, env }) {
  const raw = env?.FCM_SERVICE_ACCOUNT || env?.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return json({ error: "Push is not configured (service account secret missing)." }, 503);
  let sa;
  try { sa = JSON.parse(raw); } catch { return json({ error: "Service account secret is not valid JSON." }, 500); }
  if (!sa.client_email || !sa.private_key) return json({ error: "Service account secret is incomplete." }, 500);
  const projectId = sa.project_id || PROJECT_FALLBACK;

  const origin = request.headers.get("Origin");
  if (origin && !/^https:\/\/(www\.)?trenchtalk\.live$/.test(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return json({ error: "Forbidden origin." }, 403);

  const authz = request.headers.get("Authorization") || "";
  let sender;
  try { sender = (await verifyIdToken(authz.replace(/^Bearer\s+/i, ""), projectId)).sub; }
  catch { return json({ error: "Authentication required." }, 401); }

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  const kind = String(body?.kind || "");
  const targetUid = kind === "test" ? sender : String(body?.targetUid || "");
  if (!KINDS.includes(kind) || !ID.test(targetUid)) return json({ error: "Invalid request." }, 400);
  if (kind !== "test" && targetUid === sender) return json({ ok: true, sent: 0, skipped: "self" });

  // Rate limits: 40 pushes/min per sender, 12/min per sender->target pair, 3 tests/10 min.
  if (!(await hit(`s:${sender}`, 40, 60))) return json({ error: "Slow down." }, 429);
  if (!(await hit(`p:${sender}:${targetUid}`, kind === "test" ? 3 : 12, kind === "test" ? 600 : 60))) return json({ error: "Slow down." }, 429);

  try {
    const fs = firestore(projectId, await googleAccessToken(sa));
    const push = await buildPush(fs, sender, kind, targetUid, body?.ref || {});
    if (push.skip) return json({ ok: true, sent: 0, skipped: push.skip });
    // One push per follow / request / accept pair per hour (stops follow-unfollow spam); others per source doc.
    const dedupeKey = ["follow", "friend_request", "friend_accept"].includes(kind) ? `d:${kind}:${sender}:${targetUid}` : `d:${kind}:${push.tag}:${JSON.stringify(body?.ref || {})}`;
    if (!(await hit(dedupeKey, 1, kind === "message" || kind === "community" || kind === "post" ? 600 : 3600))) return json({ ok: true, sent: 0, skipped: "duplicate" });

    const prefs = await fs.get(["users", targetUid, "preferences", "notifications"]).catch(() => null);
    if (!allowedByPrefs(prefs, push.type)) return json({ ok: true, sent: 0, skipped: "prefs" });

    const devices = (await fs.list(["users", targetUid, "pushTokens"])).filter((d) => typeof d.token === "string" && d.token.length > 20)
      .map((d) => ({ ...d, platform: ["android", "web", "windows", "ios"].includes(d.platform) ? d.platform : "web" }));
    if (!devices.length) return json({ ok: true, sent: 0, skipped: "no-devices" });

    const access = await googleAccessToken(sa);
    const results = await Promise.all(devices.map(async (device) => {
      try {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, { method: "POST",
          headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: fcmMessage(device, push) }) });
        if (res.ok) return { ok: true };
        const err = await res.json().catch(() => ({}));
        const code = JSON.stringify(err?.error?.details || []) + " " + (err?.error?.status || "") + " " + (err?.error?.message || "");
        const dead = res.status === 404 || (DEAD.test(code) && (res.status === 400 || res.status === 404));
        if (dead) await fs.remove(device._path);
        return { ok: false, dead };
      } catch { return { ok: false, dead: false }; }
    }));
    return json({ ok: true, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, pruned: results.filter((r) => r.dead).length });
  } catch (error) {
    console.error("notify failed:", error?.message || error);
    return json({ error: "Push delivery failed." }, 502);
  }
}
