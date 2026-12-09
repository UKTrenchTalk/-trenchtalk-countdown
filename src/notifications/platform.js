// out16: which notification transport this device uses.
//   "android" = Capacitor app (native FCM),  "windows" = Tauri app (native toasts),  "web" = browser (FCM web push).
import { nativePlatform } from "../native/nativeBridge.js";

export function notifyPlatform() {
  const p = nativePlatform();
  if (p === "android") return "android";
  if (p === "windows") return "windows";
  return "web";
}

/** Capacitor native plugin call that works on the remote site without bundling @capacitor/core. */
export function capCall(plugin, method, options = {}) {
  const cap = typeof window !== "undefined" ? window.Capacitor : null;
  if (!cap) return Promise.reject(new Error("Capacitor unavailable"));
  const header = cap.PluginHeaders?.find((h) => h.name === plugin);
  if (!header) return Promise.reject(Object.assign(new Error(`${plugin} not in this app version`), { code: "UNAVAILABLE" }));
  if (typeof cap.nativePromise === "function") return cap.nativePromise(plugin, method, options);
  const fn = cap.Plugins?.[plugin]?.[method];
  return fn ? fn(options) : Promise.reject(new Error(`${plugin}.${method} unavailable`));
}
export const capHas = (plugin) => { if (typeof window === "undefined" || !window.Capacitor) return false; const c = window.Capacitor; try { if (c.isPluginAvailable?.(plugin)) return true; } catch {} return !!(c.PluginHeaders?.some((h) => h.name === plugin) || (c.isNativePlatform?.() && c.Plugins?.[plugin])); };
export function capListen(plugin, event, cb) {
  const cap = window.Capacitor;
  if (!cap?.addListener || !capHas(plugin)) return () => {};
  let handle = null, removed = false;
  try {
    const r = cap.addListener(plugin, event, cb);
    Promise.resolve(r).then((h) => { handle = h; if (removed) h?.remove?.(); }).catch(() => {});
  } catch { /* ignore */ }
  return () => { removed = true; handle?.remove?.(); };
}

/** Tauri IPC from the remote site (works with or without withGlobalTauri). */
export function tauriInvoke(cmd, args = {}) {
  const t = typeof window !== "undefined" ? window.__TAURI_INTERNALS__ : null;
  if (!t?.invoke) return Promise.reject(new Error("Tauri unavailable"));
  return t.invoke(cmd, args);
}
