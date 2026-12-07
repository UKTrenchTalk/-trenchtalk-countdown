// out16: native Windows toasts via tauri-plugin-notification (app 1.1.0+). While the app is running (even minimised)
// the Firestore activity feed calls showWindowsToast(); nothing is sent through FCM for Windows.
import { tauriInvoke } from "./platform.js";

export async function windowsStatus() {
  try {
    const granted = await tauriInvoke("plugin:notification|is_permission_granted");
    return { state: granted ? "granted" : "default" };
  } catch { return { state: "update-app" }; }   // 1.0.x app: plugin missing
}
export async function enableWindows({ ask = false } = {}) {
  const s = await windowsStatus();
  if (s.state !== "default" || !ask) return s;
  try {
    const r = await tauriInvoke("plugin:notification|request_permission");
    return { state: r === "granted" ? "granted" : "denied" };
  } catch { return { state: "update-app" }; }
}
export function showWindowsToast({ title, body }) {
  return tauriInvoke("plugin:notification|notify", { options: { title: String(title).slice(0, 80), body: String(body).slice(0, 200) } }).catch(() => {});
}
