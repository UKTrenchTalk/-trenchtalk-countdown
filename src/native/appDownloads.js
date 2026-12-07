// out14: what the /download page offers. Update this when you ship a new app build.
// VITE_APP_DOWNLOAD_BASE (optional, not secret) lets you host the binaries elsewhere, e.g. GitHub Releases:
//   VITE_APP_DOWNLOAD_BASE=https://github.com/<you>/<repo>/releases/download/v1.0.0
const BASE = (import.meta.env.VITE_APP_DOWNLOAD_BASE || "/downloads").replace(/\/$/, "");

export const APP_VERSION = "1.0.0";
export const APP_DOWNLOADS = {
  android: { file: "TrenchTalk-1.0.0.apk", bytes: 995485, minOs: "Android 8.0 or newer" },
  windows: { file: "TrenchTalk-Setup-1.0.0.exe", bytes: 1452405, minOs: "Windows 10 or 11 (64-bit)" },
};
export const downloadUrl = (key) => `${BASE}/${APP_DOWNLOADS[key].file}`;
export function formatSize(bytes) {
  if (!bytes) return "";
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}
