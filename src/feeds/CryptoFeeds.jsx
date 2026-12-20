// TC-50: the "•••" button at the top of Home and the Crypto feeds picker (popover on desktop, bottom sheet on phones).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BotTag } from "../profiles/liveProfiles.jsx";
import { hideAllCryptoFeeds, setCryptoFeedVisible, showAllCryptoFeeds, useHiddenCryptoFeeds, useMirrorAccounts } from "./cryptoFeeds.js";
import { XTrackerSettings } from "./XTracker.jsx"; // TC-70: ••• opens X Tracker options
import { useXTrackerPrefs } from "./xTrackerPrefs.js";
import "./feeds.css";

export const OPEN_CRYPTO_FEEDS = "tt:open-crypto-feeds";

export function CryptoFeedsButton({ uid }) {
  const hidden = useHiddenCryptoFeeds(uid);
  const prefs = useXTrackerPrefs(uid);
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_CRYPTO_FEEDS, onOpen);
    return () => window.removeEventListener(OPEN_CRYPTO_FEEDS, onOpen);
  }, []);
  return (
    <>
      <button ref={btnRef} type="button" className={`tt-cf-more ${open ? "is-open" : ""}`} aria-label="X Tracker options" title="X Tracker options" aria-haspopup="dialog" aria-expanded={open} onMouseDown={(event) => event.stopPropagation()} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        {(hidden.size > 0 || prefs.enabled === false) && <span className="tt-cf-more-dot" aria-hidden="true" />}
      </button>
      {open && <XTrackerSettings prefs={prefs} onClose={() => setOpen(false)} />}
    </>
  );
}

function Avatar({ item }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="tt-cf-avatar">
      {item.avatarUrl && !broken ? <img src={item.avatarUrl} alt="" loading="lazy" draggable="false" onError={() => setBroken(true)} /> : <span>{(item.displayName || item.username || "C")[0]?.toUpperCase()}</span>}
    </span>
  );
}

function CryptoFeedsPicker({ uid, anchorRef, onClose }) {
  const accounts = useMirrorAccounts(true);
  const hidden = useHiddenCryptoFeeds(uid);
  const panelRef = useRef(null);
  const [pos, setPos] = useState(null);
  const mobile = typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches;

  useLayoutEffect(() => {
    if (mobile) return undefined;
    const place = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = 360;
      setPos({ top: Math.min(r.bottom + 8, window.innerHeight - 120), left: Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12)) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [mobile, anchorRef]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") { onClose(); anchorRef.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, anchorRef]);

  const onCount = accounts.filter((a) => !hidden.has(a.uid)).length;
  return createPortal(
    <div className={`tt-cf-layer ${mobile ? "is-mobile" : ""}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={panelRef} className="tt-cf-panel" role="dialog" aria-modal={mobile ? "true" : undefined} aria-labelledby="tt-cf-title" style={!mobile && pos ? { top: pos.top, left: pos.left } : undefined}>
        <span className="tt-cf-grabber" aria-hidden="true" />
        <header className="tt-cf-head">
          <div>
            <h2 id="tt-cf-title">Crypto feeds</h2>
            <span>{accounts.length ? `${onCount} of ${accounts.length} shown in your feed` : "Choose which crypto accounts post to your Home feed"}</span>
          </div>
          <button type="button" className="tt-cf-quick" onClick={() => showAllCryptoFeeds(uid)} disabled={!hidden.size}>All</button>
          <button type="button" className="tt-cf-quick" onClick={() => hideAllCryptoFeeds(uid, accounts.map((a) => a.uid))} disabled={accounts.length > 0 && onCount === 0}>None</button>
          <button type="button" className="tt-cf-close" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <ul className="tt-cf-list">
          {!accounts.length && <li className="tt-cf-empty">Loading crypto accounts…</li>}
          {accounts.map((item) => {
            const on = !hidden.has(item.uid);
            return (
              <li key={item.uid}>
                <button type="button" className={`tt-cf-row ${on ? "is-on" : ""}`} role="switch" aria-checked={on} onClick={() => setCryptoFeedVisible(uid, item.uid, !on)}>
                  <Avatar item={item} />
                  <span className="tt-cf-text">
                    <strong><span className="tt-cf-name">{item.displayName || item.username}</span><BotTag /></strong>
                    <small>{item.username ? `@${item.username}` : ""}</small>
                  </span>
                  <span className="tt-cf-switch" aria-hidden="true"><i /></span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>,
    document.body
  );
}
