// out14: tiny bridge between the TrenchTalk web app and the native shells (Android = Capacitor, Windows = Tauri).
// Both shells load https://trenchtalk.live, so this file is how the website knows it is running "as an app".
//   - Android: Capacitor injects window.Capacitor, and the WebView user agent ends with "TrenchTalkApp/<v> (Android)".
//   - Windows: the Tauri shell defines window.__TT_NATIVE__ = "windows" before any page script runs.

export function nativePlatform() {
  if (typeof window === "undefined") return null;
  if (window.__TT_NATIVE__) return String(window.__TT_NATIVE__);
  try {
    const cap = window.Capacitor;
    if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) return cap.getPlatform();
  } catch { /* ignore */ }
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  const m = ua.match(/TrenchTalkApp\/[\d.]+ \((\w+)\)/);
  return m ? m[1].toLowerCase() : null;
}

/** True inside the TrenchTalk Android or Windows app (use it to hide "Get the app" prompts). */
export function isNativeApp() { return !!nativePlatform(); }

// ---- hardware back button (Android) ---------------------------------------------------------------------
// MainActivity calls window.__ttNativeBack(). Return true when the web app handled it; otherwise the shell
// goes back in WebView history, and finally closes the app.
const backHandlers = [];
/** Register a back handler; return true from it when you handled the press. Returns an unregister function. */
export function registerNativeBack(fn) {
  backHandlers.push(fn);
  return () => { const i = backHandlers.indexOf(fn); if (i >= 0) backHandlers.splice(i, 1); };
}

const triedOverlays = new WeakSet();
function closeTopOverlay() {
  const open = [...document.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"]')]
    .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed");
  const top = open[open.length - 1];
  if (!top || triedOverlays.has(top)) return false;
  triedOverlays.add(top);
  const esc = { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true };
  top.dispatchEvent(new KeyboardEvent("keydown", esc));
  if (top.isConnected) document.dispatchEvent(new KeyboardEvent("keydown", esc));
  return true;
}

function handleBack() {
  try {
    if (closeTopOverlay()) return true;
    for (let i = backHandlers.length - 1; i >= 0; i -= 1) if (backHandlers[i]() === true) return true;
  } catch { /* fall through to native */ }
  return false;
}

// ---- status-bar icon colour follows the active TrenchTalk theme (Android) -------------------------------
function syncSystemBars() {
  const bars = window.Capacitor?.Plugins?.SystemBars;
  if (!bars?.setStyle) return;
  const apply = () => {
    const c = document.querySelector('meta[name="theme-color"]')?.content || "#12341C";
    const hex = c.trim().replace("#", "");
    if (!/^[0-9a-f]{6}$/i.test(hex)) return;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Capacitor: "DARK" = light icons for dark backgrounds, "LIGHT" = dark icons for light backgrounds.
    bars.setStyle({ style: lum > 0.55 ? "LIGHT" : "DARK" }).catch?.(() => {});
  };
  apply();
  new MutationObserver(apply).observe(document.head, { subtree: true, childList: true, attributes: true, attributeFilter: ["content"] });
}

const NATIVE_CSS = `
html.tt-native, html.tt-native body { overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }
html.tt-native button, html.tt-native nav, html.tt-native a, html.tt-native label, html.tt-native img, html.tt-native svg,
html.tt-native [role="button"], html.tt-native [role="tab"], html.tt-native [role="menuitem"], html.tt-native header, html.tt-native aside {
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
html.tt-native img { -webkit-user-drag: none; }
html.tt-native input, html.tt-native textarea, html.tt-native [contenteditable="true"] { -webkit-user-select: text; user-select: text; }
`;

let started = false;
export function initNativeBridge() {
  if (started || typeof window === "undefined") return;
  const platform = nativePlatform();
  if (!platform) return;
  started = true;
  const root = document.documentElement;
  root.classList.add("tt-native", `tt-native-${platform}`);
  const style = document.createElement("style");
  style.id = "tt-native-css";
  style.textContent = NATIVE_CSS;
  document.head.appendChild(style);
  window.__ttNativeBack = handleBack;
  if (platform === "android") syncSystemBars();
}
