// Lightweight chat icons & group badge split out of ChatExtras.jsx so opening Messages
// never pulls @solana/web3.js, @solana/spl-token, buffer, or qrcode into the initial bundle.
import { safeUrl } from "../security/guard.js";

/* ======================== Custom TrenchTalk SVG Icons ======================== */
export function GroupSvg({ size = 20 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 19v-1.2a3.8 3.8 0 0 0-3.8-3.8H6.8A3.8 3.8 0 0 0 3 17.8V19" />
      <circle cx="9.5" cy="8.2" r="3.2" />
      <path d="M21 19v-1a3.2 3.2 0 0 0-2.4-3.1" />
      <path d="M15.4 5.3a3 3 0 0 1 0 5.8" />
    </svg>
  );
}

export function CrownSvg({ size = 14 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d="M3 18.5h18v2H3v-2Zm1.2-2.5L2.5 7.2l5.2 3.9L12 5l4.3 6.1 5.2-3.9L19.8 16H4.2Z" />
    </svg>
  );
}

export function KickSvg({ size = 15 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19" />
      <circle cx="9" cy="7.5" r="3.2" />
      <path d="M16.5 9.5l4.5 4.5M21 9.5l-4.5 4.5" />
    </svg>
  );
}

export function LeaveSvg({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

export function UserPlusSvg({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19" />
      <circle cx="9" cy="7.5" r="3.2" />
      <path d="M19 8v6M16 11h6" />
    </svg>
  );
}

export function SettingsSvg({ size = 17 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function MoneySvg({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" />
      <path d="M14.8 9.2c0-1.3-1.2-2.2-2.8-2.2s-2.8.9-2.8 2.2c0 1.4 1.1 1.9 2.8 2.3 1.7.4 2.9 1 2.9 2.4 0 1.4-1.3 2.3-2.9 2.3s-2.9-.9-2.9-2.3" />
      <path d="M12 5.4v1.5M12 17.1v1.5" />
    </svg>
  );
}

export function CheckCircleSvg({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8.5 12.2l2.3 2.3 4.8-5" />
    </svg>
  );
}

export function TrashSvg({ size = 15 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

/* ======================== Native TrenchTalk Group Badge ======================== */
export function NativeGroupBadge({ size = "md", name = "", avatarUrl = "" }) {
  const safeAvatar = safeUrl(avatarUrl);
  const initials = String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
  return (
    <span className={`ttdm-group-badge is-native${size === "large" ? " large" : ""}${safeAvatar ? " has-pic" : ""}`} aria-hidden="true">
      {safeAvatar ? (
        <img className="ttdm-group-pic" src={safeAvatar} alt="" />
      ) : initials ? (
        <span className="ttdm-group-initials">{initials}</span>
      ) : (
        <GroupSvg size={size === "large" ? 30 : 20} />
      )}
      <i className="ttdm-group-corner"><GroupSvg size={size === "large" ? 13 : 10} /></i>
    </span>
  );
}

/* ======================== Member Row Helper ======================== */
