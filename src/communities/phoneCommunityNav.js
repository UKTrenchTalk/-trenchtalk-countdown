import { useCallback, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

export function usePhoneCommunityNav({ enabled, blocked, onOpenLast }) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const root = useRef(null);
  const id = useId();
  const live = useRef({});
  useEffect(() => { live.current = { enabled, blocked, onOpenLast }; }, [enabled, blocked, onOpenLast]);
  const mounted = useRef(false);

  const set = useCallback((next) => {
    if (!next && openRef.current) {
      const el = document.activeElement;
      if (el && el.matches?.("input, textarea, [contenteditable='true']")) el.blur();
    }
    openRef.current = next;
    setOpen(next);
  }, []);

  const show = useCallback(() => {
    if (!(live.current.enabled ?? enabled)) return;
    if (openRef.current) return;
    try {
      if (window.history.state?.ttPhoneRoom !== id) {
        window.history.pushState({ ...(window.history.state || {}), ttPhoneRoom: id }, "");
      }
    } catch { /* sandbox */ }
    set(true);
  }, [enabled, id, set]);

  const hide = useCallback(() => {
    if (!openRef.current) return;
    set(false);
    if (window.history.state?.ttPhoneRoom === id) window.history.back();
  }, [id, set]);

  useEffect(() => {
    mounted.current = true;
    const onPop = () => set(window.history.state?.ttPhoneRoom === id);
    window.addEventListener("popstate", onPop);
    return () => {
      mounted.current = false;
      window.removeEventListener("popstate", onPop);
      setTimeout(() => {
        if (!mounted.current && window.history.state?.ttPhoneRoom === id) window.history.back();
      }, 0);
    };
  }, [id, set]);

  useEffect(() => {
    if (!enabled && openRef.current) {
      if (window.history.state?.ttPhoneRoom === id) {
        const state = { ...window.history.state };
        delete state.ttPhoneRoom;
        window.history.replaceState(state, "");
      }
      openRef.current = false;
      setOpen(false);
    }
  }, [enabled, id]);

  useEffect(() => {
    const el = root.current;
    if (!enabled || !el) return undefined;
    let g = null;
    let suppressUntil = 0;

    const panes = () => ({
      home: el.querySelector(":scope > .tt30-phome"),
      room: el.querySelector(":scope > .tt-cm-layout")
    });
    const clear = () => {
      const { home, room } = panes();
      for (const p of [home, room]) {
        if (p) { p.style.removeProperty("transform"); p.style.removeProperty("transition"); p.style.removeProperty("visibility"); }
      }
      el.classList.remove("is-swiping");
    };
    const ignored = (target, pane) => {
      if (!(target instanceof Element)) return true;
      if (!pane?.contains(target)) return true;
      if (target.closest("input,textarea,select,[contenteditable='true'],video,canvas,audio,[role='slider'],[data-no-swipe],[data-no-swipe-nav],.tt-gallery,.tt-carousel")) return true;
      for (let n = target; n && n !== pane; n = n.parentElement) {
        if (n.scrollWidth > n.clientWidth + 1) {
          const ox = getComputedStyle(n).overflowX;
          if (ox === "auto" || ox === "scroll") return true;
        }
      }
      return false;
    };

    const start = (e) => {
      if (e.touches.length !== 1) {
        if (g?.dragging) clear();
        g = null;
        return;
      }
      g = null;
      if (live.current.blocked) return;
      const t = e.touches[0];
      if (t.clientX <= 20 || t.clientX >= window.innerWidth - 20) return;
      const { home, room } = panes();
      const inRoom = openRef.current;
      const pane = inRoom ? room : home;
      const box = el.getBoundingClientRect();
      if (inRoom && t.clientX - box.left > Math.max(110, box.width * .4)) return;
      if (ignored(e.target, pane)) return;
      if (window.getSelection?.()?.toString()) return;
      g = { id: t.identifier, x: t.clientX, y: t.clientY, dx: 0, inRoom, width: box.width, dragging: false, time: Date.now() };
    };
    const move = (e) => {
      if (!g) return;
      if (e.touches.length !== 1) { if (g.dragging) clear(); g = null; return; }
      const t = e.touches[0];
      const dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (!g.dragging) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        const correct = g.inRoom ? dx > 0 : dx < 0;
        if (!correct || Math.abs(dx) < Math.abs(dy) * 1.3) { g = null; return; }
        g.dragging = true;
        el.classList.add("is-swiping");
      }
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      g.dx = g.inRoom ? Math.max(0, Math.min(g.width, dx)) : Math.min(0, Math.max(-g.width, dx));
      const { home, room } = panes();
      const roomX = g.inRoom ? g.dx : g.width + g.dx;
      if (room) {
        room.style.transition = "none";
        room.style.visibility = "visible";
        room.style.transform = "translate3d(" + roomX + "px,0,0)";
      }
      if (home) {
        home.style.transition = "none";
        home.style.visibility = "visible";
        home.style.transform = "translate3d(" + (-20 * (1 - roomX / g.width)) + "%,0,0)";
      }
    };
    const end = (e) => {
      if (!g) return;
      const cur = g;
      g = null;
      if (!cur.dragging) return;
      e.stopPropagation();
      suppressUntil = Date.now() + 350;
      const distance = Math.abs(cur.dx);
      const velocity = distance / Math.max(1, Date.now() - cur.time);
      const done = e.type !== "touchcancel" && (distance > cur.width * .28 || (distance > 35 && velocity > .55));
      clear();
      if (done) {
        flushSync(() => {
          if (cur.inRoom) hide();
          else live.current.onOpenLast?.();
        });
      }
    };
    const click = (e) => {
      if (Date.now() < suppressUntil) {
        e.preventDefault();
        e.stopPropagation();
        suppressUntil = 0;
      }
    };
    el.addEventListener("touchstart", start, { capture: true, passive: true });
    el.addEventListener("touchmove", move, { capture: true, passive: false });
    el.addEventListener("touchend", end, { capture: true, passive: true });
    el.addEventListener("touchcancel", end, { capture: true, passive: true });
    el.addEventListener("click", click, true);
    return () => {
      clear();
      el.removeEventListener("touchstart", start, true);
      el.removeEventListener("touchmove", move, true);
      el.removeEventListener("touchend", end, true);
      el.removeEventListener("touchcancel", end, true);
      el.removeEventListener("click", click, true);
    };
  }, [enabled, hide]);

  return { root, open, show, hide };
}
