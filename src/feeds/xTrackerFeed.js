// TC-70: X Tracker merged into the Home feed. Tracked X posts render as native TrenchTalk post cards
// with a small "X tracking post" label at the top right. Options live in the feed's ••• menu.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ACCOUNT_COLORS, PRESET_PACKS, REFRESH_OPTIONS,
  addAccounts, removeAccount, resetXTrackerPrefs, updateAccount, updateXTrackerPrefs, useXTrackerPrefs,
} from "./xTrackerPrefs.js";
import { mergeTweets, useLiveTweets, useMirrorTweets } from "./xTrackerData.js";
import { isMirrorPost } from "./cryptoFeeds.js";
import "./xTracker.css";

/* ---------------- detection ---------------- */
const B58 = "[1-9A-HJ-NP-Za-km-z]";
const TOKEN_RE = new RegExp("(0x[a-fA-F0-9]{40})|(?<![1-9A-HJ-NP-Za-km-z])(" + B58 + "{32,44})(?![1-9A-HJ-NP-Za-km-z])|\\$([A-Za-z][A-Za-z0-9]{1,9})\\b", "g");

function isSolAddress(s) {
  if (s.length < 32 || s.length > 44) return false;
  if (!/[0-9]/.test(s)) return false;
  if (!/[a-z]/.test(s) && !/[A-Z]/.test(s)) return false;
  return true;
}

export function detectTokens(text) {
  const out = [];
  for (const m of String(text || "").matchAll(TOKEN_RE)) {
    if (m[1]) out.push({ type: "evm", value: m[1] });
    else if (m[2] && isSolAddress(m[2])) out.push({ type: "sol", value: m[2] });
    else if (m[3]) out.push({ type: "ticker", value: m[3].toUpperCase() });
  }
  return out;
}

const short = (s) => (s.length > 14 ? s.slice(0, 5) + "…" + s.slice(-4) : s);
const ms = (v) => (v?.toMillis ? v.toMillis() : typeof v === "number" ? v : Date.parse(v) || 0);

function ago(t) {
  const d = Date.now() - t;
  if (!t) return "";
  if (d < 45_000) return "now";
  if (d < 3_600_000) return Math.max(1, Math.floor(d / 60_000)) + "m";
  if (d < 86_400_000) return Math.floor(d / 3_600_000) + "h";
  if (d < 7 * 86_400_000) return Math.floor(d / 86_400_000) + "d";
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try { const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); return true; } catch { return false; }
  }
}

/* ---------------- sound ---------------- */
let audioCtx = null;
export function playPing(kind = "normal") {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const t0 = audioCtx.currentTime;
    const notes = kind === "alert" ? [880, 1320, 1760] : [660, 990];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f;
      const start = t0 + i * 0.07;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.16, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      o.connect(g).connect(audioCtx.destination);
      o.start(start); o.stop(start + 0.18);
    });
  } catch { /* audio blocked */ }
}

/* ---------------- filtering ---------------- */
const hasWord = (text, w) => String(text || "").toLowerCase().includes(w.toLowerCase());
const normText = (s) => String(s || "").toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

function accountFor(prefs, handle) {
  return prefs.accounts.find((a) => a.handle === String(handle || "").toLowerCase()) || null;
}

function livePasses(t, prefs) {
  const f = prefs.filters;
  const a = t.acc;
  if (a && (a.enabled === false || a.muted)) return false;
  if (t.kind === "retweet" && !f.retweets) return false;
  if (t.kind === "reply" && !f.replies) return false;
  if (f.mutedWords.some((w) => hasWord(t.text, w))) return false;
  if (f.mediaOnly && !t.media?.length) return false;
  if (f.caOnly && !t.tokens.length) return false;
  return true;
}

function mirrorPasses(post, prefs) {
  const handle = String(post.authorUid || "").replace(/^xmirror_/, "").toLowerCase();
  const a = accountFor(prefs, handle);
  const f = prefs.filters;
  if (a && (a.enabled === false || a.muted)) return false;
  if (f.mutedWords.some((w) => hasWord(post.text, w))) return false;
  if (f.mediaOnly && !post.media?.length) return false;
  if (f.caOnly && !detectTokens(post.text).length) return false;
  return true;
}

/**
 * Home feed integration. Returns the feed posts with tracked X posts merged in chronologically.
 * Mirror posts already in the feed are labelled; live X tweets (incl. custom handles) are interleaved.
 */
export function useXTrackedFeed(posts, uid, active = true) {
  const prefs = useXTrackerPrefs(uid);
  const on = active && prefs.enabled !== false;
  const handles = useMemo(() => prefs.accounts.filter((a) => a.enabled).map((a) => a.handle), [prefs.accounts]);
  const mirror = useMirrorTweets(handles, on);
  const { live, status } = useLiveTweets(handles, { active: on, seconds: prefs.alerts.refresh, paused: false });

  const merged = useMemo(() => {
    const list = posts || [];
    if (!on) return list.filter((p) => !isMirrorPost(p));
    const inFeed = new Set();
    const inFeedText = new Set();
    const base = [];
    for (const p of list) {
      if (!isMirrorPost(p)) { base.push(p); continue; }
      if (!mirrorPasses(p, prefs)) continue;
      const handle = String(p.authorUid || "").replace(/^xmirror_/, "").toLowerCase();
      if (p.mirrorId) inFeed.add(String(p.mirrorId));
      inFeedText.add(handle + ":" + normText(p.text));
      base.push({ ...p, __xtracked: true, __xhandle: handle });
    }
    const liveAll = mergeTweets(mirror, live).map((t) => {
      const tokens = detectTokens(t.text + (t.quote?.text ? " " + t.quote.text : ""));
      return { ...t, acc: accountFor(prefs, t.handle), tokens, keywordHits: prefs.filters.highlight.filter((w) => hasWord(t.text, w)) };
    });
    for (const t of liveAll) {
      if (inFeed.has(String(t.id)) || inFeedText.has(t.handle + ":" + normText(t.text))) continue;
      if (!livePasses(t, prefs)) continue;
      base.push({ ...t, id: "xt:" + t.key, __xtracked: true, __xlive: t, createdAt: t.createdAt });
    }
    return base.sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  }, [posts, on, prefs, mirror, live]);

  // sound ping for brand-new tracked posts after first load
  const seen = useRef(null);
  const [fresh, setFresh] = useState(() => new Set());
  useEffect(() => {
    if (!on) { seen.current = null; return; }
    const tracked = merged.filter((p) => p.__xtracked);
    if (!tracked.length && !seen.current) return;
    if (!seen.current) { seen.current = new Set(tracked.map((p) => p.id)); return; }
    const news = tracked.filter((p) => !seen.current.has(p.id));
    tracked.forEach((p) => seen.current.add(p.id));
    if (!news.length) return;
    setFresh((prev) => new Set([...prev, ...news.map((p) => p.id)]));
    setTimeout(() => setFresh((prev) => { const n = new Set(prev); news.forEach((p) => n.delete(p.id)); return n; }), 2600);
    const info = news.map((p) => {
      const t = p.__xlive;
      const handle = t ? t.handle : p.__xhandle;
      const a = accountFor(prefs, handle) || {};
      const tokens = t ? t.tokens : detectTokens(p.text);
      return { a, ca: tokens.length > 0, kw: prefs.filters.highlight.some((w) => hasWord(p.text, w)) };
    });
    const mode = prefs.alerts.sound;
    if (info.some((x) => x.a.sound) || mode === "all" || (mode === "vipca" && info.some((x) => x.a.vip || x.ca || x.kw))) {
      playPing(info.some((x) => x.ca || x.a.vip) ? "alert" : "normal");
    }
  }, [merged, on]); // eslint-disable-line react-hooks/exhaustive-deps

  return { posts: merged, prefs, on, fresh, status };
}
