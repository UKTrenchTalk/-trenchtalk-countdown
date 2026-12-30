// TC-147: unread dot + ping count badge for communities and rooms.
import "./communityMarks.css";

export function CommunityMarks({ unread = false, pings = 0, className = "", label = "" }) {
  if (!unread && !pings) return null;
  const text = [unread ? "New messages" : "", pings ? `${pings} ping${pings === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
  return (
    <span className={`tt-cm-marks ${className}`} role="status" aria-label={label || text} title={label || text}>
      {unread && !pings && <i className="tt-cm-unread-dot" aria-hidden="true" />}
      {pings > 0 && <b className="tt-cm-ping-badge">{pings > 99 ? "99+" : pings}</b>}
    </span>
  );
}
