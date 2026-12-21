// TC-46/47: the Premium emblem (a crisp four-point spark, themed from the app's own tokens) and the small
// "Premium" pill shown on locked perks. The pill opens the Premium page unless it's purely decorative.
import { PREMIUM_ENABLED, openPremium } from "./premium.js";

export const SPARK_PATH = "M12 1.6c.5 5.3 5.1 9.9 10.4 10.4-5.3.5-9.9 5.1-10.4 10.4C11.5 17.1 6.9 12.5 1.6 12 6.9 11.5 11.5 6.9 12 1.6Z";
export function Spark({ size = 12, className = "" }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={`ttpm-spark ${className}`}>
      <path fill="currentColor" d={SPARK_PATH} />
    </svg>
  );
}

export default function PremiumLock({ small = false, isNew = false, unlocked = false, label = "Premium", onClick, interactive = false }) {
  if (!PREMIUM_ENABLED) return null; // TC-100: no "Premium" pills while Premium is disabled
  const cls = `ttpm-lock ${small ? "is-small" : ""} ${unlocked ? "is-unlocked" : ""}`;
  const content = <><Spark size={small ? 9 : 11} />{label}{isNew && <b className="ttpm-new">New</b>}</>;
  if (!interactive) return <span className={cls} title={unlocked ? "Unlocked with Premium" : "TrenchTalk Premium"}>{content}</span>;
  return (
    <button type="button" className={cls} title="See TrenchTalk Premium"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); (onClick || openPremium)(); }}>{content}</button>
  );
}
