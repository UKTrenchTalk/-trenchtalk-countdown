// out15: custom TrenchTalk title bar, shown only inside the Tauri Windows app
// (or when window.__TT_MOCK_TAURI__ is set for browser tests).
import { useEffect, useState } from "react";
import { isTauriShell, tauriChrome, watchMaximized } from "./nativeBridge.js";
import "./TitleBar.css";

export default function NativeTitleBar() {
  const [show, setShow] = useState(false);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriShell()) return;
    document.documentElement.classList.add("tt-tauri");
    setShow(true);
    return watchMaximized(setMaximized);
  }, []);

  if (!show) return null;

  const onDrag = (event) => {
    if (event.button !== 0) return;
    if (event.target.closest(".tt-titlebar-controls")) return;
    tauriChrome.startDragging().catch(() => {});
  };

  return (
    <div className="tt-titlebar" role="banner" onDoubleClick={() => tauriChrome.toggleMaximize().catch(() => {})}>
      <div className="tt-titlebar-drag" data-tauri-drag-region onMouseDown={onDrag}>
        <span className="tt-titlebar-brand" data-tauri-drag-region>
          <span className="tt-titlebar-mark" aria-hidden="true" data-tauri-drag-region />
          <span className="tt-titlebar-name" data-tauri-drag-region>TrenchTalk</span>
        </span>
      </div>
      <div className="tt-titlebar-controls">
        <button type="button" className="tt-titlebar-btn" aria-label="Minimise" title="Minimise" onClick={() => tauriChrome.minimize().catch(() => {})}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" /></svg>
        </button>
        <button
          type="button"
          className="tt-titlebar-btn"
          aria-label={maximized ? "Restore" : "Maximise"}
          title={maximized ? "Restore" : "Maximise"}
          onClick={() => tauriChrome.toggleMaximize().catch(() => {})}
        >
          {maximized ? (
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 4.5h5v5h-5z" /><path d="M4.5 3.5h.5V3h4v4h-.5" /></svg>
          ) : (
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3h6v6H3z" /></svg>
          )}
        </button>
        <button type="button" className="tt-titlebar-btn is-close" aria-label="Close" title="Close" onClick={() => tauriChrome.close().catch(() => {})}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3L3 9" /></svg>
        </button>
      </div>
    </div>
  );
}
