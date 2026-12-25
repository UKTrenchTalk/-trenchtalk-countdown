// out14: small "Get the TrenchTalk app" card for the desktop home right rail. Hidden inside the native apps.
import { isNativeApp } from "./nativeBridge.js";
import { TTIcon } from "../components/TTLogo.jsx";
import "./GetAppCard.css";

export default function GetAppCard() {
  if (isNativeApp()) return null;
  return (
    <a className="tt-getapp-card" href="/download">
      <span className="tt-getapp-icon" aria-hidden="true">
        <TTIcon size={22} stroke="currentColor" strokeWidth={5.2} />
      </span>
      <span className="tt-getapp-copy">
        <strong>Get the TrenchTalk app</strong>
        <small>Android &amp; Windows · free</small>
      </span>
      <span className="tt-getapp-go" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    </a>
  );
}
