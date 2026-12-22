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
const KINDS = ["follow", "friend_request", "friend_accept", "message", "community", "post", "mention", "test"];
// pref key in users/{uid}/preferences/notifications for each push type
const PREF_KEY = { follow: "follows", friend_request: "friendRequests", friend_accept: "friendRequests", message: "messages",
  community_reply: "replies", community_like: "community", community_mention: "mentions", mention: "mentions", post_reply: "replies", post_like: "community", test: null };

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
    async list(path, pageSize = MAX_TOKENS, pageToken = "") {
      const res = await fetchImpl(`${base}/${path.map(seg).join("/")}?pageSize=${pageSize}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, { headers: auth });
      if (!res.ok) throw new Error(`Firestore ${res.status}`);
      const data = await res.json();
      const docs = (data.documents || []).map((d) => ({ ...fromFields(d.fields), _path: d.name, _id: String(d.name).split("/").pop() }));
      docs.nextPageToken = data.nextPageToken || "";
      return docs;
    },
    // TC-103: server-only writes (pushQueue / pushSweep are closed to clients in the rules).
    async set(path, obj) {
      const res = await fetchImpl(`${base}/${path.map(seg).join("/")}`, { method: "PATCH",
        headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ fields: toFields(obj) }) });
      if (!res.ok) throw new Error(`Firestore write ${res.status}`);
    },
    async create(path, obj) {
      const res = await fetchImpl(`${base}/${path.map(seg).join("/")}?currentDocument.exists=false`, { method: "PATCH",
        headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ fields: toFields(obj) }) });
      return res.ok;
    },
    async remove(name) {
      await fetchImpl(`https://firestore.googleapis.com/v1/${name}`, { method: "DELETE", headers: auth }).catch(() => {});
    },
  };
}

export function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === "object") return { mapValue: { fields: toFields(v) } };
  return { nullValue: null };
}
export const toFields = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toValue(v)]));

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
  if (kind === "mention") {
    // TC-103: @mentions (coin Global Chat, community rooms, DMs / group chats). Previously these only wrote an
    // in-app notification and never sent a push. Same checks: the caller wrote it and it is fresh.
    const nid = String(ref.notificationId || "");
    if (!ID.test(nid)) return { skip: "bad-ref" };
    const n = await fs.get(["users", targetUid, "notifications", nid]);
    if (!n || n.fromUid !== sender || n.type !== "mention" || !fresh(n)) return { skip: "no-notification" };
    const title = `${clip(n.fromName || (n.fromUsername ? `@${n.fromUsername}` : "") || await displayName(fs, sender), 50)} mentioned you`;
    let where = "in your DMs";
    if (n.surface === "post") where = "in a comment"; // TC-104
    else if (n.surface === "coin") where = `in $${clip(n.coinSymbol || "coin", 24)} chat`;
    else if (n.surface === "community") where = `in c/${clip(n.communityId || "", 32)}${n.channelName ? ` · #${clip(n.channelName, 40)}` : ""}`;
    if (n.surface === "community" && n.communityId) {
      const membership = await fs.get(["users", targetUid, "communityMemberships", String(n.communityId)]).catch(() => null);
      if (membership?.notify === "none") return { skip: "community-muted" };
    }
    return { type: "mention", title, body: `${where}${n.text ? `: “${clip(n.text, 90)}”` : ""}`,
      url: `/?page=mention&id=${encodeURIComponent(nid)}`, tag: `tt-mention-${nid}` };
  }
  if (kind === "post") {
    // out20: likes / replies on a home-feed post. Same checks as community: the caller wrote it, it is fresh,
    // and the post really belongs to the person we push to.
    const nid = String(ref.notificationId || "");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(nid)) return { skip: "bad-ref" };
    const n = await fs.get(["users", targetUid, "notifications", nid]);
    if (!n || n.fromUid !== sender || !fresh(n)) return { skip: "no-notification" };
    if (!["post_like", "post_reply"].includes(n.type)) return { skip: "bad-type" };
    // TC-104: a reply to a comment notifies that comment's author (replyToId set), not necessarily the post author.
    const pid = String(n.postId || "");
    if (!/^[A-Za-z0-9]{1,64}$/.test(pid)) return { skip: "bad-ref" };
    const post = await fs.get(["posts", pid]).catch(() => null);
    if (!post) return { skip: "no-post" };
    const rid = String(n.replyToId || "");
    const toComment = n.type === "post_reply" && /^[A-Za-z0-9]{1,64}$/.test(rid);
    if (toComment) {
      const c = await fs.get(["posts", pid, "replies", rid]).catch(() => null);
      if (!c || c.authorUid !== targetUid) return { skip: "no-comment" };
    } else if (post.authorUid !== targetUid) return { skip: "no-post" };
    const who = await displayName(fs, sender);
    const verb = n.type === "post_reply" ? (toComment ? "replied to your comment" : "replied to your post") : "liked your post";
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

// ---------------------------------------------------------------- TC-103: delivery + unacknowledged resend queue
//
// Every push that /api/notify sends (except tests) is recorded in pushQueue/{id} (server-only). The recipient's app
// acknowledges it by reading the source (notification read:true, DM read receipt, opening Alerts) or by tapping the
// push (pushAcks/{id}). sweep() runs at most once a minute, driven by any signed-in client that is using the app:
//   - first send failed on every device  -> retry after ~2 minutes
//   - still unacknowledged after 5 min    -> resend #1
//   - still unacknowledged after 30 min   -> resend #2, then stop (max 2 resends, never more)
// Queue entries are removed once acknowledged, finished, or older than 24h.
const MIN = 60 * 1000;
const RETRY_FAILED_MS = 2 * MIN;
const RESEND_AFTER_MS = [5 * MIN, 30 * MIN];   // measured from createdAt
const MAX_RESENDS = 2;
const QUEUE_TTL_MS = 24 * 60 * MIN;
const SWEEP_EVERY_MS = MIN;
const SWEEP_MAX_DOCS = 300;
const SWEEP_MAX_SENDS = 60;

async function devicesOf(fs, uid) {
  return (await fs.list(["users", uid, "pushTokens"], 100)).filter((d) => typeof d.token === "string" && d.token.length > 20)
    .map((d) => ({ ...d, platform: ["android", "web", "windows", "ios"].includes(d.platform) ? d.platform : "web" }));
}

async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Sends one push to every device. Transient FCM failures (429 / 5xx / network) are retried up to twice. */
export async function deliver(fs, devices, push, projectId, sa, fetchImpl = fetch) {
  const access = await googleAccessToken(sa, fetchImpl);
  return Promise.all(devices.map(async (device) => {
    let last = { ok: false, dead: false };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt) await new Promise((r) => setTimeout(r, 400 * attempt));
      try {
        const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, { method: "POST",
          headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message: fcmMessage(device, push) }) });
        if (res.ok) return { ok: true };
        const err = await res.json().catch(() => ({}));
        const code = JSON.stringify(err?.error?.details || []) + " " + (err?.error?.status || "") + " " + (err?.error?.message || "");
        const dead = res.status === 404 || (DEAD.test(code) && (res.status === 400 || res.status === 404));
        if (dead) { await fs.remove(device._path); return { ok: false, dead: true }; }
        last = { ok: false, dead: false, status: res.status };
        if (!(res.status === 429 || res.status >= 500)) return last;   // permanent error: don't retry
      } catch { last = { ok: false, dead: false, status: 0 }; }
    }
    return last;
  }));
}

const refKey = (ref) => JSON.stringify(Object.keys(ref || {}).sort().map((k) => [k, String(ref[k])]));

async function enqueue(fs, { kind, sender, targetUid, ref, push, results }) {
  if (kind === "test") return;
  const now = Date.now();
  const id = await sha256hex(`${kind}|${sender}|${targetUid}|${refKey(ref)}`);
  const sent = results.filter((r) => r.ok).length;
  const allFailed = results.length > 0 && sent === 0 && results.some((r) => !r.dead);
  const cleanRef = Object.fromEntries(Object.entries(ref || {}).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v.slice(0, 300)]));
  await fs.create(["pushQueue", id], {
    kind, senderUid: sender, targetUid, ref: cleanRef,
    title: String(push.title).slice(0, 80), body: String(push.body).slice(0, 200), url: String(push.url || "/").slice(0, 300),
    type: String(push.type), tag: String(push.tag || "trenchtalk").slice(0, 120),
    createdAt: now, lastSentAt: sent ? now : 0, firstSent: sent > 0, devices: results.length, sent,
    resendCount: 0, attempts: 1,
    nextCheckAt: allFailed || !results.length ? now + RETRY_FAILED_MS : now + RESEND_AFTER_MS[0],
  });
}

/** Has the recipient acknowledged what this push was about? */
export async function acknowledged(fs, q) {
  const t = q.targetUid, ref = q.ref || {};
  if (q.acked === true) return true;
  // tapped the system notification
  const ack = await fs.get(["users", t, "pushAcks", q._id]).catch(() => null);
  if (ack) return true;
  const presence = await fs.get(["users", t, "notificationAcks", "seen"]).catch(() => null);
  const tapped = await fs.get(["users", t, "notificationAcks", "opened"]).catch(() => null);
  if (tapped && Number(tapped.at) >= (Number(q.createdAt) || 0) && tapped.tag && tapped.tag === q.tag) return true;
  const created = Number(q.createdAt) || 0;
  if (q.kind === "message") {
    const cid = String(ref.conversationId || ""), mid = String(ref.messageId || "");
    if (!cid) return false;
    if (mid) {
      const m = await fs.get(["conversations", cid, "messages", mid]).catch(() => null);
      if (!m) return true;                                   // deleted: nothing left to acknowledge
      if (Array.isArray(m.readBy) && m.readBy.includes(t)) return true;
    }
    // opened that conversation (its unread counter was cleared) after the push
    const inboxId = cid.includes("_") && cid.split("_").length === 2 && cid.split("_").includes(t) ? cid.split("_").find((x) => x !== t) || t : cid;
    const inbox = await fs.get(["users", t, "conversations", inboxId]).catch(() => null);
    if (inbox && !(Number(inbox.unreadCount) > 0)) return true;
    return false;
  }
  if (["community", "post", "mention"].includes(q.kind)) {
    const nid = String(ref.notificationId || "");
    if (!nid) return false;
    const n = await fs.get(["users", t, "notifications", nid]).catch(() => null);
    if (!n || n.read === true) return true;
    return false;
  }
  if (q.kind === "friend_request") {
    const d = await fs.get(["users", t, "friendRequestsReceived", q.senderUid]).catch(() => null);
    if (!d) return true;                                     // accepted / declined
  }
  // follows, friend requests, friend accepts: acknowledged by opening the Alerts page after the push
  return !!(presence && Number(presence.alertsAt) >= created);
}

async function sweep(fs, projectId, sa, force = false) {
  const now = Date.now();
  const lock = await fs.get(["pushSweep", "state"]).catch(() => null);
  if (lock && now - (Number(lock.lastRunAt) || 0) < SWEEP_EVERY_MS && !force) return { skipped: "recent" };
  await fs.set(["pushSweep", "state"], { lastRunAt: now }).catch(() => {});
  const stats = { checked: 0, acked: 0, resent: 0, retried: 0, expired: 0 };
  let token = ""; let sends = 0;
  do {
    const docs = await fs.list(["pushQueue"], 300, token);
    token = docs.nextPageToken;
    for (const q of docs) {
      if (stats.checked >= SWEEP_MAX_DOCS || sends >= SWEEP_MAX_SENDS) { token = ""; break; }
      stats.checked += 1;
      const path = q._path;
      const created = Number(q.createdAt) || 0;
      try {
        if (!created || now - created > QUEUE_TTL_MS) { await fs.remove(path); stats.expired += 1; continue; }
        if (now < (Number(q.nextCheckAt) || 0)) continue;
        if (await acknowledged(fs, q)) { await fs.remove(path); stats.acked += 1; continue; }
        const resends = Number(q.resendCount) || 0;
        const firstSent = q.firstSent === true;
        // Decide whether this check is a "failed first send" retry (doesn't use up a resend) or a resend.
        const retryOnly = !firstSent && (Number(q.attempts) || 1) < 3;
        if (!retryOnly && resends >= MAX_RESENDS) { await fs.remove(path); stats.expired += 1; continue; }
        const prefs = await fs.get(["users", q.targetUid, "preferences", "notifications"]).catch(() => null);
        if (!allowedByPrefs(prefs, q.type)) { await fs.remove(path); continue; }
        const devices = await devicesOf(fs, q.targetUid);
        let sent = 0;
        if (devices.length) {
          sends += 1;
          const results = await deliver(fs, devices, { title: q.title, body: q.body, url: q.url, type: q.type, tag: q.tag }, projectId, sa);
          sent = results.filter((r) => r.ok).length;
        }
        const next = { ...q, attempts: (Number(q.attempts) || 1) + 1 };
        delete next._path; delete next._id;
        if (sent > 0) next.lastSentAt = now;
        if (retryOnly && sent > 0) {
          next.firstSent = true;
          next.nextCheckAt = created + RESEND_AFTER_MS[0] > now ? created + RESEND_AFTER_MS[0] : now + RESEND_AFTER_MS[0];
          stats.retried += 1;
        } else if (retryOnly) {
          next.nextCheckAt = now + RETRY_FAILED_MS * 2;
        } else {
          next.resendCount = resends + 1;
          if (sent > 0) next.firstSent = true;
          stats.resent += 1;
          if (resends + 1 >= MAX_RESENDS) { await fs.remove(path); continue; }
          next.nextCheckAt = Math.max(created + RESEND_AFTER_MS[resends + 1], now + 5 * MIN);
        }
        await fs.set(["pushQueue", q._id], next);
      } catch (e) { console.warn("sweep item failed:", e?.message || e); }
    }
  } while (token);
  return stats;
}

const DEAD = /UNREGISTERED|registration-token-not-registered|NOT_FOUND|Requested entity was not found|not a valid FCM registration token/i;

// ---------------------------------------------------------------- handlers
export async function onRequestGet() { return json({ ok: true, service: "trenchtalk-notify" }); }

export async function onRequestPost(ctx) {
  // TC-103b: cron worker calls send X-Sweep-Secret (no Firebase user token).
  if (ctx.request.headers.get("X-Sweep-Secret")
    || await secretMatches((ctx.request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), ctx.env?.PUSH_SWEEP_SECRET)) {
    return handleCronSweep(ctx.request, ctx.env);
  }
  const res = await handleNotify(ctx);
  // TC-103: every notify call (and every client "sweep" ping) also runs the unacknowledged check, at most once a minute.
  // It runs after the response is sent when waitUntil is available, and never changes the caller's response.
  try {
    if (res.status === 200) {
      const job = runSweep(ctx.env).catch((e) => console.warn("sweep failed:", e?.message || e));
      if (typeof ctx.waitUntil === "function") ctx.waitUntil(job); else await job;
    }
  } catch { /* ignore */ }
  return res;
}

async function runSweep(env, force = false) {
  const raw = env?.FCM_SERVICE_ACCOUNT || env?.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return { skipped: "not-configured" };
  const sa = JSON.parse(raw);
  const projectId = sa.project_id || PROJECT_FALLBACK;
  const fs = firestore(projectId, await googleAccessToken(sa));
  return sweep(fs, projectId, sa, force);
}

// TC-103b: server-to-server sweep trigger for the trenchtalk-push-sweep Worker cron (every 5 minutes, even when
// nobody has TrenchTalk open). Authenticated with env.PUSH_SWEEP_SECRET via X-Sweep-Secret or Authorization: Bearer.
async function secretMatches(given, expected) {
  if (!given || !expected) return false;
  const [a, b] = await Promise.all([given, expected].map((v) => crypto.subtle.digest("SHA-256", enc.encode(String(v)))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function handleCronSweep(request, env) {
  const expected = env?.PUSH_SWEEP_SECRET;
  if (!expected) return json({ error: "Sweep secret not configured." }, 503);
  const header = request.headers.get("X-Sweep-Secret") || (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!(await secretMatches(header, expected))) return json({ error: "Unauthorized." }, 401);
  try {
    const stats = await runSweep(env, true);
    return json({ ok: true, sweep: stats || null, at: new Date().toISOString() });
  } catch (e) {
    console.error("cron sweep failed:", e?.message || e);
    return json({ error: "Sweep failed." }, 502);
  }
}

async function handleNotify({ request, env }) {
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
  // TC-103: clients ping { action: "sweep" } every few minutes while the app is open.
  if (body?.action === "sweep") return json({ ok: true, sweep: true });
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

    const devices = await devicesOf(fs, targetUid);
    // TC-103: no registered device right now (e.g. token lost / not re-registered yet) -> still queue it, so the
    // acknowledgement sweep can deliver it once a device shows up.
    if (!devices.length) {
      await enqueue(fs, { kind, sender, targetUid, ref: body?.ref || {}, push, results: [] }).catch((e) => console.warn("enqueue failed:", e?.message || e));
      return json({ ok: true, sent: 0, skipped: "no-devices", queued: true });
    }

    const results = await deliver(fs, devices, push, projectId, sa);
    // TC-103: remember this push so it can be re-sent later if the recipient never acknowledges it
    // (or if every device send failed).
    await enqueue(fs, { kind, sender, targetUid, ref: body?.ref || {}, push, results }).catch((e) => console.warn("enqueue failed:", e?.message || e));
    return json({ ok: true, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, pruned: results.filter((r) => r.dead).length });
  } catch (error) {
    console.error("notify failed:", error?.message || error);
    return json({ error: "Push delivery failed." }, 502);
  }
}
