// Client-side safety helpers: rate limiting, text clean-up and safe links.
// These improve UX and stop accidental spam. The Firestore rules are the
// real security boundary, so never rely on these alone.

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Trim, strip invisible/control characters, collapse huge gaps and cap length. */
export function cleanText(value, maxLength = 2000) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(CONTROL_CHARS, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()
    .slice(0, maxLength);
}

/** One-line variant for names, badges and similar short fields. */
export function cleanLine(value, maxLength = 60) {
  return cleanText(value, maxLength * 2).replace(/\s+/g, " ").trim().slice(0, maxLength);
}

/**
 * Returns a safe absolute http(s) URL or "" — blocks javascript:, data:, vbscript:
 * and anything that is not a normal web link. Bare domains get https://.
 */
export function safeUrl(value, { allowHttp = false } = {}) {
  let raw = String(value ?? "").trim().replace(CONTROL_CHARS, "");
  if (!raw) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    if (!/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(raw)) return "";
    raw = `https://${raw}`;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return "";
    if (url.username || url.password) return "";
    return url.href.slice(0, 300);
  } catch {
    return "";
  }
}

/** Props for every link that leaves TrenchTalk. */
export const EXTERNAL_LINK = Object.freeze({ target: "_blank", rel: "noopener noreferrer nofollow ugc" });

/**
 * Sliding-window rate limiter. limiter.hit(key) → { ok, retryIn (ms) }.
 * Several rules can be combined, e.g. burst + per-minute caps.
 */
export function createRateLimiter(rules) {
  const list = Array.isArray(rules) ? rules : [rules];
  const history = new Map();
  return {
    hit(key = "global") {
      const now = Date.now();
      const longest = Math.max(...list.map(rule => rule.windowMs));
      const times = (history.get(key) || []).filter(time => now - time < longest);
      for (const rule of list) {
        const inWindow = times.filter(time => now - time < rule.windowMs);
        if (inWindow.length >= rule.max) {
          history.set(key, times);
          return { ok: false, retryIn: rule.windowMs - (now - inWindow[0]) };
        }
      }
      times.push(now);
      history.set(key, times);
      return { ok: true, retryIn: 0 };
    },
    reset(key) { key ? history.delete(key) : history.clear(); }
  };
}

export function retryMessage(retryIn, action = "doing that") {
  const seconds = Math.max(1, Math.ceil(retryIn / 1000));
  return `Slow down a little — try ${action} again in ${seconds}s.`;
}

// Shared limiters (per browser tab).
export const limits = {
  post: createRateLimiter([{ max: 1, windowMs: 8_000 }, { max: 5, windowMs: 60_000 }, { max: 30, windowMs: 3_600_000 }]),
  message: createRateLimiter([{ max: 5, windowMs: 5_000 }, { max: 30, windowMs: 60_000 }]),
  attachment: createRateLimiter([{ max: 3, windowMs: 20_000 }, { max: 15, windowMs: 600_000 }]),
  // TC-44: one hit per DM photo send (up to 6 photos each); the server still spaces every DM write (rules).
  dmPhoto: createRateLimiter([{ max: 3, windowMs: 20_000 }, { max: 20, windowMs: 600_000 }]),
  friendRequest: createRateLimiter([{ max: 1, windowMs: 2_000 }, { max: 10, windowMs: 60_000 }, { max: 40, windowMs: 3_600_000 }]),
  follow: createRateLimiter([{ max: 1, windowMs: 800 }, { max: 25, windowMs: 60_000 }])
};
