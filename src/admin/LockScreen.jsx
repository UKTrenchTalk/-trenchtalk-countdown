// out29: shown instead of the app while your account is locked or banned.
import { useEffect, useState } from "react";
import "./admin.css";

const fmt = (ms) => new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
function left(ms) {
  const d = Math.max(0, ms - Date.now());
  const h = Math.floor(d / 3_600_000), m = Math.floor((d % 3_600_000) / 60_000);
  if (h >= 48) return `${Math.ceil(h / 24)} days`;
  if (h >= 1) return `${h}h ${m}m`;
  return `${Math.max(1, m)} min`;
}

export default function LockScreen({ restriction, username, onLogout }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const banned = restriction.kind === "banned";
  return (
    <main className="tt-lockscreen" role="alert" aria-live="assertive">
      <div className="tt-lockscreen-card">
        <span className={`tt-lockscreen-icon ${banned ? "is-ban" : ""}`} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {banned ? <><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></> : <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>}
          </svg>
        </span>
        <h1>{banned ? "Your account has been banned" : "Your account is locked"}</h1>
        {username && <p className="tt-lockscreen-handle">@{username}</p>}
        {banned
          ? <p>This TrenchTalk account has been permanently banned by the TrenchTalk team.</p>
          : <p>You're locked out until <strong>{fmt(restriction.until)}</strong> <span className="tt-lockscreen-left">({left(restriction.until)} left)</span>. You can't post, message, reply or like until then.</p>}
        <div className="tt-lockscreen-reason">
          <span>Reason</span>
          <p>{restriction.reason || "No reason was given."}</p>
        </div>
        <p className="tt-lockscreen-help">If you think this is a mistake, contact the TrenchTalk team.</p>
        <button type="button" className="tt-admin-btn" onClick={onLogout}>Log out</button>
      </div>
    </main>
  );
}
