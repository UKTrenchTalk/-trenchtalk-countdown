// out16: native Android push via @capacitor/push-notifications (+ TTPush helper in MainActivity).
import { capCall, capHas, capListen } from "./platform.js";
import { saveToken, removeToken, storedToken, forgetToken } from "./tokens.js";

let listenersOn = false;
export async function androidStatus() {
  if (!capHas("PushNotifications") || !capHas("TTPush")) return { state: "update-app" };     // APK older than 1.1.0
  const { firebase } = await capCall("TTPush", "status").catch(() => ({ firebase: false }));
  if (!firebase) return { state: "unconfigured" };                                           // built without google-services.json
  const { receive } = await capCall("PushNotifications", "checkPermissions").catch(() => ({ receive: "denied" }));
  return { state: receive === "granted" ? "granted" : receive === "denied" ? "denied" : "default" };
}

export async function enableAndroid(uid, { ask = false, onTap } = {}) {
  const status = await androidStatus();
  if (["update-app", "unconfigured"].includes(status.state)) return status;
  let state = status.state;
  if (state !== "granted" && ask) {
    const { receive } = await capCall("PushNotifications", "requestPermissions").catch(() => ({ receive: "denied" }));
    state = receive === "granted" ? "granted" : "denied";
  }
  if (state !== "granted") return { state };
  if (!listenersOn) {
    listenersOn = true;
    capListen("PushNotifications", "pushNotificationActionPerformed", (e) => onTap?.(e?.notification?.data?.url || "/"));
  }
  const token = await new Promise((resolve, reject) => {
    const offOk = capListen("PushNotifications", "registration", (t) => { offOk(); offErr(); resolve(t?.value); });
    const offErr = capListen("PushNotifications", "registrationError", (e) => { offOk(); offErr(); reject(new Error(e?.error || "Registration failed")); });
    capCall("PushNotifications", "register").catch((e) => { offOk(); offErr(); reject(e); });
    setTimeout(() => { offOk(); offErr(); reject(new Error("Registration timed out")); }, 20000);
  });
  if (!token) throw new Error("No device token");
  const version = (await capCall("TTUpdate", "getVersion").catch(() => ({})))?.version || "";
  await saveToken(uid, token, "android", version);
  return { state: "granted", token };
}

export async function disableAndroid(uid) {
  const token = storedToken("android");
  if (token && uid) await removeToken(uid, token).catch(() => {});
  await capCall("PushNotifications", "unregister").catch(() => {});
  forgetToken("android");
}
