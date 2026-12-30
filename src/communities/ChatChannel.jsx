// out13: Discord-style chat for text + announcement channels. Same post docs as before
// (communities/{id}/posts), shown oldest → newest with the composer pinned to the bottom.
import { uploadTieredImage } from "../premium/uploads.js"; // TC-46: HD uploads for Premium
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../components/Icon.jsx";
import { MessageCoinCards } from "../components/MessageCoinCard.jsx";
import { UserAvatar, useLiveProfile, profileName } from "../profiles/liveProfiles.jsx";
import {
  MAX_IMAGES, MAX_POST, createPost, deletePost, extractMint, getMember, lastPostAt, notify, removeMember,
  setPinned, toggleLike, uploadPostImage, watchLiked, watchNewestPosts
} from "./communityService.js";
import { CommunityName, formatWait, useCommunity } from "./communityUi.jsx";
import { SLOWMODE_OPTIONS, isTimedOut, outranks } from "./permissions.js";
import { Replies, RichText, TokenCard, pingsMe } from "./CommunityView.jsx";
import { useMentionPicker } from "../mentions/MentionPicker.jsx"; // TC-54
import { dispatchMentions } from "../mentions/mentionService.js";
import { hasEveryone, sendEveryonePing, lastReadAt, markRoomRead, whenReadsReady } from "./communityUnread.js"; // TC-147
import { guardHuman } from "../security/suspicion.js";
import SwipeRow from "../components/SwipeToReply.jsx"; // TC-55
import "./chat13.css";
import { checkAutoMod, enabledSlashCommands, executeSlashCommand, resolveBotsConfig } from "./communityBots.js";
import { BotEmbedCard } from "./CommunityFeaturesV2.jsx";

const PAGE = 40;
const MAX_WINDOW = 400;
const GROUP_MS = 5 * 60_000;
const msOf = (value) => (value?.toMillis ? value.toMillis() : value ? new Date(value).getTime() : Date.now());
const dayKey = (ms) => new Date(ms).toDateString();
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function dayLabel(ms) {
  const today = new Date(); const date = new Date(ms);
  if (date.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
function stamp(ms) {
  const date = new Date(ms);
  return date.toDateString() === new Date().toDateString() ? `Today at ${clock(ms)}` : `${date.toLocaleDateString([], { day: "numeric", month: "short" })} at ${clock(ms)}`;
}
const slowLabel = (seconds) => SLOWMODE_OPTIONS.find(([value]) => value === seconds)?.[1] || `${seconds}s`;
const denied = (error, fallback) => (error?.code === "permission-denied" ? "You don't have permission to do that here." : fallback);

/** Chat height = the screen minus the channel bar, so the composer always sits at the bottom
 *  (visualViewport on phones, so it rides above the on-screen keyboard). */
function useFitHeight(ref, channelKey) {
  const [height, setHeight] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const vv = window.visualViewport;
    const main = el.closest(".tt-cm-main");
    const bar = main?.querySelector(".tt-cm-chanbar");
    const phone = () => window.matchMedia("(max-width: 750px)").matches;
    const fit = () => {
      // Desktop rooms fill the remaining space in their flex column.
      if (!phone() && el.closest(".tt30-room")) { setHeight(null); return; }
      const viewport = vv ? vv.height : window.innerHeight;
      // Everything between the top of the channel bar and the chat (bar + pinned strip + gaps).
      const above = bar ? Math.max(0, el.getBoundingClientRect().top - bar.getBoundingClientRect().top) : 0;
      // out23: before scrolling, the channel bar sits lower (community header above), so measure where it actually is.
      const stickyTop = phone() && bar ? Math.max(parseFloat(getComputedStyle(bar).top) || 0, bar.getBoundingClientRect().top) : 8;
      // Phone tab bar: reserve it, unless the keyboard is open (it then sits behind the keyboard).
      const tabbar = document.querySelector(".tt-tabbar");
      const keyboardOpen = vv ? window.innerHeight - vv.height > 120 : false;
      const tabH = phone() && tabbar && !keyboardOpen && getComputedStyle(tabbar).display !== "none" ? tabbar.offsetHeight : 0;
      const reserved = stickyTop + above + tabH + (phone() ? 10 : 14);
      setHeight(Math.round(Math.max(320, viewport - reserved)));
    };
    fit();
    const again = () => requestAnimationFrame(fit);
    window.addEventListener("resize", again);
    vv?.addEventListener("resize", again);
    window.addEventListener("scroll", again, { passive: true });
    // The pinned strip / channel bar can change size after load.
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(again) : null;
    if (observer) { if (bar) observer.observe(bar); if (el.parentElement) observer.observe(el.parentElement.firstElementChild || el.parentElement); }
    return () => { window.removeEventListener("resize", again); window.removeEventListener("scroll", again); vv?.removeEventListener("resize", again); observer?.disconnect(); };
  }, [ref, channelKey]);
  return height;
}

/* ---------- Server Posts (owner posts as the community) ---------- */
const serverAvatarOf = (community, post) => community?.iconUrl || community?.avatar || community?.icon || post?.senderAvatar || "";
function ServerAvatar({ community, post, size = 40 }) {
  const src = serverAvatarOf(community, post);
  return (
    <span className="tt-cm-icon tt-srv-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : <span>{(community?.name || post?.senderName || "C")[0].toUpperCase()}</span>}
    </span>
  );
}
const ServerBadge = () => <span className="tt-srv-badge" title="Official server post">SERVER</span>;

/* ---------- one message row ---------- */
const ChatRow = memo(function ChatRow({ post, head, perms, channel, onOpenProfile, onOpenCoin, onReply, onJump }) {
  const ctx = useCommunity();
  const { user, profile, community, member, struct, actor } = ctx;
  const [hot, setHot] = useState(false);       // hovered / tapped: shows the action bar
  const [liked, setLiked] = useState(false);
  const [menu, setMenu] = useState(false);
  const [thread, setThread] = useState(false);
  const [reveal, setReveal] = useState(channel.content !== "spoiler");
  const [authorDoc, setAuthorDoc] = useState(null);
  const wantLike = hot || (post.likeCount || 0) > 0;
  useEffect(() => (wantLike && !post.pending ? watchLiked(community.id, post.id, user.uid, setLiked) : undefined), [wantLike, community.id, post.id, user.uid, post.pending]);
  const ms = msOf(post.createdAt);
  const timedOut = isTimedOut(member);
  const canReact = Boolean(member) && perms.has("addReactions") && !timedOut && !post.pending;
  const canSend = Boolean(member) && perms.has("sendMessages") && !timedOut;
  const mine = post.authorUid === user.uid;
  const canDelete = mine || perms.has("manageMessages");
  const canPin = perms.has("pinMessages");
  const canModerate = !mine && (ctx.base.has("kickMembers") || ctx.base.has("banMembers"));
  useEffect(() => { if (menu && canModerate) getMember(community.id, post.authorUid).then(setAuthorDoc).catch(() => setAuthorDoc(null)); }, [menu, canModerate, community.id, post.authorUid]);
  const above = authorDoc && outranks(community, struct, member, user.uid, authorDoc, post.authorUid);
  const replyAuthor = useLiveProfile(post.replyTo?.authorUid || "");
  const server = Boolean(post.isServerPost);
  // Welcome Bot posts are written by the joining member's client: show them as the bot, and only once
  // (older posts stored the same text in the body and in the BOT card).
  const welcomeBot = post.botData?.kind === "welcome";
  const pinged = !welcomeBot && post.authorUid !== user.uid && pingsMe(post.text, profile?.username); // TC-147
  const serverName = community?.name || post.senderName || "Server";
  const serverTitle = post.serverTitle || "";
  async function react() {
    if (!canReact) return;
    try {
      await toggleLike(user, community.id, post, liked);
      if (!liked) notify(user, post.authorUid, { type: "community_like", communityId: community.id, communityName: community.name, postId: post.id, text: post.text?.slice(0, 80), fromName: profile?.displayName, channel: post.channel });
    } catch (error) { console.warn("React failed", error?.code); }
  }
  async function mod(ban) {
    setMenu(false);
    if (!window.confirm(ban ? "Ban the author? They won't be able to rejoin." : "Kick the author?")) return;
    try { await removeMember(actor, community.id, post.authorUid, { ban }); } catch (error) { window.alert(denied(error, "That didn't work.")); }
  }
  return (
    <SwipeRow as="div" onReply={() => onReply(post)} disabled={!canSend || post.pending} id={`tt-msg-${post.id}`} className={`tt-chat-row ${head ? "is-head" : "is-cont"} ${server ? "is-server" : ""} ${welcomeBot ? "is-welcome-bot" : ""} ${pinged ? "tt-msg-mentions-me" : ""} ${post.pending ? "is-pending" : ""} ${post.pinned ? "is-pinned" : ""} ${hot ? "is-hot" : ""} ${menu ? "is-menu-open" : ""}`}
      onMouseEnter={() => setHot(true)} onMouseLeave={() => { setHot(false); setMenu(false); }}
      onClick={event => { if (event.target.closest("button, a, input, textarea, .tt-chat-actions")) return; if (window.matchMedia?.("(hover: none)").matches) setHot(value => !value); }}>
      {post.replyTo && <button type="button" className="tt-chat-quote" onClick={() => onJump(post.replyTo.id)} title="Jump to the original message">
        <span className="tt-chat-quote-line" aria-hidden="true" />
        <UserAvatar uid={post.replyTo.authorUid} size={16} />
        <b>{profileName(replyAuthor) || "Member"}</b>
        <span>{post.replyTo.text || "Attachment"}</span>
      </button>}
      <div className="tt-chat-gutter">
        {head ? (welcomeBot ? <span className="tt-cm-icon tt-welcome-bot-avatar" style={{ width: 40, height: 40 }} aria-hidden="true">👋</span> : server ? <ServerAvatar community={community} post={post} size={40} /> : <UserAvatar uid={post.authorUid} size={40} onClick={() => onOpenProfile?.(post.authorUid)} />)
          : <time className="tt-chat-hovertime" dateTime={new Date(ms).toISOString()}>{clock(ms)}</time>}
      </div>
      <div className="tt-chat-body">
        {head && <div className="tt-chat-meta">
          {welcomeBot ? <><span className="tt-srv-name tt-welcome-bot-name">Welcome Bot</span><span className="ttv2-bot-tag">BOT</span></> : server ? <><span className="tt-srv-name">{serverName}</span><ServerBadge /></> : <CommunityName uid={post.authorUid} badge onClick={() => onOpenProfile?.(post.authorUid)} />}
          <time dateTime={new Date(ms).toISOString()} title={new Date(ms).toLocaleString()}>{post.pending ? "sending…" : stamp(ms)}</time>
          {post.pinned && <span className="tt-chat-pin"><Icon name="bookmark" size={11} /> Pinned</span>}
        </div>}
        {server && serverTitle && <h3 className="tt-chat-title tt-srv-title">{serverTitle}</h3>}
        {!server && post.title && <h3 className="tt-chat-title">{post.title}</h3>}
        <div className={`tt-cm-spoiler ${reveal ? "is-revealed" : ""}`} onClick={() => setReveal(true)} role={reveal ? undefined : "button"} tabIndex={reveal ? undefined : 0}
          onKeyDown={event => { if (!reveal && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setReveal(true); } }} aria-label={reveal ? undefined : "Spoiler, click to reveal"}>
          {!reveal && <span className="tt-cm-spoiler-tag">SPOILER · tap to reveal</span>}
          {post.text && !welcomeBot && <RichText text={post.text} me={profile?.username || ""} />}
          {post.imageUrls?.length > 0 && <div className={`tt-chat-images n${post.imageUrls.length}`}>{post.imageUrls.map(url => <a key={url} href={url} target="_blank" rel="noreferrer" onClick={event => { if (!reveal) event.preventDefault(); }}><img src={url} alt="" loading="lazy" /></a>)}</div>}
        </div>
        {post.botData && <BotEmbedCard communityId={community.id} botData={post.botData} user={user} isMember={Boolean(member)} />}
        {!post.botData && post.text && <MessageCoinCards text={post.text} onOpenCoin={onOpenCoin} />}
        {!post.botData && post.coinMint && !post.text?.includes(post.coinMint) && <div className="tt-chat-token"><TokenCard mint={post.coinMint} compact /></div>}
        {((post.likeCount || 0) > 0 || (post.replyCount || 0) > 0) && <div className="tt-chat-reactions">
          {(post.likeCount || 0) > 0 && <button type="button" className={`tt-chat-reaction ${liked ? "is-mine" : ""}`} onClick={react} disabled={!canReact} aria-pressed={liked} title={liked ? "Remove reaction" : "React"}>🔥 <b>{post.likeCount}</b></button>}
          {(post.replyCount || 0) > 0 && <button type="button" className="tt-chat-threadlink" onClick={() => setThread(value => !value)} aria-expanded={thread}>💬 {post.replyCount} {post.replyCount === 1 ? "reply" : "replies"}</button>}
        </div>}
        {thread && <div className="tt-chat-thread"><Replies post={post} perms={perms} onOpenProfile={onOpenProfile} /></div>}
      </div>
      {!post.pending && <div className="tt-chat-actions" role="toolbar" aria-label="Message actions">
        {canReact && <button type="button" onClick={react} className={liked ? "is-on" : ""} title={liked ? "Remove 🔥" : "React 🔥"} aria-label="React">🔥</button>}
        {canSend && <button type="button" onClick={() => onReply(post)} title="Reply" aria-label="Reply"><Icon name="reply" size={16} /></button>}
        <button type="button" onClick={() => setThread(value => !value)} title="Thread" aria-label="Open thread">💬</button>
        {(canDelete || canPin || canModerate || post.coinMint || post.text) && <span className="tt-chat-more">
          <button type="button" onClick={() => setMenu(value => !value)} aria-expanded={menu} title="More" aria-label="More"><Icon name="more" size={16} stroke={3} /></button>
          {menu && <div className="tt-cm-menu tt-chat-menu" role="menu">
            {post.text && <button type="button" role="menuitem" onClick={() => { setMenu(false); navigator.clipboard?.writeText(post.text).catch(() => {}); }}>Copy text</button>}
            {post.coinMint && <button type="button" role="menuitem" onClick={() => { setMenu(false); navigator.clipboard?.writeText(post.coinMint).catch(() => {}); }}>Copy CA</button>}
            {canPin && <button type="button" role="menuitem" onClick={() => { setMenu(false); setPinned(actor, community.id, post.id, !post.pinned).catch(() => {}); }}>{post.pinned ? "Unpin message" : "Pin message"}</button>}
            {canDelete && <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); if (window.confirm("Delete this message?")) deletePost(community.id, post.id, actor, post).catch(() => {}); }}>Delete message</button>}
            {canModerate && above && ctx.base.has("kickMembers") && <button type="button" role="menuitem" className="danger" onClick={() => mod(false)}>Kick author</button>}
            {canModerate && above && ctx.base.has("banMembers") && <button type="button" role="menuitem" className="danger" onClick={() => mod(true)}>Ban author</button>}
          </div>}
        </span>}
      </div>}
    </SwipeRow>
  );
});


/* ---------- + quick actions menu + Create Server Post modal ---------- */
function ServerPostModal({ channel, channelId, canAttach = true, onClose, onPosted }) {
  const { user, community } = useCommunity();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  async function addImage(file) {
    if (!file || images.length >= MAX_IMAGES) return;
    setUploading(true); setError("");
    try { const url = await uploadTieredImage(file); setImages(list => [...list, url].slice(0, MAX_IMAGES)); }
    catch (uploadError) { setError(uploadError.message); }
    finally { setUploading(false); }
  }
  async function submit(event) {
    event.preventDefault();
    const text = body.trim();
    if ((!text && !images.length) || busy || uploading) return;
    setBusy(true); setError("");
    try {
      await createPost(user, community.id, {
        channel: channelId, text, imageUrls: images, coinMint: "",
        serverPost: { title: title.trim(), name: community.name || "", avatar: serverAvatarOf(community) }
      }, post => onPosted?.(post));
      onClose();
    } catch (postError) {
      setError(postError?.code === "permission-denied" ? "Only the community owner can post as the server here." : "Couldn't post. Try again.");
      setBusy(false);
    }
  }
  return createPortal(
    <div className="tt-cm-modal-backdrop tt-srv-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="tt-cm-modal tt-srv-modal" role="dialog" aria-modal="true" aria-labelledby="tt-srv-modal-title" onSubmit={submit}>
        <header className="tt-srv-modal-head">
          <ServerAvatar community={community} size={44} />
          <div className="tt-srv-modal-copy">
            <span className="tt-srv-modal-name"><b>{community.name}</b><ServerBadge /></span>
            <h2 id="tt-srv-modal-title">Create Server Post</h2>
            <small>Posted as the server in #{channel.name}</small>
          </div>
          <button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>
        <label className="tt-srv-field"><span>Title <em>(optional)</em></span>
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} placeholder="Community Rules" autoFocus />
        </label>
        <label className="tt-srv-field"><span>Message</span>
          <textarea value={body} onChange={e => setBody(e.target.value)} maxLength={MAX_POST} rows={7} placeholder={"1. Be respectful\n2. No scams or spam\n3. ..."} />
        </label>
        {images.length > 0 && <div className="tt-chat-attachments">
          {images.map(url => <span key={url} className="tt-chat-thumb"><img src={url} alt="" /><button type="button" aria-label="Remove image" onClick={() => setImages(list => list.filter(item => item !== url))}>×</button></span>)}
        </div>}
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
        <div className="tt-srv-modal-actions">
          {canAttach && <><input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => { addImage(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="tt-srv-attach" disabled={uploading || images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
            {uploading ? <span className="ttdm-spinner" /> : <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.8-4.8L7 19.5" /></svg>}
            Add image
          </button></>}
          <span className="tt-srv-spacer" />
          <button type="button" className="tt-srv-cancel" onClick={onClose}>Cancel</button>
          <button type="submit" className="tt-button-primary tt-srv-submit" disabled={busy || uploading || (!body.trim() && !images.length)}>{busy ? "Posting…" : "Post as Server"}</button>
        </div>
      </form>
    </div>,
    document.body
  );
}

const PLUS_ICONS = {
  server: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10v4h3l6 4V6l-6 4H3z" /><path d="M16 9a4 4 0 0 1 0 6" /></svg>,
  poll: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" /></svg>,
  raid: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" /></svg>,
  call: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></svg>,
  price: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v10M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.4 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-2-.5-2.5-1.5" /></svg>,
  image: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.8-4.8L7 19.5" /></svg>,
  rules: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h7M9 8h3" /></svg>,
  clear: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
};

function PlusActionsMenu({ items, anchorRef, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect(); if (!a) return;
      const vv = window.visualViewport;
      const vw = vv ? vv.width : window.innerWidth;
      const vh = window.innerHeight;
      const w = ref.current?.offsetWidth || 210;
      const h = ref.current?.offsetHeight || 0;
      const left = Math.max(8, Math.min(a.left, vw - w - 8));
      const top = Math.max(8, a.top - h - 8);
      setPos({ left, top, maxHeight: Math.max(120, Math.min(vh, a.top - 16)) });
    };
    place();
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => { window.removeEventListener("resize", place); window.visualViewport?.removeEventListener("resize", place); };
  }, [anchorRef, items.length]);
  useEffect(() => {
    const onDown = (event) => { if (ref.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return; onClose(); };
    const onKey = (event) => { if (event.key === "Escape") { onClose(); anchorRef.current?.focus(); } };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown, true); document.removeEventListener("keydown", onKey); };
  }, [anchorRef, onClose]);
  return createPortal(
    <div ref={ref} className="tt-plus-menu" role="menu" aria-label="Room actions" style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : { left: -9999, top: -9999 }}>
      {items.map(item => (
        <button key={item.id} type="button" role="menuitem" className={`tt-plus-item ${item.danger ? "is-danger" : ""}`} onClick={() => item.run()}>
          <span className="tt-plus-ico">{PLUS_ICONS[item.id]}</span><span>{item.label}</span>
        </button>
      ))}
    </div>,
    document.body
  );
}

/* ---------- composer ---------- */
function ChatComposer({ channelId, channel, perms, replyTo, onCancelReply, onPosted, onConfirmed, onFailed }) {
  const { user, profile, community, base, isOwner, isBoss } = useCommunity();
  // Server Posts: the community owner, or community admins (isBoss = owner or Administrator role).
  const canServerPost = Boolean(isOwner || isBoss);
  const recentSentRef = useRef([]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [serverOpen, setServerOpen] = useState(false);
  const plusRef = useRef(null);
  const [slashIdx, setSlashIdx] = useState(0);
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nextAt, setNextAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const area = useRef(null);
  const fileRef = useRef(null);
  const slow = channel.slowmode > 0 && !perms.has("bypassSlowmode");
  const canAttach = perms.has("attachFiles");
  const canEmbed = perms.has("embedLinks");
  const mint = canEmbed ? extractMint(text) : "";
  const replyName = profileName(useLiveProfile(replyTo?.authorUid || ""));
  const canEveryone = perms.has("mentionEveryone");
  const mention = useMentionPicker({ value: text, onChange: setText, inputRef: area, selfUid: user.uid, everyone: canEveryone }); // TC-54: @ any member; TC-147: @everyone for managers
  useEffect(() => {
    if (!slow) { setNextAt(0); return undefined; }
    let live = true;
    lastPostAt(community.id, channelId, user.uid).then(ms => { if (live && ms) setNextAt(ms + channel.slowmode * 1000); });
    return () => { live = false; };
  }, [slow, community.id, channelId, user.uid, channel.slowmode]);
  useEffect(() => { if (nextAt <= Date.now()) return undefined; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [nextAt]);
  useEffect(() => { if (replyTo) area.current?.focus(); }, [replyTo]);
  // Auto-grow up to ~6 lines.
  useLayoutEffect(() => { const el = area.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }, [text]);
  const waiting = slow && nextAt > now ? nextAt - now : 0;
  const canMod = base?.has("kickMembers") || base?.has("banMembers") || base?.has("manageMessages") || base?.has("timeoutMembers");
  const canManageCommunity = base?.has("manageCommunity");
  const botsCfg = resolveBotsConfig(community);
  const botOn = (key) => botsCfg[key]?.enabled !== false;
  function insertCommand(value) {
    setPlusOpen(false);
    setText(value);
    requestAnimationFrame(() => { const el = area.current; if (!el) return; el.focus(); el.setSelectionRange(value.length, value.length); });
  }
  const plusItems = [
    canServerPost && { id: "server", label: "Server Post", run: () => { setPlusOpen(false); setServerOpen(true); } },
    canAttach && { id: "image", label: "Add Image", run: () => { setPlusOpen(false); fileRef.current?.click(); } },
    botOn("pollRaid") && { id: "raid", label: "Start a Raid", run: () => insertCommand("/raid ") },
    botOn("pollRaid") && { id: "poll", label: "Create Poll", run: () => insertCommand('/poll "Question" | Option 1 | Option 2') }
  ].filter(Boolean);
  const slashMatches = useMemo(() => {
    const t = text.trimStart();
    if (!t.startsWith("/") || t.includes(" ")) return [];
    const q = t.toLowerCase();
    return enabledSlashCommands(community, canMod).filter(item => item.cmd.startsWith(q));
  }, [text, community, canMod]);
  useEffect(() => { setSlashIdx(0); }, [slashMatches.length]);
  function pickSlash(item) {
    setText(item.args ? `${item.cmd} ` : item.cmd);
    requestAnimationFrame(() => area.current?.focus());
  }
  async function addImage(file) {
    if (!file || images.length >= MAX_IMAGES) return;
    setUploading(true); setError("");
    try { const url = await uploadTieredImage(file); setImages(list => [...list, url].slice(0, MAX_IMAGES)); }
    catch (uploadError) { setError(uploadError.message); }
    finally { setUploading(false); }
  }
  async function send() {
    const value = text.trim();
    if ((!value && !images.length) || busy || waiting || uploading) return;
    if (value.startsWith("/")) {
      setBusy(true); setError("");
      try {
        const res = await executeSlashCommand({ text: value, community, channelId, user, profile, canMod, canManageCommunity });
        if (res.error) setError(res.error);
        else { setText(""); onCancelReply?.(); }
      } catch (cmdErr) { setError(cmdErr?.message || "Command failed."); }
      finally { setBusy(false); requestAnimationFrame(() => area.current?.focus()); }
      return;
    }
    if (area.current && document.activeElement !== area.current) area.current.focus({ preventScroll: true }); // TC-97: keep the mobile keyboard open
    const modCheck = checkAutoMod(value, community, recentSentRef.current);
    if (!modCheck.ok) { setError(modCheck.reason); return; }
    recentSentRef.current = [...recentSentRef.current.filter(t => Date.now() - t < 60000), Date.now()];
    try { await guardHuman("post", value); } catch (checkError) { setError(checkError.message); return; }
    setBusy(true); setError("");
    const draft = { text, images, replyTo };
    let localId = "";
    try {
      const postId = await createPost(user, community.id, {
        channel: channelId, text: value, imageUrls: images, coinMint: mint, slowmode: slow,
        replyTo: replyTo ? { id: replyTo.id, authorUid: replyTo.authorUid, text: (replyTo.text || "").slice(0, 140) } : null
      }, post => {
        localId = post.id;
        setText(""); setImages([]); setBusy(false); onCancelReply?.(); onPosted?.(post);
        if (slow) { setNextAt(Date.now() + channel.slowmode * 1000); setNow(Date.now()); }
        requestAnimationFrame(() => { if (area.current && document.activeElement !== area.current) area.current.focus({ preventScroll: true }); });
      });
      dispatchMentions(value, { uid: user.uid, name: profile?.displayName || profile?.username || "", username: profile?.username || "", avatarUrl: profile?.avatarUrl || "" },
        { surface: "community", messageId: postId || localId, communityId: community.id, communityName: community.name, channelId, channelName: channel.name }).catch(() => {});
      // TC-147: @everyone -> one broadcast record on the community doc (rules check the permission + 10 min cooldown).
      if (canEveryone && hasEveryone(value)) sendEveryonePing(user, community.id, channelId, postId || localId, value);
      if (replyTo && replyTo.authorUid !== user.uid) notify(user, replyTo.authorUid, { type: "community_reply", communityId: community.id, communityName: community.name, postId: replyTo.id, text: value, channel: channelId });
      onConfirmed?.(localId);
    } catch (postError) {
      if (localId) onFailed?.(localId);
      setText(draft.text); setImages(draft.images);
      if (slow) setNextAt(0);
      setError(postError?.code === "permission-denied" ? (slow ? "Slowmode is on — wait a moment and try again." : "Slow down a little, or you can't post here.") : "Couldn't send. Try again.");
    } finally { setBusy(false); }
  }
  function onKeyDown(event) {
    if (slashMatches.length > 0) {
      if (event.key === "ArrowDown") { event.preventDefault(); setSlashIdx(i => (i + 1) % slashMatches.length); return; }
      if (event.key === "ArrowUp") { event.preventDefault(); setSlashIdx(i => (i - 1 + slashMatches.length) % slashMatches.length); return; }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        pickSlash(slashMatches[slashIdx] || slashMatches[0]);
        return;
      }
    }
    if (mention.onKeyDown(event)) return;
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
    if (event.key === "Escape" && replyTo) onCancelReply?.();
  }
  const narrow = typeof window !== "undefined" && window.innerWidth < 600;
  const placeholder = waiting ? `Slowmode — send again in ${formatWait(waiting)}` : `Message #${channel.name}${canEmbed && !narrow ? " — paste a CA to attach a price card" : ""}`;
  return (
    <form className="tt-chat-composer" style={{ position: "relative" }} onSubmit={event => { event.preventDefault(); send(); }}>
      {slashMatches.length > 0 && (
        <div className="ttv2-slash-pop" role="listbox" aria-label="Bot commands">
          {slashMatches.map((item, idx) => (
            <button key={item.cmd} type="button" role="option" aria-selected={idx === slashIdx}
              className={`ttv2-slash-item ${idx === slashIdx ? "is-selected" : ""}`}
              onMouseDown={e => { e.preventDefault(); pickSlash(item); }}>
              <span className="ttv2-slash-cmd">{item.cmd}{item.args ? ` ${item.args}` : ""}</span>
              <span className="ttv2-slash-desc">{item.desc}</span>
            </button>
          ))}
        </div>
      )}
      {replyTo && <div className="tt-chat-replybar"><span>Replying to <b>{replyName || "Member"}</b></span><button type="button" onClick={onCancelReply} aria-label="Cancel reply">×</button></div>}
      {(images.length > 0 || mint) && <div className="tt-chat-attachments">
        {images.map(url => <span key={url} className="tt-chat-thumb"><img src={url} alt="" /><button type="button" aria-label="Remove image" onClick={() => setImages(list => list.filter(item => item !== url))}>×</button></span>)}
        {mint && <TokenCard mint={mint} compact />}
      </div>}
      <div className={`tt-chat-inputrow ${replyTo ? "has-reply" : ""}`}>
        {plusItems.length > 0 && <button ref={plusRef} type="button" className={`tt-chat-attach tt-chat-plus ${plusOpen ? "is-open" : ""}`} title="Room actions" aria-label="Room actions" aria-haspopup="menu" aria-expanded={plusOpen} onClick={() => setPlusOpen(value => !value)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>}
        {plusOpen && plusItems.length > 0 && <PlusActionsMenu items={plusItems} anchorRef={plusRef} onClose={() => setPlusOpen(false)} />}
        {serverOpen && canServerPost && <ServerPostModal channel={channel} channelId={channelId} canAttach={canAttach} onClose={() => setServerOpen(false)} onPosted={post => { onPosted?.(post); }} />}
        <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => { addImage(e.target.files?.[0]); e.target.value = ""; }} />
        <textarea ref={area} value={text} onChange={e => setText(e.target.value)} onKeyDown={onKeyDown} onSelect={mention.onSelect} maxLength={MAX_POST} rows={1} placeholder={placeholder} aria-label={`Message #${channel.name}`} enterKeyHint="send" />
        {slow && <span className={`tt-cm-slowchip ${waiting ? "is-waiting" : ""}`} title={`Slowmode: one message every ${slowLabel(channel.slowmode)}`}>🐢 {waiting ? formatWait(waiting) : slowLabel(channel.slowmode)}</span>}
        <button type="submit" className="tt-chat-send" aria-label="Send" aria-disabled={busy || uploading || waiting > 0 || (!text.trim() && !images.length)} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l.1 6.5L15 12l-11.5 1.9z" /></svg>
        </button>
      </div>
      {mention.picker}
      {text.length > MAX_POST - 200 && <span className="tt-chat-count">{MAX_POST - text.length}</span>}
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
    </form>
  );
}

/* ---------- the channel ---------- */
export default function ChatChannel({ channelId, channel, perms, visible, onOpenProfile, onOpenCoin }) {
  const { community, member, user } = useCommunity();
  const shell = useRef(null);
  const list = useRef(null);
  const height = useFitHeight(shell, `${community.id}/${channelId}`);
  const [size, setSize] = useState(PAGE);
  const [items, setItems] = useState(null);
  const [sent, setSent] = useState([]);
  const [replyTo, setReplyTo] = useState(null);
  const [unseen, setUnseen] = useState(0);
  const atBottom = useRef(true);
  const [awayFromBottom, setAwayFromBottom] = useState(false); // out25
  const anchor = useRef(null);       // keeps the view still while older messages load in
  const lastId = useRef("");
  const readHistory = perms.has("readHistory");
  // Bring the channel bar to the top of the screen once the chat has loaded, like a chat app.
  const loaded = items !== null;
  useEffect(() => {
    if (!loaded) return undefined;
    const timer = setTimeout(() => {
      const bar = shell.current?.closest(".tt-cm-main")?.querySelector(".tt-cm-chanbar");
      if (!bar) return;
      const phone = window.matchMedia("(max-width: 750px)").matches;
      const stickyTop = phone ? (parseFloat(getComputedStyle(bar).top) || 0) : 8;
      const target = window.scrollY + bar.getBoundingClientRect().top - stickyTop;
      if (Math.abs(window.scrollY - target) > 4) window.scrollTo({ top: Math.max(0, target), behavior: "auto" });
      list.current && (list.current.scrollTop = list.current.scrollHeight);
    }, 60);
    return () => clearTimeout(timer);
  }, [loaded, community.id, channelId]);

  useEffect(() => { setItems(null); setSent([]); setSize(PAGE); setReplyTo(null); setUnseen(0); atBottom.current = true; lastId.current = ""; }, [community.id, channelId]);
  useEffect(() => {
    if (!visible) return undefined;
    return watchNewestPosts(community.id, channelId, rows => setItems(rows), readHistory ? size : 15);
  }, [community.id, channelId, visible, size, readHistory]);

  // TC-147: "New messages" divider above the first message newer than your previous visit.
  const [dividerAt, setDividerAt] = useState(0);
  useEffect(() => {
    if (!visible) return undefined;
    let live = true;
    let t = null;
    whenReadsReady().then(() => {
      if (!live) return;
      setDividerAt(lastReadAt(community.id, channelId));
      t = setTimeout(() => markRoomRead(community.id, channelId), 1200);
    });
    return () => { live = false; clearTimeout(t); };
  }, [community.id, channelId, visible]);
  useEffect(() => {
    // Still reading: keep it marked read as new messages arrive.
    if (!visible || !items?.length) return undefined;
    const t = setTimeout(() => markRoomRead(community.id, channelId), 1500);
    return () => clearTimeout(t);
  }, [visible, items?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const messages = useMemo(() => {
    const live = items || [];
    const ids = new Set(live.map(post => post.id));
    const merged = [...live, ...sent.filter(post => !ids.has(post.id))];
    return merged.sort((a, b) => msOf(a.createdAt) - msOf(b.createdAt));
  }, [items, sent]);
  const hasMore = readHistory && (items?.length || 0) >= size && size < MAX_WINDOW;

  const scrollToBottom = useCallback((smooth = false) => {
    const el = list.current; if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    atBottom.current = true; setUnseen(0);
  }, []);
  // After every render of new rows: stick to the bottom, keep position when older rows load, or count unseen.
  useLayoutEffect(() => {
    const el = list.current; if (!el || !messages.length) return;
    const newest = messages[messages.length - 1].id;
    if (anchor.current) {
      el.scrollTop = el.scrollHeight - anchor.current.fromBottom;
      anchor.current = null;
    } else if (atBottom.current || messages[messages.length - 1].authorUid === member?.uid && newest !== lastId.current && messages[messages.length - 1].pending) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    } else if (lastId.current && newest !== lastId.current) {
      setUnseen(count => count + 1);
    }
    lastId.current = newest;
  }, [messages, member?.uid]);
  // out25: opening a channel (or showing it again) always lands on the newest message.
  useLayoutEffect(() => {
    const el = list.current; if (!el || visible === false) return undefined;
    atBottom.current = true;
    el.scrollTop = el.scrollHeight;
    const id = requestAnimationFrame(() => { if (atBottom.current) el.scrollTop = el.scrollHeight; });
    return () => cancelAnimationFrame(id);
  }, [visible, channelId]);
  // Images load after layout: keep pinned to the bottom while they do.
  useEffect(() => {
    const el = list.current; if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => { if (atBottom.current) el.scrollTop = el.scrollHeight; });
    [...el.children].forEach(child => observer.observe(child));
    return () => observer.disconnect();
  }, [messages.length, height]);
  function onScroll() {
    const el = list.current; if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = distance < 48;
    if (atBottom.current && unseen) setUnseen(0);
    const away = distance > 150;
    setAwayFromBottom(current => (current === away ? current : away));
    if (el.scrollTop < 120 && hasMore && !anchor.current) {
      anchor.current = { fromBottom: el.scrollHeight - el.scrollTop };
      setSize(value => Math.min(MAX_WINDOW, value + PAGE));
    }
  }
  function jump(id) {
    const target = document.getElementById(`tt-msg-${id}`);
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "smooth" });
    target.classList.add("is-flash"); setTimeout(() => target.classList.remove("is-flash"), 1400);
  }

  const timedOut = isTimedOut(member);
  const canPost = Boolean(member) && perms.has("sendMessages") && !timedOut;
  let previous = null;
  let dividerDone = false;
  const rows = [];
  for (const post of messages) {
    const ms = msOf(post.createdAt);
    const newDay = !previous || dayKey(msOf(previous.createdAt)) !== dayKey(ms);
    if (newDay) rows.push(<div key={`d-${dayKey(ms)}`} className="tt-chat-day" role="separator"><span>{dayLabel(ms)}</span></div>);
    const head = newDay || !previous || previous.authorUid !== post.authorUid || ms - msOf(previous.createdAt) > GROUP_MS || Boolean(post.replyTo) || Boolean(post.title) || Boolean(post.serverTitle)
      || Boolean(previous.isServerPost) !== Boolean(post.isServerPost)
      || (post.botData?.kind === "welcome") || (previous.botData?.kind === "welcome"); // welcome posts show as the bot, never grouped under the joiner
    if (dividerAt && !dividerDone && ms > dividerAt && post.authorUid !== user.uid) {
      dividerDone = true;
      rows.push(<div key="tt-new-divider" className="tt-chat-newdiv" role="separator"><span>New messages</span></div>);
    }
    rows.push(<ChatRow key={post.id} post={post} head={head} perms={perms} channel={channel} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} onReply={setReplyTo} onJump={jump} />);
    previous = post;
  }

  return (
    <div className="tt-chat" ref={shell} style={height ? { height } : undefined}>
      <div className="tt-chat-list" ref={list} onScroll={onScroll} role="log" aria-live="polite" aria-label={`Messages in #${channel.name}`}>
        <div className="tt-chat-top">
          {items === null ? <div className="tt-chat-skel"><i /><i /><i /></div>
            : hasMore ? <span className="tt-chat-loading">Loading older messages…</span>
              : !readHistory && messages.length >= 15 ? <span className="tt-chat-loading">Older messages are hidden in this channel.</span>
                : <div className="tt-chat-welcome"><span className="tt-chat-welcome-icon">{channel.type === "announcement" ? "📣" : "#"}</span><h3>Welcome to #{channel.name}!</h3><p>{channel.topic || "This is the start of the channel."}</p></div>}
        </div>
        {rows}
      </div>
      {unseen > 0 && <button type="button" className="tt-chat-newpill" onClick={() => scrollToBottom(true)}>New messages ↓</button>}
      <button type="button" className={`tt25-jump ${awayFromBottom && !unseen ? "is-on" : ""}`} aria-label="Jump to latest message" title="Jump to latest" tabIndex={awayFromBottom && !unseen ? 0 : -1} onClick={() => scrollToBottom(true)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
      </button>
      {canPost
        ? <ChatComposer channelId={channelId} channel={channel} perms={perms} replyTo={replyTo} onCancelReply={() => setReplyTo(null)}
            onPosted={post => { atBottom.current = true; setSent(current => [...current.filter(item => item.id !== post.id), post]); }}
            onConfirmed={id => setTimeout(() => setSent(current => current.filter(item => item.id !== id)), 4000)}
            onFailed={id => setSent(current => current.filter(item => item.id !== id))} />
        : <div className="tt-chat-locked" role="note">{!member ? "Join the community to send messages." : timedOut ? `⏳ You're timed out until ${new Date(timedOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.` : "You do not have permission to send messages in this channel."}</div>}
    </div>
  );
}
