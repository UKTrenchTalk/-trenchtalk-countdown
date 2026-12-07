// Tiny shared icon so non-lazy screens (profile, notifications) don't pull in the whole community view.
import "./communitiesShared.css";
export function CommunityIcon({ community, size = 48, className = "" }) {
  return (
    <span className={`tt-cm-icon ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {community?.iconUrl ? <img src={community.iconUrl} alt="" loading="lazy" /> : <span>{(community?.name || "C")[0].toUpperCase()}</span>}
    </span>
  );
}
