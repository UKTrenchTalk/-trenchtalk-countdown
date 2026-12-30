import MobileSearchSheet from "./MobileSearchSheet.jsx";
// out23: phone "community home" laid out like a chat app (left rail of your communities, channel panel on the
// right) but in TrenchTalk's own theme. Desktop is untouched. Tapping a channel opens the normal CommunityView
// full screen (class tt23-chat on the page hides the big header / channel bar / pills).
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { listMyCommunities } from "./communityService.js";
import { channelTree } from "./permissions.js";
import { ChannelGlyph, useCommunity as useCommunitySafe } from "./communityUi.jsx";
import { CommunityIcon } from "./CommunityIcon.jsx";
import { useSheetDrag } from "./sheetDrag.js";
import "./mobile23.css";
import { CommunityMarks } from "./CommunityMarks.jsx"; // TC-147
import { useCommunityMarkers } from "./communityUnread.js";

import { readLS, writeLS } from "./mobile23store.js";

/** Favourites + pinned channels (per user, this device only). */
export function useChannelMarks(uid) {
  const [favs, setFavs] = useState(() => readLS(`tt23-favs-${uid}`, []));
  const [pins, setPins] = useState(() => readLS(`tt23-pins-${uid}`, []));
  const [reads, setReads] = useState(() => readLS(`tt23-read-${uid}`, {}));
  const save = (key, setter) => (next) => { setter(next); writeLS(key, next); };
  return {
    favs, pins, reads,
    toggleFav: ((key) => { const next = favs.includes(key) ? favs.filter(k => k !== key) : [...favs, key]; setFavs(next); writeLS(`tt23-favs-${uid}`, next); }),
    togglePin: ((key) => { const next = pins.includes(key) ? pins.filter(k => k !== key) : [...pins, key]; setPins(next); writeLS(`tt23-pins-${uid}`, next); }),
    markRead: ((key) => { const next = { ...reads, [key]: Date.now() }; setReads(next); writeLS(`tt23-read-${uid}`, next); }),
  };
}

export function useIsPhone() {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 750px)");
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return phone;
}

function useLongPress(onLong) {
  const timer = useRef(null);
  const fired = useRef(false);
  const start = (e) => { fired.current = false; clearTimeout(timer.current); timer.current = setTimeout(() => { fired.current = true; onLong(e); }, 480); };
  const cancel = () => clearTimeout(timer.current);
  return {
    onTouchStart: start, onTouchEnd: cancel, onTouchMove: cancel, onTouchCancel: cancel,
    onContextMenu: (e) => { e.preventDefault(); onLong(e); },
    wasLong: () => fired.current,
  };
}

function ChannelRow({ id, ch, locked, priv, unread, pinned, fav, onOpen, onMenu, marks = null }) {
  const lp = useLongPress(() => onMenu(id));
  return (
    <div className={`tt23-chrow ${unread ? "is-unread" : "is-read"} ${locked ? "is-locked" : ""}`}>
      <button type="button" className="tt23-chbtn" onClick={() => { if (!lp.wasLong()) onOpen(id); }} {...lp}>
        {unread > 0 && <i className="tt23-unread-dot" aria-hidden="true" />}
        <ChannelGlyph channel={ch} />
        <span className="tt23-chname">{ch.name}</span>
        {ch.content === "nsfw" && <i className="tt-cm-chflag is-nsfw">18+</i>}
        {priv && <i className="tt23-lock" title="Private channel" aria-label="Private">🔒</i>}
        {!priv && locked && ch.type !== "announcement" && <i className="tt23-lock" title="Read-only for you">👁</i>}
        {marks && <CommunityMarks unread={Boolean(marks.unread)} pings={marks.pings || 0} className="is-inline" />}
        {fav && <i className="tt23-fav" aria-label="Favourite">★</i>}
        {pinned && <i className="tt23-pin" aria-label="Pinned">📌</i>}
      </button>
      {unread > 0 && <span className="tt23-badge">{unread > 99 ? "99+" : unread}</span>}
      <button type="button" className="tt23-chmore" aria-label={`Options for #${ch.name}`} onClick={() => onMenu(id)}><Icon name="more" size={18} stroke={3} /></button>
    </div>
  );
}

function ChannelSheet({ id, onClose, marks, prefs, onNotify, onOpen, setMembershipPrefs }) {
  const onMute = (cid, mute) => { const { user, community } = ctxCommunity; const muted = prefs?.muted || []; setMembershipPrefs(community.user.uid, community.id, { muted: mute ? [...new Set([...muted, cid])].slice(0, 50) : muted.filter(x => x !== cid) }).catch(() => {}); };
  const ctxCommunity = useCommunitySafe();
  const { community, struct } = ctxCommunity;
  const ch = struct.channels[id];
  const key = `${community.id}/${id}`;
  const drag = useSheetDrag(onClose);
  const muted = (prefs?.muted || []).includes(id);
  const fav = marks.favs.includes(key), pinned = marks.pins.includes(key);
  const link = `https://trenchtalk.live/?page=communities&c=${encodeURIComponent(community.id)}`;
  const [copied, setCopied] = useState("");
  const copy = (what) => navigator.clipboard?.writeText(link).then(() => { setCopied(what); setTimeout(() => setCopied(""), 1500); }).catch(() => window.prompt("Copy the link", link));
  if (!ch) return null;
  const Row = ({ icon, label, onClick, tone }) => <button type="button" role="menuitem" className={`tt23-sheet-row ${tone || ""}`} onClick={onClick}><span>{label}</span><i aria-hidden="true">{icon}</i></button>;
  return (
    <div className="tt-cm-sheet-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tt-cm-sheet tt23-sheet" role="dialog" aria-modal="true" aria-label={`#${ch.name} options`} {...drag}>
        <div className="tt-cm-sheet-grip" aria-hidden="true" />
        <div className="tt23-sheet-head"><CommunityIcon community={community} size={34} /><b><ChannelGlyph channel={ch} /> {ch.name}</b></div>
        <div className="tt23-sheet-group" role="menu">
          <Row icon={fav ? "★" : "☆"} label={fav ? "Remove from Favourites" : "Add to Favourites"} onClick={() => { marks.toggleFav(key); onClose(); }} />
          <Row icon="🔗" label={copied === "invite" ? "Link copied ✓" : "Invite"} onClick={() => copy("invite")} />
        </div>
        <div className="tt23-sheet-group" role="menu">
          <Row icon="📌" label={pinned ? "Unpin Channel" : "Pin Channel to Top"} onClick={() => { marks.togglePin(key); onClose(); }} />
          <Row icon="🔗" label={copied === "link" ? "Link copied ✓" : "Copy Link"} onClick={() => copy("link")} />
        </div>
        <div className="tt23-sheet-group" role="menu">
          <Row icon="✓" label="Mark as Read" onClick={() => { marks.markRead(key); onClose(); }} />
          <Row icon={muted ? "🔔" : "🔕"} label={muted ? "Unmute Channel" : "Mute Channel"} onClick={() => { onMute(id, !muted); onClose(); }} />
          <Row icon="⚙" label="Notification Settings" onClick={() => { onClose(); onNotify(); }} />
        </div>
      </div>
    </div>
  );
}

export function MobileCommunityHub({ user, initialId, notifications = [], onOpenChannel, onMessages, onDiscover, onCreate, children, render, joinedIds = new Set() }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [pick, setPick] = useState("");
  const [mine, setMine] = useState(null);
  const [selected, setSelected] = useState(() => initialId || readLS(`tt23-last-${user.uid}`, "") || "");
  useEffect(() => { let live = true; listMyCommunities(user.uid).then(list => { if (live) setMine(list); }).catch(() => { if (live) setMine([]); }); return () => { live = false; }; }, [user.uid]);
  const list = mine || [];
  const sel = pick ? pick : (list.some(c => c.id === selected) ? selected : (list[0]?.id || ""));
  useEffect(() => { if (sel) writeLS(`tt23-last-${user.uid}`, sel); }, [sel, user.uid]);
  const railMarks = useCommunityMarkers(); // TC-147
  const unreadBy = useMemo(() => {
    const m = new Map();
    notifications.filter(n => !n.read && n.communityId).forEach(n => m.set(n.communityId, (m.get(n.communityId) || 0) + 1));
    return m;
  }, [notifications]);
  return (
    <div className="tt23-hub">
      <nav className="tt23-rail" aria-label="Your communities">
        <button type="button" className="tt23-rail-btn tt23-rail-msgs" aria-label="Messages" onClick={onMessages}><Icon name="mail" size={22} /></button>
        <span className="tt23-rail-sep" aria-hidden="true" />
        {list.map(c => {
          const n = unreadBy.get(c.id) || 0;
          return (
            <button key={c.id} type="button" className={`tt23-rail-item ${sel === c.id ? "is-active" : ""}`} aria-label={c.name} aria-current={sel === c.id ? "true" : undefined} onClick={() => { setPick(""); setSelected(c.id); setSearchOpen(false); }}>
              <i className="tt23-rail-ind" aria-hidden="true" />
              <CommunityIcon community={c} size={46} className="tt23-rail-icon" />
              {n > 0 && <span className="tt23-badge is-rail">{n > 99 ? "99+" : n}</span>}{(() => { const mk = railMarks.communities[c.id]; return <CommunityMarks unread={Boolean(mk?.unread)} pings={mk?.pings || 0} className="is-rail" />; })()}
            </button>
          );
        })}
        <button type="button" className="tt23-rail-btn tt23-rail-add" aria-label="Search communities" onClick={() => setSearchOpen(true)}><Icon name="search" size={22} /></button>
        <button type="button" className="tt23-rail-btn tt23-rail-add" aria-label="Create a community" onClick={onCreate}><Icon name="plus" size={22} stroke={2.4} /></button>
      </nav>
      <section className="tt23-panel">
        {mine === null ? <div className="tt23-panel-empty">Loading…</div>
          : !sel ? <div className="tt23-panel-empty"><span>🌱</span><h3>No communities yet</h3><p>Join one from Discover or start your own.</p><button type="button" className="tt-button-primary" onClick={onDiscover}>Discover communities</button></div>
            : (render || children)(sel, notifications)}
      </section>
      {searchOpen && <MobileSearchSheet user={user} joinedIds={joinedIds} onClose={() => setSearchOpen(false)}
        onOpen={(id) => { setSearchOpen(false); setPick(id); window.scrollTo({ top: 0 }); }} />}
    </div>
  );
}

export { ChannelRow, ChannelSheet, channelTree };

/** The channel panel for one community. */
export default function MobileHomePanel({ community, struct, marks, action, visibleChannels, canIn, collapsed, setCollapsed,
  searchOpen, setSearchOpen, searchText, setSearchText, onOpen, onMenu, onServerMenu, unreadFor }) {
  const cid = community.id;
  const hubMarks = useCommunityMarkers(); // TC-147
  const toggle = (id) => setCollapsed(list => { const next = list.includes(id) ? list.filter(x => x !== id) : [...list, id]; writeLS(`tt-cm-collapsed-${cid}`, next); return next; });
  const q = searchText.trim().toLowerCase();
  const groups = channelTree(struct).map(g => ({ ...g, channels: g.channels.filter(([id, ch]) => visibleChannels.some(([vid]) => vid === id) && (!q || String(ch.name).toLowerCase().includes(q))) })).filter(g => g.channels.length);
  const fav = visibleChannels.filter(([id]) => marks.favs.includes(`${cid}/${id}`));
  const pinned = visibleChannels.filter(([id]) => marks.pins.includes(`${cid}/${id}`) && !marks.favs.includes(`${cid}/${id}`));
  const row = ([id, ch]) => (
    <ChannelRow key={id} id={id} ch={ch} locked={!canIn(id).has("sendMessages")} priv={(ch.deny?.viewChannels || []).includes("everyone")}
      unread={unreadFor(id)} marks={hubMarks.rooms[`${cid}/${id}`] || null} pinned={marks.pins.includes(`${cid}/${id}`)} fav={marks.favs.includes(`${cid}/${id}`)} onOpen={onOpen} onMenu={onMenu} />
  );
  const invite = () => {
    const link = `https://trenchtalk.live/?page=communities&c=${encodeURIComponent(cid)}`;
    if (navigator.share) navigator.share({ title: community.name, url: link }).catch(() => {});
    else navigator.clipboard?.writeText(link).then(() => window.alert("Invite link copied")).catch(() => window.prompt("Copy the invite link", link));
  };
  return (
    <div className="tt23-home-panel">
      <button type="button" className="tt23-banner" onClick={onServerMenu} style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined} aria-label={`${community.name} menu`}>
        {!community.bannerUrl && <span className="tt23-banner-word">{community.name}</span>}
      </button>
      <button type="button" className="tt23-cname" onClick={onServerMenu}><b>{community.name}</b><Icon name="chevron" size={18} stroke={2.6} /></button>
      <p className="tt23-cmembers"><Icon name="users" size={14} /> {(community.memberCount || 0).toLocaleString()} Member{community.memberCount === 1 ? "" : "s"}{community.visibility === "private" ? " · 🔒 Private" : ""}</p>
      <div className="tt23-tools">
        {searchOpen
          ? <label className="tt23-search is-open"><Icon name="search" size={16} /><input autoFocus type="search" value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Search channels" aria-label="Search channels" /><button type="button" aria-label="Close search" onClick={() => { setSearchOpen(false); setSearchText(""); }}><Icon name="close" size={16} /></button></label>
          : <button type="button" className="tt23-search" onClick={() => setSearchOpen(true)}><Icon name="search" size={16} /><span>Search</span></button>}
        <button type="button" className="tt23-tool" aria-label="Invite people" onClick={invite}><Icon name="send" size={17} /></button>
        <button type="button" className="tt23-tool" aria-label="Community menu" onClick={onServerMenu}><Icon name="bell" size={17} /></button>
      </div>
      <div className="tt23-channels">
        {fav.length > 0 && <div className="tt23-cat"><div className="tt23-cat-head is-static"><span>★ Favourites</span></div>{fav.map(row)}</div>}
        {pinned.length > 0 && <div className="tt23-cat"><div className="tt23-cat-head is-static"><span>📌 Pinned</span></div>{pinned.map(row)}</div>}
        {groups.map(g => {
          const isCollapsed = !q && collapsed.includes(g.id);
          return (
            <div key={g.id || "loose"} className="tt23-cat">
              {g.id && <button type="button" className="tt23-cat-head" aria-expanded={!isCollapsed} onClick={() => toggle(g.id)}>
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: isCollapsed ? "rotate(-90deg)" : "none" }}><path d="m6 9 6 6 6-6" /></svg>
                <span>{g.name}</span>
              </button>}
              {!isCollapsed && g.channels.map(row)}
            </div>
          );
        })}
        {q && !groups.length && <p className="tt-cm-muted" style={{ padding: "12px 14px" }}>No channels match “{searchText}”.</p>}
        {action && <div className="tt23-join">{action}</div>}
      </div>
    </div>
  );
}
