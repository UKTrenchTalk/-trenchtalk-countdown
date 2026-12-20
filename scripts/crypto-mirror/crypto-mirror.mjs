// TrenchTalk crypto X mirror — pure code, no API keys, no AI. Runs from GitHub Actions.
// Reads public X syndication timelines, re-hosts photos/video thumbnails on TrenchTalk's Cloudinary,
// writes native posts (no X links) for the xmirror_* bot accounts into Firestore.
// Env: FIREBASE_SERVICE_ACCOUNT (JSON, GitHub secret). DRY_RUN=1 skips all writes/uploads.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HANDLES = [
  "solana", "ethereum", "binance", "bitcoin", "coinbase", "base",
  "phantom", "jupiterexchange", "pumpfun", "chainlink", "avax",
  "arbitrum", "hyperliquidx", "metamask",
];
const EXPLICIT_DRY = process.env.DRY_RUN === "1";
const HAS_SA = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT && process.env.FIREBASE_SERVICE_ACCOUNT.trim());
const DRY = EXPLICIT_DRY;
const MAX_NEW = +(process.env.MAX_NEW || 4);
const MAX_AGE_MS = +(process.env.MAX_AGE_HOURS || 168) * 3600e3; // 7 days so quieter accounts still populate
const MIN_QUOTE_LEN = 30;
const X_HOSTS = /(^|\.)(x\.com|twitter\.com|t\.co)$/i;
const USER_AGENTS = [
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (base, spread = 1500) => base + Math.floor(Math.random() * spread);

if (!DRY && !HAS_SA) {
  console.error("ERROR: FIREBASE_SERVICE_ACCOUNT secret is missing! Set it in GitHub repo Settings > Secrets > Actions (or pass DRY_RUN=1 to test fetch only).");
  process.exit(1);
}

function cloudCfg() {
  const s = fs.readFileSync(path.join(HERE, "../../src/communities/communityService.js"), "utf8");
  return {
    cloud: s.match(/const POST_CLOUD\s*=\s*"([^"]+)"/)[1],
    preset: s.match(/const POST_PRESET\s*=\s*"([^"]+)"/)[1],
  };
}

const cleanMediaUrl = (u) => xmlDecode(String(u || "")).trim();

async function rehost(rawUrl) {
  const url = cleanMediaUrl(rawUrl);
  const { cloud, preset } = cloudCfg();
  const endpoint = `https://api.cloudinary.com/v1_1/${cloud}/image/upload`;
  // 1) Let Cloudinary fetch the remote image.
  let r = await fetch(endpoint, {
    method: "POST",
    body: new URLSearchParams({ file: url, upload_preset: preset, folder: "trenchtalk/communities" }),
  });
  // 2) If that fails, download the bytes ourselves and upload them directly.
  if (!r.ok) {
    const img = await fetch(url, { headers: { "User-Agent": USER_AGENTS[0] } });
    if (!img.ok) throw new Error("cloudinary " + r.status + ", source " + img.status);
    const type = img.headers.get("content-type") || "image/jpeg";
    if (!/^image\//.test(type)) throw new Error("not an image: " + type);
    const form = new FormData();
    form.append("file", new Blob([await img.arrayBuffer()], { type }), "image.jpg");
    form.append("upload_preset", preset);
    form.append("folder", "trenchtalk/communities");
    r = await fetch(endpoint, { method: "POST", body: form });
  }
  if (!r.ok) throw new Error("cloudinary " + r.status);
  const j = await r.json();
  if (!String(j.secure_url).startsWith("https://res.cloudinary.com/")) throw new Error("bad cdn url");
  return j.secure_url;
}

// Free fallback source: public RSSHub mirrors of the X user timeline (RSS). Returns syndication-shaped tweets.
const RSS_SOURCES = [
  "https://rsshub.woodland.cafe/twitter/user/",
  "https://rsshub.rss.tips/twitter/user/",
];
const xmlDecodeOnce = (s) => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
// RSSHub double-encodes descriptions (&amp;amp;), so decode until stable.
const xmlDecode = (s) => {
  let out = String(s || "");
  for (let i = 0; i < 3; i++) {
    const next = xmlDecodeOnce(out);
    if (next === out) break;
    out = next;
  }
  return out;
};
const tag = (block, name) => {
  const m = block.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">"));
  return m ? xmlDecode(m[1]).trim() : "";
};
export function parseRssTimeline(xml, handle) {
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const link = tag(it, "link") || tag(it, "guid");
    const idm = link.match(/status\/(\d+)/);
    if (!idm) continue;
    const author = (link.match(/(?:x|twitter)\.com\/([^/]+)\/status/) || [])[1] || handle;
    const desc = tag(it, "description");
    const media = [];
    for (const im of desc.matchAll(/<img[^>]+src="([^"]+)"/g)) media.push({ type: "photo", media_url_https: im[1] });
    for (const vm of desc.matchAll(/<(?:video|img)[^>]+poster="([^"]+)"/g)) media.push({ type: "video", media_url_https: vm[1] });
    let text = desc
      .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ");
    text = xmlDecode(text).replace(/\n{3,}/g, "\n\n").trim();
    const isRt = /^RT\s/i.test(tag(it, "title")) || /^RT @/i.test(text) || author.toLowerCase() !== handle.toLowerCase();
    out.push({
      id_str: idm[1],
      created_at: tag(it, "pubDate"),
      full_text: text,
      user: { screen_name: isRt ? author : handle },
      ...(isRt ? { retweeted_status: {} } : {}),
      extended_entities: { media: media.slice(0, 4) },
      _rss: true,
    });
  }
  return out;
}

async function fetchRssTimeline(handle) {
  let lastErr = null;
  for (const base of RSS_SOURCES) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      const r = await fetch(base + encodeURIComponent(handle), {
        headers: { "User-Agent": USER_AGENTS[0], Accept: "application/rss+xml,application/xml,text/xml" },
        signal: ctrl.signal,
      }).finally(() => clearTimeout(t));
      if (!r.ok) { lastErr = new Error("rss HTTP " + r.status); continue; }
      const xml = await r.text();
      const tweets = parseRssTimeline(xml, handle);
      if (tweets.length) return tweets;
      lastErr = new Error("rss empty");
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("rss unavailable");
}

async function fetchSyndication(handle, maxAttempts = 2) {
  const url = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}?showReplies=false`;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const ua = USER_AGENTS[(attempt + handle.length) % USER_AGENTS.length];
    const r = await fetch(url, {
      headers: {
        "User-Agent": ua,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Cache-Control": "no-cache",
      },
    });
    if (r.status === 429) {
      if (attempt < maxAttempts - 1) { await sleep(jitter(4000, 2000)); continue; }
      const err = new Error("HTTP 429 (rate limited)");
      err.rateLimited = true;
      throw err;
    }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const html = await r.text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) throw new Error("no __NEXT_DATA__");
    const entries = JSON.parse(m[1])?.props?.pageProps?.timeline?.entries || [];
    return entries.filter((e) => e.type === "tweet" && e.content?.tweet).map((e) => e.content.tweet);
  }
  const err = new Error("HTTP 429 (rate limited)");
  err.rateLimited = true;
  throw err;
}

async function fetchTimeline(handle, maxAttempts = 2) {
  try {
    const tweets = await fetchSyndication(handle, maxAttempts);
    if (tweets.length) return tweets;
  } catch (e) {
    // fall through to the free RSS mirrors
  }
  const rss = await fetchRssTimeline(handle);
  console.log(`${handle}: syndication unavailable, used RSS fallback (${rss.length})`);
  return rss;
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
  return decode(text)
    .replace(/^\d+\/\d*\s*/, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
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

function pick(handle, tweets) {
  const out = [];
  const now = Date.now();
  const sorted = [...tweets].sort((a, b) => {
    try { return BigInt(b.id_str) > BigInt(a.id_str) ? 1 : -1; } catch { return 0; }
  });
  for (const t of sorted) {
    if (t.retweeted_status || t.in_reply_to_status_id_str || (t.full_text || "").startsWith("RT @")) continue;
    if (t.user?.screen_name && t.user.screen_name.toLowerCase() !== handle.toLowerCase()) continue;
    const created = new Date(t.created_at);
    if (isNaN(created) || now - created > MAX_AGE_MS) continue;
    const media = t.extended_entities?.media || t.entities?.media || [];
    const text = cleanText(t);
    if (!text) continue;
    if (t.is_quote_status && text.length < MIN_QUOTE_LEN) continue;
    // Include photos AND video/GIF poster thumbnails so rich crypto announcements aren't dropped
    const photos = media
      .filter((m) => (m.type === "photo" || m.type === "video" || m.type === "animated_gif") && m.media_url_https)
      .map((m) => m.media_url_https)
      .slice(0, 4);
    out.push({ id: t.id_str, created, text: text.slice(0, 2000), photos });
    if (out.length >= MAX_NEW) break;
  }
  return out.reverse(); // oldest first
}

let db = null;
let Timestamp = null;
if (!DRY) {
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, Timestamp: FsTimestamp } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)), projectId: "trenchtalk-fcd4f" });
  db = getFirestore();
  Timestamp = FsTimestamp;
}

let ok = 0, failed = 0, published = 0, repaired = 0;
const retryQueue = [];

async function rehostAll(handle, photos) {
  const media = [];
  for (const u of photos) {
    try {
      const cu = cleanMediaUrl(u);
      media.push(await rehost(cu.includes("?") ? cu : cu + "?name=large"));
    } catch (imgErr) {
      console.warn(`${handle} media rehost skipped: ${imgErr.message}`);
    }
  }
  return media;
}

async function processHandle(handle, attempts = 2) {
  const tweets = await fetchTimeline(handle, attempts);
  const fresh = pick(handle, tweets);
  ok++;
  let n = 0;
  if (DRY) {
    console.log(`${handle}: ${tweets.length} tweets fetched, ${fresh.length} candidates (dry run)`);
    return;
  }
  const uid = `xmirror_${handle}`;
  const profSnap = await db.doc(`publicProfiles/${uid}`).get();
  const prof = profSnap.data();
  if (!prof) {
    console.log(`${handle}: no publicProfiles/${uid}, skipped`);
    return;
  }
  for (const c of fresh) {
    const ref = db.doc(`posts/xm${c.id}`);
    const existing = await ref.get();
    // Already mirrored: if it was saved without its images (earlier re-host failures), attach them now.
    if (existing.exists) {
      const have = existing.get("media");
      if (c.photos.length && (!Array.isArray(have) || have.length === 0)) {
        const fixed = await rehostAll(handle, c.photos);
        if (fixed.length) {
          await ref.update({ media: fixed });
          repaired++;
          console.log(`${handle}: attached ${fixed.length} image(s) to existing post xm${c.id}`);
        }
      }
      continue;
    }
    const media = await rehostAll(handle, c.photos);
    await ref.create({
      authorUid: uid,
      authorName: String(prof.displayName || handle).slice(0, 60),
      authorUsername: prof.username || handle,
      authorAvatarUrl: prof.avatarUrl || "",
      text: c.text,
      media,
      coinTags: cashtags(c.text),
      createdAt: Timestamp.fromDate(c.created),
      likeCount: 0,
      replyCount: 0,
      repostCount: 0,
      mirrorSource: "x",
      mirrorId: c.id,
    });
    n++;
    published++;
  }
  console.log(`${handle}: ${tweets.length} fetched, ${n} published`);
}

for (const handle of [...HANDLES].sort(() => Math.random() - 0.5)) {
  try {
    await processHandle(handle, 2);
  } catch (e) {
    if (e.rateLimited) {
      console.log(`${handle}: rate-limited (429), queued for retry pass`);
      retryQueue.push(handle);
    } else {
      failed++;
      console.log(`${handle}: FAILED ${e.message}`);
    }
  }
  await sleep(jitter(3500, 2000));
}

if (retryQueue.length > 0) {
  console.log(`Cooling down 45s before retrying ${retryQueue.length} rate-limited handles...`);
  await sleep(45000);
  for (const handle of retryQueue) {
    try {
      await processHandle(handle, 2);
    } catch (e) {
      failed++;
      console.log(`${handle} (retry): FAILED ${e.message}`);
    }
    await sleep(jitter(5000, 2500));
  }
}

console.log(`done: ${ok} ok, ${failed} failed, ${published} published, ${repaired} image repairs${DRY ? " (dry run)" : ""}`);
if (ok === 0) process.exit(1);
