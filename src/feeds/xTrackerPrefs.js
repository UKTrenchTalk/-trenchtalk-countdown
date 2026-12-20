// TC-70: X Tracker (J7-style) preferences. Local-first in localStorage, synced across devices through
// users/{uid}/preferences/xTracker (owner read/write already allowed by firestore.rules — no rule change needed).
import { useSyncExternalStore } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebase.js";

export const DEFAULT_HANDLES = ["solana", "ethereum", "binance", "bitcoin", "coinbase", "base", "phantom", "jupiterexchange", "pumpfun", "chainlink", "avax", "arbitrum", "hyperliquidx", "metamask"];

export const PRESET_PACKS = [
  { id: "crypto", label: "Crypto majors", handles: DEFAULT_HANDLES },
  { id: "solana", label: "Solana KOLs", handles: ["solana", "a1lon9", "blknoiz06", "MustStopMurad", "0xMert_", "rajgokal", "pumpfun", "jupiterexchange", "phantom", "weremeow"] },
  { id: "news", label: "Breaking news", handles: ["WuBlockchain", "tier10k", "DeItaone", "WatcherGuru", "CoinDesk", "Cointelegraph", "TheBlock__"] },
  { id: "trenches", label: "Trenches", handles: ["pumpfun", "a1lon9", "gmgnai", "dexscreener", "solanafloor", "lookonchain", "spotonchain"] },
];

export const ACCOUNT_COLORS = ["", "#b6f23a", "#ffd23f", "#22d3ee", "#c084fc", "#fb923c", "#f472b6", "#f87171", "#60a5fa"];

export const REFRESH_OPTIONS = [
  { value: 5, label: "5s · Fastest" },
  { value: 10, label: "10s" },
  { value: 15, label: "15s" },
  { value: 30, label: "30s" },
  { value: 0, label: "Manual" },
];

export const COLUMN_SOURCES = [
  { id: "all", label: "All feed" },
  { id: "vip", label: "VIP" },
  { id: "ca", label: "CA / ticker alerts" },
  { id: "keywords", label: "Keyword alerts" },
  { id: "pinned", label: "Pinned accounts" },
  { id: "media", label: "Media only" },
];

const account = (handle, extra = {}) => ({ handle: handle.toLowerCase(), enabled: true, vip: false, color: "", sound: false, muted: false, pinned: false, ...extra });

export const DEFAULT_PREFS = {
  v: 2,
  enabled: true,
  accounts: DEFAULT_HANDLES.map((h) => account(h)),
  filters: { retweets: true, replies: true, mediaOnly: false, caOnly: false, highlight: [], mutedWords: [] },
  layout: {
    columns: 1, columnSources: ["all", "vip", "ca"], density: "compact",
    avatars: true, media: true, stats: true, caBar: true, timestamps: true, fontSize: "medium", tint: "lime",
  },
  alerts: { refresh: 10, sound: "vipca" },
  updatedAt: 0,
};

const clone = (x) => JSON.parse(JSON.stringify(x));

function sanitize(raw) {
  const d = clone(DEFAULT_PREFS);
  if (!raw || typeof raw !== "object") return d;
  if (typeof raw.enabled === "boolean") d.enabled = raw.enabled;
  if (Array.isArray(raw.accounts)) {
    const seen = new Set();
    d.accounts = raw.accounts
      .filter((a) => a && typeof a.handle === "string" && /^[A-Za-z0-9_]{1,15}$/.test(a.handle.replace(/^@/, "")))
      .map((a) => account(a.handle.replace(/^@/, ""), {
        enabled: a.enabled !== false, vip: Boolean(a.vip), color: typeof a.color === "string" ? a.color.slice(0, 9) : "",
        sound: Boolean(a.sound), muted: Boolean(a.muted), pinned: Boolean(a.pinned),
      }))
      .filter((a) => (seen.has(a.handle) ? false : seen.add(a.handle)))
      .slice(0, 80);
  }
  const words = (l) => (Array.isArray(l) ? l : []).filter((w) => typeof w === "string" && w.trim()).map((w) => w.trim().slice(0, 40)).slice(0, 40);
  if (raw.filters) {
    const f = raw.filters;
    d.filters = { retweets: f.retweets !== false, replies: f.replies !== false, mediaOnly: Boolean(f.mediaOnly), caOnly: Boolean(f.caOnly), highlight: words(f.highlight), mutedWords: words(f.mutedWords) };
  }
  if (raw.layout) {
    const l = raw.layout; const o = d.layout;
    o.columns = [1, 2, 3].includes(Number(l.columns)) ? Number(l.columns) : 1;
    if (Array.isArray(l.columnSources)) o.columnSources = [0, 1, 2].map((i) => (COLUMN_SOURCES.some((c) => c.id === l.columnSources[i]) ? l.columnSources[i] : o.columnSources[i]));
    if (["compact", "cozy", "expanded"].includes(l.density)) o.density = l.density;
    for (const k of ["avatars", "media", "stats", "caBar", "timestamps"]) if (typeof l[k] === "boolean") o[k] = l[k];
    if (["small", "medium", "large"].includes(l.fontSize)) o.fontSize = l.fontSize;
    if (["lime", "cyan", "purple", "amber", "mono"].includes(l.tint)) o.tint = l.tint;
  }
  if (raw.alerts) {
    const rr = Number(raw.alerts.refresh);
    if ([0, 5, 10, 15, 30].includes(rr)) d.alerts.refresh = rr;
    else if (rr === 3) d.alerts.refresh = 5;
    if (["all", "vipca", "off"].includes(raw.alerts.sound)) d.alerts.sound = raw.alerts.sound;
  }
  d.updatedAt = Number(raw.updatedAt) || 0;
  return d;
}

const key = (uid) => "tt-x-tracker:" + (uid || "anon");
let currentUid = null;
let state = null;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

function readLocal(uid) {
  try { const raw = localStorage.getItem(key(uid)); return raw ? sanitize(JSON.parse(raw)) : null; } catch { return null; }
}
function writeLocal(uid, prefs) { try { localStorage.setItem(key(uid), JSON.stringify(prefs)); } catch { /* ignore */ } }

let syncTimer = null;
function scheduleSync(uid, prefs) {
  if (!uid) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    setDoc(doc(db, "users", uid, "preferences", "xTracker"), { prefs: JSON.stringify(prefs), updatedAt: prefs.updatedAt }, { merge: true }).catch(() => { /* local copy still works */ });
  }, 800);
}

async function loadRemote(uid) {
  if (!uid) return;
  try {
    const snap = await getDoc(doc(db, "users", uid, "preferences", "xTracker"));
    if (currentUid !== uid || !snap.exists()) return;
    const data = snap.data();
    const remote = sanitize(typeof data.prefs === "string" ? JSON.parse(data.prefs) : data.prefs);
    if (remote.updatedAt > (state?.updatedAt || 0)) { state = remote; writeLocal(uid, remote); emit(); }
  } catch { /* offline or signed out: local copy is used */ }
}

export function useXTrackerPrefs(uid) {
  const id = uid || null;
  if (currentUid !== id || !state) {
    currentUid = id;
    state = readLocal(id) || clone(DEFAULT_PREFS);
    loadRemote(id);
  }
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => state, () => state);
}

export function updateXTrackerPrefs(patch) {
  const base = state || clone(DEFAULT_PREFS);
  const next = sanitize({ ...base, ...(typeof patch === "function" ? patch(base) : patch) });
  next.updatedAt = Date.now();
  state = next;
  writeLocal(currentUid, next);
  scheduleSync(currentUid, next);
  emit();
}

export const updateAccount = (handle, patch) => updateXTrackerPrefs((p) => ({
  accounts: p.accounts.map((a) => (a.handle === handle.toLowerCase() ? { ...a, ...patch } : a)),
}));

export function addAccounts(handles) {
  const clean = handles.map((h) => String(h).trim().replace(/^@/, "").replace(/^https?:\/\/(x|twitter)\.com\//i, "").split(/[/?]/)[0]).filter((h) => /^[A-Za-z0-9_]{1,15}$/.test(h));
  if (!clean.length) return 0;
  let added = 0;
  updateXTrackerPrefs((p) => {
    const have = new Set(p.accounts.map((a) => a.handle));
    const next = [...p.accounts];
    for (const h of clean) {
      const lh = h.toLowerCase();
      if (have.has(lh)) { const i = next.findIndex((a) => a.handle === lh); if (i >= 0 && !next[i].enabled) next[i] = { ...next[i], enabled: true, muted: false }; continue; }
      have.add(lh); next.push(account(h)); added++;
    }
    return { accounts: next.slice(0, 80) };
  });
  return added;
}

export const removeAccount = (handle) => updateXTrackerPrefs((p) => ({ accounts: p.accounts.filter((a) => a.handle !== handle.toLowerCase()) }));

export function resetXTrackerPrefs() { updateXTrackerPrefs(() => clone(DEFAULT_PREFS)); }

if (typeof window !== "undefined") window.addEventListener("storage", (e) => {
  if (e.key === key(currentUid)) { state = readLocal(currentUid) || state; emit(); }
});
