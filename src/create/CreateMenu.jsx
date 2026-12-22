// Global "Create" menu: Create a post / Create a community / Create a memecoin.
// Desktop = popover under the Create button; phones = bottom sheet. Theme tokens only.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./Create.css";

const svg = { viewBox: "0 0 24 24", width: 20, height: 20, fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
const POST = <svg {...svg}><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="M13 7l4 4" /></svg>;
const COMMUNITY = <svg {...svg}><path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c1.8.8 3 2.6 3 5.6" /></svg>;
const COIN = <svg {...svg}><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2c-.5-.8-1.5-1.2-2.8-1.2-1.6 0-2.7.8-2.7 2 0 2.8 5.6 1.2 5.6 4 0 1.2-1.2 2-2.9 2-1.3 0-2.4-.5-3-1.4M12 6v2M12 16v2" /></svg>;

const ROWS = [
  { id: "post", icon: POST, title: "Create a post", sub: "Share a take, chart or image with everyone" },
  { id: "community", icon: COMMUNITY, title: "Create a community", sub: "Start an alpha room for your coin or crew" },
  { id: "memecoin", icon: COIN, title: "Create a memecoin", sub: "Set up your token and launch it on Pump.fun" }
];

// TC-108: the desktop sidebar clips overflow (overflow: hidden), which sliced the right side off this
// popover. Render it in a <body> portal with fixed positioning anchored to the Create button instead,
// so it can float over the page at any window size and never gets clipped.
const MENU_W = 300;
function useAnchor(open, ref, phone) {
  const [style, setStyle] = useState(null);
  useLayoutEffect(() => {
    if (!open || phone) return undefined;
    const place = () => {
      const wrap = ref.current?.closest?.(".tt-create-wrap") || document.querySelector(".tt-create-wrap");
      if (!wrap) return;
      const r = (wrap.querySelector(".tt-post-button") || wrap).getBoundingClientRect();
      const sidebar = wrap.closest(".tt-sidebar");
      const vw = window.innerWidth, vh = window.innerHeight;
      const width = Math.min(MENU_W, vw - 16);
      const rail = sidebar && r.width < 90; // collapsed / icon-only sidebar
      let left;
      if (rail) left = sidebar.getBoundingClientRect().right + 10;
      else left = r.left;
      left = Math.max(8, Math.min(left, vw - width - 8));
      const h = ref.current?.offsetHeight || 0;
      let top;
      if (rail) top = r.bottom - h;
      else if (r.top - 8 - h < 8) top = r.bottom + 8; // not enough room above: open below
      else top = r.top - 8 - h;
      top = Math.max(8, Math.min(top, vh - h - 8));
      setStyle({ position: "fixed", left, top, width, right: "auto", bottom: "auto", minWidth: 0, zIndex: 240 });
    };
    place();
    const raf = requestAnimationFrame(place); // re-measure once the menu has a height
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, phone, ref]);
  return style;
}

const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches;

export default function CreateMenu({ open, onClose, onPick }) {
  const [phone, setPhone] = useState(isPhone);
  const menuRef = useRef(null);
  const anchorStyle = useAnchor(open, menuRef, phone);
  useEffect(() => {
    if (!open) return undefined;
    setPhone(isPhone());
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;

  const rows = ROWS.map((row) => (
    <button key={row.id} type="button" role="menuitem" className="tt-cm-row" onClick={() => { onClose(); onPick(row.id); }}>
      <span className="tt-cm-row-icon">{row.icon}</span>
      <span className="tt-cm-row-text"><strong>{row.title}</strong><small>{row.sub}</small></span>
    </button>
  ));

  if (!phone) return createPortal(<div ref={menuRef} className="tt-create-menu tt-create-menu-v2 tt-create-menu-portal" style={anchorStyle || { position: "fixed", visibility: "hidden" }} role="menu" aria-label="Create">{rows}</div>, document.body);
  return createPortal(
    <div className="tt-cm-sheet-layer" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="tt-cm-sheet" role="menu" aria-label="Create">
        <span className="tt-cm-grab" aria-hidden="true" />
        <h2 className="tt-cm-sheet-title">Create</h2>
        {rows}
      </div>
    </div>,
    document.body
  );
}
