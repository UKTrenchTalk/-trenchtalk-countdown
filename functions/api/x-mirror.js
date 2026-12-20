// Cloudflare Pages Function: POST /api/x-mirror
// Allows an authenticated TrenchTalk staff/admin user (or a request with X_MIRROR_CRON_SECRET)
// to trigger X crypto-account reposting directly using Cloudflare Pages' existing FIREBASE_SERVICE_ACCOUNT_JSON secret.
import { signServiceAccountJwt } from "./notify.js";

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const HANDLES = [
  "solana", "ethereum", "binance", "bitcoin", "coinbase", "base",
  "phantom", "jupiterexchange", "pumpfun", "chainlink", "avax",
  "arbitrum", "hyperliquidx", "metamask",
];
const MAX_AGE_MS = 168 * 3600e3;
const X_HOSTS = /(^|\.)(x\.com|twitter\.com|t\.co)$/i;
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

async function getAccessToken(sa) {
  const assertion = await signServiceAccountJwt(sa);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error("Failed to obtain Google OAuth token");
  return data.access_token;
}

const decode = (s) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function cleanText(t) {
  let text = t.full_text || t.text || "";
  const [from, to] = t.display_text_range || [0, text.length];
  text = Array.from(text).slice(from, to).join("");
  const byShort = new Map((t.entities?.urls || []).map((u) => [u.url, u.expanded_url]));
  text = text.replace(/https?:\/\/t\.co\/\w+/g, (m) => {
    const exp = byShort.get(m);
    if (!exp) return "";
    try { return X_HOSTS.test(new URL(exp).hostname) ? "" : exp; } catch { return ""; }
  });
  return decode(text).replace(/^\d+\/\d*\s*/, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}

const cashtags = (text) => {
  const out = [];
  for (const m of text.matchAll(/(^|[^\w$])\$([A-Za-z][A-Za-z0-9]{1,9})\b/g)) {
    const t = m[2].toUpperCase();
    if (!out.includes(t)) out.push(t);
    if (out.length >= 5) break;
  }
  return out;
};

async function fetchTimeline(handle) {
  const url = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}?showReplies=false`;
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const html = await r.text();
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error("no __NEXT_DATA__");
  const entries = JSON.parse(m[1])?.props?.pageProps?.timeline?.entries || [];
  return entries.filter((e) => e.type === "tweet" && e.content?.tweet).map((e) => e.content.tweet);
}

function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, toFsValue(val)])) } };
}

export async function onRequestPost({ request, env }) {
  try {
    const cronSecret = env.X_MIRROR_CRON_SECRET || "";
    const providedSecret = request.headers.get("X-Mirror-Secret") || "";
    if (!cronSecret || providedSecret !== cronSecret) {
      return json({ error: "Unauthorized — set X_MIRROR_CRON_SECRET header" }, 401);
    }
    const rawSa = env.FIREBASE_SERVICE_ACCOUNT_JSON || env.FCM_SERVICE_ACCOUNT || "";
    if (!rawSa) return json({ error: "Missing FIREBASE_SERVICE_ACCOUNT_JSON secret" }, 500);
    const sa = JSON.parse(rawSa);
    const projectId = sa.project_id || PROJECT_FALLBACK;
    const token = await getAccessToken(sa);
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

    const body = await request.json().catch(() => ({}));
    const handles = Array.isArray(body.handles) && body.handles.length ? body.handles.slice(0, 6) : HANDLES.slice(0, 5);
    let published = 0;
    const results = [];

    for (const handle of handles) {
      try {
        const uid = `xmirror_${handle}`;
        const profRes = await fetch(`${base}/publicProfiles/${uid}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!profRes.ok) { results.push({ handle, skipped: "no profile" }); continue; }
        const profFields = (await profRes.json()).fields || {};
        const displayName = profFields.displayName?.stringValue || handle;
        const username = profFields.username?.stringValue || handle;
        const avatarUrl = profFields.avatarUrl?.stringValue || "";

        const tweets = await fetchTimeline(handle);
        const now = Date.now();
        let count = 0;
        for (const t of tweets.slice(0, 15)) {
          if (t.retweeted_status || t.in_reply_to_status_id_str || (t.full_text || "").startsWith("RT @")) continue;
          const created = new Date(t.created_at);
          if (isNaN(created) || now - created > MAX_AGE_MS) continue;
          const text = cleanText(t);
          if (!text) continue;
          const docId = `xm${t.id_str}`;
          const createRes = await fetch(`${base}/posts?documentId=${encodeURIComponent(docId)}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              fields: {
                authorUid: toFsValue(uid),
                authorName: toFsValue(displayName.slice(0, 60)),
                authorUsername: toFsValue(username),
                authorAvatarUrl: toFsValue(avatarUrl),
                text: toFsValue(text.slice(0, 2000)),
                media: toFsValue([]),
                coinTags: toFsValue(cashtags(text)),
                createdAt: toFsValue(created),
                likeCount: toFsValue(0),
                replyCount: toFsValue(0),
                repostCount: toFsValue(0),
                mirrorSource: toFsValue("x"),
                mirrorId: toFsValue(String(t.id_str)),
              },
            }),
          });
          if (createRes.ok) { count++; published++; }
          if (count >= 3) break;
        }
        results.push({ handle, fetched: tweets.length, published: count });
      } catch (e) {
        results.push({ handle, error: e.message });
      }
    }
    return json({ ok: true, published, results });
  } catch (e) {
    return json({ error: e.message || "Mirror failed" }, 500);
  }
}
