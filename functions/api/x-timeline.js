// TC-70: GET /api/x-timeline?handles=a,b,c
// Live public X timelines for the Home "X Tracker" (J7-style feed), including any @handle a member adds.
// Uses the same public X syndication timeline the crypto mirror uses. No API keys.
// Speed: per-handle edge cache of ~4s so many members share one upstream fetch, parallel upstream fetches
// with a tight timeout, and stale-while-error so a 429 never wipes anyone's feed.

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const X_HOSTS = /(^|\.)(x\.com|twitter\.com|t\.co)$/i;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const MAX_HANDLES = 12;
const FRESH_MS = 15000;          // per-handle edge cache (RSS mirrors themselves cache ~5 min)          // serve cached handle data younger than this
const STALE_MAX_MS = 6 * 3600e3; // keep last good data this long to survive rate limits
const UPSTREAM_TIMEOUT_MS = 4500;
const RATE_BACKOFF_MS = 20000;   // after a 429, don't hit upstream for this handle again for a bit

const mem = new Map(); // handle -> { at, data, retryAt }

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=10",
    "Access-Control-Allow-Origin": "*",
  },
});

const decode = (s) =>
  String(s || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function expandText(t) {
  let text = t.full_text || t.text || "";
  const range = t.display_text_range;
  if (Array.isArray(range) && range.length === 2) text = Array.from(text).slice(range[0], range[1]).join("");
  const byShort = new Map((t.entities?.urls || []).map((u) => [u.url, u.expanded_url]));
  for (const u of t.note_tweet?.note_tweet_results?.result?.entity_set?.urls || []) byShort.set(u.url, u.expanded_url);
  text = text.replace(/https?:\/\/t\.co\/\w+/g, (m) => {
    const exp = byShort.get(m);
    if (!exp) return "";
    try { return X_HOSTS.test(new URL(exp).hostname) ? "" : exp; } catch { return ""; }
  });
  return decode(text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const mediaOf = (t) => (t.extended_entities?.media || t.entities?.media || [])
  .filter((m) => m.media_url_https && /^(photo|video|animated_gif)$/.test(m.type))
  .map((m) => ({ url: m.media_url_https, type: m.type }))
  .slice(0, 4);

const userOf = (u = {}) => ({
  handle: u.screen_name || "",
  name: decode(u.name || u.screen_name || ""),
  avatar: String(u.profile_image_url_https || "").replace("_normal.", "_bigger."),
  verified: Boolean(u.verified || u.is_blue_verified),
});

function normalize(t, watched) {
  const rt = t.retweeted_status;
  const base = rt || t;
  const note = base.note_tweet?.note_tweet_results?.result?.text;
  let text = note ? decode(note) : expandText(base);
  if (rt) text = text.replace(/^RT @\w+:\s*/, "");
  const author = rt ? userOf(rt.user) : userOf(t.user);
  const q = base.quoted_status;
  const created = new Date(t.created_at).getTime();
  return {
    id: String(t.id_str || t.id),
    sourceId: String(base.id_str || t.id_str || t.id),
    watched,
    createdAt: Number.isFinite(created) ? created : Date.now(),
    text: text.slice(0, 4000),
    author,
    kind: rt ? "retweet" : t.in_reply_to_status_id_str ? "reply" : (base.is_quote_status || q) ? "quote" : "post",
    retweetedBy: rt ? (t.user?.screen_name || watched) : "",
    replyTo: t.in_reply_to_screen_name || "",
    quote: q ? { author: userOf(q.user), text: expandText(q).slice(0, 1000), media: mediaOf(q) } : null,
    media: mediaOf(base),
    stats: {
      replies: Number(base.reply_count) || 0,
      reposts: Number(base.retweet_count) || 0,
      likes: Number(base.favorite_count) || 0,
      views: Number(base.views?.count || base.ext_views?.count) || 0,
    },
    url: "https://x.com/" + (author.handle || watched) + "/status/" + String(base.id_str || t.id_str),
  };
}

async function fetchTimeline(handle) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const url = "https://syndication.twitter.com/srv/timeline-profile/screen-name/" + encodeURIComponent(handle) + "?showReplies=false";
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" }, signal: ctrl.signal });
    if (r.status === 429) { const e = new Error("rate_limited"); e.rateLimited = true; throw e; }
    if (r.status === 404) { const e = new Error("not_found"); e.notFound = true; throw e; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const html = await r.text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) {
      if (/doesn.t exist|not found|suspended/i.test(html) && html.length < 20000) { const e = new Error("not_found"); e.notFound = true; throw e; }
      throw new Error("no_timeline");
    }
    const entries = JSON.parse(m[1])?.props?.pageProps?.timeline?.entries || [];
    const tweets = entries.filter((e) => e.type === "tweet" && e.content?.tweet).map((e) => e.content.tweet);
    return tweets.map((t) => normalize(t, handle)).filter((t) => t.text || t.media.length || t.quote).slice(0, 40);
  } finally {
    clearTimeout(timer);
  }
}


// Free fallback: public RSSHub mirrors of the X user timeline.
const RSS_SOURCES = [
  "https://rsshub.woodland.cafe/twitter/user/",
  "https://rsshub.rss.tips/twitter/user/",
];
const xmlDecode = (s) => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
const xmlTag = (block, name) => {
  const m = block.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">"));
  return m ? xmlDecode(m[1]).trim() : "";
};
export function parseRssTimeline(xml, handle) {
  const out = [];
  const channelImg = (xml.match(/<channel>[\s\S]*?<image>[\s\S]*?<url>([^<]+)<\/url>/) || [])[1] || "";
  const channelTitle = xmlTag((xml.match(/<channel>([\s\S]*?)<item>/) || [])[1] || "", "title").replace(/^Twitter\s*@/, "");
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const link = xmlTag(it, "link") || xmlTag(it, "guid");
    const idm = link.match(/status\/(\d+)/);
    if (!idm) continue;
    const author = (link.match(/(?:x|twitter)\.com\/([^/]+)\/status/) || [])[1] || handle;
    const desc = xmlTag(it, "description");
    const media = [];
    for (const im of desc.matchAll(/<img[^>]+src="([^"]+)"/g)) media.push({ url: im[1], type: "photo" });
    for (const vm of desc.matchAll(/<video[^>]+poster="([^"]+)"/g)) media.push({ url: vm[1], type: "video" });
    let text = desc.replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
    text = xmlDecode(text).replace(/\n{3,}/g, "\n\n").trim();
    const title = xmlTag(it, "title");
    const isRt = /^RT\s/i.test(title) || /^RT @/i.test(text) || author.toLowerCase() !== handle.toLowerCase();
    if (!text && !media.length) continue;
    const created = Date.parse(xmlTag(it, "pubDate"));
    const creator = xmlTag(it, "dc:creator");
    out.push({
      id: idm[1], sourceId: idm[1], watched: handle,
      createdAt: Number.isFinite(created) ? created : Date.now(),
      text: text.replace(/^RT @[\w]+:\s*/, "").slice(0, 4000),
      author: { handle: author, name: isRt ? author : (creator || channelTitle || author), avatar: isRt ? "" : channelImg, verified: false },
      kind: isRt ? "retweet" : "post",
      retweetedBy: isRt ? handle : "",
      replyTo: "",
      quote: null,
      media: media.slice(0, 4),
      stats: {},
      url: "https://x.com/" + author + "/status/" + idm[1],
      via: "rss",
    });
  }
  return out.slice(0, 40);
}

async function fetchRss(handle) {
  let lastErr = null;
  for (const base of RSS_SOURCES) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(base + encodeURIComponent(handle), { headers: { "User-Agent": UA, Accept: "application/rss+xml,application/xml,text/xml" }, signal: ctrl.signal });
      if (!r.ok) { lastErr = new Error("rss HTTP " + r.status); continue; }
      const tweets = parseRssTimeline(await r.text(), handle);
      if (tweets.length) return tweets;
      lastErr = new Error("rss empty");
    } catch (e) { lastErr = e; }
    finally { clearTimeout(timer); }
  }
  throw lastErr || new Error("rss unavailable");
}

async function fetchAny(handle) {
  try {
    const t = await fetchTimeline(handle);
    if (t.length) return t;
  } catch (e) {
    if (e.notFound) throw e;
  }
  return fetchRss(handle);
}

async function getHandle(handle, cache) {
  const now = Date.now();
  const key = new Request("https://x-timeline.cache.trenchtalk.live/v1/" + handle.toLowerCase());
  let entry = mem.get(handle.toLowerCase());
  if ((!entry || now - entry.at > FRESH_MS) && cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const c = await hit.json();
        if (!entry || c.at > entry.at) entry = { ...entry, ...c };
      }
    } catch { /* ignore cache */ }
  }
  if (entry?.data && now - entry.at < FRESH_MS) return { handle, tweets: entry.data, cached: true };
  if (entry?.retryAt && now < entry.retryAt) {
    return entry.data
      ? { handle, tweets: entry.data, stale: true, age: now - entry.at, error: entry.error }
      : { handle, tweets: [], error: entry.error || "unavailable" };
  }
  try {
    const data = await fetchAny(handle);
    const fresh = { at: Date.now(), data };
    mem.set(handle.toLowerCase(), fresh);
    if (cache) {
      try { await cache.put(key, new Response(JSON.stringify(fresh), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=21600" } })); } catch { /* ignore */ }
    }
    return { handle, tweets: data };
  } catch (e) {
    const error = e.notFound ? "not_found" : e.rateLimited ? "rate_limited" : (e.name === "AbortError" ? "timeout" : "unavailable");
    const prev = entry || {};
    mem.set(handle.toLowerCase(), { ...prev, retryAt: Date.now() + (e.notFound ? 10 * 60e3 : RATE_BACKOFF_MS), error });
    if (prev.data && Date.now() - prev.at < STALE_MAX_MS) return { handle, tweets: prev.data, stale: true, age: Date.now() - prev.at, error };
    return { handle, tweets: [], error };
  }
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const raw = (url.searchParams.get("handles") || "").split(",").map((h) => h.trim().replace(/^@/, "")).filter(Boolean);
  const handles = [...new Set(raw.map((h) => h.toLowerCase()))].filter((h) => HANDLE_RE.test(h)).slice(0, MAX_HANDLES);
  if (!handles.length) return json({ error: "Pass ?handles=handle1,handle2 (up to " + MAX_HANDLES + ")" }, 400);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const results = await Promise.all(handles.map((h) => getHandle(h, cache)));
  const seen = new Set();
  const tweets = [];
  for (const r of results) for (const t of r.tweets) {
    const k = r.handle + ":" + t.id;
    if (seen.has(k)) continue;
    seen.add(k);
    tweets.push(t);
  }
  tweets.sort((a, b) => b.createdAt - a.createdAt);
  return json({
    ok: true,
    at: Date.now(),
    tweets,
    handles: results.map((r) => ({ handle: r.handle, count: r.tweets.length, stale: Boolean(r.stale), error: r.error || null })),
  });
}
