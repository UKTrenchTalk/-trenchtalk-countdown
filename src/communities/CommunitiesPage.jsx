// Communities v2: Featured Community Hero Banner, split Public Communities divider,
// crisp native SVG filter tabs (zero cheap emojis), Access Mode badges, and Community View.
import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import Icon from "../components/Icon.jsx";
import CommunityForm from "./CommunityForm.jsx";
import CommunityView, { CommunityIcon } from "./CommunityView.jsx";
import { MentionDot } from "../mentions/MentionPicker.jsx";
import { CommunityMarks } from "./CommunityMarks.jsx"; // TC-147
import { useCommunityMarkers } from "./communityUnread.js";
import { createCommunity, joinCommunity, listCommunities, listMyCommunities, pruneMyCommunities, searchCommunities } from "./communityService.js";
import { watchFeaturedConfig } from "./communityV2Service.js";
import { watchActiveStreams } from "../social/webrtcStreams.js";
import { watchOpenRooms } from "../social/webrtcRooms.js";
import "./communities.css";
import "./communities21.css";
import "./communities30.css";
import "./communitiesV2.css";

function TabSvg({ id }) {
  if (id === "trending") {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2c.5 4-2 6.5-2 9.5a4 4 0 0 0 8 0c0-2-1-3.5-2-5-.5 1.5-1.5 2-2 2 0-2.5-.5-5-2-6.5z" />
        <path d="M8.5 14.5A5.5 5.5 0 1 0 19 13" />
      </svg>
    );
  }
  if (id === "members") {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function LockSvg({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function AccessBadge({ community }) {
  if (community.accessMode === "paywall") {
    const p = community.paywall;
    const label = p?.price ? (p.currency === "SOL" ? `${p.price} SOL` : `$${p.price}`) : "Paid";
    return <span className="ttv2-mode-badge is-paywall"><LockSvg size={10} /> {label}</span>;
  }
  if (community.accessMode === "application") {
    return <span className="ttv2-mode-badge is-app">Apply</span>;
  }
  if (community.visibility === "private") {
    return <span className="ttv2-mode-badge"><LockSvg size={10} /> Private</span>;
  }
  return null;
}


/** TC-147: unread dot / ping count on a joined community's card. */
function JoinedMarks({ communityId }) {
  const m = useCommunityMarkers().communities[communityId];
  return <CommunityMarks unread={Boolean(m?.unread)} pings={m?.pings || 0} className="is-corner" />;
}

export function CommunityCard({ community, joined, onOpen, onJoin, busy }) {
  const open = (event) => {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); onOpen(community.id);
  };
  const restricted = community.visibility === "private" || community.accessMode === "application" || community.accessMode === "paywall";
  return (
    <article className="tt-cm-card is-mention-host" role="button" tabIndex={0} onClick={open} onKeyDown={open} aria-label={`Open c/${community.id}`}>
      <MentionDot match={n => n.surface === "community" && n.communityId === community.id} className="is-corner" label={`You were mentioned in c/${community.id}`} />
      {joined && <JoinedMarks communityId={community.id} />}
      <div className="tt-cm-card-banner" style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined} />
      <div className="tt-cm-card-body">
        <CommunityIcon community={community} size={52} className="tt-cm-card-icon" />
        <div className="tt-cm-card-head">
          <div className="tt-cm-card-title">
            <strong>{community.name}</strong>
            <small>c/{community.id}</small>
          </div>
          {onJoin && (joined
            ? <span className="tt-cm-card-joined">Joined</span>
            : <button type="button" className="tt-cm-join is-small" disabled={busy} onClick={(event) => { event.stopPropagation(); onJoin(community); }}>{community.accessMode === "application" ? "Apply" : community.accessMode === "paywall" ? "Unlock" : restricted ? "View" : "Join"}</button>)}
        </div>
        {community.description && <p className="tt-cm-card-desc">{community.description}</p>}
        {(community.tokenSymbol || ["paywall", "application"].includes(community.accessMode) || community.visibility === "private" || (community.tags || []).length > 0) && (
          <div className="tt-cm-card-foot">
          {community.tokenSymbol && <span className="tt-cm-card-token">{"$" + community.tokenSymbol}</span>}
          <AccessBadge community={community} />
          {(community.tags || []).slice(0, 2).map(tag => <span key={tag} className="tt-cm-tag">#{tag}</span>)}
        </div>
        )}
      </div>
    </article>
  );
}

/** Featured Community Hero Banner — full-bleed banner, gradient overlay, avatar, title, tagline, bottom-right Join/Open CTA. */
function getCommunityLiveActivity(community, activeStreams, openRooms) {
  if (!community) return { liveCount: 0, roomCount: 0 };
  const name = (community.name || "").trim().toLowerCase();
  const sym = (community.tokenSymbol || community.token?.symbol || "").trim().replace(/^\$+/, "").toUpperCase();
  const matches = (item) => {
    const t = (item.title || "").toLowerCase();
    const tick = (item.coinTicker || "").trim().replace(/^\$+/, "").toUpperCase();
    return (name && name.length >= 3 && t.includes(name)) || (sym && tick && tick === sym);
  };
  return {
    liveCount: (activeStreams || []).filter(matches).length,
    roomCount: (openRooms || []).filter(matches).length,
  };
}

function FeaturedHeroBanner({ community, taglineOverride, joined, onOpen, onJoin, busy, liveActivity }) {
  if (!community) return null;
  const open = (event) => {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); onOpen(community.id);
  };
  const rooms = community.channels && typeof community.channels === "object" ? Object.keys(community.channels).length : 0;
  const ctaLabel = joined
    ? "Enter Community"
    : community.accessMode === "application"
      ? "Apply to Join"
      : community.accessMode === "paywall"
        ? "Unlock Access"
        : community.visibility === "private"
          ? "View Community"
          : "Enter Community";
  const bannerStyle = community.bannerUrl
    ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` }
    : { backgroundImage: "linear-gradient(120deg, #1d2538 0%, #2a1f3d 48%, #101827 100%)" };

  return (
    <article className="ttv2-featured-hero" style={bannerStyle} role="button" tabIndex={0} onClick={open} onKeyDown={open} aria-label={`Featured community: ${community.name}`}>
      <div className="ttv2-featured-overlay" />
      <div className="ttv2-featured-top">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="ttv2-featured-badge">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>
            FEATURED COMMUNITY
          </span>
          {liveActivity?.liveCount > 0 && <span className="ttv2-live-pill is-live"><i />LIVE NOW</span>}
          {liveActivity?.roomCount > 0 && <span className="ttv2-live-pill is-room"><i />OPEN ROOM</span>}
        </div>
        <AccessBadge community={community} />
      </div>

      <div className="ttv2-featured-bottom">
        <div className="ttv2-featured-identity">
          <CommunityIcon community={community} size={76} className="ttv2-featured-avatar" />
          <div className="ttv2-featured-copy">
            <h2>{community.name}</h2>
            <p>{taglineOverride || community.description || "Join the featured TrenchTalk community for live alpha, calls, and rooms."}</p>
            {(rooms > 0 || community.tokenSymbol || (community.tags || []).length > 0) && (
              <div className="ttv2-featured-meta">
              {rooms > 0 && <span># {rooms} rooms</span>}
              {community.tokenSymbol && <span>{"$" + community.tokenSymbol}</span>}
              {(community.tags || []).slice(0, 3).map(t => <span key={t}>#{t}</span>)}
            </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className={`ttv2-featured-cta ${joined ? "is-open" : ""}`}
          disabled={busy && !joined}
          onClick={(e) => { e.stopPropagation(); if (joined) onOpen(community.id); else onJoin(community); }}
        >
          {ctaLabel}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
        </button>
      </div>
    </article>
  );
}

/** TC-97: every community card is a full-banner hero like the Featured card — banner fills the card behind a dark scrim,
 *  rounded avatar, white title/handle/description, frosted meta pills and a lime Join/Open button. */
const CARD_FALLBACK_BANNER = "linear-gradient(125deg, #1d3b26 0%, #2f5a3a 48%, #0f2417 100%)";
function HubCard({ community, joined, onOpen, onJoin, busy, liveActivity }) {
  const open = (event) => {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); onOpen(community.id);
  };
  const lastMs = community.lastActivityAt?.toMillis ? community.lastActivityAt.toMillis() : 0;
  const live = lastMs && Date.now() - lastMs < 60 * 60 * 1000;
  const rooms = community.channels && typeof community.channels === "object" ? Object.keys(community.channels).length : 0;
  const btnText = joined
    ? "Open"
    : community.accessMode === "application"
      ? "Apply"
      : community.accessMode === "paywall"
        ? "Unlock"
        : community.visibility === "private"
          ? "View"
          : "Join";
  const bannerStyle = { backgroundImage: community.bannerUrl ? `url(${JSON.stringify(community.bannerUrl)})` : CARD_FALLBACK_BANNER };

  return (
    <article className="tt30-ccard is-banner is-mention-host" style={bannerStyle} role="button" tabIndex={0} onClick={open} onKeyDown={open} aria-label={`Open c/${community.id}`}>
      <MentionDot match={n => n.surface === "community" && n.communityId === community.id} className="is-corner" label={`You were mentioned in c/${community.id}`} />
      {joined && <JoinedMarks communityId={community.id} />}
      <div className="tt30-ccard-scrim" aria-hidden="true" />
      <div className="tt30-ccard-bottom">
        <div className="tt30-ccard-identity">
          <CommunityIcon community={community} size={64} className="tt30-ccard-icon" />
          <div className="tt30-ccard-copy">
            <div className="tt30-ccard-id">
              <strong>{community.name}</strong>
              <small>c/{community.id} <AccessBadge community={community} /></small>
            </div>
            <p className="tt30-ccard-desc">{community.description || "No description yet."}</p>
            {(liveActivity?.liveCount > 0 || liveActivity?.roomCount > 0 || live || rooms > 0 || community.tokenSymbol || (community.tags || []).length > 0) && (
              <div className="tt30-ccard-meta">
          {liveActivity?.liveCount > 0 && <span className="ttv2-live-pill is-live"><i />LIVE</span>}
          {liveActivity?.roomCount > 0 && <span className="ttv2-live-pill is-room"><i />ROOM</span>}
              {live ? <span className="is-live"><i aria-hidden="true" /> Live</span> : null}
              {rooms > 0 && <span># {rooms} rooms</span>}
              {community.tokenSymbol && <span className="is-token">{"$" + community.tokenSymbol}</span>}
              {(community.tags || []).slice(0, 3).map(t => <span key={t}>#{t}</span>)}
            </div>
            )}
          </div>
        </div>
        <button type="button" className={`ttv2-featured-cta tt30-ccard-cta ${joined ? "is-open" : ""}`} disabled={busy && !joined}
          onClick={(event) => { event.stopPropagation(); if (joined) onOpen(community.id); else onJoin(community); }}>
          {btnText}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
        </button>
      </div>
    </article>
  );
}

function CreateModal({ user, profile, onClose, onCreated }) {
  useEffect(() => {
    const key = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="tt-cm-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="tt-cm-modal tt-cm-create-modal" role="dialog" aria-modal="true" aria-labelledby="tt-cm-create-title">
        <header><div><span className="tt-eyebrow">NEW COMMUNITY</span><h2 id="tt-cm-create-title">Create a community</h2></div><button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></header>
        <CommunityForm profile={profile} onCancel={onClose} onSubmit={async (form) => { const id = await createCommunity(user, form); onCreated(id); }} />
      </div>
    </div>
  );
}


// TC-113: SWR cache (in-memory + localStorage) so Communities & Hot/Biggest/Joined tabs render at 0ms.
const COMM_CACHE_PREFIX = "tt-comm-list-v1:";
const COMM_FRESH_MS = 5 * 60 * 1000;
const COMM_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const _commMem = new Map();
if (typeof window !== "undefined") {
  window.addEventListener("tt-account-changed", () => {
    for (const k of [..._commMem.keys()]) if (k.startsWith("mine:")) _commMem.delete(k);
  });
}
function readCommCache(key) {
  const mem = _commMem.get(key);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(COMM_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items) || Date.now() - (parsed.at || 0) > COMM_MAX_AGE_MS) return null;
    const entry = { items: parsed.items, at: parsed.at, cursor: null, done: Boolean(parsed.done) };
    _commMem.set(key, entry);
    return entry;
  } catch { return null; }
}
function writeCommCache(key, items, { cursor = null, done = true } = {}) {
  const entry = { items, at: Date.now(), cursor, done };
  _commMem.set(key, entry);
  try {
    const lean = items.slice(0, 40).map((c) => ({
      id: c.id, name: c.name, title: c.title, slug: c.slug, description: c.description, bio: c.bio,
      iconUrl: c.iconUrl, bannerUrl: c.bannerUrl, memberCount: c.memberCount, membersCount: c.membersCount,
      tags: c.tags, visibility: c.visibility, accessMode: c.accessMode, ownerUid: c.ownerUid, verified: c.verified,
    }));
    localStorage.setItem(COMM_CACHE_PREFIX + key, JSON.stringify({ at: entry.at, done, items: lean }));
  } catch { /* storage full or blocked */ }
}
let _featuredCache = null;
function readFeaturedCache(fid) {
  if (_featuredCache?.id === fid) return _featuredCache.doc;
  try {
    const raw = localStorage.getItem(COMM_CACHE_PREFIX + "feat:" + fid);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - (parsed.at || 0) > COMM_MAX_AGE_MS) return null;
    _featuredCache = { id: fid, doc: parsed.doc };
    return parsed.doc;
  } catch { return null; }
}
function writeFeaturedCache(fid, data) {
  _featuredCache = { id: fid, doc: data };
  try {
    localStorage.setItem(COMM_CACHE_PREFIX + "feat:" + fid, JSON.stringify({ at: Date.now(), doc: data ? {
      id: data.id, name: data.name, title: data.title, slug: data.slug, description: data.description,
      iconUrl: data.iconUrl, bannerUrl: data.bannerUrl, memberCount: data.memberCount, tags: data.tags,
      visibility: data.visibility, accessMode: data.accessMode,
    } : null }));
  } catch { /* ignore */ }
}

const TABS = [
  ["trending", "Hot"],
  ["members", "Biggest"],
  ["mine", "Joined"],
];

const CATEGORY_PILLS = [
  { id: "all", label: "All", keywords: [] },
  { id: "alpha", label: "Alpha & Calls", keywords: ["alpha", "call", "calls", "gem", "gems", "whale", "signal", "signals", "trench", "trenches"] },
  { id: "memecoins", label: "Memecoins", keywords: ["meme", "memecoin", "memecoins", "pump", "sol", "solana", "degen", "pepe", "doge", "bonk", "coin"] },
  { id: "builders", label: "Builders", keywords: ["build", "builder", "builders", "dev", "devs", "code", "ship", "founder", "tech", "ai", "hq"] },
  { id: "trading", label: "Trading", keywords: ["trade", "trading", "chart", "charts", "perp", "perps", "scalp", "ta", "market", "defi", "nft"] },
  { id: "joined", label: "Joined", keywords: [] },
];

const SORT_OPTIONS = [
  { id: "trending", label: "Trending" },
  { id: "members", label: "Most Members" },
  { id: "live", label: "Live Now" },
  { id: "newest", label: "Newest" },
];

function matchesCategory(community, catId, joinedIds) {
  if (!catId || catId === "all") return true;
  if (catId === "joined") return joinedIds.has(community.id);
  const cat = CATEGORY_PILLS.find(c => c.id === catId);
  if (!cat || !cat.keywords.length) return true;
  const hay = [
    community.name,
    community.id,
    community.description,
    community.tokenSymbol,
    ...(community.tags || []),
  ].filter(Boolean).join(" ").toLowerCase();
  return cat.keywords.some(kw => hay.includes(kw));
}

export default function CommunitiesPage({ user, profile, communityId, onSelect, onOpenProfile, onOpenCoin, notifications = [], onMessages, onOpenRoom, onOpenLive, createRequested = false, onCreateHandled }) {
  const [tab, setTab] = useState("trending");
  const [category, setCategory] = useState("all");
  const [sortBy, setSortBy] = useState("trending");
  const [tag, setTag] = useState("");
  const [items, setItems] = useState(() => readCommCache("trending:_")?.items ?? null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(() => readCommCache("trending:_")?.done ?? true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState(null);
  const [joinedIds, setJoinedIds] = useState(() => new Set());
  const [creating, setCreating] = useState(false);
  const [featuredCfg, setFeaturedCfg] = useState(null);
  const [activeStreams, setActiveStreams] = useState([]);
  const [openRooms, setOpenRooms] = useState([]);
  const [featuredDoc, setFeaturedDoc] = useState(() => readFeaturedCache("trenchtalkhq"));
  useEffect(() => { if (createRequested) { setCreating(true); onCreateHandled?.(); } }, [createRequested]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busyId, setBusyId] = useState("");

  useEffect(() => onSnapshot(collection(db, "users", user.uid, "communityMemberships"),
    snap => setJoinedIds(new Set(snap.docs.map(item => item.id))), () => {}), [user.uid]);

  // Watch Admin-selected Featured Community config
  useEffect(() => watchFeaturedConfig(setFeaturedCfg), []);
  useEffect(() => watchActiveStreams(setActiveStreams), []);
  useEffect(() => watchOpenRooms(setOpenRooms), []);

  useEffect(() => {
    const fid = featuredCfg?.featuredCommunityId || "trenchtalkhq";
    const warm = readFeaturedCache(fid);
    if (warm) setFeaturedDoc(warm);
    let live = true;
    getDoc(doc(db, "communities", fid)).then(snap => {
      const next = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      writeFeaturedCache(fid, next);
      if (live) setFeaturedDoc(next);
    }).catch(() => { if (live && !warm) setFeaturedDoc(null); });
    return () => { live = false; };
  }, [featuredCfg?.featuredCommunityId]);

  const load = useCallback(async () => {
    const cacheKey = tab === "mine" ? `mine:${user.uid}` : `${tab}:${tag || "_"}`;
    const cached = readCommCache(cacheKey);
    const hasWarm = Boolean(cached && Array.isArray(cached.items));
    setError("");
    if (hasWarm) {
      setItems(cached.items);
      setCursor(cached.cursor || null);
      setDone(cached.done);
      // Skip network hit only when browse list already has a live cursor & is fresh.
      if (Date.now() - cached.at < COMM_FRESH_MS && (tab === "mine" || cached.cursor || cached.done)) return;
    } else {
      setItems(null);
    }
    try {
      if (tab === "mine") {
        const mine = await listMyCommunities(user.uid);
        writeCommCache(cacheKey, mine, { cursor: null, done: true });
        setItems(mine); setDone(true); setCursor(null);
        // TC-113: verify membership staleness in the background without blocking initial render.
        if (mine.length) {
          pruneMyCommunities(user.uid, mine).then((pruned) => {
            if (pruned.length !== mine.length) {
              writeCommCache(cacheKey, pruned, { cursor: null, done: true });
              setItems(pruned);
            }
          }).catch(() => {});
        }
      } else {
        const page = await listCommunities({ sort: tab, tag });
        writeCommCache(cacheKey, page.items, { cursor: page.cursor, done: page.done });
        setItems(page.items); setCursor(page.cursor); setDone(page.done);
      }
    } catch (loadError) {
      console.error(loadError);
      if (!hasWarm) { setItems([]); setError("Couldn't load communities."); }
    }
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
    if (community.visibility === "private" || community.accessMode === "application" || community.accessMode === "paywall") {
      onSelect(community.id);
      return;
    }
    setBusyId(community.id);
    try {
      await joinCommunity(user, community.id);
      setItems(list => list?.map(item => item.id === community.id ? { ...item, memberCount: (item.memberCount || 0) + 1 } : item));
    } catch (joinError) { if (joinError?.code === "permission-denied") onSelect(community.id); }
    finally { setBusyId(""); }
  }

  const popularTags = useMemo(() => {
    const counts = new Map();
    (items || []).forEach(item => (item.tags || []).forEach(t => counts.set(t, (counts.get(t) || 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  }, [items]);

  const [mine, setMine] = useState([]);
  useEffect(() => { let live = true; listMyCommunities(user.uid).then(list => { if (live) setMine(list || []); }).catch(() => {}); return () => { live = false; }; }, [user.uid, joinedIds.size]);
  const unreadBy = useMemo(() => {
    const m = new Map();
    notifications.filter(n => !n.read && n.communityId).forEach(n => m.set(n.communityId, (m.get(n.communityId) || 0) + 1));
    return m;
  }, [notifications]);

  const rawList = category === "joined" && !results ? mine : (results ?? items);
  const markers = useCommunityMarkers(); // TC-147
  const jump = mine.filter((c, i, all) => c && c.id && all.findIndex(x => x?.id === c.id) === i);

  // Pick Featured Community: Admin-selected -> trenchtalkhq -> first/largest item
  const showFeatured = !results && tab !== "mine" && !tag && category === "all";
  const featuredCommunity = showFeatured
    ? (featuredDoc || (items && items.length > 0 ? items[0] : null))
    : null;

  const gridList = useMemo(() => {
    if (!Array.isArray(rawList)) return rawList;
    let filtered = rawList.filter(c => matchesCategory(c, category, joinedIds));
    if (showFeatured && featuredCommunity) {
      filtered = filtered.filter(c => c.id !== featuredCommunity.id);
    }
    const sorted = [...filtered];
    if (sortBy === "members") {
      sorted.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
    } else if (sortBy === "live") {
      sorted.sort((a, b) => {
        const la = getCommunityLiveActivity(a, activeStreams, openRooms);
        const lb = getCommunityLiveActivity(b, activeStreams, openRooms);
        const sa = la.liveCount * 10 + la.roomCount * 5;
        const sb = lb.liveCount * 10 + lb.roomCount * 5;
        return sb - sa || (b.memberCount || 0) - (a.memberCount || 0);
      });
    } else if (sortBy === "newest") {
      sorted.sort((a, b) => {
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });
    }
    return sorted;
  }, [rawList, category, joinedIds, showFeatured, featuredCommunity, sortBy, activeStreams, openRooms]);

  if (communityId) return <CommunityView key={communityId} user={user} profile={profile} communityId={communityId} notifications={notifications} onBack={() => onSelect(null)} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} onOpenRoom={onOpenRoom} onOpenLive={onOpenLive} />;

  return (
    <section className="tt-standard-page tt-cm-page tt30-hub">
      <div className="ttv2-toolbar">
        <div className="ttv2-toolbar-left">
          <h1>Communities</h1>
          {!results && <div className="tt30-filters" role="tablist" aria-label="Browse communities">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tt30-filter ${tab === id ? "is-on" : ""}`} onClick={() => { setTab(id); setTag(""); }}>
                <TabSvg id={id} />
                <span>{label}</span>
                {id === "mine" && joinedIds.size > 0 && <em>{joinedIds.size}</em>}
              </button>
            ))}
          </div>}
        </div>
        <div className="ttv2-toolbar-right">
          <label className="tt30-search ttv2-toolbar-search">
            <Icon name="search" size={16} />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search communities…" aria-label="Search communities" />
          </label>
          <button type="button" className="tt30-new ttv2-launch-btn" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} stroke={2.6} />
            <span>Launch Community</span>
          </button>
        </div>
      </div>

      {!results && (
        <div className="ttv2-discovery-bar">
          <div className="ttv2-cat-pills" role="tablist" aria-label="Community categories">
            {CATEGORY_PILLS.map(pill => {
              const active = category === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`ttv2-cat-pill ${active ? "is-active" : ""}`}
                  onClick={() => {
                    setCategory(pill.id);
                    if (pill.id === "joined") setTab("mine");
                    else if (tab === "mine") setTab("trending");
                  }}
                >
                  <span>{pill.label}</span>
                  {pill.id === "joined" && joinedIds.size > 0 && <em>{joinedIds.size}</em>}
                </button>
              );
            })}
          </div>
          <label className="ttv2-sort-wrap">
            <span>Sort</span>
            <select
              className="ttv2-sort-select"
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              aria-label="Sort communities"
            >
              {SORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        </div>
      )}

      {!results && jump.length > 0 && <div className="tt30-jump" aria-label="Your communities">
        <span className="tt30-jump-label">Your rooms</span>
        <div className="tt30-jump-row">
          {jump.map(c => {
            const n = unreadBy.get(c.id) || 0;
            return <button key={c.id} type="button" className="tt30-jump-pill" onClick={() => onSelect(c.id)} title={c.name}>
              <CommunityIcon community={c} size={28} /><span>{c.name}</span>{n > 0 && <em>{n > 99 ? "99+" : n}</em>}<MentionDot match={m => m.surface === "community" && m.communityId === c.id} className="is-inline" />{(() => { const mk = markers.communities[c.id]; return <CommunityMarks unread={Boolean(mk?.unread)} pings={mk?.pings || 0} className="is-inline" />; })()}
            </button>;
          })}
        </div>
      </div>}

      {featuredCommunity && (
        <>
          <FeaturedHeroBanner
            community={featuredCommunity}
            taglineOverride={featuredCfg?.featuredTagline || ""}
            joined={joinedIds.has(featuredCommunity.id)}
            onOpen={onSelect}
            onJoin={quickJoin}
            busy={busyId === featuredCommunity.id}
            liveActivity={getCommunityLiveActivity(featuredCommunity, activeStreams, openRooms)}
          />
          <div className="ttv2-divider" role="separator" aria-label="Public Communities">
            <span>Public Communities</span>
          </div>
        </>
      )}

      {!results && tab !== "mine" && (popularTags.length > 0 || tag) && <div className="tt30-tagrow">
        {tag && <button type="button" className="tt30-tag is-on" onClick={() => setTag("")}>#{tag} ×</button>}
        {popularTags.filter(t => t !== tag).map(t => <button type="button" key={t} className="tt30-tag" onClick={() => setTag(t)}>#{t}</button>)}
      </div>}

      {error && <p className="tt-cm-error" role="alert">{error} <button type="button" onClick={load}>Retry</button></p>}

      {gridList === null ? (
        <div className="tt30-grid">{[0, 1, 2, 3].map(i => <div key={i} className="tt30-ccard is-skeleton" />)}</div>
      ) : gridList.length === 0 ? (
        <div className="tt-cm-empty">
          <h3>{results ? "No communities match that" : tab === "mine" ? "You haven't joined any communities yet" : featuredCommunity ? "No other public communities yet" : "No public communities yet"}</h3>
          <p>{results ? "Try another name, or start it yourself." : tab === "mine" ? "Find one in Hot, or start your own for your coin." : "Start a new community for your coin, group or calls."}</p>
          <div className="tt-cm-empty-actions">
            <button type="button" className="tt-button-primary" onClick={() => setCreating(true)}>Create a community</button>
            {tab === "mine" && !results && <button type="button" className="tt-button-ghost" onClick={() => setTab("trending")}>Browse hot</button>}
          </div>
        </div>
      ) : (
        <div className="tt30-grid">{gridList.map(community => <HubCard key={community.id} community={community} joined={joinedIds.has(community.id)} onOpen={onSelect} onJoin={quickJoin} busy={busyId === community.id} liveActivity={getCommunityLiveActivity(community, activeStreams, openRooms)} />)}</div>
      )}
      {!results && tab !== "mine" && !done && items?.length > 0 && <button type="button" className="tt-cm-more" disabled={loadingMore} onClick={more}>{loadingMore ? "Loading…" : "Show more"}</button>}

      {creating && <CreateModal user={user} profile={profile} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); onSelect(id); }} />}
    </section>
  );
}
