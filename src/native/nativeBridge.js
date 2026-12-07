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
  const tauri = isTauriShell();
  if (!platform && !tauri) return;
  started = true;
  const root = document.documentElement;
  if (platform) root.classList.add("tt-native", `tt-native-${platform}`);
  if (tauri) root.classList.add("tt-tauri");
  if (platform) {
    const style = document.createElement("style");
    style.id = "tt-native-css";
    style.textContent = NATIVE_CSS;
    document.head.appendChild(style);
    window.__ttNativeBack = handleBack;
    if (platform === "android") syncSystemBars();
  }
}

// ---- Tauri window chrome (out15) ------------------------------------------------------------------------
// The live site is loaded inside a remote WebView. Title-bar buttons talk to Tauri through
// window.__TAURI__ (withGlobalTauri) or __TAURI_INTERNALS__.invoke, and only after the
// remote capability grants a tiny window-permission set. A plain browser has neither flag,
// so the custom title bar stays hidden. window.__TT_MOCK_TAURI__ = true simulates it for tests.
// Do NOT treat __TT_NATIVE__ alone as Tauri: v1.0.0 still has the OS title bar and would
// otherwise render two bars after this website update.

export function isTauriShell() {
  if (typeof window === "undefined") return false;
  if (window.__TT_MOCK_TAURI__) return true;
  try { return !!(window.__TAURI__ || window.__TAURI_INTERNALS__); } catch { return false; }
}

function tauriInvoke(cmd, args) {
  const invoke = window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== "function") return Promise.reject(new Error("no tauri ipc"));
  return invoke(cmd, args);
}

function tauriWindow() {
  const api = window.__TAURI__?.window;
  if (!api) return null;
  try {
    if (typeof api.getCurrentWindow === "function") return api.getCurrentWindow();
    if (typeof api.getCurrent === "function") return api.getCurrent();
    if (api.appWindow) return api.appWindow;
  } catch { /* fall through */ }
  return null;
}

async function windowCmd(method, cmd) {
  if (window.__TT_MOCK_TAURI__ && !window.__TAURI__ && !window.__TAURI_INTERNALS__) {
    if (method === "isMaximized") return !!document.documentElement.classList.contains("tt-tauri-maximized");
    if (method === "toggleMaximize") document.documentElement.classList.toggle("tt-tauri-maximized");
    return undefined;
  }
  const win = tauriWindow();
  if (win && typeof win[method] === "function") return win[method]();
  return tauriInvoke(cmd);
}

export const tauriChrome = {
  minimize: () => windowCmd("minimize", "plugin:window|minimize"),
  toggleMaximize: () => windowCmd("toggleMaximize", "plugin:window|toggle_maximize"),
  close: () => windowCmd("close", "plugin:window|close"),
  isMaximized: () => windowCmd("isMaximized", "plugin:window|is_maximized"),
  startDragging: () => windowCmd("startDragging", "plugin:window|start_dragging"),
};

/** Subscribe to maximised-state changes. Returns an unsubscribe function. */
export function watchMaximized(cb) {
  let stopped = false;
  const push = (value) => { if (!stopped && typeof value === "boolean") cb(value); };
  tauriChrome.isMaximized().then(push).catch(() => {});
  const win = tauriWindow();
  const unlisteners = [];
  if (win?.onResized) {
    Promise.resolve(win.onResized(() => { tauriChrome.isMaximized().then(push).catch(() => {}); }))
      .then((off) => { if (typeof off === "function") unlisteners.push(off); })
      .catch(() => {});
  }
  const onResize = () => { tauriChrome.isMaximized().then(push).catch(() => {}); };
  window.addEventListener("resize", onResize);
  return () => {
    stopped = true;
    window.removeEventListener("resize", onResize);
    unlisteners.forEach((off) => { try { off(); } catch { /* ignore */ } });
  };
}
