// TC-46: small "Premium" pill shown on locked perks. Opens the Premium page unless it's purely decorative.
import { openPremium } from "./premium.js";

export function Crown({ size = 12 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="ttpm-crown">
      <path fill="currentColor" d="M2.6 8.2 7.4 12 12 4.4 16.6 12l4.8-3.8-1.9 10.2H4.5L2.6 8.2Z" />
      <rect fill="currentColor" x="4.4" y="19.3" width="15.2" height="2.3" rx="1.1" />
    </svg>
  );
}

export default function PremiumLock({ small = false, isNew = false, unlocked = false, label = "Premium", onClick, interactive = false }) {
  const cls = `ttpm-lock ${small ? "is-small" : ""} ${unlocked ? "is-unlocked" : ""}`;
  const content = <><Crown size={small ? 10 : 12} />{label}{isNew && <b className="ttpm-new">NEW</b>}</>;
  if (!interactive) return <span className={cls} title={unlocked ? "Unlocked with Premium" : "TrenchTalk Premium"}>{content}</span>;
  return (
    <button type="button" className={cls} title="See TrenchTalk Premium"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); (onClick || openPremium)(); }}>{content}</button>
  );
}
