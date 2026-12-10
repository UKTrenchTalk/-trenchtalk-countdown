// out14/out16: what the /download page and the in-app updater offer.
// Single source of truth: /downloads/version.json (fetched with no-store). The values below are only the
// bundled fallback for when that file can't be loaded. When you ship a new app build, update version.json
// (and these defaults, see README-release.md).
// VITE_APP_DOWNLOAD_BASE (optional, not secret) points the fallback at another host, e.g. GitHub Releases.
const BASE = (import.meta.env.VITE_APP_DOWNLOAD_BASE || "/downloads").replace(/\/$/, "");

export const APP_VERSION = "1.1.1";
export const APP_DOWNLOADS = {
  android: { version: "1.1.4", code: 7, file: "TrenchTalk-1.1.4.apk", bytes: 1517687, sha256: "23dc3fdd3536245e42233a7b2e50da58244858ab141cb14b220e80ea9e6f58ff", minOs: "Android 8.0 or newer" },
  windows: { version: "1.1.1", file: "TrenchTalk-Setup-1.1.1.exe", bytes: 2499898, minOs: "Windows 10 or 11 (64-bit)" },
};
export const downloadUrl = (key, info = APP_DOWNLOADS[key]) => info?.url || `${BASE}/${info.file}`;
export function formatSize(bytes) {
  if (!bytes) return "";
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

let pending = null;
/** Live release info from /downloads/version.json, merged over the bundled defaults. Never throws. */
export function loadReleases() {
  if (!pending) {
    pending = fetch("/downloads/version.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((live) => {
        const out = {};
        for (const key of ["android", "windows"]) {
          const l = live?.[key] || {};
          const fileFromUrl = typeof l.url === "string" ? l.url.split("/").pop() : "";
          out[key] = { ...APP_DOWNLOADS[key], ...l, file: l.file || fileFromUrl || APP_DOWNLOADS[key].file };
        }
        return { ...out, source: "live" };
      })
      .catch(() => ({ ...APP_DOWNLOADS, source: "bundled" }));
  }
  return pending;
}

/** "1.10.0" > "1.9.2" */
export function newerThan(a, b) {
  const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0), pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}
