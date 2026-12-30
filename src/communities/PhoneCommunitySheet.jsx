import { useEffect, useRef } from "react";
import Icon from "../components/Icon.jsx";

export default function PhoneCommunitySheet({ title, actions, onClose, closeSelector = "[data-qa-close]", children }) {
  const sheet = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement;
    sheet.current?.focus({ preventScroll: true });
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
      } else if (event.key === "Tab") {
        const items = [...(sheet.current?.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled), [tabindex='0']") || [])].filter(el => el.getClientRects().length);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === sheet.current)) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div className="tt30-phone-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={sheet} className="tt30-phone-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="tt30-phone-grip" aria-hidden="true" />
        <div className="tt30-phone-sheet-head">
          <b>{title}</b>
          <div>{actions}<button type="button" className="tt30-iconbtn" aria-label={"Close " + title} onClick={onClose}><Icon name="close" size={18} /></button></div>
        </div>
        <div className="tt30-phone-sheet-body" onClick={event => { if (event.target.closest(closeSelector)) onClose(); }}>
          {children}
        </div>
      </div>
    </div>
  );
}
