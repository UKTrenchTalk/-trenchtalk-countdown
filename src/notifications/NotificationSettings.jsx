// out16: Settings › Notifications. Rendered by ProfileSettings with its own Panel/SettingRow/Toggle so it matches.
import { useEffect, useState } from "react";
import { PREF_TYPES, DEFAULT_PREFS, watchPrefs, savePrefs } from "./prefs.js";
import { enableDevice, disableDevice, refreshDevice, statusText } from "./deviceState.js";
import { useDeviceState } from "./NotificationCenter.jsx";
import { sendTestPush } from "./notifyServer.js";
import Icon from "../components/Icon.jsx";
import "./notifications.css";

export default function NotificationSettings({ uid, Panel, SettingRow, Toggle }) {
  const device = useDeviceState();
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [note, setNote] = useState("");
  useEffect(() => watchPrefs(uid, setPrefs), [uid]);
  useEffect(() => { if (uid && device.status === "loading") refreshDevice(uid); }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (key, value) => { setPrefs((p) => ({ ...p, [key]: value })); savePrefs(uid, { [key]: value }).catch(() => setNote("Couldn't save. Check your connection.")); };
  async function test() {
    setNote("Sending…");
    const r = await sendTestPush();
    setNote(!r ? "Couldn't reach the notification service." : r.error ? r.error : r.sent > 0 ? "Sent! It should pop up in a few seconds." : r.skipped === "no-devices" ? "No devices are registered yet. Turn notifications on first." : r.skipped === "prefs" ? "Notifications are turned off above." : "Nothing was sent.");
  }
  const on = device.status === "granted";
  const canTurnOn = ["default", "off", "denied"].includes(device.status);
  return <>
    <Panel title="This device" description="Notifications are set up separately on each browser, phone and PC.">
      <div className="tt-notif-device">
        <div className={`tt-notif-bell is-small ${on ? "is-on" : ""}`} aria-hidden="true"><Icon name="bell" size={20} stroke={2} /></div>
        <p role="status">{statusText(device)}</p>
        <div className="tt-notif-device-actions">
          {canTurnOn && <button type="button" className="tt-notif-btn is-primary" disabled={device.busy} onClick={() => enableDevice(uid)}>{device.busy ? "Turning on…" : "Turn on"}</button>}
          {on && device.platform !== "windows" && <button type="button" className="tt-notif-btn" onClick={test}>Send a test</button>}
          {on && device.platform !== "windows" && <button type="button" className="tt-notif-btn" disabled={device.busy} onClick={() => disableDevice(uid)}>Turn off here</button>}
        </div>
      </div>
      {device.error && <p className="tt-notif-prompt-error" role="alert">{device.error}</p>}
      {note && <p className="tt-notif-note" role="status">{note}</p>}
    </Panel>
    <Panel title="What to notify me about" description="These follow your account to every device.">
      <SettingRow title="Allow notifications" description="Master switch for push and pop-up alerts."><Toggle checked={prefs.enabled !== false} onChange={(v) => change("enabled", v)} label="Allow notifications" /></SettingRow>
      <div className={prefs.enabled === false ? "tt-notif-disabled" : ""} aria-disabled={prefs.enabled === false}>
        {PREF_TYPES.map(([key, title, description]) => (
          <SettingRow key={key} title={title} description={description}><Toggle checked={prefs.enabled !== false && prefs[key] !== false} onChange={(v) => prefs.enabled !== false && change(key, v)} label={title} /></SettingRow>
        ))}
      </div>
    </Panel>
  </>;
}
