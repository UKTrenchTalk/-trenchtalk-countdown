// Swipe-to-reply: drag a message row right (touch only), release past the threshold to reply.
// Telegram/iMessage feel: 10px direction lock, rubber-band past 52px, accent reply cue, haptic tick, spring snap-back.
import { createElement, useCallback, useEffect, useRef } from "react";
import "./swipeToReply.css";

const LOCK_PX = 10, TRIGGER = 52, MAX = 68;
const CUE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v3"/></svg>';
const rubber = (dx) => (dx <= TRIGGER ? dx : Math.min(MAX, TRIGGER + (dx - TRIGGER) * 0.3));

/** Returns a callback ref; attach to the message row element. */
export function useSwipeToReply(onReply, disabled = false) {
  const live = useRef({ onReply, disabled });
  live.current = { onReply, disabled };
  const cleanup = useRef(null);
  useEffect(() => () => cleanup.current?.(), []);
  return useCallback((el) => {
    cleanup.current?.(); cleanup.current = null;
    if (!el) return;
    let s = null, cue = null;
    const ensureCue = () => {
      if (cue) return cue;
      cue = document.createElement("span");
      cue.className = "tt-swipe-cue"; cue.setAttribute("aria-hidden", "true"); cue.innerHTML = CUE;
      el.appendChild(cue);
      return cue;
    };
    const paint = (x) => {
      const p = Math.min(1, x / TRIGGER);
      el.style.transform = x ? `translate3d(${x}px,0,0)` : "";
      const c = ensureCue();
      c.style.opacity = String(Math.min(1, p * 1.2));
      c.style.transform = `translate3d(0,-50%,0) scale(${0.6 + 0.4 * p})`;
    };
    const start = (e) => {
      if (live.current.disabled || e.touches.length !== 1 || e.target.closest?.("input,textarea,select,[contenteditable='true']")) { s = null; return; }
      const t = e.touches[0];
      s = { x: t.clientX, y: t.clientY, mode: "wait", armed: false };
    };
    const move = (e) => {
      if (!s || s.mode === "bail") return;
      const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (s.mode === "wait") {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
        if (Math.abs(dy) > Math.abs(dx) || dx < 0) { s.mode = "bail"; return; }
        s.mode = "drag"; el.classList.add("is-swiping"); el.style.transition = "none";
        window.getSelection?.()?.removeAllRanges?.();
      }
      if (e.cancelable) e.preventDefault();
      const armed = dx >= TRIGGER;
      if (armed !== s.armed) { s.armed = armed; if (armed) navigator.vibrate?.(10); ensureCue().classList.toggle("is-armed", armed); }
      paint(rubber(Math.max(0, dx)));
    };
    const end = (e) => {
      const cur = s; s = null;
      if (!cur || cur.mode !== "drag") return;
      const fire = e.type === "touchend" && cur.armed;
      el.style.transition = "transform .34s cubic-bezier(.2,1.25,.35,1)";
      paint(0);
      if (cue) { cue.classList.remove("is-armed"); cue.style.opacity = "0"; }
      setTimeout(() => { el.classList.remove("is-swiping"); el.style.transition = ""; }, 360);
      if (fire) live.current.onReply?.();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end, { passive: true });
    el.addEventListener("touchcancel", end, { passive: true });
    cleanup.current = () => {
      el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end);
      cue?.remove(); el.style.transform = ""; el.style.transition = "";
    };
  }, []);
}

/** <SwipeRow as="article" onReply={() => …} disabled={…} {...rowProps}>…</SwipeRow> */
export default function SwipeRow({ as = "div", onReply, disabled, className = "", children, ...rest }) {
  const ref = useSwipeToReply(onReply, disabled);
  return createElement(as, { ...rest, ref, className: `${className} tt-swipe` }, children);
}
