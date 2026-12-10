// TrenchTalk splash (out13b look, TC-44 engine).
// The first splash of a page load is static HTML in index.html (#tt-boot), so it is on screen from the first
// paint instead of after the whole app bundle has downloaded and React has rendered. Every animated property is
// transform or opacity (compositor only), so it keeps moving smoothly while the app boots on the main thread.
// Later plays (after a sign-in) render the same markup from React (SplashScreen), as a quicker cut.
//
// Anything can keep it on screen with holdSplash(key) / releaseSplash(key).
// It always stays up for a short minimum so it never just flashes, then fades out.
import { useEffect, useRef, useState } from "react";
import "./Splash.css";

const holds = new Set(["boot"]);
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn(holds.size > 0));
export function holdSplash(key = "app") { if (!holds.has(key)) { holds.add(key); emit(); } }
export function releaseSplash(key = "app") { if (holds.delete(key)) emit(); }
// "show" while the splash is up (including its minimum time), "leaving" during the hand-off, otherwise "hidden".
// The login page uses this to start its entrance animation when the splash lets go.
let livePhase = typeof document !== "undefined" && document.getElementById("tt-boot") ? "show" : "hidden";
export const splashPhase = () => livePhase;

const reducedMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
// Boot: counted from navigation start (the HTML splash has been up since first paint). Re-shows: from when shown.
const minVisible = (quick) => (reducedMotion() ? 400 : quick ? 900 : 1500);
const EXIT_MS = 480;

/** Removes the static boot splash straight away (pages that never mount SplashHost, e.g. /download). */
export function dismissBootSplash() {
  document.getElementById("tt-boot")?.remove();
  document.documentElement.classList.remove("tt-splash-open");
  livePhase = "hidden";
}

const PARTICLES = [[8, 22, 2.2, 6, .2, -40, 10], [18, 70, 1.8, 7.5, 1.1, -56, -8], [30, 38, 2.6, 5.5, .6, -30, 12], [44, 80, 1.6, 8, 1.7, -48, -6], [58, 26, 2.2, 6.5, .9, -36, 8], [70, 64, 2.8, 5.8, .3, -60, -12], [82, 44, 1.8, 7, 1.4, -44, 6], [90, 76, 2.4, 6.2, .7, -28, -10]];
const CHARS = "TRENCHTALK".split("");

export function SplashScreen({ leaving = false, quick = true }) {
  return (
    <div className={`tt-splash ${quick ? "is-quick" : ""} ${leaving ? "is-leaving" : ""}`} role="status" aria-live="polite" aria-label="Loading TrenchTalk">
      <div className="tt-splash-bg" aria-hidden="true" />
      <div className="tt-splash-orb" aria-hidden="true" />
      <div className="tt-splash-parts" aria-hidden="true">
        {PARTICLES.map(([x, y, s, d, dl, dy, dx], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%`, width: s, height: s, "--d": `${d}s`, "--dl": `${dl}s`, "--dy": `${dy}px`, "--dx": `${dx}px` }} />)}
      </div>
      <div className="tt-splash-stage">
        <div className="tt-splash-ring" aria-hidden="true" />
        <div className="tt-splash-lock">
          <div className="tt-splash-icon">
            <svg className="tt-mark" viewBox="28 24 78 78" aria-hidden="true" focusable="false">
              <g fill="none" stroke="#D4FB0C" strokeWidth="4.4" strokeLinejoin="round" strokeLinecap="butt">
                <path d="M83 80.5 H43.5 Q36 80.5 36 73 V39.5 Q36 32 43.5 32 H91 Q98.5 32 98.5 39.5 V94.5 L81.5 68 H51" />
                <path d="M51 44 H81.5" />
                <path d="M51 56 H81.5" />
              </g>
            </svg>
          </div>
          <div className="tt-splash-word" aria-hidden="true">
            {CHARS.map((c, i) => <span key={i} className={`tt-splash-ch ${i >= 6 ? "is-talk" : ""}`} style={{ "--i": i }}>{c}</span>)}
          </div>
        </div>
      </div>
      <div className="tt-splash-sweep" aria-hidden="true" />
      <div className="tt-splash-vig" aria-hidden="true" />
    </div>
  );
}

/** Mounted once next to <App /> in main.jsx. */
export default function SplashHost() {
  const boot = useRef(typeof document !== "undefined" ? document.getElementById("tt-boot") : null);
  // show | leaving | hidden. While the static boot splash is up React renders nothing ("boot").
  const [phase, setPhaseState] = useState(() => { livePhase = "show"; return boot.current ? "boot" : "show"; });
  const setPhase = (next) => { livePhase = next === "boot" ? "show" : next; setPhaseState(next); };
  const phaseRef = useRef(boot.current ? "boot" : "show");
  const shownAt = useRef(boot.current ? 0 : performance.now());
  const quickRef = useRef(!boot.current);
  const timers = useRef([]);
  useEffect(() => {
    const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
    const finishBoot = () => { boot.current?.remove(); boot.current = null; };
    const onChange = (held) => {
      clear();
      if (held) {
        if (phaseRef.current === "boot") return; // still up
        if (phaseRef.current !== "show") { shownAt.current = performance.now(); quickRef.current = true; }
        finishBoot();
        phaseRef.current = "show"; setPhase("show");
        return;
      }
      if (phaseRef.current === "hidden") return;
      const wait = Math.max(0, shownAt.current + minVisible(quickRef.current) - performance.now());
      timers.current.push(setTimeout(() => {
        const wasBoot = phaseRef.current === "boot";
        phaseRef.current = "leaving";
        if (wasBoot && boot.current) { boot.current.classList.add("is-leaving"); setPhase("boot"); livePhase = "leaving"; }
        else setPhase("leaving");
        // Lets the login page time its entrance to the hand-off.
        try { window.dispatchEvent(new Event("tt-splash-leave")); } catch { /* old browser */ }
        timers.current.push(setTimeout(() => { finishBoot(); phaseRef.current = "hidden"; setPhase("hidden"); }, EXIT_MS));
      }, wait));
    };
    listeners.add(onChange);
    onChange(holds.size > 0);
    return () => { listeners.delete(onChange); clear(); };
  }, []);
  useEffect(() => {
    // Stop the page behind from scrolling while the splash is up.
    document.documentElement.classList.toggle("tt-splash-open", phase !== "hidden");
  }, [phase]);
  if (phase === "hidden" || phase === "boot") return null;
  return <SplashScreen leaving={phase === "leaving"} quick={quickRef.current} />;
}
