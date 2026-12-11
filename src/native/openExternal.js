// Open a link in the user's real browser. Works in the Windows (Tauri v2 / v1) app, the Android app and the plain web.
// Returns "opened" when we handed it to the system/browser, or "copied" / "failed" when we had to fall back.

export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to the legacy path */ }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch { return false; }
}

const isTauri = () => typeof window !== "undefined" && !!(window.__TAURI__ || window.__TAURI_INTERNALS__ || window.__TT_NATIVE__ === "windows");

async function tauriOpen(url) {
  const g = window.__TAURI__;
  const attempts = [
    () => g?.opener?.openUrl?.(url),                                                           // v2 global opener
    () => window.__TAURI_INTERNALS__?.invoke?.("plugin:opener|open_url", { url }),             // v2 opener plugin
    () => g?.shell?.open?.(url),                                                               // shell plugin global
    () => window.__TAURI_INTERNALS__?.invoke?.("plugin:shell|open", { path: url }),            // v2 shell plugin
    () => g?.core?.invoke?.("plugin:opener|open_url", { url }),
    () => g?.invoke?.("plugin:shell|open", { path: url }),                                     // v1-style
    () => g?.tauri?.invoke?.("plugin:shell|open", { path: url })
  ];
  for (const attempt of attempts) {
    try {
      const result = attempt();
      if (result === undefined) continue;
      await result;
      return true;
    } catch { /* try the next one */ }
  }
  return false;
}

export async function openExternal(url) {
  if (!/^https?:\/\//i.test(url)) return "failed";
  if (isTauri()) {
    if (await tauriOpen(url)) return "opened";
    // Desktop WebViews can block pop-ups, so don't leave the user stuck: put the link on the clipboard instead.
    return (await copyText(url)) ? "copied" : "failed";
  }
  try {
    const win = window.open(url, "_blank", "noopener,noreferrer");
    if (win) return "opened";
  } catch { /* blocked */ }
  return (await copyText(url)) ? "copied" : "failed";
}
