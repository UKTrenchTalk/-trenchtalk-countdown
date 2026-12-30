import { useEffect, useId, useRef, useState } from "react";

export default function RailQuickActions({ children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const panel = useRef(null);
  const focusFirst = useRef(false);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    if (focusFirst.current) {
      focusFirst.current = false;
      panel.current?.querySelector("button:not(:disabled), a[href]")?.focus();
    }
    const outside = (event) => {
      if (root.current && !root.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      const within = root.current?.contains(document.activeElement);
      setOpen(false);
      if (within || document.activeElement === document.body) trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div className="tt30-qa" ref={root} onBlur={(event) => {
      if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" className="tt30-qa-toggle" aria-expanded={open} aria-controls={id}
        onClick={(event) => { focusFirst.current = !open && event.detail === 0; setOpen(value => !value); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            if (open) panel.current?.querySelector("button:not(:disabled), a[href]")?.focus();
            else { focusFirst.current = true; setOpen(true); }
          }
        }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m13 2-9 12h7l-1 8 9-12h-7l1-8Z" /></svg>
        <span>Quick Actions</span>
        <svg className="tt30-qa-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
      </button>
      <section ref={panel} id={id} className={`tt30-qa-panel${open ? " is-open" : ""}`} aria-label="Quick Actions" inert={!open} aria-hidden={!open}
        onClick={(event) => {
          if (event.target.closest("[data-qa-close]")) {
            trigger.current?.focus({ preventScroll: true });
            setOpen(false);
          }
        }}>
        {children}
      </section>
    </div>
  );
}
