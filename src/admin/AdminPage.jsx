// out29: Admin area (only @trenchtalk and TrenchTalk Verified team members see it).
// Stats · Users (badges, lock, ban) · Reports queue · Audit log.
import { useEffect, useMemo, useState } from "react";
import { UserAvatar, UserName, VerifiedBadge, useLiveProfile } from "../profiles/liveProfiles.jsx";
import {
  BADGES, LOCK_PRESETS, OWNER_UID, adminDeletePost, isStaffProfile, loadStats, moderateUser, reasonLabel,
  restrictionOf, searchUsers, setBadge, setReportStatus, watchAudit, watchModeration, watchReports, watchRestricted,
} from "./adminService.js";
import "./admin.css";
import { PremiumCodesTab, UserPremiumBlock } from "../premium/AdminPremium.jsx"; // TC-46
import { isPremiumActive } from "../premium/premium.js"; // TC-46
import { listCommunities } from "../communities/communityService.js";
import { setFeaturedCommunity, setLoginFeaturedCommunity, watchFeaturedConfig } from "../communities/communityV2Service.js";
import YapSquawks from "../yap/YapSquawks.jsx"; // TC-121

const denied = (e) => /permission|denied/i.test(String(e?.code || e?.message || ""));
const ms = (v) => (v?.toMillis ? v.toMillis() : 0);
const when = (v) => { const t = typeof v === "number" ? v : ms(v); return t ? new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "just now"; };
const num = (n) => (n == null ? "—" : Number(n).toLocaleString());

const TABS = [["stats", "Overview"], ["users", "Users"], ["reports", "Reports"], ["squawks", "Yap Squawks"], ["featured", "Featured"], ["premium", "Premium codes"], ["audit", "Audit log"]];

export default function AdminPage({ user, focusUid = "", onFocusDone, onOpenProfile, onOpenPost, onOpenCommunity }) {
  const [tab, setTab] = useState("stats");
  const [selected, setSelected] = useState("");
  const [openCount, setOpenCount] = useState(null);
  useEffect(() => { if (focusUid) { setTab("users"); setSelected(focusUid); onFocusDone?.(); } }, [focusUid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => watchReports("open", (rows) => setOpenCount(rows.length)), []);
  const pick = (uid) => { setSelected(uid); setTab("users"); };
  return (
    <main className="tt-admin">
      <header className="tt-admin-head">
        <div>
          <span className="tt-eyebrow">TRENCHTALK TEAM</span>
          <h1>Admin</h1>
          <p>Badges, moderation, reports and the audit log. Every action here is logged.</p>
        </div>
      </header>
      <nav className="tt-admin-tabs" role="tablist" aria-label="Admin sections">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
            {label}{id === "reports" && openCount > 0 && <span className="tt-admin-count">{openCount > 99 ? "99+" : openCount}</span>}
          </button>
        ))}
      </nav>
      {tab === "stats" && <StatsTab />}
      {tab === "users" && <UsersTab actor={user} selected={selected} onSelect={setSelected} onOpenProfile={onOpenProfile} />}
      {tab === "squawks" && <YapSquawks actor={user} onPickUser={pick} />}
      {tab === "reports" && <ReportsTab actor={user} onPickUser={pick} onOpenProfile={onOpenProfile} onOpenPost={onOpenPost} onOpenCommunity={onOpenCommunity} />}
      {tab === "featured" && <FeaturedCommunityTab actor={user} onOpenCommunity={onOpenCommunity} />}
      {tab === "premium" && <PremiumCodesTab actor={user} />}
      {tab === "audit" && <AuditTab onPickUser={pick} />}
    </main>
  );
}

/* ---------------- Overview ---------------- */
function StatsTab() {
  const [stats, setStats] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => { setBusy(true); loadStats().then(setStats).catch(() => setStats({ error: true })).finally(() => setBusy(false)); };
  useEffect(load, []);
  const tiles = stats && !stats.error ? [
    ["Total users", stats.total], ["New today", stats.today], ["New · 7 days", stats.week], ["New · 30 days", stats.month],
    ["Online now", stats.online, "Active in the last 5 minutes"], ["Active · 24h", stats.active24h], ["Posts", stats.posts], ["Communities", stats.communities],
    ["Open reports", stats.openReports], ["Locked / banned", stats.restricted],
  ] : [];
  const max = Math.max(1, ...(stats?.days || []).map((d) => d.n));
  return (
    <section className="tt-admin-section">
      <div className="tt-admin-section-head"><h2>Overview</h2><button type="button" className="tt-admin-btn" onClick={load} disabled={busy}>{busy ? "Refreshing…" : "Refresh"}</button></div>
      {!stats && <p className="tt-admin-muted">Loading stats…</p>}
      {stats?.error && <p className="tt-admin-error">Couldn't load stats. Try Refresh.</p>}
      {tiles.length > 0 && (
        <div className="tt-admin-stats">
          {tiles.map(([label, value, hint]) => <div key={label} className="tt-admin-stat" title={hint || undefined}><strong>{num(value)}</strong><span>{label}</span></div>)}
        </div>
      )}
      {stats?.days && (
        <div className="tt-admin-chart">
          <div className="tt-admin-chart-head"><h3>Sign-ups · last 30 days</h3><span>{num(stats.days.reduce((a, d) => a + d.n, 0))} total</span></div>
          <div className="tt-admin-bars" role="img" aria-label="Daily sign-ups over the last 30 days">
            {stats.days.map((d) => (
              <span key={d.t} className="tt-admin-bar" title={`${new Date(d.t).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: ${d.n}`}>
                <i style={{ height: `${Math.max(d.n ? 6 : 2, (d.n / max) * 100)}%` }} />
              </span>
            ))}
          </div>
          <div className="tt-admin-chart-axis"><span>{new Date(stats.days[0].t).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span><span>Today</span></div>
        </div>
      )}
      <p className="tt-admin-muted small">Messages aren't counted: DMs stay private, even from admins.</p>
    </section>
  );
}

/* ---------------- Users ---------------- */
function UsersTab({ actor, selected, onSelect, onOpenProfile }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState(null);
  const [restricted, setRestricted] = useState([]);
  const [showRestricted, setShowRestricted] = useState(false);
  useEffect(() => watchRestricted((list) => setRestricted(list)), []);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { searchUsers(text).then((r) => live && setRows(r)).catch(() => live && setRows([])); }, text ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [text]);
  const restrictedMap = useMemo(() => new Map(restricted.map((m) => [m.id, restrictionOf(m)]).filter(([, r]) => r)), [restricted]);
  const list = showRestricted ? [...restrictedMap.keys()].map((uid) => ({ uid, id: uid })) : (rows || []);
  return (
    <section className={`tt-admin-section tt-admin-users ${selected ? "has-selection" : ""}`}>
      <div className="tt-admin-userlist">
        <div className="tt-admin-search">
          <input type="search" value={text} onChange={(e) => { setText(e.target.value); setShowRestricted(false); }} placeholder="Search by @username" aria-label="Search users" />
        </div>
        <div className="tt-admin-filter">
          <button type="button" className={!showRestricted ? "is-on" : ""} onClick={() => setShowRestricted(false)}>{text ? "Results" : "Members"}</button>
          <button type="button" className={showRestricted ? "is-on" : ""} onClick={() => setShowRestricted(true)}>Locked / banned ({restrictedMap.size})</button>
        </div>
        {rows === null && !showRestricted ? <p className="tt-admin-muted">Searching…</p> : list.length === 0 ? <p className="tt-admin-muted">{showRestricted ? "Nobody is locked or banned." : "No users found."}</p> : (
          <ul>
            {list.map((p) => {
              const r = restrictedMap.get(p.uid);
              return (
                <li key={p.uid}>
                  <button type="button" className={`tt-admin-userrow ${selected === p.uid ? "is-on" : ""}`} onClick={() => onSelect(p.uid)}>
                    <UserAvatar uid={p.uid} fallback={p} size={36} decoration={false} />
                    <span className="tt-admin-userrow-copy"><UserName uid={p.uid} fallback={p} handle /></span>
                    {isPremiumActive(p) && <span className="tt-admin-pill ttpm-pill">Premium</span>}
                    {r && <span className={`tt-admin-pill ${r.kind === "banned" ? "is-ban" : "is-lock"}`}>{r.kind === "banned" ? "Banned" : "Locked"}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {selected
        ? <UserPanel key={selected} actor={actor} uid={selected} onClose={() => onSelect("")} onOpenProfile={onOpenProfile} />
        : <div className="tt-admin-panel tt-admin-panel-empty"><p className="tt-admin-muted">Pick a member to manage their badge or lock them out.</p></div>}
    </section>
  );
}

function UserPanel({ actor, uid, onClose, onOpenProfile }) {
  const p = useLiveProfile(uid);
  const me = useLiveProfile(actor.uid);
  const [mod, setMod] = useState(undefined);
  const [reason, setReason] = useState("");
  const [preset, setPreset] = useState("24h");
  const [customN, setCustomN] = useState(3);
  const [customUnit, setCustomUnit] = useState("d");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ text: "", error: false });
  const [confirmBan, setConfirmBan] = useState(false);
  useEffect(() => watchModeration(uid, setMod), [uid]);
  const actorIsOwner = actor.uid === OWNER_UID;
  const targetIsOwner = uid === OWNER_UID;
  const targetIsTeam = p.verified === "team";
  const self = uid === actor.uid;
  const canBadge = actorIsOwner || (!targetIsOwner && !targetIsTeam);
  const canModerate = !self && !targetIsOwner && (actorIsOwner || !targetIsTeam) && isStaffProfile(actor.uid, me.verified);
  const restriction = restrictionOf(mod);
  const run = async (key, fn, ok) => {
    if (busy) return;
    setBusy(key); setNote({ text: "", error: false });
    try { await fn(); setNote({ text: ok, error: false }); }
    catch (e) { setNote({ text: denied(e) ? "Not allowed. The rules blocked this action." : "Couldn't save. Check your connection and try again.", error: true }); }
    finally { setBusy(""); }
  };
  const lockMs = preset === "custom"
    ? Math.max(1, Number(customN) || 0) * (customUnit === "h" ? 3_600_000 : 86_400_000)
    : (LOCK_PRESETS.find(([k]) => k === preset) || LOCK_PRESETS[1])[2];
  const badgeOptions = [["", "No badge"], ["blue", BADGES.blue.label], ["team", BADGES.team.label]];
  return (
    <div className="tt-admin-panel">
      <div className="tt-admin-panel-head">
        <UserAvatar uid={uid} size={56} />
        <div className="tt-admin-panel-id">
          <UserName uid={uid} />
          <span className="tt-admin-muted">{p.username ? `@${p.username}` : uid}</span>
          {p.lastActive && <span className="tt-admin-muted small">Last active {when(p.lastActive)}</span>}
        </div>
        <button type="button" className="tt-admin-btn" onClick={() => onOpenProfile?.(uid)}>View profile</button>
        <button type="button" className="tt-admin-x" aria-label="Close" onClick={onClose}>×</button>
      </div>
      {targetIsOwner && <p className="tt-admin-notice">@trenchtalk is the main TrenchTalk account. It's always an admin and can't be locked or banned.</p>}
      {!targetIsOwner && targetIsTeam && !actorIsOwner && <p className="tt-admin-notice">This member is on the TrenchTalk team. Only @trenchtalk can change their badge, lock or ban them.</p>}
      {self && !targetIsOwner && <p className="tt-admin-notice">This is you. You can't lock or ban your own account.</p>}

      <div className="tt-admin-block">
        <h3>Badge</h3>
        <div className="tt-admin-badges" role="radiogroup" aria-label="Badge">
          {badgeOptions.map(([kind, label]) => {
            const current = (p.verified || "") === kind;
            const allowed = canBadge && (kind !== "team" || actorIsOwner) && !(kind === "" && !p.verified);
            return (
              <button key={kind || "none"} type="button" role="radio" aria-checked={current} disabled={busy !== "" || current || !allowed}
                className={`tt-admin-badgeopt ${current ? "is-on" : ""}`}
                onClick={() => run("badge", () => setBadge(actor.uid, uid, kind, p.verified), kind ? `Gave ${label}` : "Badge removed")}>
                {kind ? <VerifiedBadge kind={kind} size={18} /> : <span className="tt-admin-nobadge" aria-hidden="true">∅</span>}
                <span><strong>{label}</strong><small>{kind === "team" ? "Green check · gives admin access" : kind === "blue" ? "Blue check" : "Remove any badge"}</small></span>
              </button>
            );
          })}
        </div>
        {!actorIsOwner && <p className="tt-admin-muted small">Only @trenchtalk can give or remove the green TrenchTalk Verified badge.</p>}
      </div>

      {isStaffProfile(actor.uid, me.verified) && <UserPremiumBlock actor={actor} uid={uid} run={run} busy={busy} />}

      <div className="tt-admin-block">
        <h3>Account status</h3>
        <p className={`tt-admin-status ${restriction ? `is-${restriction.kind}` : "is-ok"}`}>
          {mod === undefined ? "Loading…" : !restriction ? "Active. No restrictions." : restriction.kind === "banned" ? "Banned permanently" : `Locked until ${when(restriction.until)}`}
          {restriction?.reason && <span>Reason: {restriction.reason}</span>}
        </p>
        {canModerate && (
          <>
            <label className="tt-admin-field">
              <span>Reason (shown to the member)</span>
              <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Posting scam links" />
            </label>
            <div className="tt-admin-lockrow">
              <div className="tt-admin-chips" role="radiogroup" aria-label="Lock length">
                {LOCK_PRESETS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={preset === k} className={preset === k ? "is-on" : ""} onClick={() => setPreset(k)}>{label}</button>)}
                <button type="button" role="radio" aria-checked={preset === "custom"} className={preset === "custom" ? "is-on" : ""} onClick={() => setPreset("custom")}>Custom</button>
              </div>
              {preset === "custom" && (
                <span className="tt-admin-custom">
                  <input type="number" min="1" max={customUnit === "h" ? 2000 : 3650} value={customN} onChange={(e) => setCustomN(e.target.value)} aria-label="Lock length" />
                  <select value={customUnit} onChange={(e) => setCustomUnit(e.target.value)} aria-label="Unit"><option value="h">hours</option><option value="d">days</option></select>
                </span>
              )}
            </div>
            <div className="tt-admin-actions">
              <button type="button" className="tt-admin-btn is-warn" disabled={busy !== "" || !reason.trim()}
                onClick={() => run("lock", () => moderateUser(actor.uid, uid, "locked", { untilMs: Date.now() + lockMs, reason: reason.trim() }), "Account locked")}>
                {busy === "lock" ? "Locking…" : `Lock ${preset === "custom" ? `${customN} ${customUnit === "h" ? "hours" : "days"}` : (LOCK_PRESETS.find(([k]) => k === preset) || [])[1]}`}
              </button>
              {!confirmBan
                ? <button type="button" className="tt-admin-btn is-danger" disabled={busy !== "" || !reason.trim() || restriction?.kind === "banned"} onClick={() => setConfirmBan(true)}>Ban permanently</button>
                : <button type="button" className="tt-admin-btn is-danger is-confirm" disabled={busy !== ""} onClick={() => { setConfirmBan(false); run("ban", () => moderateUser(actor.uid, uid, "banned", { reason: reason.trim() }), "Account banned"); }}>Tap again to ban</button>}
              {restriction && <button type="button" className="tt-admin-btn is-primary" disabled={busy !== ""} onClick={() => run("clear", () => moderateUser(actor.uid, uid, "clear", { reason: reason.trim() || (restriction.kind === "banned" ? "Unbanned" : "Unlocked") }), restriction.kind === "banned" ? "Account unbanned" : "Account unlocked")}>{restriction.kind === "banned" ? "Unban" : "Unlock now"}</button>}
            </div>
            {!reason.trim() && <p className="tt-admin-muted small">Add a reason to lock or ban.</p>}
          </>
        )}
      </div>
      {note.text && <p className={note.error ? "tt-admin-error" : "tt-admin-ok"} role="status">{note.text}</p>}
    </div>
  );
}

/* ---------------- Reports ---------------- */
const TYPE_LABEL = { post: "Post", cpost: "Community post", user: "Account", community: "Community" };
function ReportsTab({ actor, onPickUser, onOpenProfile, onOpenPost, onOpenCommunity }) {
  const [status, setStatus] = useState("open");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { setRows(null); return watchReports(status, (r, err) => { setRows(r); if (err) setNote("Couldn't load reports."); }); }, [status]);
  const act = async (key, fn) => {
    if (busy) return;
    setBusy(key); setNote("");
    try { await fn(); } catch (e) { setNote(denied(e) ? "Not allowed (or it's already gone)." : "Couldn't save. Try again."); }
    finally { setBusy(""); }
  };
  const openTarget = (r) => {
    if (r.targetType === "user") onOpenProfile?.(r.targetId);
    else if (r.targetType === "post") onOpenPost?.(r.targetId);
    else if (r.targetType === "community") onOpenCommunity?.(r.targetId);
    else if (r.targetType === "cpost") onOpenCommunity?.(r.communityId);
  };
  return (
    <section className="tt-admin-section">
      <div className="tt-admin-filter">
        {[["open", "Open"], ["resolved", "Resolved"], ["dismissed", "Dismissed"]].map(([k, l]) => <button key={k} type="button" className={status === k ? "is-on" : ""} onClick={() => setStatus(k)}>{l}</button>)}
      </div>
      {note && <p className="tt-admin-error">{note}</p>}
      {rows === null ? <p className="tt-admin-muted">Loading reports…</p> : rows.length === 0 ? <p className="tt-admin-muted">No {status} reports.</p> : (
        <ul className="tt-admin-reports">
          {rows.map((r) => (
            <li key={r.id} className="tt-admin-report">
              <div className="tt-admin-report-top">
                <span className="tt-admin-pill">{TYPE_LABEL[r.targetType] || r.targetType}</span>
                <strong>{reasonLabel(r.reason)}</strong>
                <time>{when(r.createdAt)}</time>
              </div>
              <div className="tt-admin-report-who">
                {r.targetUid && <span>Reported: <UserName uid={r.targetUid} handle onClick={() => onPickUser(r.targetUid)} /></span>}
                {r.targetType === "community" && <span>Community: c/{r.targetId}</span>}
                {r.targetType === "cpost" && r.communityId && <span>In c/{r.communityId}</span>}
                <span>By: <UserName uid={r.reporterUid} handle /></span>
              </div>
              {r.preview && <blockquote>{r.preview}</blockquote>}
              {r.details && <p className="tt-admin-report-details">“{r.details}”</p>}
              {r.status !== "open" && <p className="tt-admin-muted small">{r.status === "resolved" ? "Resolved" : "Dismissed"} {when(r.resolvedAt)}{r.resolution ? ` · ${r.resolution}` : ""}</p>}
              <div className="tt-admin-actions">
                <button type="button" className="tt-admin-btn" onClick={() => openTarget(r)}>Open</button>
                {r.targetUid && <button type="button" className="tt-admin-btn" onClick={() => onPickUser(r.targetUid)}>Lock / ban…</button>}
                {(r.targetType === "post" || (r.targetType === "cpost" && r.communityId)) && r.status === "open" && (
                  <button type="button" className="tt-admin-btn is-danger" disabled={busy !== ""} onClick={() => { if (window.confirm("Delete this post for everyone?")) act(`del-${r.id}`, async () => { await adminDeletePost(actor.uid, r); await setReportStatus(actor.uid, r, "resolved", "Post deleted"); }); }}>Delete post</button>
                )}
                {r.status === "open" ? (
                  <>
                    <button type="button" className="tt-admin-btn is-primary" disabled={busy !== ""} onClick={() => act(`res-${r.id}`, () => setReportStatus(actor.uid, r, "resolved"))}>Mark resolved</button>
                    <button type="button" className="tt-admin-btn" disabled={busy !== ""} onClick={() => act(`dis-${r.id}`, () => setReportStatus(actor.uid, r, "dismissed"))}>Dismiss</button>
                  </>
                ) : <button type="button" className="tt-admin-btn" disabled={busy !== ""} onClick={() => act(`re-${r.id}`, () => setReportStatus(actor.uid, r, "open"))}>Reopen</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- Audit log ---------------- */
const ACTION_LABEL = {
  premium_grant: "gave Premium to", premium_revoke: "removed Premium from", premium_codes_create: "created Premium codes", premium_code_revoke: "revoked Premium code",
  badge_grant: "gave a badge to", badge_revoke: "removed the badge from", lock: "locked", ban: "banned", unlock: "unlocked",
  report_resolve: "resolved a report on", report_dismiss: "dismissed a report on", report_reopen: "reopened a report on", delete_post: "deleted a post by",
};
function AuditTab({ onPickUser }) {
  const [rows, setRows] = useState(null);
  useEffect(() => watchAudit((r) => setRows(r)), []);
  return (
    <section className="tt-admin-section">
      {rows === null ? <p className="tt-admin-muted">Loading…</p> : rows.length === 0 ? <p className="tt-admin-muted">No admin actions yet.</p> : (
        <ul className="tt-admin-audit">
          {rows.map((a) => (
            <li key={a.id}>
              <UserAvatar uid={a.actorUid} size={30} decoration={false} />
              <div>
                <p><UserName uid={a.actorUid} /> <span className="tt-admin-muted">{ACTION_LABEL[a.action] || a.action}</span> {a.targetUid ? <UserName uid={a.targetUid} onClick={() => onPickUser(a.targetUid)} /> : <span>{a.targetId || "—"}</span>}</p>
                {a.details && <p className="tt-admin-muted small">{a.details}</p>}
              </div>
              <time>{when(a.at)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- Featured Community (Communities v2 + TC-82 Frontpage slot) ---------------- */
function FeaturedSlotEditor({ title, description, communities, cfg, idKey, taglineKey, onSave, onClear, onOpenCommunity, unsetNote }) {
  const liveId = cfg && cfg[idKey] !== undefined && cfg[idKey] !== null ? String(cfg[idKey]) : undefined;
  const liveTagline = cfg ? String(cfg[taglineKey] || "") : "";
  const [pickedId, setPickedId] = useState("");
  const [tagline, setTagline] = useState("");
  const [filter, setFilter] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  // Follow the live config until the admin starts editing this slot.
  useEffect(() => {
    if (touched || !cfg) return;
    setPickedId(liveId || "");
    setTagline(liveTagline);
  }, [cfg, liveId, liveTagline, touched]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return communities;
    return communities.filter(c => (c.name || "").toLowerCase().includes(q) || (c.id || "").toLowerCase().includes(q));
  }, [communities, filter]);

  async function run(fn, okMsg) {
    setSaving(true); setStatus("");
    try { await fn(); setTouched(false); setStatus(okMsg); }
    catch (err) { setStatus(err?.message || "Failed to update featured community."); }
    finally { setSaving(false); }
  }

  function save(e) {
    e.preventDefault();
    if (!pickedId) return;
    run(() => onSave(pickedId, tagline), title + " updated live.");
  }

  function clear() {
    run(async () => { await onClear(); setPickedId(""); setTagline(""); }, title + " cleared.");
  }

  const liveLabel = liveId === undefined ? unsetNote
    : liveId ? "Current live: c/" + liveId
    : "Current: none (cleared)";

  return (
    <div style={{ border: "1px solid rgba(255,255,255,0.1)", borderRadius: 14, padding: 16, marginTop: 16 }}>
      <div className="tt-admin-section-head">
        <h3 style={{ margin: 0 }}>{title}</h3>
        {liveId && onOpenCommunity && (
          <button type="button" className="tt-admin-btn" onClick={() => onOpenCommunity(liveId)}>Open c/{liveId} ↗</button>
        )}
      </div>
      <p className="tt-admin-muted">{description}</p>
      <form onSubmit={save} style={{ display: "grid", gap: 12, maxWidth: 620, marginTop: 8 }}>
        <label style={{ display: "grid", gap: 6 }}>
          <strong>Filter communities</strong>
          <input className="tt-admin-input" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search by name or slug…" />
        </label>
        <label style={{ display: "grid", gap: 6 }}>
          <strong>Select community <em>(or type a slug in the filter to narrow the list)</em></strong>
          <select className="tt-admin-input" value={pickedId} onChange={e => { setTouched(true); setPickedId(e.target.value); }}>
            <option value="">-- Choose a community --</option>
            {pickedId && !communities.some(c => c.id === pickedId) && <option value={pickedId}>c/{pickedId}</option>}
            {filtered.map(c => (
              <option key={c.id} value={c.id}>{c.name} (c/{c.id} · {(c.memberCount || 0).toLocaleString()} members)</option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: 6 }}>
          <strong>Custom tagline <em>(optional)</em></strong>
          <input className="tt-admin-input" value={tagline} maxLength={180} onChange={e => { setTouched(true); setTagline(e.target.value); }} placeholder="Leave blank to use the community's own description" />
        </label>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button type="submit" className="tt-admin-btn is-primary" disabled={saving || !pickedId}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" className="tt-admin-btn" disabled={saving || (!liveId && liveId !== undefined)} onClick={clear}>Clear</button>
          <small className="tt-admin-muted">{liveLabel}</small>
        </div>
        {status && <p style={{ margin: 0, fontWeight: 700 }}>{status}</p>}
      </form>
    </div>
  );
}

function FeaturedCommunityTab({ actor, onOpenCommunity }) {
  const [communities, setCommunities] = useState([]);
  const [cfg, setCfg] = useState(null);

  useEffect(() => {
    listCommunities({ sort: "members" }).then(page => setCommunities(page.items || [])).catch(() => {});
    return watchFeaturedConfig(setCfg);
  }, []);

  return (
    <section className="tt-admin-section">
      <div className="tt-admin-section-head">
        <h2>Featured Communities</h2>
      </div>
      <p className="tt-admin-muted">Set the Communities tab banner and the Frontpage (login page) card separately. Changes go live instantly.</p>

      <FeaturedSlotEditor
        title="Communities Tab Featured"
        description="The full-width Featured Community Hero Banner at the top of the Communities tab. Clear falls back to c/trenchtalkhq."
        communities={communities} cfg={cfg}
        idKey="featuredCommunityId" taglineKey="featuredTagline"
        onSave={(id, tagline) => setFeaturedCommunity(actor, { featuredCommunityId: id, featuredTagline: tagline })}
        onClear={() => setFeaturedCommunity(actor, { featuredCommunityId: "", featuredTagline: "" })}
        onOpenCommunity={onOpenCommunity}
        unsetNote="Current: default (c/trenchtalkhq)"
      />

      <FeaturedSlotEditor
        title="Frontpage (Login Page) Featured"
        description="The Featured Community card on the Frontpage / login page that signed-out visitors see. Until you set or clear this slot, it follows the Communities Tab Featured community. Clear shows the default TrenchTalk card."
        communities={communities} cfg={cfg}
        idKey="loginFeaturedCommunityId" taglineKey="loginFeaturedTagline"
        onSave={(id, tagline) => setLoginFeaturedCommunity(actor, { loginFeaturedCommunityId: id, loginFeaturedTagline: tagline })}
        onClear={() => setLoginFeaturedCommunity(actor, { loginFeaturedCommunityId: "", loginFeaturedTagline: "" })}
        onOpenCommunity={onOpenCommunity}
        unsetNote={"Not set yet — following Communities Tab Featured" + (cfg?.featuredCommunityId ? " (c/" + cfg.featuredCommunityId + ")" : "")}
      />
    </section>
  );
}
