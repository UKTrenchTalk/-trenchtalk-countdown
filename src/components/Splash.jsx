// TrenchTalk splash (out13b): motion-graphics intro in the style of the X promo videos.
// The speech-bubble mark draws itself, slides left while TRENCHTALK wipes open and blurs in
// letter by letter, a light sweep crosses it, then it hands off to the app with a soft blur-fade.
// CSS only (no video, no extra libraries). Same exports as out13 so App.jsx / main.jsx are unchanged.
//
// Anything can keep it on screen with holdSplash(key) / releaseSplash(key).
// It always stays up for a short minimum so it never just flashes, then fades out.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { TTIcon } from "./TTLogo.jsx";
import "./Splash.css";

const holds = new Set(["boot"]);
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn(holds.size > 0));
export function holdSplash(key = "app") { if (!holds.has(key)) { holds.add(key); emit(); } }
export function releaseSplash(key = "app") { if (holds.delete(key)) emit(); }
// "show" while the splash is up (including its minimum time), "leaving" during the hand-off, otherwise "hidden".
// The login page uses this to start its entrance animation when the splash lets go.
let livePhase = "hidden";
export const splashPhase = () => livePhase;

const reducedMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
// First open of a session plays the full intro; later plays (sign-in, reopen in the same tab) are a quicker cut.
const SEEN_KEY = "tt-splash-seen";
const seenBefore = () => { try { return sessionStorage.getItem(SEEN_KEY) === "1"; } catch { return false; } };
const markSeen = () => { try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ } };
const minVisible = (quick) => (reducedMotion() ? 650 : quick ? 1250 : 2500);
const EXIT_MS = 520;

// Deterministic particle field (no Math.random so renders are stable).
const PARTICLES = Array.from({ length: 18 }, (_, i) => {
  const r = (n) => { const x = Math.sin((i + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  return { x: 6 + r(1) * 88, y: 12 + r(2) * 76, s: 1.5 + r(3) * 2.6, far: r(4) > 0.55, d: 5 + r(5) * 5, dl: r(6) * 2, dy: 24 + r(7) * 40, dx: (r(8) - 0.5) * 30 };
});

export function SplashScreen({ leaving = false, runId = 0, quick = false }) {
  const rootRef = useRef(null);
  const wordRef = useRef(null);
  // The lockup starts with only the icon centred; --tt-shift is how far right it begins.
  useLayoutEffect(() => {
    const word = wordRef.current, root = rootRef.current;
    if (!word || !root) return undefined;
    const set = () => root.style.setProperty("--tt-shift", `${(word.offsetWidth + parseFloat(getComputedStyle(word).marginLeft || "0")) / 2}px`);
    set();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(set) : null;
    ro?.observe(word);
    return () => ro?.disconnect();
  }, [runId]);
  const chars = useMemo(() => "TRENCHTALK".split(""), []);
  return (
    <div ref={rootRef} className={`tt-splash ${quick ? "is-quick" : ""} ${leaving ? "is-leaving" : ""}`} role="status" aria-live="polite" aria-label="Loading TrenchTalk" key={runId}>
      <div className="tt-splash-bg" aria-hidden="true" />
      <div className="tt-splash-orb" aria-hidden="true" />
      <div className="tt-splash-parts" aria-hidden="true">
        {PARTICLES.map((p, i) => (
          <i key={i} className={p.far ? "is-far" : ""} style={{ left: `${p.x}%`, top: `${p.y}%`, width: p.s, height: p.s, "--d": `${p.d}s`, "--dl": `${p.dl}s`, "--dy": `${-p.dy}px`, "--dx": `${p.dx}px` }} />
        ))}
      </div>
      <div className="tt-splash-stage">
        <div className="tt-splash-ring" aria-hidden="true" />
        <div className="tt-splash-lock">
          <div className="tt-splash-icon"><TTIcon size="100%" /></div>
          <div className="tt-splash-word" ref={wordRef} aria-hidden="true">
            {chars.map((c, i) => (
              <span key={i} className={`tt-splash-ch ${i >= 6 ? "is-talk" : ""}`} style={{ "--i": i }}>{c}</span>
            ))}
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
  const [phase, setPhaseState] = useState(() => { livePhase = "show"; return "show"; }); // show | leaving | hidden
  const setPhase = (next) => { livePhase = next; setPhaseState(next); };
  const [runId, setRunId] = useState(0);
  const [quick, setQuick] = useState(() => seenBefore());
  const phaseRef = useRef("show");
  const shownAt = useRef(performance.now());
  const timers = useRef([]);
  const seenQuick = useRef(quick);
  seenQuick.current = quick;
  useEffect(() => {
    const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
    const onChange = (held) => {
      clear();
      if (held) {
        if (phaseRef.current !== "show") { shownAt.current = performance.now(); setQuick(seenBefore()); setRunId(id => id + 1); }
        phaseRef.current = "show"; setPhase("show");
        return;
      }
      const wait = Math.max(0, shownAt.current + minVisible(seenQuick.current) - performance.now());
      timers.current.push(setTimeout(() => {
        phaseRef.current = "leaving"; setPhase("leaving");
        markSeen();
        // Lets the login page time its entrance to the hand-off.
        try { window.dispatchEvent(new Event("tt-splash-leave")); } catch { /* old browser */ }
        timers.current.push(setTimeout(() => { phaseRef.current = "hidden"; setPhase("hidden"); }, EXIT_MS));
      }, wait));
    };
    listeners.add(onChange);
    onChange(holds.size > 0);
    return () => { listeners.delete(onChange); clear(); };
  }, []);
  useEffect(() => {
    // Stop the page behind from scrolling while the splash is up.
    if (phase === "hidden") { document.documentElement.classList.remove("tt-splash-open"); return undefined; }
    document.documentElement.classList.add("tt-splash-open");
    return undefined;
  }, [phase]);
  if (phase === "hidden") return null;
  return <SplashScreen leaving={phase === "leaving"} runId={runId} quick={quick} />;
}
