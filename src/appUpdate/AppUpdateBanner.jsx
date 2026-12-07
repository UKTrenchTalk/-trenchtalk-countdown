// out16: themed "new version available" banner for the Android and Windows apps (hidden on the website).
import { useEffect, useState } from "react";
import { isNativeApp } from "../native/nativeBridge.js";
import { checkForUpdate, downloadWindowsUpdate, restartWindowsUpdate, installAndroidUpdate } from "./appUpdate.js";
import "./appUpdate.css";

const SNOOZE_KEY = "tt-update-snooze"; // { version, until }
const snoozed = (v) => { try { const s = JSON.parse(localStorage.getItem(SNOOZE_KEY) || "{}"); return s.version === v && s.until > Date.now(); } catch { return false; } };

export default function AppUpdateBanner() {
  const [info, setInfo] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | downloading | ready | installing | error
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!isNativeApp()) return undefined;
    let alive = true;
    const run = async () => {
      const found = await checkForUpdate().catch(() => null);
      if (!alive || !found || snoozed(found.latest.version)) return;
      setInfo(found);
      if (found.mode === "restart") {          // Windows: fetch it quietly, then offer a restart
        setPhase("downloading");
        try { await downloadWindowsUpdate(found, setPct); if (alive) setPhase("ready"); }
        catch { if (alive) { setPhase("error"); setMsg("Couldn't download the update."); } }
      }
    };
    const t = setTimeout(run, 6000);           // after the splash, never on first paint
    const every = setInterval(run, 6 * 60 * 60 * 1000);
    return () => { alive = false; clearTimeout(t); clearInterval(every); };
  }, []);

  if (!info) return null;
  const v = info.latest.version;
  const later = () => { try { localStorage.setItem(SNOOZE_KEY, JSON.stringify({ version: v, until: Date.now() + 3 * 86400000 })); } catch { /* ignore */ } setInfo(null); };
  const toDownloadPage = () => window.location.assign("/download");

  async function primary() {
    setMsg("");
    if (info.mode === "restart") {
      if (phase === "error") { setPhase("downloading"); try { await downloadWindowsUpdate(info, setPct); setPhase("ready"); } catch { setPhase("error"); setMsg("Couldn't download the update."); } return; }
      setPhase("installing"); try { await restartWindowsUpdate(info); } catch { setPhase("error"); setMsg("Update failed. Get it from the download page instead."); }
      return;
    }
    if (info.mode === "one-tap") {
      setPhase("downloading"); setPct(0);
      try {
        const status = await installAndroidUpdate(info, setPct);
        if (status === "permission-denied") { setPhase("idle"); setMsg("Allow TrenchTalk to install updates, then tap Update again."); return; }
        setPhase("installing"); setMsg("Tap Update in the Android installer to finish.");
      } catch { toDownloadPage(); }
      return;
    }
    toDownloadPage();
  }

  const label = info.mode === "restart"
    ? (phase === "ready" ? "Restart to update" : phase === "installing" ? "Updating…" : phase === "error" ? "Try again" : `Downloading… ${pct ? `${pct}%` : ""}`)
    : phase === "downloading" ? `Downloading… ${pct}%` : phase === "installing" ? "Install" : info.mode === "one-tap" ? "Update" : "Get the update";
  const busy = phase === "downloading" || (info.mode === "restart" && phase === "installing");
  const text = info.mode === "manual" && info.platform === "android"
    ? <>TrenchTalk <b>{v}</b> is out. Open <b>trenchtalk.live/download</b> in your browser to install it. This is the last manual update.</>
    : info.mode === "manual" ? <>TrenchTalk <b>{v}</b> is out with notifications and auto-updates. Download it once and future updates install themselves.</>
    : info.mode === "restart" ? <>TrenchTalk <b>{v}</b> {phase === "ready" ? "is ready to install." : "is downloading in the background."}</>
    : <>TrenchTalk <b>{v}</b> is available. Update in one tap.</>;

  return (
    <div className="tt-update-banner" role="status" aria-live="polite">
      <span className="tt-update-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      <p>{text}{msg && <span className="tt-update-msg"> {msg}</span>}</p>
      {!(info.mode === "manual" && info.platform === "android") && (
        <button type="button" className="tt-update-go" disabled={busy} onClick={primary}>{label}</button>
      )}
      <button type="button" className="tt-update-x" aria-label="Remind me later" onClick={later}>
        <svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      {phase === "downloading" && pct > 0 && <span className="tt-update-bar" style={{ width: `${pct}%` }} aria-hidden="true" />}
    </div>
  );
}
