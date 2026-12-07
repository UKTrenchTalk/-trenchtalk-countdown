// out16: "is this device set up for notifications?" shared by the pop-up and Settings.
import { notifyPlatform } from "./platform.js";
import { webSupported, webPermission, enableWeb, disableWeb } from "./webPush.js";
import { androidStatus, enableAndroid, disableAndroid } from "./androidPush.js";
import { windowsStatus, enableWindows } from "./windowsNotify.js";

// status: loading | granted | default | denied | unsupported | update-app | unconfigured | off
let state = { platform: notifyPlatform(), status: "loading", busy: false, error: "" };
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((fn) => fn(state)); };
export const getDeviceState = () => state;
export function subscribeDevice(fn) { subs.add(fn); return () => subs.delete(fn); }

let tapHandler = null;
export const setTapHandler = (fn) => { tapHandler = fn; };
const OFF_KEY = "tt-notif-device-off";
const deviceOff = () => { try { return localStorage.getItem(OFF_KEY) === "1"; } catch { return false; } };

async function run(uid, ask) {
  const p = state.platform;
  if (p === "android") return enableAndroid(uid, { ask, onTap: (url) => tapHandler?.(url) });
  if (p === "windows") return enableWindows({ ask });
  if (!(await webSupported())) return { state: "unsupported" };
  if (!ask && webPermission() !== "granted") return { state: webPermission() };
  return enableWeb(uid, { ask });
}

/** Silent check on sign-in: re-registers the token if permission is already granted. Never shows a prompt. */
export async function refreshDevice(uid) {
  if (!uid) return;
  if (deviceOff()) { set({ status: "off" }); return; }
  try { const r = await run(uid, false); set({ status: r.state, error: "" }); }
  catch (e) { set({ status: "default", error: e?.message || "" }); }
}

/** From a button press: asks the OS/browser for permission and registers this device. */
export async function enableDevice(uid) {
  try { localStorage.removeItem(OFF_KEY); } catch { /* ignore */ }
  set({ busy: true, error: "" });
  try {
    const r = await run(uid, true);
    set({ status: r.state, busy: false,
      error: r.state === "denied" ? "Notifications are blocked. Allow them in your browser or phone settings, then try again." : "" });
    return r.state;
  } catch (e) { set({ busy: false, error: e?.message || "Could not turn on notifications." }); return "error"; }
}

export async function disableDevice(uid) {
  try { localStorage.setItem(OFF_KEY, "1"); } catch { /* ignore */ }
  set({ busy: true });
  try { if (state.platform === "android") await disableAndroid(uid); else if (state.platform === "web") await disableWeb(uid); }
  finally { set({ busy: false, status: "off" }); }
}

export const DEVICE_LABEL = { web: "this browser", android: "this phone", windows: "this PC" };
export function statusText(s) {
  switch (s.status) {
    case "granted": return `On for ${DEVICE_LABEL[s.platform]}.`;
    case "default": return `Off for ${DEVICE_LABEL[s.platform]}. Turn them on to get alerts when TrenchTalk is closed.`;
    case "denied": return s.platform === "android" ? "Blocked in Android settings. Open Settings > Apps > TrenchTalk > Notifications." : "Blocked in your browser. Click the lock icon next to trenchtalk.live and allow notifications.";
    case "off": return `Turned off for ${DEVICE_LABEL[s.platform]}.`;
    case "update-app": return "Update the TrenchTalk app to 1.1.0 or newer to get notifications.";
    case "unconfigured": return "Push isn't set up in this app build yet. You'll still see alerts while the app is open.";
    case "unsupported": return "This browser doesn't support push notifications. On iPhone, add TrenchTalk to your Home Screen first.";
    default: return "Checking…";
  }
}
