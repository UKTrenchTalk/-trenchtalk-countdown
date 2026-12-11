// TrenchTalk crypto X mirror — pure code, no API keys, no AI. Runs from GitHub Actions.
// Reads public X syndication timelines, re-hosts photos on TrenchTalk's Cloudinary,
// writes native posts (no X links) for the xmirror_* bot accounts into Firestore.
// Env: FIREBASE_SERVICE_ACCOUNT (JSON, GitHub secret). DRY_RUN=1 skips all writes/uploads.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HANDLES = ["solana","ethereum","binance","bitcoin","coinbase","base","phantom","jupiterexchange","pumpfun","chainlink","avax","arbitrum","hyperliquidx","metamask"];
const DRY = process.env.DRY_RUN === "1" || !process.env.FIREBASE_SERVICE_ACCOUNT;
const MAX_NEW = +(process.env.MAX_NEW || 3);
const MAX_AGE_MS = +(process.env.MAX_AGE_HOURS || 72) * 3600e3;
const MIN_QUOTE_LEN = 60;
const X_HOSTS = /(^|\.)(x\.com|twitter\.com|t\.co)$/i;
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cloudCfg() {
  const s = fs.readFileSync(path.join(HERE, "../../src/communities/communityService.js"), "utf8");
  return { cloud: s.match(/const POST_CLOUD\s*=\s*"([^"]+)"/)[1], preset: s.match(/const POST_PRESET\s*=\s*"([^"]+)"/)[1] };
}
async function rehost(url) {
  const { cloud, preset } = cloudCfg();
  const body = new URLSearchParams({ file: url, upload_preset: preset, folder: "trenchtalk/communities" });
  const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body });
  if (!r.ok) throw new Error("cloudinary " + r.status);
  const j = await r.json();
  if (!String(j.secure_url).startsWith("https://res.cloudinary.com/")) throw new Error("bad cdn url");
  return j.secure_url;
}

async function fetchTimeline(handle) {
  const url = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}?showReplies=false`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
    if (r.status === 429) { await sleep(12000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const html = await r.text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) throw new Error("no __NEXT_DATA__");
    const entries = JSON.parse(m[1])?.props?.pageProps?.timeline?.entries || [];
    return entries.filter((e) => e.type === "tweet" && e.content?.tweet).map((e) => e.content.tweet);
  }
  throw new Error("HTTP 429 (rate limited)");
}

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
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
  return decode(text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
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
  for (const t of tweets.sort((a, b) => (BigInt(b.id_str) > BigInt(a.id_str) ? 1 : -1))) {
    if (t.retweeted_status || t.in_reply_to_status_id_str || (t.full_text || "").startsWith("RT @")) continue;
    if (t.user?.screen_name && t.user.screen_name.toLowerCase() !== handle) continue;
    const created = new Date(t.created_at);
    if (isNaN(created) || now - created > MAX_AGE_MS) continue;
    const media = t.extended_entities?.media || t.entities?.media || [];
    if (media.some((m) => m.type === "video" || m.type === "animated_gif")) continue;
    const text = cleanText(t);
    if (!text) continue;
    if (t.is_quote_status && text.length < MIN_QUOTE_LEN) continue;
    if (/^\d+\//.test(text)) continue; // thread opener
    const photos = media.filter((m) => m.type === "photo").map((m) => m.media_url_https).slice(0, 4);
    out.push({ id: t.id_str, created, text: text.slice(0, 2000), photos });
    if (out.length >= MAX_NEW) break;
  }
  return out.reverse(); // oldest first
}

let db = null;
if (!DRY) {
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)), projectId: "trenchtalk-fcd4f" });
  db = getFirestore();
}
const { Timestamp } = DRY ? {} : await import("firebase-admin/firestore");

let ok = 0, failed = 0, published = 0;
for (const handle of [...HANDLES].sort(() => Math.random() - 0.5)) {
  try {
    const tweets = await fetchTimeline(handle);
    const fresh = pick(handle, tweets);
    ok++;
    let n = 0;
    if (DRY) { console.log(`${handle}: ${tweets.length} tweets fetched, ${fresh.length} candidates (dry run)`); await sleep(2500); continue; }
    const uid = `xmirror_${handle}`;
    const prof = (await db.doc(`publicProfiles/${uid}`).get()).data();
    if (!prof) { console.log(`${handle}: no publicProfiles/${uid}, skipped`); continue; }
    for (const c of fresh) {
      const ref = db.doc(`posts/xm${c.id}`);
      if ((await ref.get()).exists) continue;
      const media = [];
      for (const u of c.photos) media.push(await rehost(u.includes("?") ? u : u + "?name=large"));
      await ref.create({
        authorUid: uid, authorName: String(prof.displayName).slice(0, 60), authorUsername: prof.username,
        authorAvatarUrl: prof.avatarUrl, text: c.text, media, coinTags: cashtags(c.text),
        createdAt: Timestamp.fromDate(c.created), likeCount: 0, replyCount: 0, repostCount: 0,
        mirrorSource: "x", mirrorId: c.id,
      });
      n++; published++;
    }
    console.log(`${handle}: ${tweets.length} fetched, ${n} published`);
  } catch (e) {
    failed++;
    console.log(`${handle}: FAILED ${e.message}`);
  }
  await sleep(2500);
}
console.log(`done: ${ok} ok, ${failed} failed, ${published} published${DRY ? " (dry run)" : ""}`);
if (ok === 0) process.exit(1);
