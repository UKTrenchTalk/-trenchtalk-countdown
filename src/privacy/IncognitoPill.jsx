import { useLiveProfile } from "../profiles/liveProfiles.jsx";
import { isIncognito, openPrivacySettings } from "./incognito.js";
import "./incognito.css";

/** Subtle "Incognito" pill shown only to the account owner while Incognito Mode is on. One tap opens the toggle. */
export default function IncognitoPill({ uid, className = "" }) {
  const live = useLiveProfile(uid);
  if (!uid || !isIncognito(live)) return null;
  return (
    <button type="button" className={`tt-incog-pill ${className}`} title="Incognito Mode is on — tap to manage"
      onClick={(e) => { e.stopPropagation(); openPrivacySettings(); }}>
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11h18" /><path d="M5 11c0-3.5 3-6 7-6s7 2.5 7 6" /><circle cx="8" cy="16" r="2.6" /><circle cx="16" cy="16" r="2.6" /><path d="M10.6 16h2.8" /></svg>
      <span>Incognito</span>
    </button>
  );
}
