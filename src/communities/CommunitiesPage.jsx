// Communities: browse/search/discover, my communities, create, and the
// community view. Lazy-loaded from App so it doesn't weigh on first paint.
import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import Icon from "../components/Icon.jsx";
import CommunityForm from "./CommunityForm.jsx";
import CommunityView, { CommunityIcon } from "./CommunityView.jsx";
import { MentionDot } from "../mentions/MentionPicker.jsx"; // TC-54
import { createCommunity, joinCommunity, listCommunities, listMyCommunities, pruneMyCommunities, searchCommunities } from "./communityService.js";
import "./communities.css";
import "./communities21.css";
import "./communities30.css";

export function CommunityCard({ community, joined, onOpen, onJoin, busy }) {
  const open = (event) => {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); onOpen(community.id);
  };
  return (
    <article className="tt-cm-card is-mention-host" role="button" tabIndex={0} onClick={open} onKeyDown={open} aria-label={`Open c/${community.id}`}>
      <MentionDot match={n => n.surface === "community" && n.communityId === community.id} className="is-corner" label={`You were mentioned in c/${community.id}`} />
      <div className="tt-cm-card-banner" style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined} />
      <div className="tt-cm-card-body">
        <CommunityIcon community={community} size={52} className="tt-cm-card-icon" />
        <div className="tt-cm-card-head">
          <div className="tt-cm-card-title">
            <strong>{community.name}</strong>
            <small>c/{community.id}{community.visibility === "private" && " · 🔒"}</small>
          </div>
          {onJoin && (joined
            ? <span className="tt-cm-card-joined">Joined</span>
            : <button type="button" className="tt-cm-join is-small" disabled={busy} onClick={(event) => { event.stopPropagation(); onJoin(community); }}>{community.visibility === "private" ? "View" : "Join"}</button>)}
        </div>
        {community.description && <p className="tt-cm-card-desc">{community.description}</p>}
        <div className="tt-cm-card-foot">
          <span><Icon name="users" size={14} /> {(community.memberCount || 0).toLocaleString()}</span>
          {community.tokenSymbol && <span className="tt-cm-card-token">${community.tokenSymbol}</span>}
          {(community.tags || []).slice(0, 2).map(tag => <span key={tag} className="tt-cm-tag">#{tag}</span>)}
        </div>
      </div>
    </article>
  );
}

/** tt30 hub card: banner strip, avatar, 2-line pitch, live/rooms/members meta and a Join / Open pill. */
function HubCard({ community, joined, onOpen, onJoin, busy }) {
  const open = (event) => {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); onOpen(community.id);
  };
  const lastMs = community.lastActivityAt?.toMillis ? community.lastActivityAt.toMillis() : 0;
  const live = lastMs && Date.now() - lastMs < 60 * 60 * 1000;
  const rooms = community.channels && typeof community.channels === "object" ? Object.keys(community.channels).length : 0;
  return (
    <article className="tt30-ccard is-mention-host" role="button" tabIndex={0} onClick={open} onKeyDown={open} aria-label={`Open c/${community.id}`}>
      <MentionDot match={n => n.surface === "community" && n.communityId === community.id} className="is-corner" label={`You were mentioned in c/${community.id}`} />
      <div className="tt30-ccard-strip" style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined} />
      <div className="tt30-ccard-top">
        <CommunityIcon community={community} size={50} className="tt30-ccard-icon" />
        <div className="tt30-ccard-id"><strong>{community.name}</strong><small>c/{community.id}{community.visibility === "private" && " · 🔒"}</small></div>
      </div>
      <p className="tt30-ccard-desc">{community.description || "No description yet."}</p>
      <div className="tt30-ccard-foot">
        <div className="tt30-ccard-meta">
          <span><Icon name="users" size={13} /> {(community.memberCount || 0).toLocaleString()}</span>
          {live ? <span className="is-live"><i aria-hidden="true" /> Live</span> : null}
          {rooms > 0 && <span># {rooms}</span>}
          {community.tokenSymbol && <span className="is-token">${community.tokenSymbol}</span>}
        </div>
        <button type="button" className={`tt30-pill-btn ${joined ? "is-open" : ""}`} disabled={busy && !joined}
          onClick={(event) => { event.stopPropagation(); if (joined) onOpen(community.id); else onJoin(community); }}>
          {joined ? "Open ›" : community.visibility === "private" ? "View" : "Join"}
        </button>
      </div>
    </article>
  );
}

function CreateModal({ user, onClose, onCreated }) {
  useEffect(() => {
    const key = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="tt-cm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="tt-cm-modal" role="dialog" aria-modal="true" aria-labelledby="tt-cm-create-title">
        <header><div><span className="tt-eyebrow">NEW COMMUNITY</span><h2 id="tt-cm-create-title">Create a community</h2></div><button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></header>
        <CommunityForm onCancel={onClose} onSubmit={async (form) => { const id = await createCommunity(user, form); onCreated(id); }} />
      </div>
    </div>
  );
}

const TABS = [["trending", "Trending", "🔥"], ["members", "Most members", "👥"], ["mine", "My communities", "⭐"]];

export default function CommunitiesPage({ user, profile, communityId, onSelect, onOpenProfile, notifications = [], onMessages, createRequested = false, onCreateHandled }) {
  const [tab, setTab] = useState("trending");
  const [tag, setTag] = useState("");
  const [items, setItems] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState(null);
  const [joinedIds, setJoinedIds] = useState(() => new Set());
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (createRequested) { setCreating(true); onCreateHandled?.(); } }, [createRequested]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busyId, setBusyId] = useState("");

  useEffect(() => onSnapshot(collection(db, "users", user.uid, "communityMemberships"),
    snap => setJoinedIds(new Set(snap.docs.map(item => item.id))), () => {}), [user.uid]);

  const load = useCallback(async () => {
    setItems(null); setError("");
    try {
      if (tab === "mine") {
        const mine = await pruneMyCommunities(user.uid, await listMyCommunities(user.uid));
        setItems(mine); setDone(true); setCursor(null);
      } else {
        const page = await listCommunities({ sort: tab, tag });
        setItems(page.items); setCursor(page.cursor); setDone(page.done);
      }
    } catch (loadError) { console.error(loadError); setItems([]); setError("Couldn't load communities."); }
  }, [tab, tag, user.uid]);
  useEffect(() => { if (!communityId) load(); }, [load, communityId]);

  useEffect(() => {
    const text = search.trim();
    if (!text) { setResults(null); return undefined; }
    let live = true;
    const timer = setTimeout(() => searchCommunities(text).then(list => { if (live) setResults(list); }).catch(() => { if (live) setResults([]); }), 250);
    return () => { live = false; clearTimeout(timer); };
  }, [search]);

  async function more() {
    setLoadingMore(true);
    try { const page = await listCommunities({ sort: tab, tag, cursor }); setItems(list => [...list, ...page.items]); setCursor(page.cursor); setDone(page.done); }
    catch { setDone(true); } finally { setLoadingMore(false); }
  }
  async function quickJoin(community) {
    if (community.visibility === "private") { onSelect(community.id); return; }
    setBusyId(community.id);
    try { await joinCommunity(user, community.id); setItems(list => list?.map(item => item.id === community.id ? { ...item, memberCount: (item.memberCount || 0) + 1 } : item)); }
    catch (joinError) { if (joinError?.code === "permission-denied") onSelect(community.id); }
    finally { setBusyId(""); }
  }

  const popularTags = useMemo(() => {
    const counts = new Map();
    (items || []).forEach(item => (item.tags || []).forEach(t => counts.set(t, (counts.get(t) || 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  }, [items]);

  // tt30: "Your rooms" quick-jump strip (replaces the old phone server rail).
  const [mine, setMine] = useState([]);
  useEffect(() => { let live = true; listMyCommunities(user.uid).then(list => { if (live) setMine(list || []); }).catch(() => {}); return () => { live = false; }; }, [user.uid, joinedIds.size]);
  const unreadBy = useMemo(() => {
    const m = new Map();
    notifications.filter(n => !n.read && n.communityId).forEach(n => m.set(n.communityId, (m.get(n.communityId) || 0) + 1));
    return m;
  }, [notifications]);

  if (communityId) return <CommunityView key={communityId} user={user} profile={profile} communityId={communityId} notifications={notifications} onBack={() => onSelect(null)} onOpenProfile={onOpenProfile} />;

  const list = results ?? items;
  const jump = mine.filter((c, i, all) => c && c.id && all.findIndex(x => x?.id === c.id) === i);
  return (
    <section className="tt-standard-page tt-cm-page tt30-hub">
      <header className="tt30-hub-head">
        <div className="tt30-hub-title">
          <span className="tt30-kicker"><i className="tt30-live-dot" aria-hidden="true" /> ALPHA ROOMS</span>
          <h1>Communities</h1>
          <p>Rooms for your coin, your calls and your people.</p>
        </div>
        <button type="button" className="tt30-new" onClick={() => setCreating(true)}><Icon name="plus" size={16} stroke={2.6} /> New</button>
      </header>

      <div className="tt30-hub-tools">
        <label className="tt30-search">
          <Icon name="search" size={16} />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search communities or c/url…" aria-label="Search communities" />
        </label>
        {!results && <div className="tt30-filters" role="tablist" aria-label="Browse communities">
          {TABS.map(([id, label, emoji]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tt30-filter ${tab === id ? "is-on" : ""}`} onClick={() => { setTab(id); setTag(""); }}>
            <i aria-hidden="true">{emoji}</i>{id === "mine" ? "Joined" : id === "members" ? "Biggest" : "Hot"}{id === "mine" && joinedIds.size > 0 && <em>{joinedIds.size}</em>}
          </button>)}
        </div>}
      </div>

      {!results && jump.length > 0 && <div className="tt30-jump" aria-label="Your communities">
        <span className="tt30-jump-label">Your rooms</span>
        <div className="tt30-jump-row">
          {jump.map(c => {
            const n = unreadBy.get(c.id) || 0;
            return <button key={c.id} type="button" className="tt30-jump-pill" onClick={() => onSelect(c.id)} title={c.name}>
              <CommunityIcon community={c} size={28} /><span>{c.name}</span>{n > 0 && <em>{n > 99 ? "99+" : n}</em>}<MentionDot match={m => m.surface === "community" && m.communityId === c.id} className="is-inline" />
            </button>;
          })}
        </div>
      </div>}

      {!results && tab !== "mine" && (popularTags.length > 0 || tag) && <div className="tt30-tagrow">
        {tag && <button type="button" className="tt30-tag is-on" onClick={() => setTag("")}>#{tag} ×</button>}
        {popularTags.filter(t => t !== tag).map(t => <button type="button" key={t} className="tt30-tag" onClick={() => setTag(t)}>#{t}</button>)}
      </div>}

      {error && <p className="tt-cm-error" role="alert">{error} <button type="button" onClick={load}>Retry</button></p>}

      {list === null ? (
        <div className="tt30-grid">{[0, 1, 2, 3].map(i => <div key={i} className="tt30-ccard is-skeleton" />)}</div>
      ) : list.length === 0 ? (
        <div className="tt-cm-empty">
          <span>{results ? "🔎" : tab === "mine" ? "🫂" : "🌱"}</span>
          <h3>{results ? "No communities match that" : tab === "mine" ? "You haven't joined any communities yet" : "No communities yet"}</h3>
          <p>{results ? "Try another name, or start it yourself." : tab === "mine" ? "Find one in Hot, or start your own for your coin." : "Be the first: start one for your coin, your group or your calls."}</p>
          <div className="tt-cm-empty-actions">
            <button type="button" className="tt-button-primary" onClick={() => setCreating(true)}>Create a community</button>
            {tab === "mine" && !results && <button type="button" className="tt-button-ghost" onClick={() => setTab("trending")}>Browse hot</button>}
          </div>
        </div>
      ) : (
        <div className="tt30-grid">{list.map(community => <HubCard key={community.id} community={community} joined={joinedIds.has(community.id)} onOpen={onSelect} onJoin={quickJoin} busy={busyId === community.id} />)}</div>
      )}
      {!results && tab !== "mine" && !done && items?.length > 0 && <button type="button" className="tt-cm-more" disabled={loadingMore} onClick={more}>{loadingMore ? "Loading…" : "Show more"}</button>}

      {creating && <CreateModal user={user} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); onSelect(id); }} />}
    </section>
  );
}
