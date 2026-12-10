// TC-44: full-screen, native-feeling image viewer for chats.
// Tap a chat image to open it (it grows out of the thumbnail). Pinch or double-tap to zoom, drag to pan,
// swipe left/right between the chat's images, swipe down (or Back / Escape / ×) to close.
// Download saves the original; "Open original" opens the full file in a new tab.
// All movement is transform/opacity written straight to the DOM in rAF (no React renders while you drag).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon.jsx";
import { cloudinaryVariant, stripHash } from "./imageTools.js";

const MAX_SCALE = 5;
const DOUBLE_TAP_MS = 280;
const isNativeApp = () => /TrenchTalkApp\//.test(navigator.userAgent || "") || Boolean(window.__TAURI_INTERNALS__);

function attachmentUrl(url) {
  const clean = stripHash(url);
  const i = clean.indexOf("/upload/");
  return /^https:\/\/res\.cloudinary\.com\//.test(clean) && i > 0 ? `${clean.slice(0, i + 8)}fl_attachment/${clean.slice(i + 8)}` : clean;
}

export default function ImageViewer({ images, startIndex = 0, originRect = null, onClose }) {
  const [index, setIndex] = useState(() => Math.min(Math.max(0, startIndex), images.length - 1));
  const [chrome, setChrome] = useState(true);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef(null);
  const trackRef = useRef(null);
  const zoomRefs = useRef(new Map());
  const indexRef = useRef(index);
  indexRef.current = index;
  const view = useRef({ s: 1, x: 0, y: 0 }); // zoom state of the current slide
  const g = useRef({ pointers: new Map(), mode: "", start: null, lastTap: 0, tapTimer: 0, closing: false });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const current = images[index];

  const zoomEl = () => zoomRefs.current.get(indexRef.current);
  const applyZoom = (animate = false) => {
    const el = zoomEl();
    if (!el) return;
    const { s, x, y } = view.current;
    el.style.transition = animate ? "transform .26s cubic-bezier(.2,.8,.2,1)" : "none";
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`;
  };
  const setTrack = (dx = 0, animate = false) => {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = animate ? "transform .3s cubic-bezier(.2,.8,.2,1)" : "none";
    el.style.transform = `translate3d(calc(${-indexRef.current * 100}% + ${dx}px), 0, 0)`;
  };
  const setDismiss = (dy = 0, animate = false) => {
    const root = rootRef.current;
    const el = zoomEl();
    if (!root || !el) return;
    const p = Math.min(1, Math.abs(dy) / 420);
    root.style.setProperty("--ttiv-bg", String(1 - p * 0.85));
    el.style.transition = animate ? "transform .28s cubic-bezier(.2,.8,.2,1)" : "none";
    el.style.transform = `translate3d(0, ${dy}px, 0) scale(${1 - p * 0.18})`;
  };
  const resetZoom = (animate) => { view.current = { s: 1, x: 0, y: 0 }; applyZoom(animate); };
  const bounds = (s) => {
    const el = zoomEl()?.querySelector("img.is-main") || zoomEl()?.querySelector("img");
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = (el?.offsetWidth || vw) * s, h = (el?.offsetHeight || vh) * s;
    return { mx: Math.max(0, (w - vw) / 2), my: Math.max(0, (h - vh) / 2) };
  };
  const clampPan = () => {
    const v = view.current;
    const { mx, my } = bounds(v.s);
    v.x = Math.max(-mx, Math.min(mx, v.x));
    v.y = Math.max(-my, Math.min(my, v.y));
  };
  const zoomAt = (clientX, clientY, nextScale, animate) => {
    const v = view.current;
    const s2 = Math.max(1, Math.min(MAX_SCALE, nextScale));
    const px = clientX - window.innerWidth / 2, py = clientY - window.innerHeight / 2;
    v.x = px - (px - v.x) * (s2 / v.s);
    v.y = py - (py - v.y) * (s2 / v.s);
    v.s = s2;
    if (s2 === 1) { v.x = 0; v.y = 0; }
    clampPan();
    applyZoom(animate);
  };

  const close = useCallback(() => {
    if (g.current.closing) return;
    g.current.closing = true;
    const root = rootRef.current;
    if (root) root.classList.add("is-closing");
    setTimeout(() => closeRef.current?.(), 200);
    if (history.state?.ttViewer) { g.current.poppedBySelf = true; history.back(); }
  }, []);
  const go = useCallback((next) => {
    const n = Math.max(0, Math.min(images.length - 1, next));
    if (n === indexRef.current) { setTrack(0, true); return; }
    resetZoom(false);
    indexRef.current = n;
    setIndex(n);
    setTrack(0, true);
  }, [images.length]);

  // Open animation: grow out of the tapped thumbnail (transform only).
  useLayoutEffect(() => {
    const root = rootRef.current;
    setTrack(0, false);
    const el = zoomEl();
    const img = el?.querySelector("img");
    if (originRect && img && img.naturalWidth) {
      const r = img.getBoundingClientRect();
      if (r.width && r.height) {
        const s = Math.max(originRect.width / r.width, originRect.height / r.height);
        const dx = originRect.left + originRect.width / 2 - (r.left + r.width / 2);
        const dy = originRect.top + originRect.height / 2 - (r.top + r.height / 2);
        el.style.transition = "none";
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${s})`;
        el.getBoundingClientRect();
        requestAnimationFrame(() => applyZoom(true));
      }
    }
    root?.classList.add("is-open");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => { setTrack(0, false); }, [index]);

  // Back button / Escape / arrows; lock the page behind.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("ttiv-open");
    let pushed = false;
    try { history.pushState({ ...(history.state || {}), ttViewer: true }, ""); pushed = true; } catch { /* sandboxed */ }
    const onPop = () => { if (g.current.poppedBySelf) { g.current.poppedBySelf = false; return; } g.current.closing = true; rootRef.current?.classList.add("is-closing"); setTimeout(() => closeRef.current?.(), 200); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "ArrowRight") go(indexRef.current + 1);
      else if (e.key === "ArrowLeft") go(indexRef.current - 1);
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("keydown", onKey, true);
    return () => {
      root.classList.remove("ttiv-open");
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("keydown", onKey, true);
      if (pushed && history.state?.ttViewer && !g.current.closing) { g.current.poppedBySelf = true; history.back(); }
    };
  }, [close, go]);

  // ---- gestures ----
  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest?.("button, a")) return;
    const st = g.current;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    st.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (st.pointers.size === 2) {
      const [a, b] = [...st.pointers.values()];
      st.mode = "pinch";
      st.start = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.current.s, x: view.current.x, y: view.current.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      setTrack(0, false);
      return;
    }
    st.mode = "pending";
    st.start = { x: e.clientX, y: e.clientY, t: performance.now(), vx: view.current.x, vy: view.current.y, onImage: Boolean(e.target.closest?.("img")) };
  };
  const onPointerMove = (e) => {
    const st = g.current;
    if (!st.pointers.has(e.pointerId)) return;
    st.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (st.mode === "pinch" && st.pointers.size >= 2) {
      const [a, b] = [...st.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const s2 = Math.max(0.7, Math.min(MAX_SCALE, st.start.s * dist / st.start.dist));
      const mx = (a.x + b.x) / 2 - window.innerWidth / 2, my = (a.y + b.y) / 2 - window.innerHeight / 2;
      const sx = st.start.mx - window.innerWidth / 2, sy = st.start.my - window.innerHeight / 2;
      view.current = { s: s2, x: mx - (sx - st.start.x) * (s2 / st.start.s), y: my - (sy - st.start.y) * (s2 / st.start.s) };
      applyZoom(false);
      return;
    }
    if (!st.start) return;
    const dx = e.clientX - st.start.x, dy = e.clientY - st.start.y;
    if (st.mode === "pending") {
      if (Math.hypot(dx, dy) < 8) return;
      st.mode = view.current.s > 1.01 ? "pan" : Math.abs(dx) > Math.abs(dy) ? "swipe" : dy > 0 ? "dismiss" : "none";
    }
    if (st.mode === "pan") { view.current.x = st.start.vx + dx; view.current.y = st.start.vy + dy; clampPan(); applyZoom(false); }
    else if (st.mode === "swipe") {
      const edge = (indexRef.current === 0 && dx > 0) || (indexRef.current === images.length - 1 && dx < 0);
      setTrack(edge ? dx * 0.3 : dx, false);
    } else if (st.mode === "dismiss") setDismiss(Math.max(0, dy), false);
  };
  const onPointerUp = (e) => {
    const st = g.current;
    if (!st.pointers.has(e.pointerId)) return;
    st.pointers.delete(e.pointerId);
    const mode = st.mode;
    if (mode === "pinch") {
      if (st.pointers.size === 0) {
        st.mode = "";
        if (view.current.s < 1.02) resetZoom(true); else { clampPan(); applyZoom(true); }
      } else {
        const [p] = [...st.pointers.values()];
        st.mode = "pending"; st.start = { x: p.x, y: p.y, t: performance.now(), vx: view.current.x, vy: view.current.y };
      }
      return;
    }
    if (!st.start) return;
    const dx = e.clientX - st.start.x, dy = e.clientY - st.start.y;
    const dt = Math.max(1, performance.now() - st.start.t);
    st.mode = "";
    if (mode === "swipe") {
      const fast = Math.abs(dx) / dt > 0.45;
      if ((Math.abs(dx) > window.innerWidth * 0.22 || fast) && dx < 0) go(indexRef.current + 1);
      else if ((Math.abs(dx) > window.innerWidth * 0.22 || fast) && dx > 0) go(indexRef.current - 1);
      else setTrack(0, true);
      return;
    }
    if (mode === "dismiss") {
      if (dy > 110 || dy / dt > 0.55) close();
      else { setDismiss(0, true); rootRef.current?.style.setProperty("--ttiv-bg", "1"); }
      return;
    }
    if (mode === "pan" || mode === "none") return;
    // A tap: double-tap zooms, single tap toggles the bars (or closes, when you click the dark area with a mouse).
    const now = performance.now();
    if (now - st.lastTap < DOUBLE_TAP_MS) {
      clearTimeout(st.tapTimer); st.lastTap = 0;
      if (view.current.s > 1.01) resetZoom(true); else zoomAt(e.clientX, e.clientY, 2.5, true);
      return;
    }
    st.lastTap = now;
    const onImage = st.start.onImage; // pointer capture retargets pointerup, so use where the press started
    const mouse = e.pointerType === "mouse";
    st.tapTimer = setTimeout(() => { if (mouse && !onImage) close(); else setChrome(c => !c); }, mouse ? 0 : DOUBLE_TAP_MS);
  };
  const onWheel = (e) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
    zoomAt(e.clientX, e.clientY, view.current.s * factor, false);
  };
  useEffect(() => {
    const el = rootRef.current?.querySelector(".ttiv-stage");
    if (!el) return undefined;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  async function download() {
    if (!current) return;
    const name = current.name || "trenchtalk-image";
    if (isNativeApp()) { window.open(attachmentUrl(current.url), "_blank", "noopener"); return; }
    setBusy(true);
    try {
      const res = await fetch(stripHash(current.url), { mode: "cors" });
      if (!res.ok) throw new Error("fetch");
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href, download: name });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 4000);
    } catch {
      window.open(attachmentUrl(current.url), "_blank", "noopener");
    } finally { setBusy(false); }
  }

  if (!current) return null;
  return createPortal(
    <div ref={rootRef} className={`ttiv ${chrome ? "" : "is-bare"}`} role="dialog" aria-modal="true" aria-label="Image viewer">
      <div className="ttiv-backdrop" aria-hidden="true" />
      <div className="ttiv-stage" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onDragStart={e => e.preventDefault()}>
        <div className="ttiv-track" ref={trackRef}>
          {images.map((img, i) => (
            <div className="ttiv-slide" key={img.id || i} aria-hidden={i !== index}>
              {Math.abs(i - index) <= 1 && (
                <div className="ttiv-zoom" ref={el => { if (el) zoomRefs.current.set(i, el); else zoomRefs.current.delete(i); }}>
                  <img className="ttiv-thumb" src={cloudinaryVariant(img.url, 720)} alt="" draggable="false" />
                  <img className="is-main" src={cloudinaryVariant(img.url, 2048)} alt={img.name || "Image"} draggable="false" decoding="async"
                    onLoad={e => e.currentTarget.classList.add("is-loaded")}
                    onError={e => { const raw = stripHash(img.url); if (e.currentTarget.src !== raw) e.currentTarget.src = raw; }} />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <header className="ttiv-bar">
        <button type="button" className="ttiv-btn" aria-label="Close" title="Close (Esc)" onClick={close}><Icon name="close" size={20} stroke={2.2} /></button>
        <div className="ttiv-title">
          <strong>{current.senderName || "Image"}</strong>
          <small>{[current.when, images.length > 1 ? `${index + 1} of ${images.length}` : ""].filter(Boolean).join(" · ")}</small>
        </div>
        <button type="button" className="ttiv-btn" aria-label="Download" title="Download" onClick={download} disabled={busy}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
        </button>
        <a className="ttiv-btn" href={stripHash(current.url)} target="_blank" rel="noopener noreferrer" aria-label="Open original" title="Open original">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
        </a>
      </header>
      {images.length > 1 && <>
        <button type="button" className="ttiv-nav is-prev" aria-label="Previous image" disabled={index === 0} onClick={() => go(index - 1)}><Icon name="back" size={22} stroke={2.4} /></button>
        <button type="button" className="ttiv-nav is-next" aria-label="Next image" disabled={index === images.length - 1} onClick={() => go(index + 1)}><Icon name="back" size={22} stroke={2.4} /></button>
      </>}
    </div>,
    document.body
  );
}
