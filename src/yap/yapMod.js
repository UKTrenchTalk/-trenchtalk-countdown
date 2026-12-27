// TC-121: Yap Auto-Mod. High-precision slur / severe hate-speech detector + warning ladder.
//
// Detection is synchronous and local (no network) so clean messages are never slowed down.
// Firestore is only touched when a message is actually flagged.
//
// Normalisation: lowercase, strip zero-width/combining marks, map common leetspeak (@ 4 3 1 ! 0 $ 5 7 +),
// then match whole words only (letter boundaries), allowing stretched letters ("niiiggger") and
// deliberately separated spellings ("n.i.g.g.e.r", "n i g g e r"). Innocent words such as night, class,
// grape, snicker, Scunthorpe, assassin, cockpit, title, Pakistan, raccoon, spicy, retardant
// never match because matching is anchored to word boundaries.
import { addDoc, collection, doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase.js";

export const YAP_FIRST_WARNING = "Chirp chirp — that's your first warning. If it happens again I'll squawk to the admins.";
export const YAP_SQUAWK = "SQUAWK! I warned you — I've squawked to the admins.";

const LEET = { "@": "a", "4": "a", "3": "e", "1": "i", "!": "i", "|": "i", "0": "o", "$": "s", "5": "s", "7": "t", "+": "t" };

// Severe slurs and hate terms, matched as whole words (stretched letters allowed).
const WORDS = [
  "nigger", "niggers", "nigga", "niggas", "niggah", "niggaz", "nigguh", "niglet", "niglets",
  "faggot", "faggots", "fagot", "fagots",
  "retard", "retards", "retarded",
  "tranny", "trannies",
  "kike", "kikes",
  "chink", "chinks",
  "spic", "spics", "spick", "spicks",
  "wetback", "wetbacks",
  "gook", "gooks",
  "beaner", "beaners",
  "raghead", "ragheads", "towelhead", "towelheads",
  "jigaboo", "jiggaboo", "porchmonkey", "porchmonkeys",
  "darkie", "darkies",
  "shemale", "shemales",
];

// Ambiguous words that are only slurs in context. They match only as a standalone message AND when the
// message contains an attack cue, so "smoke a fag" (UK: cigarette), "paki shop", "coon dog", etc. pass.
const CONTEXT_WORDS = ["fag", "fags", "paki", "pakis", "coon", "coons", "dyke", "dykes"];
const ATTACK_CUES = /\b(you|u|ur|your|youre|ya|stupid|dumb|ugly|dirty|filthy|kill|die|hate|fuck|fucking|loser|idiot|gross|disgusting)\b/i;

// Multi-word hate phrases.
const PHRASES = [
  ["heil", "hitler"],
  ["sieg", "heil"],
  ["gas", "the", "jews"],
  ["white", "power"],
  ["kill", "all", "jews"],
];

const L = "a-z";
const SEP = "(?:[^a-z0-9\\s]{1,3}|\\s{1,2})";

const letterPattern = (word) => [...word].map((ch) => `${ch}+`).join("");
const spacedPattern = (word) => [...word].map((ch) => `${ch}+`).join(SEP);

function compile(words) {
  return words.map((w) => ({
    word: w,
    whole: new RegExp(`(?<![${L}])${letterPattern(w)}(?![${L}])`),
    spaced: w.length >= 5 ? new RegExp(`(?<![${L}])${spacedPattern(w)}(?![${L}])`) : null,
  }));
}

const WORD_RES = compile(WORDS);
const CONTEXT_RES = compile(CONTEXT_WORDS);
const PHRASE_RES = PHRASES.map((parts) => new RegExp(`(?<![${L}])${parts.map(letterPattern).join("[^a-z]+")}(?![${L}])`));

const ZERO_WIDTH = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u206A-\u206F\uFEFF]/g;
const HOMOGLYPHS = { "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y", "\u0445": "x", "\u0456": "i", "\u0455": "s", "\u03bf": "o", "\u03b1": "a", "\u0261": "g", "\u0131": "i" };

export function normalizeForMod(text) {
  let s = String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(ZERO_WIDTH, "");
  s = s.toLowerCase();
  s = [...s].map((ch) => HOMOGLYPHS[ch] || ch).join("");
  // Leet only counts when it touches a letter, so plain numbers stay numbers.
  s = s.replace(/[@431!|0$57+]/g, (ch, idx, str) => {
    const prev = str[idx - 1] || "";
    const next = str[idx + 1] || "";
    const touches = (c) => /[a-z]/.test(c);
    // "!" and "|" are usually punctuation at the end of a word ("wetback!"), so they only count as "i"
    // when a letter follows them ("n!gger").
    if (ch === "!" || ch === "|") return touches(next) && (touches(prev) || /\s|^/.test(prev)) ? "i" : ch;
    return touches(prev) || touches(next) ? (LEET[ch] || ch) : ch;
  });
  return s;
}

/** Synchronous check. Returns the matched term or null. */
export function detectSlur(text) {
  const raw = String(text || "");
  if (!raw.trim()) return null;
  const s = normalizeForMod(raw);
  if (!/[a-z]/.test(s)) return null;
  for (const r of WORD_RES) {
    if (r.whole.test(s)) return r.word;
    if (r.spaced && r.spaced.test(s)) return r.word;
  }
  for (const re of PHRASE_RES) if (re.test(s)) return "hate phrase";
  const tokens = s.split(/[^a-z]+/).filter(Boolean);
  const cue = ATTACK_CUES.test(s);
  for (const r of CONTEXT_RES) {
    if (tokens.length === 1 && r.whole.test(tokens[0]) && tokens[0].length <= r.word.length + 3) return r.word;
    if (cue && tokens.some((t) => r.whole.test(t))) return r.word;
  }
  return null;
}

const LS_PREFIX = "tt-yap-mod-warnings:";

function readLocal(uid) {
  try { return Number(localStorage.getItem(LS_PREFIX + uid) || 0) || 0; } catch { return 0; }
}
function writeLocal(uid, n) {
  try { localStorage.setItem(LS_PREFIX + uid, String(n)); } catch { /* ignore */ }
}

async function bumpWarning(uid, username) {
  const local = readLocal(uid);
  if (!uid) return local + 1;
  let count;
  try {
    const ref = doc(db, "yapModWarnings", uid);
    count = await Promise.race([
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const prev = snap.exists() ? Number(snap.data().count || 0) : 0;
        const next = Math.max(prev, local) + 1;
        tx.set(ref, { count: next, lastAt: serverTimestamp(), username: String(username || "").slice(0, 40) });
        return next;
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000)),
    ]);
  } catch {
    count = local + 1;
  }
  writeLocal(uid, count);
  return count;
}

async function squawkToAdmins({ uid, username, surface, text, warningCount }) {
  try {
    await addDoc(collection(db, "yapReports"), {
      uid: String(uid || "").slice(0, 128),
      username: String(username || "").slice(0, 40),
      surface: String(surface || "unknown").slice(0, 40),
      blockedText: String(text || "").slice(0, 1000),
      warningCount: Number(warningCount) || 2,
      createdAt: serverTimestamp(),
      status: "open",
    });
  } catch (err) {
    console.warn("Yap could not file the admin squawk:", err?.code || err?.message || err);
  }
}

export function announceYapMod(detail) {
  try { window.dispatchEvent(new CustomEvent("tt-yap-mod", { detail })); } catch { /* ignore */ }
}

export class YapModError extends Error {
  constructor(message, count) {
    super(message);
    this.name = "YapModError";
    this.yapMod = true;
    this.warningCount = count;
  }
}
export const isYapModError = (err) => Boolean(err && (err.yapMod || err.name === "YapModError"));

/**
 * Run Yap Auto-Mod on a piece of user text before it is written.
 * Clean text: resolves { allowed: true } immediately (no network).
 * Flagged text: records the warning, shows Yap's popup, and throws YapModError so the write never happens.
 */
export async function checkWithYapMod({ text, uid = "", username = "", surface = "" }) {
  const hit = detectSlur(text);
  if (!hit) return { allowed: true };
  const newCount = await bumpWarning(uid, username);
  const first = newCount <= 1;
  if (!first) await squawkToAdmins({ uid, username, surface, text, warningCount: newCount });
  const message = first ? YAP_FIRST_WARNING : YAP_SQUAWK;
  announceYapMod({ level: first ? "warning" : "squawk", message, warningCount: newCount });
  throw new YapModError(message, newCount);
}
