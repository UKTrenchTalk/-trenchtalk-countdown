// TC-70: live data for the Home X Tracker.
//  1) Firestore mirror posts (posts where authorUid == xmirror_<handle>) via real-time onSnapshot — they appear the
//     instant they land.
//  2) /api/x-timeline (Cloudflare Pages Function) polled fast (3s by default) for every enabled watched handle,
//     including custom @handles members add. Gives replies / retweets / quotes / stats straight from X.
import { useEffect, useRef, useState } from "react";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase.js";

const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === "number" ? v : Date.parse(v) || Date.now());

function fromMirrorPost(p) {
  const handle = String(p.authorUid || "").replace(/^xmirror_/, "") || p.authorUsername || "";
  const media = (Array.isArray(p.media) ? p.media : []).filter((u) => typeof u === "string").map((url) => ({ url, type: "photo" }));
  return {
    key: "m:" + p.id,
    id: p.mirrorId || p.id,
    handle: handle.toLowerCase(),
    author: { handle, name: p.authorName || handle, avatar: p.authorAvatarUrl || "" },
    text: p.text || "",
    createdAt: ms(p.createdAt),
    kind: "post",
    media,
    quote: null,
    stats: { replies: p.replyCount || 0, reposts: p.repostCount || 0, likes: p.likeCount || 0, views: 0 },
    url: p.mirrorId ? "https://x.com/" + handle + "/status/" + p.mirrorId : "",
    postId: p.id,
    via: "mirror",
  };
}

function fromLive(t) {
  return {
    key: "x:" + t.watched + ":" + t.id,
    id: t.sourceId || t.id,
    handle: String(t.watched || t.author?.handle || "").toLowerCase(),
    author: t.author || { handle: t.watched, name: t.watched, avatar: "" },
    text: t.text || "",
    createdAt: t.createdAt,
    kind: t.kind || "post",
    retweetedBy: t.retweetedBy || "",
    replyTo: t.replyTo || "",
    media: t.media || [],
    quote: t.quote || null,
    stats: t.stats || {},
    url: t.url || "",
    via: "live",
  };
}

const norm = (s) => String(s || "").toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

/** Merge mirror + live tweets, dropping mirror copies of tweets the live source already has. */
export function mergeTweets(mirror, live) {
  const liveKeys = new Set();
  for (const t of live) { liveKeys.add("id:" + t.id); liveKeys.add("tx:" + t.handle + ":" + norm(t.text)); }
  const out = [...live];
  for (const m of mirror) {
    if (liveKeys.has("id:" + m.id) || liveKeys.has("tx:" + m.handle + ":" + norm(m.text))) continue;
    out.push(m);
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 600);
}

export function useMirrorTweets(handles, active) {
  const [tweets, setTweets] = useState([]);
  const parts = useRef(new Map());
  const list = handles.filter((h) => /^[A-Za-z0-9_]{1,15}$/.test(h)).map((h) => h.toLowerCase());
  const sig = [...new Set(list)].sort().join(",");
  useEffect(() => {
    if (!active || !sig) { setTweets([]); return undefined; }
    const uids = sig.split(",").map((h) => "xmirror_" + h);
    const chunks = [];
    for (let i = 0; i < uids.length; i += 30) chunks.push(uids.slice(i, i + 30));
    parts.current = new Map();
    const offs = chunks.map((chunk, i) => onSnapshot(
      query(collection(db, "posts"), where("authorUid", "in", chunk), limit(150)),
      (snap) => {
        parts.current.set(i, snap.docs.map((d) => fromMirrorPost({ id: d.id, ...d.data() })));
        setTweets([...parts.current.values()].flat());
      },
      () => { /* keep whatever we have */ },
    ));
    return () => offs.forEach((off) => off());
  }, [sig, active]);
  return tweets;
}

/**
 * Fast poller for /api/x-timeline. Handles are fetched in parallel batches of 12.
 * Transient errors keep the previous tweets (never wipe the feed).
 */
export function useLiveTweets(handles, { active, seconds, paused }) {
  const [live, setLive] = useState([]);
  const [status, setStatus] = useState({ loading: true, lastOk: 0, error: "", handles: {} });
  const store = useRef(new Map()); // handle -> tweets
  const inflight = useRef(false);
  const tick = useRef(0);
  const sig = [...new Set(handles.map((h) => h.toLowerCase()))].sort().join(",");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!active || !sig) { setStatus((s) => ({ ...s, loading: false })); return undefined; }
    let stop = false;
    const all = sig.split(",");
    // drop handles no longer watched
    for (const h of [...store.current.keys()]) if (!all.includes(h)) store.current.delete(h);
    const publish = () => setLive([...store.current.values()].flat());

    async function poll(manual = false) {
      if (inflight.current || stop) return;
      if (!manual && (paused || document.hidden)) return;
      inflight.current = true;
      try {
        // With many handles, rotate so each batch is refreshed often without hammering upstream.
        const batches = [];
        for (let i = 0; i < all.length; i += 12) batches.push(all.slice(i, i + 12));
        const chosen = batches.length <= 2 ? batches : [batches[tick.current % batches.length], batches[(tick.current + 1) % batches.length]];
        tick.current++;
        const results = await Promise.allSettled(chosen.map(async (batch) => {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 9000);
          try {
            const r = await fetch("/api/x-timeline?handles=" + encodeURIComponent(batch.join(",")), { signal: ctrl.signal, cache: "no-store" });
            if (!r.ok) throw new Error("HTTP " + r.status);
            return await r.json();
          } finally { clearTimeout(t); }
        }));
        if (stop) return;
        let anyOk = false; let err = "";
        const hs = {};
        for (const res of results) {
          if (res.status !== "fulfilled") { err = "Live X fetch failed, retrying…"; continue; }
          const data = res.value;
          const byHandle = new Map();
          for (const h of data.handles || []) { byHandle.set(h.handle, []); hs[h.handle] = h; }
          for (const t of data.tweets || []) { const h = String(t.watched).toLowerCase(); if (!byHandle.has(h)) byHandle.set(h, []); byHandle.get(h).push(fromLive(t)); }
          for (const [h, arr] of byHandle) {
            const info = hs[h];
            // keep old tweets for this handle if the upstream failed or returned nothing this round
            if (arr.length || !(info?.error)) { if (arr.length || !store.current.has(h)) store.current.set(h, arr); anyOk = true; }
            else if (store.current.has(h)) anyOk = true;
            if (info?.error && !arr.length) err = info.error === "not_found" ? "@" + h + " not found on X" : "X is rate limiting, retrying…";
          }
        }
        publish();
        setStatus((s) => ({ loading: false, lastOk: anyOk ? Date.now() : s.lastOk, error: err, handles: { ...s.handles, ...hs } }));
      } finally {
        inflight.current = false;
      }
    }

    poll(true);
    const onVis = () => { if (!document.hidden) poll(true); };
    document.addEventListener("visibilitychange", onVis);
    const iv = seconds > 0 ? setInterval(() => poll(false), Math.max(5, seconds) * 1000) : null;
    return () => { stop = true; if (iv) clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, [sig, active, seconds, paused, nonce]);

  return { live, status, refresh: () => setNonce((n) => n + 1) };
}
