// out16: native app update checks.
//   Android 1.1.0+: TTUpdate.getVersion() vs /downloads/version.json -> one-tap download + Android installer.
//   Windows 1.1.0+: tauri-plugin-updater reads /downloads/windows/latest.json (signed) -> download in background,
//                   then "Restart to update".
//   Older 1.0.x apps have neither, so they just get a "download the new version" banner.
import { nativePlatform } from "../native/nativeBridge.js";
import { capCall, capHas, capListen } from "../notifications/platform.js";
import { loadReleases, newerThan } from "../native/appDownloads.js";

const SITE = "https://www.trenchtalk.live";
const uaVersion = () => (/TrenchTalkApp\/([\d.]+)/.exec(navigator.userAgent || "") || [])[1] || "";

/** -> null | { platform, current, latest, mode: "one-tap"|"restart"|"manual", update? } */
export async function checkForUpdate() {
  const platform = nativePlatform();
  if (platform !== "android" && platform !== "windows") return null;
  const releases = await loadReleases();
  const latest = releases[platform] || {};
  if (platform === "android") {
    const oneTap = capHas("TTUpdate");
    const current = oneTap ? (await capCall("TTUpdate", "getVersion").catch(() => ({})))?.version || uaVersion() : uaVersion();
    if (!current || !latest.version || !newerThan(latest.version, current)) return null;
    return { platform, current, latest, mode: oneTap && latest.sha256 ? "one-tap" : "manual" };
  }
  const updater = window.__TAURI__?.updater;
  if (!updater?.check) {
    // 1.0.x desktop app (no updater). It is always older than any release that has one.
    return latest.version && newerThan(latest.version, "1.0.99") ? { platform, current: "1.0", latest, mode: "manual" } : null;
  }
  let current = "";
  try { current = await window.__TAURI__.app.getVersion(); } catch { /* optional */ }
  const update = await updater.check().catch(() => null);
  if (!update) return null;
  return { platform, current, latest: { ...latest, version: update.version }, mode: "restart", update };
}

export async function downloadWindowsUpdate(info, onProgress) {
  let total = 0, done = 0;
  await info.update.download((e) => {
    if (e.event === "Started") total = e.data?.contentLength || 0;
    if (e.event === "Progress") { done += e.data?.chunkLength || 0; if (total) onProgress?.(Math.round((done / total) * 100)); }
  });
}
export async function restartWindowsUpdate(info) {
  await info.update.install();           // passive NSIS installer; the app closes itself
  try { await window.__TAURI__.process.relaunch(); } catch { /* installer relaunches it */ }
}

/** Android one-tap: resolves "installing" | "permission-denied"; throws on failure (caller falls back to /download). */
export async function installAndroidUpdate(info, onProgress) {
  const url = new URL(info.latest.url || `/downloads/${info.latest.file}`, SITE).toString();
  const off = capListen("TTUpdate", "progress", (e) => onProgress?.(e?.percent || 0));
  try { return (await capCall("TTUpdate", "install", { url, sha256: info.latest.sha256 }))?.status || "installing"; }
  finally { off(); }
}
