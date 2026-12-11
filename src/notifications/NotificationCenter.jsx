// out16: mounts once inside App for a signed-in user.
//  - keeps this device's push token registered (silently, only if permission was already given)
//  - shows in-app toasts for live activity, and native Windows toasts when the Windows app isn't focused
//  - shows the "Turn on notifications" pop-up at a sensible moment (never during splash, Terms or the tutorial)
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Icon from "../components/Icon.jsx";
import { watchActivity } from "./activityFeed.js";
import { watchPrefs, allowed } from "./prefs.js";
import { getDeviceState, subscribeDevice, refreshDevice, enableDevice, setTapHandler } from "./deviceState.js";
import { showWindowsToast } from "./windowsNotify.js";
import "./notifications.css";

const PROMPT_KEY = "tt-notif-prompt";             // { until, count }
const PROMPT_DELAY_MS = 25000;                    // after this much time in the app…
// out21: phones and the Android app ask sooner (people open the app for a few seconds at a time there).
const promptDelay = (platform) => { try { return platform === "android" || window.matchMedia("(max-width: 750px), (pointer: coarse)").matches ? 7000 : PROMPT_DELAY_MS; } catch { return PROMPT_DELAY_MS; } };
const ENGAGED_EVENT = "tt:engaged";               // …or right after you follow / message / send a request
export const markEngaged = () => { try { window.dispatchEvent(new Event(ENGAGED_EVENT)); } catch { /* ignore */ } };

function readPrompt() { try { return JSON.parse(localStorage.getItem(PROMPT_KEY) || "{}"); } catch { return {}; } }
function writePrompt(v) { try { localStorage.setItem(PROMPT_KEY, JSON.stringify(v)); } catch { /* ignore */ } }
const splashShowing = () => !!document.querySelector(".tt-splash-bg, .tt-splash-stage");
const overlayOpen = () => !!document.querySelector('.tt-onboarding, [aria-modal="true"]:not(.tt-notif-prompt)');

export function useDeviceState() { return useSyncExternalStore(subscribeDevice, getDeviceState, getDeviceState); }

/** Turns "/?page=communities&c=x" into in-app navigation. */
export function routeUrl(url, { onNavigate, onOpenCommunity, onOpenPost }) {
  try {
    const u = new URL(url || "/", window.location.origin);
    if (u.origin !== window.location.origin) return;
    const page = u.searchParams.get("page"); const c = u.searchParams.get("c"); const id = u.searchParams.get("id");
    if (page === "mention" && id) { window.dispatchEvent(new CustomEvent("tt:open-mention", { detail: { id } })); return; } // TC-54
    if (page === "communities" && c && onOpenCommunity) onOpenCommunity(c, u.searchParams.get("p") || "");
    else if (page === "post" && id && onOpenPost) onOpenPost(id);
    else if (page && onNavigate) onNavigate(page);
  } catch { /* ignore */ }
}

export default function NotificationCenter({ user, ready = true, drawerOpen = false, activePage = "", onNavigate, onOpenCommunity, onOpenPost }) {
  const uid = user?.uid || null;
  const device = useDeviceState();
  const [prefs, setPrefs] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [promptOpen, setPromptOpen] = useState(false);
  const seen = useRef(new Set());
  const nav = useRef({ onNavigate, onOpenCommunity, onOpenPost, activePage });
  nav.current = { onNavigate, onOpenCommunity, onOpenPost, activePage };
  const open = (url) => routeUrl(url, nav.current);

  useEffect(() => watchPrefs(uid, setPrefs), [uid]);
  useEffect(() => { setTapHandler((url) => open(url)); if (uid) refreshDevice(uid); }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Service worker click -> route inside the already-open tab instead of reloading it.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;
    const onMsg = (e) => { if (e.data?.type === "tt-open") open(e.data.url); };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Live activity -> toasts.
  useEffect(() => {
    if (!uid) return undefined;
    return watchActivity(uid, (ev) => {
      if (seen.current.has(ev.id)) return;
      seen.current.add(ev.id);
      if (!allowed(ev.type)) return;
      const focused = !document.hidden && document.hasFocus();
      if (getDeviceState().platform === "windows" && !focused) { showWindowsToast(ev); return; }
      if (document.hidden) return;                         // web/android: the system push covers it
      if (ev.type === "message" && nav.current.activePage === "messages") return;
      setToasts((list) => [...list.slice(-2), { ...ev, at: Date.now() }]);
      setTimeout(() => setToasts((list) => list.filter((t) => t.id !== ev.id)), 6000);
    });
  }, [uid]);

  // When to ask.
  useEffect(() => {
    if (!uid || !ready || device.status !== "default" || prefs?.enabled === false) { setPromptOpen(false); return undefined; }
    const p = readPrompt();
    if ((p.count || 0) >= 3 || (p.until || 0) > Date.now()) return undefined;
    let timer = null;
    const tryOpen = () => {
      if (document.hidden || splashShowing() || overlayOpen()) { timer = setTimeout(tryOpen, 4000); return; }
      setPromptOpen(true);
    };
    timer = setTimeout(tryOpen, promptDelay(device.platform));
    const onEngaged = () => { clearTimeout(timer); timer = setTimeout(tryOpen, 1200); };
    window.addEventListener(ENGAGED_EVENT, onEngaged);
    return () => { clearTimeout(timer); window.removeEventListener(ENGAGED_EVENT, onEngaged); };
  }, [uid, ready, device.status, device.platform, prefs?.enabled]);

  function notNow() {
    const p = readPrompt(); const count = (p.count || 0) + 1;
    writePrompt({ count, until: Date.now() + (count >= 2 ? 30 : 7) * 86400000 });
    setPromptOpen(false);
  }
  async function turnOn() {
    const result = await enableDevice(uid);
    if (result === "granted" || result === "denied") { writePrompt({ ...readPrompt(), until: Date.now() + 365 * 86400000 }); setPromptOpen(false); }
  }
  useEffect(() => {
    if (!promptOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") notNow(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [promptOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const where = device.platform === "android" ? "on your phone" : device.platform === "windows" ? "on your PC" : "in this browser";
  return (
    <>
      {promptOpen && !drawerOpen && (
        <section className="tt-notif-prompt" role="dialog" aria-modal="false" aria-labelledby="tt-notif-prompt-title" aria-describedby="tt-notif-prompt-body">
          <button type="button" className="tt-notif-prompt-x" aria-label="Not now" onClick={notNow}><Icon name="close" size={18} /></button>
          <div className="tt-notif-bell" aria-hidden="true"><Icon name="bell" size={26} stroke={2} /><span className="tt-notif-bell-dot" /></div>
          <div className="tt-notif-prompt-copy">
            <h2 id="tt-notif-prompt-title">Turn on notifications</h2>
            <p id="tt-notif-prompt-body">Get alerts {where} for messages, follows, friend requests and replies, even when TrenchTalk is closed.</p>
            {device.error && <p className="tt-notif-prompt-error" role="alert">{device.error}</p>}
            <div className="tt-notif-prompt-actions">
              <button type="button" className="tt-notif-btn is-primary" disabled={device.busy} onClick={turnOn}>
                <Icon name="bell" size={17} />{device.busy ? "Turning on…" : "Turn on"}
              </button>
              <button type="button" className="tt-notif-btn" onClick={notNow}>Not now</button>
            </div>
            <small>You can change this any time in Settings › Notifications.</small>
          </div>
        </section>
      )}
      {toasts.length > 0 && (
        <div className="tt-notif-toasts" role="region" aria-label="New notifications" aria-live="polite">
          {toasts.map((t) => (
            <button type="button" key={t.id} className="tt-notif-toast" onClick={() => { setToasts((l) => l.filter((x) => x.id !== t.id)); open(t.url); }}>
              <span className="tt-notif-toast-icon" aria-hidden="true"><Icon name={t.type === "message" ? "mail" : t.type.startsWith("community") || t.type.startsWith("post") ? "reply" : t.type === "follow" ? "user" : t.type.startsWith("friend") ? "users" : "bell"} size={18} /></span>
              <span className="tt-notif-toast-copy"><strong>{t.title}</strong><span>{t.body}</span></span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
