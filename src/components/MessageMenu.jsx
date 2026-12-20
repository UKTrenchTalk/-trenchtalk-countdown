// TC-45: the message reaction / action popup, anchored to the message it belongs to.
// Mobile (touch): the tapped bubble is lifted above a dimmed, blurred backdrop, a floating emoji pill sits right
// above it (on the bubble's side), and a compact action card sits below it. When there isn't room, the stack
// flips or shifts so nothing ever leaves the screen; safe-area insets are respected.
// Desktop: one compact card (emoji row + actions) beside/above the message, on the message's side.
// Everything is positioned with fixed coordinates measured once after render; entrances are transform/opacity.
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ReactionIcon, REACTION_LABELS } from "./ReactionIcons.jsx";

const GAP = 8;
const EDGE = 8;

function safeArea(name) {
  try {
    const probe = document.createElement("div");
    probe.style.cssText = `position:fixed;visibility:hidden;height:env(safe-area-inset-${name}, 0px)`;
    document.body.appendChild(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h || 0;
  } catch { return 0; }
}

export default function MessageMenu({ menu, mine, touch, reactions, actions, onReact, onClose }) {
  const rootRef = useRef(null);
  const pillRef = useRef(null);
  const cardRef = useRef(null);
  const openedAt = useRef(performance.now());
  const [placed, setPlaced] = useState(null);

  useLayoutEffect(() => {
    const root = rootRef.current, card = cardRef.current, pill = pillRef.current;
    if (!root || !card) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const safeTop = safeArea("top"), safeBottom = safeArea("bottom");
    const topLimit = Math.max(EDGE, safeTop + 4), bottomLimit = vh - Math.max(EDGE, safeBottom + 4);
    const r = menu.rect || { left: menu.x, right: menu.x, top: menu.y, bottom: menu.y, width: 0, height: 0 };
    const cardBox = card.getBoundingClientRect();
    const cw = cardBox.width, ch = cardBox.height;
    const clampX = (x, w) => Math.max(EDGE, Math.min(x, vw - w - EDGE));
    const sideX = (w) => clampX(mine ? r.right - w : r.left, w);

    if (!touch || !pill) {
      // Desktop: one card, preferably above the message, else below, aligned to the message's side.
      let top = r.top - ch - GAP;
      let origin = "bottom";
      if (top < topLimit) { top = r.bottom + GAP; origin = "top"; }
      if (top + ch > bottomLimit) { top = Math.max(topLimit, Math.min(r.top, bottomLimit - ch)); origin = "center"; }
      setPlaced({ card: { left: sideX(cw), top }, origin, shift: 0 });
      return;
    }
    const pillBox = pill.getBoundingClientRect();
    const pw = pillBox.width, ph = pillBox.height;
    let pillTop = r.top - ph - GAP;
    let cardTop = r.bottom + GAP;
    let shift = 0;
    const fitsAbove = pillTop >= topLimit;
    const fitsBelow = cardTop + ch <= bottomLimit;
    if (!fitsAbove && fitsBelow && r.bottom + GAP + ph + GAP + ch <= bottomLimit) {
      // No room above: pill then card, both under the bubble.
      pillTop = r.bottom + GAP;
      cardTop = pillTop + ph + GAP;
    } else if (!fitsBelow && fitsAbove && r.top - GAP - ch - GAP - ph >= topLimit) {
      // No room below: card then pill, both above the bubble.
      cardTop = r.top - GAP - ch;
      pillTop = cardTop - GAP - ph;
    } else if (!fitsAbove || !fitsBelow) {
      // Tall message / short screen: keep the order but slide the bubble's slot so everything fits.
      const stackTop = Math.min(pillTop, r.top);
      const stackBottom = Math.max(cardTop + ch, r.bottom);
      if (stackBottom > bottomLimit) shift = bottomLimit - stackBottom;
      if (stackTop + shift < topLimit) shift = topLimit - stackTop;
      pillTop += shift; cardTop += shift;
    }
    setPlaced({
      pill: { left: sideX(pw), top: pillTop },
      card: { left: sideX(cw), top: cardTop },
      clone: { left: r.left, top: r.top + shift, width: r.width, height: r.height },
      origin: "center"
    });
  }, [menu, mine, touch]);

  // The lift after a long-press: ignore the click/tap that ends that same press.
  const guard = (fn) => (e) => { if (performance.now() - openedAt.current < 450) { e.stopPropagation(); return; } fn(e); };

  const cloneHtml = touch && menu.cloneHtml ? { __html: menu.cloneHtml } : null;
  useLayoutEffect(() => {
    // Keep the lifted copy the same size as the real bubble (text wraps identically).
    const inner = rootRef.current?.querySelector(".tt45-menu-clone .ttdm-bubble");
    if (inner && placed?.clone?.height) inner.style.minHeight = `${placed.clone.height}px`;
  }, [placed, cloneHtml]);
  return createPortal(
    <div ref={rootRef} className={`tt45-menu-layer ${touch ? "is-touch" : "is-desktop"} ${placed ? "is-placed" : ""}`} onContextMenu={e => e.preventDefault()}>
      <div className="tt45-menu-backdrop" onPointerDown={guard(() => {})} onClick={guard(onClose)} />
      {cloneHtml && placed?.clone && <div className="tt45-menu-clone ttdm-shell tt44" aria-hidden="true" style={{ left: placed.clone.left, top: placed.clone.top, width: placed.clone.width }} dangerouslySetInnerHTML={cloneHtml} />}
      {touch && <div ref={pillRef} className="tt45-react-pill" role="toolbar" aria-label="React" style={placed?.pill ? { left: placed.pill.left, top: placed.pill.top } : { left: -9999, top: 0 }}>
        {reactions.map((emoji, i) => <button key={emoji} type="button" className="tt-rx-btn" style={{ "--i": i }} title={REACTION_LABELS[emoji] || `React ${emoji}`} aria-label={REACTION_LABELS[emoji] || `React ${emoji}`} onClick={() => onReact(emoji)}><ReactionIcon emoji={emoji} size={18} /></button>)}
      </div>}
      <div ref={cardRef} className={`tt45-menu-card ${mine ? "is-mine" : "is-theirs"}`} role="dialog" aria-modal="true" aria-label="Message actions" tabIndex={-1}
        style={placed?.card ? { left: placed.card.left, top: placed.card.top } : { left: -9999, top: 0 }}
        onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
        {!touch && <div className="tt45-card-reactions" role="toolbar" aria-label="React">
          {reactions.map(emoji => <button key={emoji} type="button" className="tt-rx-btn" title={REACTION_LABELS[emoji] || `React ${emoji}`} aria-label={REACTION_LABELS[emoji] || `React ${emoji}`} onClick={() => onReact(emoji)}><ReactionIcon emoji={emoji} size={17} /></button>)}
        </div>}
        {actions.map(a => <button key={a.key} type="button" className={`tt45-menu-item ${a.danger ? "danger" : ""}`} onClick={a.run}>
          <span className="tt45-menu-label">{a.label}</span>
          <span className="tt45-menu-icon">{a.icon}</span>
        </button>)}
      </div>
    </div>,
    document.body
  );
}
