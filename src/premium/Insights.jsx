// TC-46: Premium Insights. Per-post stats and a profile overview (views, engagement, top posts, follower growth).
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { collection, onSnapshot, query, limit } from "firebase/firestore";
import { db } from "../firebase.js";
import { watchAuthor } from "../posts/postService.js";
import { hasPremiumAccess, millis, openPremium } from "./premium.js";
import { useLiveProfile } from "../profiles/liveProfiles.jsx";
import { Spark } from "./PremiumLock.jsx";
import "./premium.css";

const n = (v) => Number(v) || 0;
const fmt = (v) => { const x = n(v); if (x < 1000) return String(x); if (x < 1e6) return `${(x / 1000).toFixed(x < 1e4 ? 1 : 0).replace(/\.0$/, "")}K`; return `${(x / 1e6).toFixed(1).replace(/\.0$/, "")}M`; };
const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(a / b < 0.1 ? 1 : 0)}%` : "—");
const engagementOf = (p) => n(p.likeCount) + n(p.replyCount) + n(p.repostCount);

function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="ttpm-sheet-layer" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <section className="ttpm-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="ttpm-sheet-head"><h2><Spark size={16} /> {title}</h2><button type="button" className="ttpm-x" aria-label="Close" onClick={onClose}>×</button></header>
        {children}
      </section>
    </div>,
    document.body,
  );
}

function Locked({ what }) {
  return (
    <div className="ttpm-locked">
      <div className="ttpm-locked-blur" aria-hidden="true">
        <div className="ttpm-stats">{["Views", "Engagement", "Likes", "Replies"].map((l, i) => <div key={l} className="ttpm-stat"><strong>{[1284, "7.4%", 64, 21][i]}</strong><span>{l}</span></div>)}</div>
      </div>
      <div className="ttpm-locked-copy">
        <strong>{what} are a Premium perk</strong>
        <p>See views, engagement rate, top posts and follower growth.</p>
        <button type="button" className="ttpm-cta" onClick={() => openPremium()}><Spark size={14} /> Unlock with Premium</button>
      </div>
    </div>
  );
}

export function PostInsights({ post, premium, onClose }) {
  const views = n(post.viewCount), eng = engagementOf(post);
  const rows = [["Likes", post.likeCount], ["Replies", post.replyCount], ["Reposts", post.repostCount]];
  const max = Math.max(1, ...rows.map(([, v]) => n(v)));
  return (
    <Sheet title="Post insights" onClose={onClose}>
      {!premium ? <Locked what="Post insights" /> : (
        <div className="ttpm-insights">
          <div className="ttpm-stats">
            <div className="ttpm-stat"><strong>{fmt(views)}</strong><span>Views</span></div>
            <div className="ttpm-stat"><strong>{pct(eng, views)}</strong><span>Engagement rate</span></div>
            <div className="ttpm-stat"><strong>{fmt(eng)}</strong><span>Interactions</span></div>
          </div>
          <div className="ttpm-bars">
            {rows.map(([label, v]) => (
              <div key={label} className="ttpm-barrow"><span>{label}</span><i><b style={{ width: `${(n(v) / max) * 100}%` }} /></i><strong>{fmt(v)}</strong></div>
            ))}
          </div>
          <p className="ttpm-muted small">Views count each signed-in member once a day when the post is on their screen. Your own views aren't counted. Views started counting on 11 Dec 2026.</p>
        </div>
      )}
    </Sheet>
  );
}

function ProfileInsights({ uid, onClose }) {
  const [posts, setPosts] = useState(null);
  const [followers, setFollowers] = useState(null);
  useEffect(() => watchAuthor(uid, (p) => setPosts(p || [])), [uid]);
  useEffect(() => onSnapshot(query(collection(db, "users", uid, "followers"), limit(2000)),
    (snap) => setFollowers(snap.docs.map((d) => millis(d.data().createdAt)).filter(Boolean)), () => setFollowers([])), [uid]);
  const data = useMemo(() => {
    const list = posts || [];
    const views = list.reduce((a, p) => a + n(p.viewCount), 0);
    const eng = list.reduce((a, p) => a + engagementOf(p), 0);
    const top = [...list].sort((a, b) => engagementOf(b) - engagementOf(a) || n(b.viewCount) - n(a.viewCount)).slice(0, 3);
    const DAY = 86_400_000;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 30 }, (_, i) => ({ t: start.getTime() - (29 - i) * DAY, n: 0 }));
    for (const t of followers || []) { const i = Math.floor((t - days[0].t) / DAY); if (i >= 0 && i < 30) days[i].n += 1; }
    const gained = days.reduce((a, d) => a + d.n, 0);
    return { views, eng, top, days, gained, count: list.length };
  }, [posts, followers]);
  const max = Math.max(1, ...data.days.map((d) => d.n));
  return (
    <Sheet title="Profile insights" onClose={onClose}>
      {posts === null ? <p className="ttpm-muted">Loading…</p> : (
        <div className="ttpm-insights">
          <div className="ttpm-stats">
            <div className="ttpm-stat"><strong>{fmt(data.views)}</strong><span>Post views</span></div>
            <div className="ttpm-stat"><strong>{pct(data.eng, data.views)}</strong><span>Engagement rate</span></div>
            <div className="ttpm-stat"><strong>{fmt(followers?.length || 0)}</strong><span>Followers</span></div>
            <div className="ttpm-stat"><strong>+{fmt(data.gained)}</strong><span>New followers · 30d</span></div>
          </div>
          <div className="ttpm-chart">
            <div className="ttpm-chart-head"><h3>Follower growth · last 30 days</h3></div>
            <div className="ttpm-chart-bars" role="img" aria-label="New followers per day for the last 30 days">
              {data.days.map((d) => <span key={d.t} title={`${new Date(d.t).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: +${d.n}`}><i style={{ height: `${Math.max(d.n ? 8 : 3, (d.n / max) * 100)}%` }} /></span>)}
            </div>
          </div>
          <h3 className="ttpm-subhead">Top posts</h3>
          {data.top.length === 0 ? <p className="ttpm-muted">Post something to see which ones land best.</p> : (
            <ol className="ttpm-top">
              {data.top.map((p) => (
                <li key={p.id}>
                  <p>{String(p.text || "").slice(0, 140)}{String(p.text || "").length > 140 ? "…" : ""}</p>
                  <span>{fmt(p.viewCount)} views · {fmt(p.likeCount)} likes · {fmt(p.replyCount)} replies · {fmt(p.repostCount)} reposts</span>
                </li>
              ))}
            </ol>
          )}
          <p className="ttpm-muted small">{data.count} posts · {fmt(data.eng)} total interactions.</p>
        </div>
      )}
    </Sheet>
  );
}

export function ProfileInsightsButton({ uid }) {
  const [open, setOpen] = useState(false);
  const premium = hasPremiumAccess(useLiveProfile(uid));
  if (!uid) return null;
  return (
    <>
      <button type="button" className="ttpm-insights-btn" onClick={() => (premium ? setOpen(true) : openPremium())}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
        Insights{!premium && <span className="ttpm-lock is-small"><Spark size={10} />Premium</span>}
      </button>
      {open && <ProfileInsights uid={uid} onClose={() => setOpen(false)} />}
    </>
  );
}
