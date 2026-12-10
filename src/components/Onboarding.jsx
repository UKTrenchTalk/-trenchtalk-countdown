import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./Onboarding.css";

// Interactive spotlight tour over the real app (out13d).
// Shown once per user (users/{uid}.onboardingCompleted + localStorage fallback).
export const onboardingStorageKey = (uid) => `tt-onboarding-done-${uid}`;

const PHONE = "(max-width: 750px)";
const reducedMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const isPhone = () => { try { return window.matchMedia(PHONE).matches; } catch { return false; } };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const raf = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

// tour: data-tour attribute. drawer: open the phone account drawer first.
// desktopOnly / phoneOnly: drop the step on the other layout.
// revealPage: navigate here first if the target isn't on screen (e.g. Wallet on desktop lives in Settings).
export const TOUR_STEPS = [
  { id: "welcome", title: "Welcome to TrenchTalk", body: "A short tour of the real app. Tap the highlighted area to go there, or use Next. You can skip and replay it any time from Settings → Help & Legal." },
  { id: "home", tour: "home", title: "Home", body: "This is your feed from people you follow. It's the first place you land, and where new posts show up." },
  { id: "explore", tour: "explore", title: "Explore", body: "Search members to follow or add as friends, and browse live trending Solana coins. Paste a contract address to look one up." },
  { id: "notifications", tour: "notifications", title: "Notifications", body: "Friend requests, mentions and community alerts land here so you don't miss a thing." },
  { id: "messages", tour: "messages", title: "Messages", body: "Once a friend request is accepted you can DM instantly — with images, replies, reactions and typing indicators." },
  { id: "communities", tour: "communities", title: "Communities", body: "Rooms are split into channels and categories. Roles colour your name and unlock channels; some have slowmode or are 18+ only." },
  { id: "saved", tour: "saved", title: "Saved", body: "Posts you bookmark are kept here so you can find them later.", desktopOnly: true },
  { id: "create", tour: "create", title: "Create", body: "Share a thought, a chart or a call with your community. On your phone this is the + button." },
  { id: "wallet", tour: "wallet", title: "Wallet", body: "Connect Phantom, Solflare or Backpack to see balances and send. TrenchTalk is non-custodial: we never hold your coins or see your keys.", drawer: true }, // out28: Wallet is in the desktop sidebar now
  { id: "profile", tour: "profile", title: "Profile & Settings", body: "Your profile lives here, and the cog opens Settings. Replay this tour any time from Settings → Help & Legal.", drawer: true, revealPage: "home" },
  { id: "done", title: "You're all set", body: "That's the tour. Hop into a community, post something, or customise your profile whenever you're ready." }
];

function stepsForViewport() {
  const phone = isPhone();
  return TOUR_STEPS.filter((step) => !(step.desktopOnly && phone) && !(step.phoneOnly && !phone));
}

function isShown(el) {
  if (!el) return false;
  let node = el;
  while (node && node.nodeType === 1) {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    node = node.parentElement;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 2 && rect.height >= 2;
}

function findTourEl(name) {
  if (!name) return null;
  const nodes = [...document.querySelectorAll(`[data-tour="${name}"]`)].filter(isShown);
  return nodes.find(onScreen) || nodes[0] || null;
}

function onScreen(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width >= 2 && rect.height >= 2
    && rect.bottom > 8 && rect.top < window.innerHeight - 8
    && rect.right > 8 && rect.left < window.innerWidth - 8;
}

function measure(el) {
  const rect = el.getBoundingClientRect();
  const pad = 6;
  const radius = Math.min(18, parseFloat(window.getComputedStyle(el).borderRadius) || 12);
  return {
    top: Math.max(6, rect.top - pad),
    left: Math.max(6, rect.left - pad),
    width: Math.min(window.innerWidth - 12, rect.width + pad * 2),
    height: Math.min(window.innerHeight - 12, rect.height + pad * 2),
    radius: Math.max(10, radius + 4),
    cx: rect.left + rect.width / 2,
    cy: rect.top + rect.height / 2,
    raw: rect
  };
}

function placeTip(box, tipW, tipH) {
  const gap = 14, margin = 10, vw = window.innerWidth, vh = window.innerHeight;
  const rooms = {
    right: vw - (box.left + box.width) - margin,
    left: box.left - margin,
    bottom: vh - (box.top + box.height) - margin,
    top: box.top - margin
  };
  // Sidebar items sit on the left; tab-bar items sit at the bottom.
  let side = "right";
  if (box.left < vw * 0.34 && rooms.right >= tipW + gap) side = "right";
  else if (box.top + box.height > vh * 0.72 && rooms.top >= tipH + gap) side = "top";
  else if (rooms.bottom >= tipH + gap && rooms.bottom >= rooms.top) side = "bottom";
  else if (rooms.top >= tipH + gap) side = "top";
  else if (rooms.right >= tipW + gap) side = "right";
  else if (rooms.left >= tipW + gap) side = "left";
  else side = Object.entries(rooms).sort((a, b) => b[1] - a[1])[0][0];

  let top = box.top, left = box.left;
  if (side === "right") { left = box.left + box.width + gap; top = box.cy - tipH / 2; }
  if (side === "left") { left = box.left - gap - tipW; top = box.cy - tipH / 2; }
  if (side === "bottom") { top = box.top + box.height + gap; left = box.cx - tipW / 2; }
  if (side === "top") { top = box.top - gap - tipH; left = box.cx - tipW / 2; }
  left = Math.min(Math.max(margin, left), vw - tipW - margin);
  top = Math.min(Math.max(margin, top), vh - tipH - margin);

  let arrow = 24;
  if (side === "right" || side === "left") arrow = Math.min(tipH - 24, Math.max(24, box.cy - top));
  else arrow = Math.min(tipW - 24, Math.max(24, box.cx - left));
  return { top, left, side, arrow };
}

export default function Onboarding({ name, onFinish, onNavigate, onOpenDrawer, onCloseDrawer }) {
  const steps = useMemo(() => stepsForViewport(), []);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState(null);
  const [tipPos, setTipPos] = useState(null);
  const [ready, setReady] = useState(false);
  const [closing, setClosing] = useState(false);
  const tipRef = useRef(null);
  const targetRef = useRef(null);
  const indexRef = useRef(0);
  const navRef = useRef(onNavigate);
  const openRef = useRef(onOpenDrawer);
  const closeRef = useRef(onCloseDrawer);
  const goRef = useRef(null);
  indexRef.current = index;
  navRef.current = onNavigate;
  openRef.current = onOpenDrawer;
  closeRef.current = onCloseDrawer;
  const step = steps[index] || steps[0];
  const last = index === steps.length - 1;
  const welcomeName = step.id === "welcome" && name
    ? (/[.!?]$/.test(name) ? `Welcome, ${name}` : `Welcome, ${name}.`)
    : null;

  const finish = useCallback((reason, page) => {
    if (closing) return;
    setClosing(true);
    onCloseDrawer?.();
    setTimeout(() => { onFinish?.(reason); if (page) onNavigate?.(page); }, 200);
  }, [closing, onFinish, onNavigate, onCloseDrawer]);

  const go = useCallback((next) => {
    if (next < 0) return;
    if (next >= steps.length) { finish("completed"); return; }
    setReady(false);
    setIndex(next);
  }, [steps.length, finish]);
  goRef.current = go;

  // Resolve the target for the current step: open the drawer or a hidden page if needed, then measure.
  useLayoutEffect(() => {
    let cancelled = false;
    const stepNow = steps[index];
    targetRef.current = null;
    setBox(null);
    setTipPos(null);

    setReady(false);
    const run = async () => {
      if (!stepNow.tour) {
        if (isPhone()) closeRef.current?.();
        setReady(true);
        return;
      }
      const phone = isPhone();
      if (phone && stepNow.drawer) openRef.current?.();
      else closeRef.current?.();

      // Always reveal a hidden page (Wallet lives in Settings on desktop) before measuring.
      if (stepNow.revealPage && !phone) navRef.current?.(stepNow.revealPage);
      if (stepNow.tour === "create" && phone && !findTourEl("create")) navRef.current?.("home");

      const needsReveal = stepNow.drawer || stepNow.revealPage || stepNow.tour === "create";
      const pause = reducedMotion() ? 40 : (needsReveal ? 480 : 40);
      await wait(pause);
      await raf();
      if (cancelled) return;

      let el = findTourEl(stepNow.tour);
      if (el && !onScreen(el)) {
        el.scrollIntoView({ block: "center", inline: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
        await wait(reducedMotion() ? 0 : 280);
        await raf();
      }
      if (cancelled) return;
      el = findTourEl(stepNow.tour);
      if (!el || !onScreen(el)) {
        // One extra beat in case a panel is still mounting (Settings).
        await wait(reducedMotion() ? 0 : 320);
        await raf();
        if (cancelled) return;
        el = findTourEl(stepNow.tour);
      }
      if (!el || !onScreen(el)) {
        const hop = index + 1;
        if (hop < steps.length) { goRef.current?.(hop); return; }
        setReady(true);
        return;
      }
      targetRef.current = el;
      setBox(measure(el));
      setReady(true);
    };
    run();
    return () => { cancelled = true; };
  }, [index, steps]);

  // Keep the hole and tooltip stuck to the target through resize, scroll and layout shifts.
  useEffect(() => {
    const update = () => {
      const el = targetRef.current;
      if (!el || !document.body.contains(el)) return;
      const next = measure(el);
      setBox(next);
      const tip = tipRef.current;
      if (tip) setTipPos(placeTip(next, tip.offsetWidth, tip.offsetHeight));
    };
    const onScroll = () => update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", onScroll, true);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (box && targetRef.current) ro?.observe(targetRef.current);
    const tip = tipRef.current;
    if (box && tip) setTipPos(placeTip(box, tip.offsetWidth, tip.offsetHeight));
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", onScroll, true); ro?.disconnect(); };
  }, [box, ready, index]);

  // Clicking the highlighted control should do its real action and then advance.
  useEffect(() => {
    const el = targetRef.current;
    if (!el || !ready || !step.tour) return undefined;
    const onClick = () => { setTimeout(() => go(index + 1), 40); };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, [ready, index, step.tour, go]);

  useEffect(() => {
    const onKey = (event) => {
      if (!["ArrowRight", "ArrowLeft", "Enter", "Escape"].includes(event.key)) return;
      if (event.key === "Enter" && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") finish("skipped");
      else if (event.key === "ArrowLeft") go(index - 1);
      else if (event.key === "Enter" || event.key === "ArrowRight") last ? finish("completed") : go(index + 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, last, go, finish]);

  const hole = box && step.tour;
  const tipStyle = hole && tipPos
    ? { top: tipPos.top, left: tipPos.left, "--arrow": `${tipPos.arrow}px` }
    : undefined;

  return (
    <div className={`ttob-root ${closing ? "is-closing" : ""} ${reducedMotion() ? "is-static" : ""}`} role="dialog" aria-modal="true" aria-labelledby="ttob-title" aria-describedby="ttob-body">
      {hole ? (
        <>
          <div className="ttob-pad" style={{ top: 0, left: 0, right: 0, height: box.top }} />
          <div className="ttob-pad" style={{ top: box.top, left: 0, width: box.left, height: box.height }} />
          <div className="ttob-pad" style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} />
          <div className="ttob-pad" style={{ top: box.top + box.height, left: 0, right: 0, bottom: 0 }} />
          <div
            className={`ttob-ring${(() => {
            const nearTop = box && box.top < 96;
            const nearBottom = box && box.top + box.height > (typeof window !== "undefined" ? window.innerHeight - 100 : 0);
            const place = tipPos?.side === "top" || nearBottom ? "inside" : nearTop ? "below" : "above";
            return place === "above" ? "" : ` is-tap-${place}`;
          })()}`}
            style={{ top: box.top, left: box.left, width: box.width, height: box.height, borderRadius: box.radius }}
            aria-hidden="true"
          >
            <span className="ttob-tap">Tap here</span>
          </div>
        </>
      ) : (
        <div className="ttob-pad is-full" />
      )}

      <div
        ref={tipRef}
        className={`ttob-tip ${hole && tipPos ? `is-anchored is-${tipPos.side}` : "is-center"} ${ready ? "is-in" : ""}`}
        style={tipStyle}
      >
        <i className="ttob-arrow" aria-hidden="true" />
        <div className="ttob-progress" aria-hidden="true"><i style={{ transform: `scaleX(${(index + 1) / steps.length})` }} /></div>
        <header className="ttob-head">
          <span className="ttob-count">{index + 1} / {steps.length}</span>
          {!last && <button type="button" className="ttob-skip" onClick={() => finish("skipped")}>Skip tour</button>}
        </header>
        <h2 id="ttob-title">{welcomeName || step.title}</h2>
        {welcomeName && <p className="ttob-sub">{step.title}</p>}
        <p id="ttob-body">{step.body}</p>
        <footer className="ttob-actions">
          {index > 0 ? <button type="button" className="ttob-back" onClick={() => go(index - 1)}>Back</button> : <span />}
          {last ? (
            <button type="button" className="ttob-next" onClick={() => finish("completed")}>Let's go</button>
          ) : (
            <button type="button" className="ttob-next" onClick={() => go(index + 1)}>{index === 0 ? "Show me around" : "Next"}</button>
          )}
        </footer>
      </div>
    </div>
  );
}
