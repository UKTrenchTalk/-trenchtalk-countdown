// out14: /download — get the TrenchTalk Android (APK) and Windows (EXE) apps.
// Rendered on its own from main.jsx (no sign-in needed), styled like the login page.
import { useEffect, useMemo, useState } from "react";
import { TTIcon } from "../components/TTLogo.jsx";
import { APP_DOWNLOADS, downloadUrl, formatSize, loadReleases } from "../native/appDownloads.js"; // out16: live /downloads/version.json
import { isNativeApp, nativePlatform } from "../native/nativeBridge.js";
import "./DownloadPage.css";

function detectDevice() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1)) return "ios";
  if (/Windows/i.test(ua)) return "windows";
  return "other";
}

const AndroidGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7.2 9.3h9.6c.5 0 .9.4.9.9v6.6c0 .5-.4.9-.9.9h-.9v2.4a1.1 1.1 0 0 1-2.2 0v-2.4h-3.4v2.4a1.1 1.1 0 0 1-2.2 0v-2.4h-.9a.9.9 0 0 1-.9-.9v-6.6c0-.5.4-.9.9-.9Zm-2.6 0a1.1 1.1 0 0 1 1.1 1.1v4.8a1.1 1.1 0 0 1-2.2 0v-4.8c0-.6.5-1.1 1.1-1.1Zm14.8 0a1.1 1.1 0 0 1 1.1 1.1v4.8a1.1 1.1 0 0 1-2.2 0v-4.8c0-.6.5-1.1 1.1-1.1ZM8.6 3.2l.9 1.4a5.9 5.9 0 0 1 5 0l.9-1.4a.35.35 0 1 1 .6.4l-.9 1.4a5 5 0 0 1 2.5 3.6H6.4A5 5 0 0 1 8.9 5l-.9-1.4a.35.35 0 1 1 .6-.4Zm1.1 3.2a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Zm4.6 0a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Z"/></svg>
);
const WindowsGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5.3 10.4 4.3v7.1H3V5.3Zm8.4-1.1L21 3v8.4h-9.6V4.2ZM3 12.6h7.4v7.1L3 18.7v-6.1Zm8.4 0H21V21l-9.6-1.3v-7.1Z"/></svg>
);
const DownloadGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

const PLATFORMS = [
  {
    key: "android",
    name: "Android",
    kind: "APK",
    Glyph: AndroidGlyph,
    steps: [
      <>Tap <b>Download APK</b> and open the file when it finishes.</>,
      <>If Android asks, allow <b>Install unknown apps</b> for your browser or Files app.</>,
      <>Tap <b>Install</b>, then open TrenchTalk from your home screen.</>,
    ],
    note: "Play Protect may say it doesn't recognise the developer. That's normal for apps outside the Play Store — tap “Install anyway”.",
  },
  {
    key: "windows",
    name: "Windows",
    kind: "EXE",
    Glyph: WindowsGlyph,
    steps: [
      <>Click <b>Download EXE</b> and run the <b>TrenchTalk-Setup</b> file.</>,
      <>If you see “Windows protected your PC”, click <b>More info</b> then <b>Run anyway</b>.</>,
      <>Follow the installer. TrenchTalk is added to your Start menu and desktop.</>,
    ],
    note: "The installer isn't code-signed yet, so SmartScreen shows a warning the first time. It installs just for you — no admin needed.",
  },
];

export default function DownloadPage() {
  const device = useMemo(detectDevice, []);
  const inApp = useMemo(isNativeApp, []);
  const [isIn, setIn] = useState(false);
  const [releases, setReleases] = useState(APP_DOWNLOADS); // out16
  useEffect(() => { let on = true; loadReleases().then((r) => { if (on) setReleases(r); }); return () => { on = false; }; }, []);
  useEffect(() => {
    document.title = "Download the app · TrenchTalk";
    const t = requestAnimationFrame(() => setIn(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const ordered = device === "windows" ? [...PLATFORMS].reverse() : PLATFORMS;

  return (
    <div className={`tt-dl${isIn ? " is-in" : ""}`}>
      <div className="tt-dl-bg" aria-hidden="true" />
      <div className="tt-dl-orb" aria-hidden="true" />
      <div className="tt-dl-orb is-b" aria-hidden="true" />
      <div className="tt-dl-sweep" aria-hidden="true" />

      <header className="tt-dl-top tt-dl-rise">
        <a className="tt-dl-lock" href="/" aria-label="TrenchTalk home">
          <TTIcon size={34} strokeWidth={5} />
          <b>TRENCH<i>TALK</i></b>
        </a>
        <a className="tt-dl-ghost" href="/">Use in browser</a>
      </header>

      <main className="tt-dl-main">
        <section className="tt-dl-hero tt-dl-rise" style={{ "--d": ".08s" }}>
          <span className="tt-dl-eyebrow">Download · v{releases.windows.version || releases.android.version}</span>
          <h1>TrenchTalk, <span>as an app.</span></h1>
          <p>Your communities, chats and wallet in their own window — faster to open, full screen, and always up to date.</p>
          {inApp && (
            <div className="tt-dl-inapp" role="status">
              You're already using the TrenchTalk {nativePlatform() === "windows" ? "Windows" : "Android"} app. <a href="/">Back to the trenches →</a>
            </div>
          )}
        </section>

        <section className="tt-dl-cards" aria-label="Downloads">
          {ordered.map((p, i) => {
            const info = releases[p.key] || APP_DOWNLOADS[p.key];
            const size = formatSize(info.bytes);
            const recommended = device === p.key;
            return (
              <article key={p.key} className={`tt-dl-card tt-dl-rise${recommended ? " is-rec" : ""}`} style={{ "--d": `${0.16 + i * 0.08}s` }}>
                {recommended && <span className="tt-dl-rec">For this device</span>}
                <div className="tt-dl-card-head">
                  <div className="tt-dl-appicon">
                    <img src="/icons/app-icon.png" alt="" width="76" height="76" />
                    <span className="tt-dl-os"><p.Glyph /></span>
                  </div>
                  <div>
                    <h2>{p.name}</h2>
                    <div className="tt-dl-meta">
                      <span>{p.kind}</span>
                      {size && <span>{size}</span>}
                      <span>v{info.version}</span>
                    </div>
                    <div className="tt-dl-req">{info.minOs}</div>
                  </div>
                </div>

                <a className="tt-dl-btn" href={downloadUrl(p.key, info)} download={info.file}>
                  <DownloadGlyph />
                  Download {p.kind}
                </a>

                <ol className="tt-dl-steps">
                  {p.steps.map((s, n) => <li key={n}>{s}</li>)}
                </ol>
                <p className="tt-dl-note">{p.note}</p>
              </article>
            );
          })}
        </section>

        <section className="tt-dl-more tt-dl-rise" style={{ "--d": ".36s" }}>
          <div className="tt-dl-soon">
            <span className="tt-dl-dot" aria-hidden="true" />
            <div>
              <strong>iPhone, Google Play &amp; Microsoft Store versions are coming.</strong>
              <span>{device === "ios" ? "On iPhone? For now, open TrenchTalk in Safari and tap Share → Add to Home Screen." : "Until then, these direct downloads get you the full app."}</span>
            </div>
          </div>
          <a className="tt-dl-browser" href="/">Use TrenchTalk in your browser <span aria-hidden="true">→</span></a>
        </section>
      </main>

      <footer className="tt-dl-foot tt-dl-rise" style={{ "--d": ".44s" }}>
        <span>© {new Date().getFullYear()} TRENCHTALK</span>
        <span>Only download TrenchTalk from trenchtalk.live. We will never DM you an app file or ask for your seed phrase.</span>
      </footer>
    </div>
  );
}
