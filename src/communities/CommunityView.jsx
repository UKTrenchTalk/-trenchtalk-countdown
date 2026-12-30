// One community (out12): Discord-style header menu, categories + channels with
// per-channel permissions, roles, slowmode, 18+ gate, feed, members and settings.
import { uploadTieredImage } from "../premium/uploads.js"; // TC-46: HD uploads for Premium
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { UserAvatar, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { isIncognito } from "../privacy/incognito.js"; // TC-102
import { openReport } from "../admin/ReportDialog.jsx"; // out29
import { adminDeletePost, isStaffProfile } from "../admin/adminService.js"; // out29
import { CommunityIcon } from "./CommunityIcon.jsx";
import {
  MAX_IMAGES, MAX_POST, MAX_REPLY, addReply, ageFromDob, cancelRequest, confirmAdult, createPost, deletePost, deleteReply,
  extractMint, getMember, joinCommunity, lastPostAt, leaveCommunity, listMembers, listPosts, notify, removeMember, requestToJoin, setHolder,
  setMembershipPrefs, setNickname, setPinned, toggleLike, updateStructure, uploadPostImage, watchAgeGate, watchBan, watchCommunity,
  watchLiked, watchMembership, watchMembershipPrefs, watchNewestPosts, watchPinned, watchReplies, watchRequest
} from "./communityService.js";
import { connectForAddress, detectWallets, formatUsd, tokenBalance, tokenInfo } from "./tokenGate.js";
import {
  CHANNEL_TYPES, SLOWMODE_OPTIONS, basePerms, channelPerms, channelTree, displayRole, isOwner as ownerCheck, isTimedOut, memberRoles,
  normalizeCommunity, outranks, sortedRoles, topPosition
} from "./permissions.js";
import { ChannelGlyph, CommunityCtx, CommunityName, Modal, RoleIcon, Switch, formatWait, useCommunity } from "./communityUi.jsx";
import { CategorySettingsModal, ChannelSettingsModal, CreateCategoryModal, CreateChannelModal } from "./ChannelSettings.jsx";
import CommunitySettingsModal, { QuickRoleMenu } from "./CommunitySettings.jsx";
import { RoomMark, cleanRoomName } from "./RoomIcons.jsx";
import ChatChannel from "./ChatChannel.jsx";
import { MentionDot, renderMentions } from "../mentions/MentionPicker.jsx"; // TC-54
import { CommunityMarks } from "./CommunityMarks.jsx"; // TC-147
import { useCommunityMarkers } from "./communityUnread.js";
import { markMentionsRead, useUnreadMentions } from "../mentions/mentionService.js";
import { Media } from "../posts/Posts.jsx";
import { clearFocusPost, revealPost, takeFocusPost } from "./focusPost.js";
import { useSheetDrag } from "./sheetDrag.js";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase.js";
import RailQuickActions from "./RailQuickActions.jsx";
import PhoneCommunitySheet from "./PhoneCommunitySheet.jsx";
import { usePhoneCommunityNav } from "./phoneCommunityNav.js";
import "./communities21.css";
import "./communities12.css";
import "./communities30.css";
import "./communitiesV2.css";
import { setCommunityAnnouncement, watchAlphaCalls, watchFeedPosts, watchMyApplication } from "./communityV2Service.js";
import { watchActiveStreams } from "../social/webrtcStreams.js";
import { watchOpenRooms } from "../social/webrtcRooms.js";
import { postWelcomeMessage } from "./communityBots.js";
import { AlphaCallsTab, ApplyModal, CommunityFeedTab, InviteToDmModal, PaywallGateCard, RaidsPulseTab, SentimentMeterWidget } from "./CommunityFeaturesV2.jsx";
import MobileHomePanel, { ChannelSheet, useChannelMarks, useIsPhone } from "./MobileCommunityHub.jsx";

/* out24: phone full-screen channel chat. The layout itself is pure CSS (mobile23.css). This only tells CSS how
   much of the screen the on-screen keyboard covers, for WebViews where the keyboard shrinks the *visual* viewport
   but not the layout viewport (position: fixed elements would otherwise sit behind the keyboard). */
function useKeyboardInsetVar(active) {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    if (!active || !vv) return undefined;
    const sync = () => {
      const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      root.style.setProperty("--tt24-kb", `${covered}px`);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      root.style.removeProperty("--tt24-kb");
    };
  }, [active]);
}
import { readLS as readLS23 } from "./mobile23store.js";
import { registerNativeBack } from "../native/nativeBridge.js";

function timeAgo(value) {
  const ms = value?.toMillis ? value.toMillis() : value ? new Date(value).getTime() : Date.now();
  const diff = Math.max(0, Date.now() - ms);
  if (diff < 60_000) return "now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d`;
  return new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" });
}
const short = (mint) => `${mint.slice(0, 4)}…${mint.slice(-4)}`;

export { CommunityIcon };

/* ---------- token card ---------- */
export function TokenCard({ mint, compact = false }) {
  const [info, setInfo] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { let live = true; tokenInfo(mint).then(data => { if (live) setInfo(data); }); return () => { live = false; }; }, [mint]);
  const change = info?.change24h;
  const copy = (event) => { event.stopPropagation(); navigator.clipboard?.writeText(mint).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {}); };
  return (
    <div className={`tt-cm-token ${compact ? "is-compact" : ""}`}>
      <span className="tt-cm-token-logo">{info?.logo ? <img src={info.logo} alt="" loading="lazy" /> : "$"}</span>
      <span className="tt-cm-token-copy">
        <strong>{info ? `$${info.symbol}` : short(mint)}{info?.verified && <i title="Verified on Jupiter">✓</i>}</strong>
        <small>{info?.name || "Solana token"}</small>
      </span>
      <span className="tt-cm-token-price">
        <strong>{info ? formatUsd(info.price) : "—"}</strong>
        {change != null && <small className={change >= 0 ? "up" : "down"}>{change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(1)}%</small>}
      </span>
      {!compact && info?.mcap > 0 && <span className="tt-cm-token-stat"><small>MCap</small><strong>{formatUsd(info.mcap)}</strong></span>}
      <span className="tt-cm-token-actions">
        <button type="button" onClick={copy} title="Copy contract address">{copied ? "Copied" : "CA"}</button>
        <a href={`https://dexscreener.com/solana/${mint}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title="Chart on DEX Screener">Chart</a>
      </span>
    </div>
  );
}

/* ---------- text with mint chips ---------- */
export function RichText({ text, me = "" }) {
  const parts = String(text || "").split(/([1-9A-HJ-NP-Za-km-z]{32,44})/g);
  return <p className="tt-cm-post-text">{parts.map((part, index) => index % 2
    ? <a key={index} className="tt-cm-ca" href={`https://solscan.io/token/${part}`} target="_blank" rel="noreferrer">{short(part)}</a>
    : <span key={index}>{renderMentions(part, me, `${index}-`)}</span>)}</p>;
}

/** TC-147: does this message ping me (@myusername or @everyone)? */
export function pingsMe(text, username) {
  const s = String(text || "");
  if (/(?:^|[\s(])@everyone/i.test(s)) return true;
  const me = String(username || "").toLowerCase();
  if (!me) return false;
  for (const m of s.matchAll(/(?:^|[\s(])@([a-z0-9_]{2,24})/gi)) if (m[1].toLowerCase() === me) return true;
  return false;
}


const slowLabel = (seconds) => SLOWMODE_OPTIONS.find(([value]) => value === seconds)?.[1] || `${seconds}s`;
const denied = (error, fallback) => (error?.code === "permission-denied" ? "You don't have permission to do that here." : fallback);

/* ---------- replies ---------- */
export function Replies({ post, perms, onOpenProfile }) {
  const { user, profile, community, member } = useCommunity();
  const [replies, setReplies] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => watchReplies(community.id, post.id, setReplies), [community.id, post.id]);
  const timedOut = isTimedOut(member);
  const canReply = Boolean(member) && perms.has("replyThreads") && !timedOut;
  async function send(event) {
    event.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true); setError("");
    try {
      await addReply(user, community.id, post, value);
      setText("");
      notify(user, post.authorUid, { type: "community_reply", communityId: community.id, communityName: community.name, postId: post.id, text: value, fromName: profile?.displayName, channel: post.channel });
    } catch (replyError) { setError(denied(replyError, "Couldn't send that reply.")); }
    finally { setBusy(false); }
  }
  return (
    <div className="tt-cm-replies">
      {replies === null ? <div className="tt-cm-skel-line" /> : replies.map(reply => (
        <div className="tt-cm-reply" key={reply.id}>
          <UserAvatar uid={reply.authorUid} size={28} onClick={() => onOpenProfile?.(reply.authorUid)} />
          <div className="tt-cm-reply-body">
            <div className="tt-cm-reply-meta"><CommunityName uid={reply.authorUid} onClick={() => onOpenProfile?.(reply.authorUid)} /><time>{timeAgo(reply.createdAt)}</time>
              {(reply.authorUid === user.uid || perms.has("manageMessages")) && <button type="button" className="tt-cm-reply-delete" aria-label="Delete reply" title="Delete reply" onClick={() => deleteReply(community.id, post.id, reply.id).catch(() => {})}><Icon name="trash" size={13} /></button>}
            </div>
            <RichText text={reply.text} />
          </div>
        </div>
      ))}
      {canReply ? (
        <form className="tt-cm-reply-form" onSubmit={send}>
          <input value={text} onChange={e => setText(e.target.value)} maxLength={MAX_REPLY} placeholder="Write a reply…" aria-label="Write a reply" />
          <button type="submit" disabled={!text.trim() || busy}>{busy ? "…" : "Reply"}</button>
        </form>
      ) : <p className="tt-cm-muted">{!member ? "Join to reply." : timedOut ? "You're timed out." : "You can't reply in this channel."}</p>}
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
    </div>
  );
}

/* ---------- post ---------- */
function ServerPostAvatar({ community, post, size = 42 }) {
  const src = community?.iconUrl || community?.avatar || community?.icon || post?.senderAvatar || "";
  return (
    <span className="tt-cm-icon tt-srv-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : <span>{(community?.name || post?.senderName || "C")[0].toUpperCase()}</span>}
    </span>
  );
}

const PostCard = memo(function PostCard({ post, perms, channel, onOpenProfile }) {
  const ctx = useCommunity();
  const { user, profile, community, member, struct, actor } = ctx;
  const [liked, setLiked] = useState(false);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(false);
  const [reveal, setReveal] = useState(channel.content !== "spoiler");
  useEffect(() => watchLiked(community.id, post.id, user.uid, setLiked), [community.id, post.id, user.uid]);
  const timedOut = isTimedOut(member);
  const canLike = Boolean(member) && perms.has("addReactions") && !timedOut;
  async function like() {
    if (!canLike || pending) return;
    setPending(true);
    try {
      await toggleLike(user, community.id, post, liked);
      if (!liked) notify(user, post.authorUid, { type: "community_like", communityId: community.id, communityName: community.name, postId: post.id, text: post.text?.slice(0, 80), fromName: profile?.displayName, channel: post.channel });
    } catch (error) { console.warn("Like failed", error?.code); }
    finally { setPending(false); }
  }
  const mine = post.authorUid === user.uid;
  const canDelete = mine || perms.has("manageMessages");
  const staff = isStaffProfile(user.uid, useLiveProfile(user.uid).verified); // out29: TrenchTalk admins
  const canPin = perms.has("pinMessages");
  const [authorDoc, setAuthorDoc] = useState(null);
  const canModerate = !mine && (ctx.base.has("kickMembers") || ctx.base.has("banMembers"));
  useEffect(() => { if (menu && canModerate) getMember(community.id, post.authorUid).then(setAuthorDoc).catch(() => setAuthorDoc(null)); }, [menu, canModerate, community.id, post.authorUid]);
  const above = authorDoc && outranks(community, struct, member, user.uid, authorDoc, post.authorUid);
  async function mod(ban) {
    setMenu(false);
    if (!window.confirm(ban ? "Ban the author? They won't be able to rejoin." : "Kick the author?")) return;
    try { await removeMember(actor, community.id, post.authorUid, { ban }); } catch (error) { window.alert(denied(error, "That didn't work.")); }
  }
  return (
    <article id={`tt-cmpost-${post.id}`} className={`tt-cm-post ${post.pinned ? "is-pinned" : ""} ${post.pending ? "is-pending" : ""} ${menu ? "is-menu-open" : ""}`}>
      {post.isServerPost ? <ServerPostAvatar community={community} post={post} size={42} /> : <UserAvatar uid={post.authorUid} size={42} onClick={() => onOpenProfile?.(post.authorUid)} />}
      <div className="tt-cm-post-body">
        <header className="tt-cm-post-meta">
          {post.isServerPost
            ? <><span className="tt-srv-name">{community?.name || post.senderName || "Server"}</span><span className="tt-srv-badge" title="Official server post">SERVER</span></>
            : <CommunityName uid={post.authorUid} badge onClick={() => onOpenProfile?.(post.authorUid)} />}
          <time>{post.pending ? "sending…" : timeAgo(post.createdAt)}</time>
          {post.pinned && <span className="tt-cm-pin-label"><Icon name="bookmark" size={12} /> Pinned</span>}
          {(canDelete || canPin || canModerate || !mine || staff) && (
            <div className="tt-cm-post-menu">
              <button type="button" className="tt-cm-icon-button" aria-label="Post options" aria-expanded={menu} onClick={() => setMenu(value => !value)}><Icon name="more" size={18} stroke={3} /></button>
              {menu && <div className="tt-cm-menu" role="menu" onMouseLeave={() => setMenu(false)}>
                {canPin && <button type="button" role="menuitem" onClick={() => { setMenu(false); setPinned(user, community.id, post.id, !post.pinned).catch(() => {}); }}>{post.pinned ? "Unpin post" : "Pin post"}</button>}
                {canDelete && <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); if (window.confirm("Delete this post?")) deletePost(community.id, post.id, actor, post).catch(() => {}); }}>Delete post</button>}
                {!canDelete && staff && <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); if (window.confirm("Delete this post for everyone? (TrenchTalk admin)")) adminDeletePost(user.uid, { targetType: "cpost", targetId: post.id, communityId: community.id, targetUid: post.authorUid, preview: String(post.text || "").slice(0, 200) }).catch(() => {}); }}>Delete post (admin)</button>}
                {!mine && <button type="button" role="menuitem" onClick={() => { setMenu(false); openReport({ targetType: "cpost", targetId: post.id, communityId: community.id, targetUid: post.authorUid, preview: String(post.text || "").slice(0, 200), label: String(post.text || "").slice(0, 120) || `Post in c/${community.id}` }); }}>Report post</button>}
                {canModerate && above && ctx.base.has("kickMembers") && <button type="button" role="menuitem" className="danger" onClick={() => mod(false)}>Kick author</button>}
                {canModerate && above && ctx.base.has("banMembers") && <button type="button" role="menuitem" className="danger" onClick={() => mod(true)}>Ban author</button>}
              </div>}
            </div>
          )}
        </header>
        {post.isServerPost && post.serverTitle && <h3 className="tt-cm-post-title tt-srv-title">{post.serverTitle}</h3>}
        {!post.isServerPost && post.title && <h3 className="tt-cm-post-title">{post.title}</h3>}
        <div className={`tt-cm-spoiler ${reveal ? "is-revealed" : ""}`} onClick={() => setReveal(true)} role={reveal ? undefined : "button"} tabIndex={reveal ? undefined : 0}
          onKeyDown={event => { if (!reveal && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setReveal(true); } }} aria-label={reveal ? undefined : "Spoiler, click to reveal"}>
          {!reveal && <span className="tt-cm-spoiler-tag">SPOILER · tap to reveal</span>}
          {post.text && <RichText text={post.text} />}
          {post.imageUrls?.length > 0 && reveal && <Media urls={post.imageUrls} />}
          {post.imageUrls?.length > 0 && !reveal && <div className={`tt-cm-images n${post.imageUrls.length}`}>{post.imageUrls.map(url => <a key={url} href={url} target="_blank" rel="noreferrer" onClick={event => { if (!reveal) event.preventDefault(); }}><img src={url} alt="" loading="lazy" /></a>)}</div>}
        </div>
        {post.coinMint && <TokenCard mint={post.coinMint} compact />}
        <footer className="tt-cm-post-actions">
          <button type="button" className={`ttp-action like ${liked ? "is-liked is-active" : ""}`} disabled={!canLike} title={canLike ? (liked ? "Unlike" : "Like") : member ? "You can't react here" : "Join to like"} onClick={like} aria-pressed={liked}>
            <svg viewBox="0 0 24 24" width="17" height="17" fill={liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.8 1.3-1.7 2.9-2.8 4.9-2.8 3.5 0 5.6 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" /></svg>
            <span>{post.likeCount || 0}</span>
          </button>
          <button type="button" className={`ttp-action reply ${open ? "is-open is-active" : ""}`} onClick={() => setOpen(value => !value)} aria-expanded={open}>
            <Icon name="reply" size={16} /><span>{post.replyCount || 0}</span>
          </button>
        </footer>
        {open && <Replies post={post} perms={perms} onOpenProfile={onOpenProfile} />}
      </div>
    </article>
  );
});

/* ---------- composer ---------- */
function PostComposer({ channelId, channel, perms, onPosted, onConfirmed, onFailed }) {
  const { user, profile, community } = useCommunity();
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nextAt, setNextAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const fileRef = useRef(null);
  const slow = channel.slowmode > 0 && !perms.has("bypassSlowmode");
  const canAttach = perms.has("attachFiles");
  const canEmbed = perms.has("embedLinks");
  const mint = canEmbed ? extractMint(text) : "";
  const forum = channel.type === "forum";
  useEffect(() => {
    if (!slow) { setNextAt(0); return undefined; }
    let live = true;
    lastPostAt(community.id, channelId, user.uid).then(ms => { if (live && ms) setNextAt(ms + channel.slowmode * 1000); });
    return () => { live = false; };
  }, [slow, community.id, channelId, user.uid, channel.slowmode]);
  useEffect(() => { if (nextAt <= Date.now()) return undefined; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [nextAt]);
  const waiting = slow && nextAt > now ? nextAt - now : 0;
  async function addImage(file) {
    if (!file || images.length >= MAX_IMAGES) return;
    setUploading(true); setError("");
    try { const url = await uploadTieredImage(file); setImages(list => [...list, url].slice(0, MAX_IMAGES)); }
    catch (uploadError) { setError(uploadError.message); }
    finally { setUploading(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if ((!text.trim() && !images.length) || busy || waiting || (forum && !title.trim())) return;
    setBusy(true); setError("");
    const draft = { text, title, images };
    let localId = "";
    try {
      // Optimistic: clear the composer and show the post as soon as it's written locally.
      await createPost(user, community.id, { channel: channelId, title: forum ? title : "", text: text.trim(), imageUrls: images, coinMint: mint, slowmode: slow }, post => {
        localId = post.id;
        setText(""); setTitle(""); setImages([]); setBusy(false); onPosted?.(post);
        if (slow) { setNextAt(Date.now() + channel.slowmode * 1000); setNow(Date.now()); }
      });
      onConfirmed?.(localId);
    } catch (postError) {
      if (localId) onFailed?.(localId);
      setText(draft.text); setTitle(draft.title); setImages(draft.images);
      if (slow) setNextAt(0);
      setError(postError?.code === "permission-denied" ? (slow ? "Slowmode is on — wait a moment and try again." : "You can't post here.") : "Couldn't post. Try again.");
    }
    finally { setBusy(false); }
  }
  const placeholder = channel.type === "announcement" ? `Post an announcement in #${channel.name}…` : forum ? "Write the first message of your post…" : `Message #${channel.name}${canEmbed ? " — paste a CA to attach a price card" : ""}`;
  return (
    <form className="tt-cm-composer" onSubmit={submit}>
      <UserAvatar uid={user.uid} fallback={profile} size={40} />
      <div className="tt-cm-composer-main">
        {forum && <input className="tt-cm-forum-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={100} placeholder="Post title (required)" aria-label="Post title" />}
        <textarea value={text} onChange={e => setText(e.target.value)} maxLength={MAX_POST} rows={2} placeholder={placeholder}
          onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); }} aria-label="Write a post" />
        {images.length > 0 && <div className="tt-cm-composer-images">{images.map(url => <span key={url}><img src={url} alt="" /><button type="button" aria-label="Remove image" onClick={() => setImages(list => list.filter(item => item !== url))}>×</button></span>)}</div>}
        {mint && <TokenCard mint={mint} compact />}
        <div className="tt-cm-composer-bar">
          <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => { addImage(e.target.files?.[0]); e.target.value = ""; }} />
          {canAttach && <button type="button" className="tt-cm-icon-button" title={`Add image (up to ${MAX_IMAGES}, 8 MB each)`} aria-label="Add image" disabled={uploading || images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>{uploading ? <span className="ttdm-spinner" /> : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.8-4.8L7 19.5" /></svg>}</button>}
          {slow && <span className={`tt-cm-slowchip ${waiting ? "is-waiting" : ""}`} title={`Slowmode: one post every ${slowLabel(channel.slowmode)}`}>🐢 {waiting ? formatWait(waiting) : slowLabel(channel.slowmode)}</span>}
          <span className="tt-cm-count">{text.length > MAX_POST - 200 ? `${MAX_POST - text.length}` : ""}</span>
          <button type="submit" className="tt-button-primary tt-cm-post-button" disabled={busy || uploading || waiting > 0 || (!text.trim() && !images.length) || (forum && !title.trim())}>{busy ? "Posting…" : waiting ? `Wait ${formatWait(waiting)}` : "Post"}</button>
        </div>
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
      </div>
    </form>
  );
}

/* ---------- 18+ gate ---------- */
function AgeGate({ channel, onBack }) {
  const { user, profile } = useCommunity();
  const [busy, setBusy] = useState(false);
  const age = ageFromDob(profile);
  if (age != null && age < 18) return (
    <div className="tt-cm-agegate is-blocked"><span aria-hidden="true">🔞</span><h3>Age-restricted channel</h3>
      <p>#{channel.name} is for adults only. Your profile says you're under 18, so it isn't available to you.</p>
      {onBack && <button type="button" className="tt-button-ghost" onClick={onBack}>Go back</button>}</div>
  );
  return (
    <div className="tt-cm-agegate"><span aria-hidden="true">🔞</span><h3>Age-restricted channel</h3>
      <p>#{channel.name} may contain content that isn't suitable for everyone. {age != null ? "Your profile date of birth says you're 18 or over." : "Confirm you're 18 or over to continue. We'll remember this on your account."}</p>
      <div className="tt-cm-empty-actions">
        {onBack && <button type="button" className="tt-button-ghost" onClick={onBack}>Nope</button>}
        <button type="button" className="tt-button-primary" disabled={busy} onClick={async () => { setBusy(true); try { await confirmAdult(user.uid); } catch { setBusy(false); } }}>{age != null ? "Continue" : "I'm 18 or over"}</button>
      </div>
    </div>
  );
}

/* ---------- feed ---------- */
function Feed({ channelId, onOpenProfile, onOpenCoin, onBack }) {
  const ctx = useCommunity();
  const { community, struct, member, canRead, adult } = ctx;
  const channel = struct.channels[channelId];
  const perms = ctx.canIn(channelId);
  const [latest, setLatest] = useState(null);
  const latestCursor = useRef(null);
  const [older, setOlder] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pinned, setPinnedPosts] = useState([]);
  const nsfw = channel?.content === "nsfw";
  const visible = Boolean(channel) && canRead && perms.has("viewChannels") && (!nsfw || adult);
  // out13: text + announcement channels are a chat (ChatChannel); forums keep the post feed.
  const chat = Boolean(channel) && (channel.type === "text" || channel.type === "announcement" || !channel.type);
  const [pinsOpen, setPinsOpen] = useState(false);
  useEffect(() => {
    if (!visible || chat) return undefined;
    setLatest(null); setOlder([]); setCursor(null); setDone(false);
    return watchNewestPosts(community.id, channelId, (items, last) => { setLatest(items); latestCursor.current = last; });
  }, [community.id, channelId, visible, chat]);
  useEffect(() => (visible ? watchPinned(community.id, channelId, setPinnedPosts) : (setPinnedPosts([]), undefined)), [community.id, channelId, visible]);
  // Posts you just sent, shown until the live listener has them (out13).
  const [sent, setSent] = useState([]);
  useEffect(() => { setSent([]); }, [community.id, channelId]);
  const posts = useMemo(() => {
    const seen = new Set();
    const live = latest || [];
    const liveIds = new Set(live.map(post => post.id));
    return [...sent.filter(post => !liveIds.has(post.id)), ...live, ...older].filter(post => (seen.has(post.id) ? false : seen.add(post.id)));
  }, [latest, older, sent]);
  async function more() {
    setLoadingMore(true);
    try {
      const page = await listPosts(community.id, channelId, cursor || latestCursor.current);
      setOlder(list => [...list, ...page.items]); setCursor(page.cursor); setDone(page.done);
    } catch (error) { console.warn(error); setDone(true); }
    finally { setLoadingMore(false); }
  }
  if (!canRead) return <div className="tt-cm-locked"><span>🔒</span><h3>This community is private</h3><p>Request to join. Once a mod approves you, you'll see its channels and members.</p></div>;
  if (!channel || !perms.has("viewChannels")) return <div className="tt-cm-locked"><span>🔒</span><h3>No access</h3><p>You don't have permission to view this channel.</p></div>;
  if (nsfw && !adult) return <AgeGate channel={channel} onBack={onBack} />;
  const timedOut = isTimedOut(member);
  const canPost = Boolean(member) && perms.has("sendMessages") && !timedOut;
  const typeOk = Boolean(CHANNEL_TYPES[channel.type]);
  if (chat) return (
    <div className="tt-cm-chatwrap">
      {pinned.length > 0 && <div className={`tt-chat-pins ${pinsOpen ? "is-open" : ""}`}>
        <button type="button" className="tt-chat-pins-toggle" onClick={() => setPinsOpen(value => !value)} aria-expanded={pinsOpen}>📌 {pinned.length} pinned {pinned.length === 1 ? "message" : "messages"} <span aria-hidden="true">{pinsOpen ? "▴" : "▾"}</span></button>
        {pinsOpen && <div className="tt-chat-pins-list">{pinned.map(post => <PostCard key={`pin-${post.id}`} post={post} perms={perms} channel={channel} onOpenProfile={onOpenProfile} />)}</div>}
      </div>}
      <ChatChannel channelId={channelId} channel={channel} perms={perms} visible={visible} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} />
    </div>
  );
  return (
    <div className="tt-cm-feed">
      {!typeOk ? <div className="tt-cm-composer-locked">This channel type isn't available yet.</div>
        : canPost ? <PostComposer channelId={channelId} channel={channel} perms={perms}
            onPosted={post => setSent(list => [post, ...list.filter(item => item.id !== post.id)])}
            onConfirmed={id => setTimeout(() => setSent(list => list.filter(item => item.id !== id)), 4000)}
            onFailed={id => setSent(list => list.filter(item => item.id !== id))} />
          : <div className="tt-cm-composer-locked">{!member ? "Join the community to post." : timedOut ? `⏳ You're timed out until ${new Date(timedOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.` : `You don't have permission to post in #${channel.name}.`}</div>}
      {pinned.length > 0 && <section className="tt-cm-pinned" aria-label="Pinned posts">
        <h4><Icon name="bookmark" size={13} /> Pinned</h4>
        {pinned.map(post => <PostCard key={`pin-${post.id}`} post={post} perms={perms} channel={channel} onOpenProfile={onOpenProfile} />)}
      </section>}
      {latest === null && !sent.length ? <div className="tt-cm-skel-post" /> : posts.length === 0 ? (
        <div className="tt-cm-empty"><span>{channel.type === "announcement" ? "📣" : channel.type === "forum" ? "🗂️" : "💬"}</span><h3>Welcome to #{channel.name}</h3><p>{channel.topic || (canPost ? "Kick things off: say gm, drop a chart or paste a CA." : "Nothing here yet.")}</p></div>
      ) : posts.filter(post => !post.pinned).map(post => (
        <PostCard key={post.id} post={post} perms={perms} channel={channel} onOpenProfile={onOpenProfile} />
      ))}
      {posts.length >= 15 && !done && (perms.has("readHistory")
        ? <button type="button" className="tt-cm-more" disabled={loadingMore} onClick={more}>{loadingMore ? "Loading…" : "Load older posts"}</button>
        : <p className="tt-cm-muted tt-cm-center">Older messages are hidden in this channel.</p>)}
    </div>
  );
}

/* ---------- members ---------- */
function MemberLine({ row, onOpenProfile, onUpdated }) {
  const live = useLiveProfile(row.uid || row.id);
  const uid = row.uid || row.id;
  // TC-102: incognito members are hidden from member directories (they still see themselves).
  const { user: viewer } = useCommunity();
  if (isIncognito(live) && viewer?.uid !== uid) return null;
  return (
    <div className="tt-cm-memberline">
      <button type="button" className="tt-cm-member is-list" onClick={() => onOpenProfile?.(uid)}>
        <UserAvatar uid={uid} size={34} />
        <span className="tt-cm-member-copy"><CommunityName uid={uid} showRole={false} />{row.holder && <span className="tt-cm-role is-holder" title="Verified token holder">Holder</span>}<small>{live.username ? `@${live.username}` : "Member"}{isTimedOut(row) ? " · ⏳ timed out" : ""}</small></span>
      </button>
      <QuickRoleMenu row={row} onUpdated={onUpdated} />
    </div>
  );
}
function MembersView({ onOpenProfile, onManage }) {
  const { community, struct, base } = useCommunity();
  const [rows, setRows] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  const load = useCallback(async (next = null) => {
    const page = await listMembers(community.id, next).catch(() => ({ items: [], cursor: null, done: true }));
    setRows(list => [...(next ? list || [] : []), ...page.items]); setCursor(page.cursor); setDone(page.done);
  }, [community.id]);
  useEffect(() => { load(null); }, [load]);
  const groups = useMemo(() => {
    const order = sortedRoles(struct).filter(([, role]) => role.hoist);
    const buckets = new Map(order.map(([id, role]) => [id, { id, role, rows: [] }]));
    const owner = { id: "owner", role: { name: "Owner" }, rows: [] };
    const rest = { id: "members", role: { name: "Members" }, rows: [] };
    for (const row of rows || []) {
      const uid = row.uid || row.id;
      if (ownerCheck(community, uid, row)) { owner.rows.push(row); continue; }
      const { hoistRole } = displayRole(struct, row);
      (hoistRole && buckets.get(hoistRole.id) ? buckets.get(hoistRole.id) : rest).rows.push(row);
    }
    return [owner, ...buckets.values(), rest].filter(group => group.rows.length);
  }, [rows, struct, community.ownerUid]);
  const canManage = base.has("manageRoles") || base.has("kickMembers") || base.has("banMembers") || base.has("timeoutMembers");
  const [memberQuery, setMemberQuery] = useState("");
  const filteredGroups = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.map(g => ({
      ...g,
      rows: g.rows.filter(row => {
        const hay = [row.displayName, row.username, row.nick, row.uid, row.id, g.role?.name].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(q);
      }),
    })).filter(g => g.rows.length > 0);
  }, [groups, memberQuery]);
  return (
    <div className="tt-cm-members">
      <div className="ttv2-member-search-row">
        <label className="ttv2-member-search">
          <Icon name="search" size={14} />
          <input type="search" value={memberQuery} onChange={e => setMemberQuery(e.target.value)} placeholder="Search members or roles…" aria-label="Search members" />
        </label>
        {canManage && <button type="button" className="tt-cm-small-button tt-cm-members-manage" onClick={onManage}>Manage</button>}
      </div>
      {rows === null ? <div className="tt-cm-skel-line" /> : filteredGroups.map(group => (
        <section key={group.id}>
          <h4 style={group.role.color ? { color: group.role.color } : undefined}><RoleIcon role={group.role} size={12} /> {group.role.name} — {group.rows.length}</h4>
          {group.rows.map(row => <MemberLine key={row.id} row={row} onOpenProfile={onOpenProfile} onUpdated={next => next && setRows(list => (list || []).map(item => item.id === row.id ? { ...item, ...next } : item))} />)}
        </section>
      ))}
      {rows && filteredGroups.length === 0 && <p className="tt-cm-muted">{memberQuery ? "No matching members found." : `No members yet. Share c/${community.id} to grow it.`}</p>}
      {!done && rows && !memberQuery && <button type="button" className="tt-cm-more" onClick={() => load(cursor)}>Load more</button>}
    </div>
  );
}

/* ---------- holder verification ---------- */
function HolderCheck({ community, member, user }) {
  const [state, setState] = useState({ busy: false, message: "" });
  if (!community.tokenMint || !member) return null;
  async function verify() {
    const wallets = detectWallets();
    if (!wallets.length) { setState({ busy: false, message: "Open TrenchTalk in a browser with Phantom, Solflare or Backpack to verify." }); return; }
    setState({ busy: true, message: "Connecting wallet (read-only)…" });
    try {
      const address = await connectForAddress(wallets[0]);
      setState({ busy: true, message: "Checking balance…" });
      const amount = await tokenBalance(address, community.tokenMint);
      const min = Number(community.holderMinAmount) || 0;
      const holder = amount > 0 && amount >= min;
      await setHolder(user, community.id, { holder, wallet: address, amount });
      // Respect the wallet's "Hide balances" setting here too.
      let hide = false; try { hide = localStorage.getItem("tt-wallet-hide-balances") === "1"; } catch { /* ignore */ }
      const shown = hide ? "your balance" : `${amount.toLocaleString()} $${community.tokenSymbol || "tokens"}`;
      setState({ busy: false, message: holder ? `Verified holder (${shown}).` : `Not enough yet: this wallet holds ${hide ? "less than required" : amount.toLocaleString()}${min ? `; the Holder role needs ${min.toLocaleString()}` : ""}.` });
    } catch (error) { setState({ busy: false, message: error?.message || "Couldn't verify." }); }
  }
  return (
    <div className="tt-cm-holder">
      <button type="button" className={`tt-cm-holder-button ${member.holder ? "is-holder" : ""}`} disabled={state.busy} onClick={verify} title="Reads your wallet's public address and token balance. Never asks for keys or transactions.">
        {member.holder ? "✓ Holder" : state.busy ? "Checking…" : "Verify holder"}
      </button>
      {state.message && <small role="status">{state.message}</small>}
    </div>
  );
}


/* ---------- small modals ---------- */
function NotificationModal({ prefs, onClose }) {
  const { user, community, struct, canIn } = useCommunity();
  const [busy, setBusy] = useState(false);
  const notifyLevel = prefs?.notify || "all";
  const muted = prefs?.muted || [];
  const set = async (patch) => { setBusy(true); try { await setMembershipPrefs(user.uid, community.id, patch); } catch { window.alert("Couldn't save that."); } finally { setBusy(false); } };
  const channels = channelTree(struct).flatMap(group => group.channels).filter(([id]) => canIn(id).has("viewChannels"));
  return (
    <Modal title="Notification settings" eyebrow={community.name} onClose={onClose}>
      <div className="tt-cm-form">
        <fieldset className="tt-cm-field"><span>Community notifications</span>
          <div className="tt-cm-segment" role="radiogroup" aria-label="Notification level">
            {[["all", "All activity"], ["mentions", "Replies only"], ["none", "Nothing"]].map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={notifyLevel === key} className={notifyLevel === key ? "is-on" : ""} disabled={busy} onClick={() => set({ notify: key })}>{label}</button>
            ))}
          </div>
          <small>“Replies only” skips likes. Applies to likes and replies on your posts here.</small>
        </fieldset>
        <Switch id="tt-cm-hidemuted" checked={Boolean(prefs?.hideMuted)} disabled={busy} onChange={on => set({ hideMuted: on })} label="Hide muted channels" description="Muted channels disappear from the channel list." />
        <div className="tt-cm-field"><span>Mute channels</span>
          <div className="tt-cm-mutelist">
            {channels.map(([id, ch]) => (
              <label key={id}><input type="checkbox" checked={muted.includes(id)} disabled={busy} onChange={event => set({ muted: event.target.checked ? [...new Set([...muted, id])].slice(0, 50) : muted.filter(item => item !== id) })} /><ChannelGlyph channel={ch} /> {ch.name}</label>
            ))}
          </div>
        </div>
        <div className="tt-cm-form-actions"><button type="button" className="tt-button-primary" onClick={onClose}>Done</button></div>
      </div>
    </Modal>
  );
}
function NicknameModal({ onClose }) {
  const { user, community, member, actor } = useCommunity();
  const [nick, setNick] = useState(member?.nick || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Change nickname" eyebrow={community.name} onClose={onClose}>
      <form className="tt-cm-form" onSubmit={async event => { event.preventDefault(); setBusy(true); try { await setNickname(actor, community.id, user.uid, nick); onClose(); } catch (saveError) { setError(denied(saveError, "Couldn't save.")); setBusy(false); } }}>
        <label className="tt-cm-field"><span>Nickname</span><input value={nick} onChange={event => setNick(event.target.value)} maxLength={32} placeholder="Leave blank to use your display name" autoFocus /><small>Only shown inside c/{community.id}.</small></label>
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
        <div className="tt-cm-form-actions">
          {member?.nick && <button type="button" className="tt-button-ghost" onClick={() => setNick("")}>Reset</button>}
          <button type="submit" className="tt-button-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- header dropdown ---------- */
function CommunityMenu({ onPick, prefs, extra }) {
  const { base, member, community, user } = useCommunity();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (!ref.current?.contains(event.target)) setOpen(false); };
    const esc = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const manager = ["manageCommunity", "manageRoles", "kickMembers", "banMembers", "viewAuditLog", "timeoutMembers", "manageNicknames"].some(perm => base.has(perm));
  const pick = (key) => { setOpen(false); onPick(key); };
  function invite() {
    const link = `${window.location.origin}/?c=${encodeURIComponent(community.id)}`;
    navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => window.prompt("Copy the invite link", link));
  }
  const items = [
    base.has("createInvite") && ["invite", copied ? "Link copied ✓" : "Invite people", "invite"],
    manager && ["settings", "Community settings", "settings"],
    base.has("manageChannels") && ["channel", "Create channel", "plus"],
    base.has("manageChannels") && ["category", "Create category", "folder"],
    "sep",
    member && ["notify", "Notification settings", "bell"],
    member && (base.has("changeNickname")) && ["nick", "Change nickname", "edit"],
    member && ["hideMuted", prefs?.hideMuted ? "Show muted channels" : "Hide muted channels", "eye"],
    member && !ownerCheck(community, user.uid, member) && "sep",
    member && !ownerCheck(community, user.uid, member) && ["leave", "Leave community", "leave"],
    !ownerCheck(community, user.uid, member) && ["report", "Report community", "flag"]
  ].filter(Boolean);
  return (
    <div className="tt-cm-servermenu" ref={ref}>
      <button type="button" className={`tt-cm-servermenu-button ${open ? "is-open" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-label={extra ? community.name + " menu" : undefined} title={extra ? community.name + " menu" : undefined} onClick={() => setOpen(value => !value)}>
        <span>{extra ? "More" : community.name}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="m6 9 6 6 6-6" />}</svg>
      </button>
      {open && <div className="tt-cm-menu tt-cm-servermenu-list" role="menu">
        {extra && <>
          {extra.map(([group, label, runExtra]) => (
            <button key={group + label} type="button" role="menuitem" className={"ttv2-extra-menu is-" + group} onClick={() => { setOpen(false); runExtra(); }}>{label}</button>
          ))}
          <hr className="ttv2-extra-menu-sep" />
        </>}
        {items.map((item, index) => item === "sep" ? <hr key={`sep${index}`} /> : (
          <button key={item[0]} type="button" role="menuitem" className={item[0] === "leave" || item[0] === "report" ? "danger" : item[0] === "invite" ? "is-accent" : ""}
            onClick={() => (item[0] === "invite" ? invite() : item[0] === "report" ? (setOpen(false), openReport({ targetType: "community", targetId: community.id, targetUid: community.ownerUid || "", label: `c/${community.id} · ${community.name || ""}` })) : pick(item[0]))}>{item[1]}</button>
        ))}
      </div>}
    </div>
  );
}

/* ---------- channel tree ---------- */
function ChannelTree({ active, onSelect, onSettings, onCategorySettings, onCreateIn, prefs, view, onView }) {
  const { struct, canIn, base, save, community } = useCommunity();
  const [collapsed, setCollapsed] = useState(() => { try { return JSON.parse(localStorage.getItem(`tt-cm-collapsed-${community.id}`) || "[]"); } catch { return []; } });
  const [drag, setDrag] = useState(null); // { kind: "channel"|"category", id }
  const [over, setOver] = useState(null);
  const manage = base.has("manageChannels");
  const muted = prefs?.muted || [];
  const hideMuted = Boolean(prefs?.hideMuted);
  const groups = channelTree(struct);
  const toggle = (id) => setCollapsed(list => { const next = list.includes(id) ? list.filter(item => item !== id) : [...list, id]; try { localStorage.setItem(`tt-cm-collapsed-${community.id}`, JSON.stringify(next)); } catch { /* ignore */ } return next; });

  /** Move a channel into `categoryId` at `index` and renumber that category (and the old one). */
  async function moveChannel(id, categoryId, index) {
    const channels = { ...struct.channels };
    const moving = channels[id];
    if (!moving) return;
    const from = moving.categoryId;
    const target = Object.entries(channels).filter(([cid, ch]) => ch.categoryId === categoryId && cid !== id).sort((a, b) => a[1].position - b[1].position);
    const clamped = Math.max(0, Math.min(index, target.length));
    const cat = categoryId ? struct.categories[categoryId] : null;
    const syncedNow = moving.synced && from !== categoryId && cat ? { allow: { ...cat.allow }, deny: { ...cat.deny } } : {};
    target.splice(clamped, 0, [id, { ...moving, categoryId, synced: categoryId ? moving.synced : false, ...syncedNow }]);
    target.forEach(([cid, ch], position) => { channels[cid] = { ...ch, position }; });
    if (from !== categoryId) Object.entries(channels).filter(([, ch]) => ch.categoryId === from).sort((a, b) => a[1].position - b[1].position).forEach(([cid, ch], position) => { channels[cid] = { ...ch, position }; });
    try { await save({ channels }, { action: "channel_reorder", targetType: "channel", targetId: id, detail: `#${moving.name}` }); }
    catch (error) { window.alert(denied(error, "Couldn't move the channel.")); }
  }
  async function moveCategory(id, index) {
    const list = Object.entries(struct.categories).filter(([cid]) => cid !== id).sort((a, b) => a[1].position - b[1].position);
    list.splice(Math.max(0, Math.min(index, list.length)), 0, [id, struct.categories[id]]);
    const categories = Object.fromEntries(list.map(([cid, cat], position) => [cid, { ...cat, position }]));
    try { await save({ categories }, { action: "category_update", targetType: "category", targetId: id, detail: `Moved ${struct.categories[id].name}` }); }
    catch (error) { window.alert(denied(error, "Couldn't move the category.")); }
  }
  const catIds = Object.entries(struct.categories).sort((a, b) => a[1].position - b[1].position).map(([id]) => id);
  const dropOn = (event, group, index) => {
    event.preventDefault(); event.stopPropagation();
    const current = drag; setDrag(null); setOver(null);
    if (!current) return;
    if (current.kind === "channel") moveChannel(current.id, group.id, index);
    else if (current.kind === "category" && group.id && current.id !== group.id) moveCategory(current.id, catIds.filter(id => id !== current.id).indexOf(group.id));
  };
  return (
    <div className="tt-cm-tree">
      {groups.map(group => {
        const list = group.channels.filter(([id]) => canIn(id).has("viewChannels") && (!hideMuted || !muted.includes(id) || id === active));
        if (group.id && !list.length && !manage) return null;
        const isCollapsed = collapsed.includes(group.id);
        const catIndex = catIds.indexOf(group.id);
        return (
          <div key={group.id || "loose"} className={`tt-cm-cat ${over === `cat:${group.id}` ? "is-over" : ""}`}
            onDragOver={event => { if (drag) { event.preventDefault(); setOver(`cat:${group.id}`); } }}
            onDragLeave={() => setOver(value => (value === `cat:${group.id}` ? null : value))}
            onDrop={event => dropOn(event, group, list.length)}>
            {group.id && <div className="tt-cm-cat-head" draggable={manage} onDragStart={event => { setDrag({ kind: "category", id: group.id }); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", group.id); }} onDragEnd={() => { setDrag(null); setOver(null); }}>
              <button type="button" className="tt-cm-cat-toggle" aria-expanded={!isCollapsed} onClick={() => toggle(group.id)}>
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: isCollapsed ? "rotate(-90deg)" : "none" }}><path d="m6 9 6 6 6-6" /></svg>
                <span>{group.name}</span>
              </button>
              {manage && <span className="tt-cm-cat-tools">
                <button type="button" aria-label={`Move ${group.name} up`} title="Move category up" disabled={catIndex <= 0} onClick={() => moveCategory(group.id, catIndex - 1)}>▲</button>
                <button type="button" aria-label={`Move ${group.name} down`} title="Move category down" disabled={catIndex >= catIds.length - 1} onClick={() => moveCategory(group.id, catIndex + 1)}>▼</button>
                <button type="button" aria-label={`Create channel in ${group.name}`} title="Create channel" onClick={() => onCreateIn(group.id)}>+</button>
                <button type="button" aria-label={`${group.name} settings`} title="Edit category" onClick={() => onCategorySettings(group.id)}>⚙</button>
              </span>}
            </div>}
            {!isCollapsed && list.map(([id, ch], index) => {
              const perms = canIn(id);
              const priv = (ch.deny.viewChannels || []).includes("everyone");
              const locked = !perms.has("sendMessages");
              return (
                <div key={id} className={`tt-cm-chrow ${view === "channel" && active === id ? "active" : ""} ${muted.includes(id) ? "is-muted" : ""} ${over === `ch:${id}` ? "is-over" : ""} ${drag?.id === id ? "is-dragging" : ""}`}
                  draggable={manage} onDragStart={event => { event.stopPropagation(); setDrag({ kind: "channel", id }); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", id); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  onDragOver={event => { if (drag?.kind === "channel") { event.preventDefault(); event.stopPropagation(); setOver(`ch:${id}`); } }}
                  onDrop={event => dropOn(event, group, index)}>
                  <button type="button" className="tt-cm-chbutton" aria-current={view === "channel" && active === id ? "page" : undefined} onClick={() => onSelect(id)} title={ch.topic || ch.name}>
                    <ChannelGlyph channel={ch} />
                    <span>{ch.name}</span>
                    {ch.content === "nsfw" && <i className="tt-cm-chflag is-nsfw" title="Age-restricted (18+)">18+</i>}
                    {priv && <i className="tt-cm-chflag" title="Private channel" aria-label="Private">🔒</i>}
                    {!priv && locked && ch.type !== "announcement" && <i className="tt-cm-chflag" title="Read-only for you" aria-label="Read-only">👁</i>}
                    {ch.slowmode > 0 && <i className="tt-cm-chflag" title={`Slowmode ${slowLabel(ch.slowmode)}`}>🐢</i>}
                  </button>
                  {manage && <span className="tt-cm-chtools">
                    <button type="button" aria-label={`Move #${ch.name} up`} title="Move up" disabled={index === 0} onClick={() => moveChannel(id, group.id, index - 1)}>▲</button>
                    <button type="button" aria-label={`Move #${ch.name} down`} title="Move down" disabled={index === list.length - 1} onClick={() => moveChannel(id, group.id, index + 1)}>▼</button>
                    <button type="button" aria-label={`Edit #${ch.name}`} title="Edit channel" onClick={() => onSettings(id)}>⚙</button>
                  </span>}
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="tt-cm-cat">
        <div className="tt-cm-cat-head"><span className="tt-cm-cat-static">Community</span></div>
        <div className={`tt-cm-chrow ${view === "members" ? "active" : ""}`}>
          <button type="button" className="tt-cm-chbutton" aria-current={view === "members" ? "page" : undefined} onClick={() => onView("members")}>
            <svg className="tt-cm-chglyph" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.8a3.4 3.4 0 0 1 0 6.4M18.5 14.7c1.7.7 2.7 2.4 3 5.3" /></svg>
            <span>Members</span><em>{(community.memberCount || 0).toLocaleString()}</em>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- page ---------- */
export default function CommunityView({ user, profile, communityId, onBack, onOpenProfile, onOpenCoin, mobileHome = false, notifications = [], onOpenRoom, onOpenLive }) {
  const [community, setCommunity] = useState(undefined);
  const [member, setMember] = useState(undefined);
  const [banned, setBanned] = useState(false);
  const [requested, setRequested] = useState(false);
  const [myApp, setMyApp] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [adultFlag, setAdultFlag] = useState(false);
  const [active, setActive] = useState("");
  const [view, setView] = useState("channel");
  const [modal, setModal] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [membersSheet, setMembersSheet] = useState(false);
  const [focusId, setFocusId] = useState(null);
  const isPhone = useIsPhone();
  const marks = useChannelMarks(user.uid);
  const [menuChannel, setMenuChannel] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [collapsedCats, setCollapsedCats] = useState(() => readLS23(`tt-cm-collapsed-${communityId}`, []));
  const [chatMode, setChatMode] = useState(false);
  const [infoSheet, setInfoSheet] = useState(false);
  const [pins, setPins] = useState([]);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [activeStreams, setActiveStreams] = useState([]);
  const [openRooms, setOpenRooms] = useState([]);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const phoneNavRef = useRef(null);
  const [phoneSheet, setPhoneSheet] = useState(null);
  const [phoneSearchOpen, setPhoneSearchOpen] = useState(false);
  useEffect(() => {
    if (!infoDrawerOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setInfoDrawerOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoDrawerOpen]);
  const [commSearch, setCommSearch] = useState("");
  const [searchFeed, setSearchFeed] = useState([]);
  const [searchCalls, setSearchCalls] = useState([]);
  const [searchMsgs, setSearchMsgs] = useState([]);
  const [annDismissed, setAnnDismissed] = useState(false);
  const [editingAnn, setEditingAnn] = useState(false);
  const [annDraft, setAnnDraft] = useState("");
  const [annSaving, setAnnSaving] = useState(false);
  useKeyboardInsetVar(isPhone && (mobileHome ? chatMode : true));
  const phoneNav = usePhoneCommunityNav({
    enabled: !mobileHome && isPhone && Boolean(community),
    blocked: Boolean(phoneSheet || sheet || membersSheet || infoSheet || infoDrawerOpen || modal || menuChannel),
    onOpenLast: () => { setView("channel"); phoneNavRef.current?.(); }
  });
  useEffect(() => { phoneNavRef.current = phoneNav.show; });
  const openPhone = phoneNav.show;
  const closePhone = phoneNav.hide;
  const phoneEnabled = !mobileHome && isPhone && Boolean(community);
  useEffect(() => {
    if (focusId && phoneEnabled) openPhone();
  }, [focusId, phoneEnabled, openPhone]);
  useEffect(() => registerNativeBack(() => {
    if (!window.matchMedia("(max-width: 750px)").matches) return false;
    if (!mobileHome && isPhone) {
      if (phoneNav.open) { closePhone(); return true; }
      if (phoneSearchOpen) { setPhoneSearchOpen(false); setCommSearch(""); return true; }
      return false;
    }
    if (chatMode) { setChatMode(false); return true; }
    return false;
  }), [chatMode, mobileHome, isPhone, phoneNav.open, closePhone, phoneSearchOpen]);
  const chanDrag = useSheetDrag(() => setSheet(false));
  const memDrag = useSheetDrag(() => setMembersSheet(false));
  const infoDrag = useSheetDrag(() => setInfoSheet(false));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { setActive(""); setView("channel"); setMembersSheet(false); return watchCommunity(communityId, setCommunity, () => setCommunity(null)); }, [communityId]);
  // out21: a notification asked for one exact post: find its channel, open it, then scroll to it.
  useEffect(() => {
    let live = true;
    const check = () => {
      const postId = takeFocusPost(communityId);
      if (!postId) return;
      getDoc(doc(db, "communities", communityId, "posts", postId)).then(snap => {
        if (!live) return;
        clearFocusPost(postId);
        if (!snap.exists()) return;
        const ch = snap.data()?.channel;
        if (ch) { setActive(ch); setView("channel"); }
        setMembersSheet(false); setSheet(false); setChatMode(true);
        setFocusId(postId);
      }).catch(() => { if (live) clearFocusPost(postId); });
    };
    check();
    window.addEventListener("tt-focus-post", check);
    return () => { live = false; window.removeEventListener("tt-focus-post", check); };
  }, [communityId]);
  useEffect(() => {
    const pill = document.querySelector(".tt30-rooms-row .tt30-room-pill.is-active") || document.querySelector(".tt-cm-pills .tt-cm-pill.is-active");
    const row = pill?.parentElement;
    if (row && row.scrollWidth > row.clientWidth) {
      // Only scroll when the active room is actually out of view; centring it on open
      // pushed the first rooms off the left edge and left them sliced.
      const rowBox = row.getBoundingClientRect();
      const pillBox = pill.getBoundingClientRect();
      const left = pillBox.left - rowBox.left + row.scrollLeft;
      const right = left + pillBox.width;
      if (left < row.scrollLeft + 4) row.scrollTo({ left: Math.max(0, left - 8), behavior: "smooth" });
      else if (right > row.scrollLeft + row.clientWidth - 4) row.scrollTo({ left: right - row.clientWidth + 8, behavior: "smooth" });
    }
  }, [active, view]);
  useEffect(() => { if (focusId && active) { const id = focusId; setFocusId(null); setTimeout(() => revealPost(id), 300); } }, [focusId, active]);
  useEffect(() => watchMembership(communityId, user.uid, setMember), [communityId, user.uid]);
  useEffect(() => watchBan(communityId, user.uid, setBanned), [communityId, user.uid]);
  useEffect(() => watchMyApplication(communityId, user.uid, setMyApp), [communityId, user.uid]);
  useEffect(() => watchRequest(communityId, user.uid, setRequested), [communityId, user.uid]);
  useEffect(() => watchActiveStreams(setActiveStreams), []);
  useEffect(() => watchOpenRooms(setOpenRooms), []);
  useEffect(() => { setAnnDismissed(false); setEditingAnn(false); setCommSearch(""); setInfoDrawerOpen(false); }, [communityId]);
  useEffect(() => {
    if (!commSearch.trim()) return undefined;
    const unsubFeed = watchFeedPosts(communityId, setSearchFeed);
    const unsubCalls = watchAlphaCalls(communityId, setSearchCalls);
    let alive = true;
    if (active) {
      listPosts(communityId, active, null).then(p => { if (alive) setSearchMsgs(p?.items || []); }).catch(() => {});
    }
    return () => { alive = false; unsubFeed(); unsubCalls(); };
  }, [communityId, commSearch, active]);
  useEffect(() => (member ? watchMembershipPrefs(user.uid, communityId, setPrefs) : (setPrefs(null), undefined)), [communityId, user.uid, Boolean(member)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => watchAgeGate(user.uid, setAdultFlag), [user.uid]);

  const struct = useMemo(() => normalizeCommunity(community), [community]);
  const base = useMemo(() => basePerms(community, struct, member, user.uid), [community, struct, member, user.uid]);
  const permCache = useMemo(() => new Map(), [community, struct, member, user.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const canIn = useCallback((channelId) => {
    if (!permCache.has(channelId)) permCache.set(channelId, channelPerms(community, struct, member, user.uid, channelId));
    return permCache.get(channelId);
  }, [permCache, community, struct, member, user.uid]);
  const canRead = Boolean(community) && (community.visibility !== "private" || Boolean(member));
  const dobAge = ageFromDob(profile);
  const adult = adultFlag && !(dobAge != null && dobAge < 18);
  const owner = ownerCheck(community, user.uid, member);
  const isBoss = owner || base.has("administrator");
  const myTop = topPosition(community, struct, member, user.uid);
  const actor = useMemo(() => ({ uid: user.uid, canAudit: Boolean(member) && (isBoss || ["manageChannels", "manageRoles", "manageCommunity", "kickMembers", "banMembers", "timeoutMembers", "manageNicknames", "manageMessages"].some(perm => base.has(perm))) }), [user.uid, member, isBoss, base]);
  const save = useCallback((patch, log) => updateStructure(actor, communityId, patch, log), [actor, communityId]);

  // First visible channel by tree order.
  const visibleChannels = useMemo(() => channelTree(struct).flatMap(group => group.channels).filter(([id]) => canIn(id).has("viewChannels")), [struct, canIn]);
  useEffect(() => {
    if (!community) return;
    if (!active || !struct.channels[active] || !canIn(active).has("viewChannels")) {
      const first = visibleChannels.find(([id]) => id === "general") || visibleChannels.find(([, ch]) => CHANNEL_TYPES[ch.type] && ch.content !== "nsfw") || visibleChannels[0];
      setActive(first ? first[0] : "");
    }
  }, [community, struct, active, visibleChannels, canIn]);

  const ctx = useMemo(() => ({ user, profile, community, struct, member, base, canIn, canRead, adult, isOwner: owner, isBoss, myTop, actor, save }),
    [user, profile, community, struct, member, base, canIn, canRead, adult, owner, isBoss, myTop, actor, save]);

  // tt30: pinned posts of the active room for the Pulse rail / info sheet.
  useEffect(() => (canRead && active ? watchPinned(communityId, active, setPins) : (setPins([]), undefined)), [communityId, active, canRead]);

  // TC-54: opening a room clears its @mention dots; pills/cards show where you were mentioned.
  const roomMarks = useCommunityMarkers(); // TC-147
  const roomMention = (id) => (n) => n.surface === "community" && n.communityId === communityId && n.channelId === id;
  const unreadMentions = useUnreadMentions();
  useEffect(() => {
    if (!mobileHome && isPhone && !phoneNav.open) return;
    if (view === "channel" && active && unreadMentions.some(roomMention(active))) markMentionsRead(roomMention(active));
  }, [view, active, unreadMentions, communityId, mobileHome, isPhone, phoneNav.open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (community === undefined) return <section className="tt-cm-page"><div className="tt-cm-skel-header" /></section>;
  if (community === null) return (
    <section className="tt-cm-page"><div className="tt-cm-empty"><span>🕳️</span><h3>Community not found</h3><p>It may have been deleted or the link is wrong.</p><button type="button" className="tt-button-primary" onClick={onBack}>Back to communities</button></div></section>
  );

  async function run(fn) { setBusy(true); setError(""); try { await fn(); } catch (runError) { console.error(runError); setError(runError?.code === "permission-denied" ? (banned ? "You're banned from this community." : "You don't have permission to do that.") : "Something went wrong. Try again."); } finally { setBusy(false); } }
  function onMenu(key) {
    if (key === "leave") { if (window.confirm(`Leave c/${community.id}?`)) run(() => leaveCommunity(user, community.id)); return; }
    if (key === "hideMuted") { setMembershipPrefs(user.uid, community.id, { hideMuted: !prefs?.hideMuted }).catch(() => {}); return; }
    setModal({ kind: key });
  }

  let action;
  if (owner) action = <span className="tt-cm-owner-chip">👑 You own this</span>;
  else if (member) action = <button type="button" className="tt-cm-join is-joined" disabled={busy} onClick={() => window.confirm(`Leave c/${community.id}?`) && run(() => leaveCommunity(user, community.id))}><span className="when-idle">Joined</span><span className="when-hover">Leave</span></button>;
  else if (banned) action = <span className="tt-cm-owner-chip is-danger">Banned</span>;
  else if (community.accessMode === "application") action = myApp
    ? <span className="tt-cm-join is-joined">Application Pending</span>
    : <button type="button" className="tt-cm-join" disabled={busy} onClick={() => setModal({ kind: "apply" })}>Apply to Join</button>;
  else if (community.accessMode === "paywall") action = <button type="button" className="tt-cm-join" disabled={busy} onClick={() => { setView("paywall"); openPhone(); }}>Unlock Access</button>;
  else if (community.visibility === "private") action = requested
    ? <button type="button" className="tt-cm-join is-joined" disabled={busy} onClick={() => run(() => cancelRequest(user, community.id))}>Requested</button>
    : <button type="button" className="tt-cm-join" disabled={busy} onClick={() => run(() => requestToJoin(user, community.id))}>Request to join</button>;
  else action = <button type="button" className="tt-cm-join" disabled={busy} onClick={() => run(async () => { await joinCommunity(user, community.id); postWelcomeMessage(community, user, profile).catch(() => {}); })}>Join</button>;

  const channel = struct.channels[active];
  const myRoles = memberRoles(member).filter(id => struct.roles[id]).sort((a, b) => struct.roles[b].position - struct.roles[a].position);
  const selectChannel = (id) => { setActive(id); setView("channel"); setSheet(false); openPhone(); };
  const tree = canRead ? (
    <ChannelTree active={active} view={view} prefs={prefs} onSelect={selectChannel} onView={(next) => { setView(next); setSheet(false); openPhone(); }}
      onSettings={(id) => setModal({ kind: "channelSettings", id })} onCategorySettings={(id) => setModal({ kind: "categorySettings", id })}
      onCreateIn={(id) => setModal({ kind: "channel", categoryId: id })} />
  ) : <p className="tt-cm-muted tt-cm-tree-locked">🔒 Join to see channels.</p>;

  /* ---- tt30: TrenchTalk-native room layout (hero + room pills + stream + Pulse rail) ---- */
  const manager = ["manageCommunity", "manageRoles", "kickMembers", "banMembers", "viewAuditLog", "timeoutMembers", "manageNicknames"].some(perm => base.has(perm));
  const canManageRooms = base.has("manageChannels");
  const memberCount = (community.memberCount || 0).toLocaleString();
  const close = (fn) => () => { setInfoSheet(false); fn(); };
  const openMembers = () => { setInfoSheet(false); if (isPhone) setMembersSheet(true); else { setView("members"); setSheet(false); } };
  const invite = () => {
    const link = `${window.location.origin}/?c=${encodeURIComponent(community.id)}`;
    if (isPhone && navigator.share) { navigator.share({ title: community.name, url: link }).catch(() => {}); return; }
    navigator.clipboard?.writeText(link).then(() => { setCopiedInvite(true); setTimeout(() => setCopiedInvite(false), 1600); }).catch(() => window.prompt("Copy the invite link", link));
  };
  const roomUnread = (id) => notifications.filter(n => !n.read && n.communityId === community.id && n.channel === id).length;
  const roomList = visibleChannels.filter(([id]) => !prefs?.hideMuted || !(prefs?.muted || []).includes(id) || id === active);
  const endPhoneSearch = () => { setPhoneSearchOpen(false); setCommSearch(""); };

  const quickActionButtons = (
    <>
      {onOpenRoom && <button data-qa-close type="button" className="tt30-action is-accent" onClick={close(() => onOpenRoom({ title: community.name, coinTicker: community.token?.symbol || "", tag: "Community" }))}><Icon name="headphones" size={15} />Voice Room</button>}
      {onOpenLive && <button data-qa-close type="button" className="tt30-action" onClick={close(() => onOpenLive({ title: community.name, coinTicker: community.token?.symbol || "" }))}><Icon name="live" size={15} />Go Live</button>}
      {base.has("createInvite") && <button type="button" className="tt30-action" onClick={invite}><Icon name="send" size={15} />{copiedInvite ? "Link copied ✓" : "Invite link"}</button>}
      {member && <button data-qa-close type="button" className="tt30-action" onClick={close(() => setModal({ kind: "inviteDm" }))}><Icon name="users" size={15} />Invite to DM</button>}
      {canManageRooms && <button data-qa-close type="button" className="tt30-action" onClick={close(() => setModal({ kind: "channel" }))}><Icon name="plus" size={15} />Create room</button>}
      {canManageRooms && <button data-qa-close type="button" className="tt30-action" onClick={close(() => setSheet(true))}><Icon name="more" size={15} />Manage rooms</button>}
      {member && <button data-qa-close type="button" className="tt30-action" onClick={close(() => setModal({ kind: "notify" }))}><Icon name="bell" size={15} />Notifications</button>}
      {manager && <button data-qa-close type="button" className="tt30-action" onClick={close(() => setModal({ kind: "settings" }))}><Icon name="settings" size={15} />Settings</button>}
    </>
  );
  const roomDetails = (
    canRead && view === "channel" && channel && <section className="tt30-card">
      <div className="tt30-card-head"><h3 className="tt30-card-title">{cleanRoomName(channel.name)} <RoomMark channel={channel} size={14} /></h3>
        {canManageRooms && <button data-qa-close type="button" className="tt30-link" onClick={close(() => setModal({ kind: "channelSettings", id: active }))}>Edit</button>}</div>
      {channel.topic && <p className="tt30-about">{channel.topic}</p>}
      {channel.slowmode > 0 && <p className="tt30-muted">Slowmode {slowLabel(channel.slowmode)}</p>}
      <h4 className="tt30-sub">Pinned</h4>
      {pins.length ? <ul className="tt30-pins">{pins.slice(0, 4).map(post => <li key={post.id}><button data-qa-close type="button" onClick={close(() => { if (phoneEnabled) { setView("channel"); openPhone(); setTimeout(() => revealPost(post.id), 120); } else revealPost(post.id); })}>{post.title || post.text || "📷 Image"}</button></li>)}</ul>
        : <p className="tt30-muted">Nothing pinned in this room yet.</p>}
    </section>
  );
  const pulse = (
    <div className="tt30-pulse">
      <SentimentMeterWidget communityId={community.id} user={user} isMember={Boolean(member)} compact />
      <section className="tt30-card">
        <h3 className="tt30-card-title">{community.description && !isPhone ? "Details" : "About"}</h3>
        {community.description ? <p className="tt30-about tt30-about-duplicate">{community.description}</p> : <p className="tt30-muted">No description yet.</p>}
        <dl className="tt30-stats">
          <div><dt>Members</dt><dd>{memberCount}</dd></div>
          <div><dt>Rooms</dt><dd>{canRead ? visibleChannels.length : "–"}</dd></div>
          <div><dt>Access</dt><dd>{community.visibility === "private" ? "Private" : "Public"}</dd></div>
        </dl>
        {community.tags?.length > 0 && <div className="tt30-tags">{community.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
      </section>
      {roomDetails}
      <section className="tt30-card">
        <div className="tt30-card-head"><h3 className="tt30-card-title">Members</h3><button type="button" className="tt30-link" onClick={() => setInfoDrawerOpen(true)}>View all ›</button></div>
        <p className="tt30-members-line"><b>{memberCount}</b> trencher{community.memberCount === 1 ? "" : "s"} in c/{community.id}</p>
        {myRoles.length > 0 && <p className="tt-cm-myroles">{myRoles.slice(0, 4).map(id => <span key={id} className="tt-cm-rolechip" style={struct.roles[id].color ? { "--role-color": struct.roles[id].color } : undefined}><i aria-hidden="true" /><RoleIcon role={struct.roles[id]} size={12} />{struct.roles[id].name}</span>)}</p>}
      </section>
      <section className="tt30-card">
        <h3 className="tt30-card-title">Quick actions</h3>
        <div className="tt30-actions">
          {quickActionButtons}
        </div>
      </section>
    </div>
  );

  const communityActivity = (() => {
    if (!community) return { streams: [], rooms: [] };
    const name = (community.name || "").trim().toLowerCase();
    const sym = (community.tokenSymbol || community.token?.symbol || "").trim().replace(/^\$+/, "").toUpperCase();
    const matches = (item) => {
      const t = (item.title || "").toLowerCase();
      const tick = (item.coinTicker || "").trim().replace(/^\$+/, "").toUpperCase();
      const cid = (item.communityId || "").toLowerCase();
      return (cid && cid === community.id.toLowerCase()) || (name.length >= 3 && t.includes(name)) || (sym && tick && tick === sym);
    };
    return {
      streams: (activeStreams || []).filter(matches),
      rooms: (openRooms || []).filter(matches),
    };
  })();

  const groupedRooms = (() => {
    const treeGroups = channelTree(struct) || [];
    const visIds = new Set(visibleChannels.map(([id]) => id));
    const groups = [];
    for (const g of treeGroups) {
      const vis = (g.channels || []).filter(([id]) => visIds.has(id));
      if (vis.length) {
        groups.push({ id: g.id || "general", name: (g.name || "GENERAL").toUpperCase(), channels: vis });
      }
    }
    if (!groups.length && roomList.length) {
      groups.push({ id: "general", name: "GENERAL", channels: roomList });
    }
    return groups;
  })();

  const railRooms = (
    <>
      {canRead ? <>
        {groupedRooms.map(group => (
          <div key={group.id} className="ttv2-room-group">
            <div className="ttv2-room-group-label">{group.name}</div>
            {group.channels.map(([id, ch]) => {
              const on = view === "channel" && active === id; const n = roomUnread(id);
              return <button key={id} type="button" role="tab" aria-selected={on} className={`tt30-roomrow ${on ? "is-active" : ""}`} onClick={() => selectChannel(id)}>
                <RoomMark channel={ch} size={14} />
                <span className="tt30-rname">{cleanRoomName(ch.name)}</span>
                {n > 0 && !on && <em className="ttv2-unread-pill" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</em>}
                {!on && (() => { const mk = roomMarks.rooms[`${communityId}/${id}`]; return <CommunityMarks unread={Boolean(mk?.unread)} pings={mk?.pings || 0} className="is-inline" label={`New in #${ch.name}`} />; })()}
                {(ch.deny?.viewChannels || []).includes("everyone") && <svg className="tt31-private" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Private"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>}
              </button>;
            })}
          </div>
        ))}
      </> : <p className="tt30-rooms-locked">🔒 Join to unlock the rooms</p>}
    </>
  );
  const phoneRooms = (
    <>
      {canRead ? <>
        {groupedRooms.map(group => (
          <div key={group.id} className="ttv2-room-group">
            <div className="ttv2-room-group-label">{group.name}</div>
            {group.channels.map(([id, ch]) => {
              const on = active === id; const n = roomUnread(id);
              return <button key={id} type="button" role="tab" aria-selected={on} className={`tt30-roomrow ${on ? "is-active" : ""}`} onClick={() => selectChannel(id)}>
                <RoomMark channel={ch} size={14} />
                <span className="tt30-rname">{cleanRoomName(ch.name)}</span>
                {n > 0 && !on && <em className="ttv2-unread-pill" aria-label={`${n} unread`}>{n > 99 ? "99+" : n}</em>}
                {!on && (() => { const mk = roomMarks.rooms[`${communityId}/${id}`]; return <CommunityMarks unread={Boolean(mk?.unread)} pings={mk?.pings || 0} className="is-inline" label={`New in #${ch.name}`} />; })()}
                {(ch.deny?.viewChannels || []).includes("everyone") && <svg className="tt31-private" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Private"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>}
              </button>;
            })}
          </div>
        ))}
      </> : <p className="tt30-rooms-locked">🔒 Join to unlock the rooms</p>}
    </>
  );
  const railQuick = (
    <>
  <button type="button" className="tt30-roomrow tt30-qa-info" data-qa-close onClick={() => setInfoDrawerOpen(true)}>
    <Icon name="users" size={15} />
    <span className="tt30-rname">Community Info &amp; Members</span>
    <em className="ttv2-count-pill">{memberCount}</em>
  </button>
  <SentimentMeterWidget communityId={community.id} user={user} isMember={Boolean(member)} compact />
  {(onOpenRoom || onOpenLive || member || base.has("createInvite") || canManageRooms || manager) && (
    <div className="tt30-qa-actions">{quickActionButtons}</div>
  )}
  {community.tokenMint && <div className="tt30-sheet-token"><TokenCard mint={community.tokenMint} compact /><HolderCheck community={community} member={member} user={user} /></div>}
  {roomDetails}
  <section className="tt30-card">
    <dl className="tt30-stats">
      <div><dt>Members</dt><dd>{memberCount}</dd></div>
      <div><dt>Rooms</dt><dd>{canRead ? visibleChannels.length : "–"}</dd></div>
      <div><dt>Access</dt><dd>{community.visibility === "private" ? "Private" : "Public"}</dd></div>
    </dl>
    {myRoles.length > 0 && <p className="tt-cm-myroles">{myRoles.slice(0, 4).map(id => <span key={id} className="tt-cm-rolechip" style={struct.roles[id].color ? { "--role-color": struct.roles[id].color } : undefined}><i aria-hidden="true" /><RoleIcon role={struct.roles[id]} size={12} />{struct.roles[id].name}</span>)}</p>}
  </section>
    </>
  );

  const liveSearchResults = (() => {
    const q = commSearch.trim().toLowerCase();
    if (!q) return null;
    const feedHits = (searchFeed || []).filter(p => (p.text || "").toLowerCase().includes(q)).slice(0, 5);
    const callHits = (searchCalls || []).filter(c => [c.symbol, c.name, c.address, c.note].filter(Boolean).join(" ").toLowerCase().includes(q)).slice(0, 5);
    const msgHits = (searchMsgs || []).filter(m => [m.text, m.title].filter(Boolean).join(" ").toLowerCase().includes(q)).slice(0, 5);
    return { feedHits, callHits, msgHits, total: feedHits.length + callHits.length + msgHits.length };
  })();

  async function saveAnnouncement(e) {
    e.preventDefault();
    if (annSaving) return;
    setAnnSaving(true);
    try {
      await setCommunityAnnouncement(community.id, annDraft);
      setEditingAnn(false);
      setAnnDismissed(false);
    } catch (err) {
      setError(err?.message || "Couldn't update announcement.");
    } finally { setAnnSaving(false); }
  }

  const liveStrip = (communityActivity.streams.length > 0 || communityActivity.rooms.length > 0) ? (
    <div className="ttv2-activity-strip" role="region" aria-label="Live community activity">
      {communityActivity.streams.map(s => (
        <div key={`s-${s.id}`} className="ttv2-activity-item is-live">
          <div className="ttv2-activity-left">
            {s.hostAvatar
              ? <img src={s.hostAvatar} alt="" className="ttv2-activity-avatar" />
              : <span className="ttv2-activity-avatar is-fallback">{(s.hostName || "L").slice(0, 1).toUpperCase()}</span>}
            <div className="ttv2-activity-copy">
              <div className="ttv2-activity-tags">
                <span className="ttv2-live-pill is-live"><i />LIVE NOW</span>
                <span className="ttv2-activity-count">{s.viewerCount || 1} watching</span>
              </div>
              <strong>{s.title || `${community.name} Live`}</strong>
            </div>
          </div>
          {onOpenLive && (
            <button type="button" className="ttv2-activity-cta is-live" onClick={() => onOpenLive({ streamId: s.id, title: s.title, coinTicker: s.coinTicker || community.token?.symbol || "" })}>
              Watch Live
            </button>
          )}
        </div>
      ))}
      {communityActivity.rooms.map(r => (
        <div key={`r-${r.id}`} className="ttv2-activity-item is-room">
          <div className="ttv2-activity-left">
            {r.hostAvatar
              ? <img src={r.hostAvatar} alt="" className="ttv2-activity-avatar" />
              : <span className="ttv2-activity-avatar is-fallback">{(r.hostName || "R").slice(0, 1).toUpperCase()}</span>}
            <div className="ttv2-activity-copy">
              <div className="ttv2-activity-tags">
                <span className="ttv2-live-pill is-room"><i />OPEN ROOM</span>
                <span className="ttv2-activity-count">{r.participantCount || r.speakerCount || 1} on stage</span>
              </div>
              <strong>{r.title || `${community.name} Voice Room`}</strong>
            </div>
          </div>
          {onOpenRoom && (
            <button type="button" className="ttv2-activity-cta is-room" onClick={() => onOpenRoom({ roomId: r.id, title: r.title, coinTicker: r.coinTicker || community.token?.symbol || "", tag: "Community" })}>
              Join Stage
            </button>
          )}
        </div>
      ))}
    </div>
  ) : null;

  const announcementBanner = (community.pinnedAnnouncement && !annDismissed) || editingAnn ? (
    <div className="ttv2-announcement-bar" role="note" aria-label="Pinned announcement">
      {editingAnn ? (
        <form className="ttv2-ann-form" onSubmit={saveAnnouncement}>
          <input className="ttv2-input" value={annDraft} onChange={e => setAnnDraft(e.target.value)} placeholder="Write a pinned announcement for the whole community…" maxLength={280} autoFocus />
          <div className="ttv2-ann-form-actions">
            <button type="button" className="ttv2-btn is-sm" onClick={() => setEditingAnn(false)}>Cancel</button>
            {community.pinnedAnnouncement && (
              <button type="button" className="ttv2-btn is-sm is-danger" disabled={annSaving} onClick={async () => {
                setAnnSaving(true);
                try { await setCommunityAnnouncement(community.id, ""); setEditingAnn(false); } finally { setAnnSaving(false); }
              }}>Unpin</button>
            )}
            <button type="submit" className="ttv2-btn is-sm is-primary" disabled={annSaving}>{annSaving ? "Saving…" : "Pin"}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="ttv2-ann-body">
            <span className="ttv2-ann-pill"><Icon name="bookmark" size={12} /> PINNED</span>
            <p>{community.pinnedAnnouncement}</p>
          </div>
          <div className="ttv2-ann-actions">
            {manager && (
              <button type="button" className="ttv2-ann-btn" onClick={() => { setAnnDraft(community.pinnedAnnouncement || ""); setEditingAnn(true); }}>Edit</button>
            )}
            <button type="button" className="ttv2-ann-btn" aria-label="Dismiss announcement" onClick={() => setAnnDismissed(true)}>×</button>
          </div>
        </>
      )}
    </div>
  ) : null;

  const searchResultsBlock = liveSearchResults && (
              <div className="ttv2-search-results" role="region" aria-label="Community search results" onClick={e => { if (!mobileHome && isPhone && e.target.closest(".ttv2-search-hit, button")) endPhoneSearch(); }}>
                <div className="ttv2-row">
                  <strong style={{ fontSize: 13.5 }}>Search results for "{commSearch.trim()}" ({liveSearchResults.total})</strong>
                  <button type="button" className="ttv2-btn is-sm" onClick={() => setCommSearch("")}>Close</button>
                </div>
                {liveSearchResults.total === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: "var(--tt-text-muted)" }}>No matching feed posts, alpha calls, or room messages found.</p>
                ) : (
                  <div className="ttv2-search-groups">
                    {liveSearchResults.callHits.length > 0 && (
                      <div className="ttv2-search-group">
                        <span className="ttv2-search-label">Alpha Calls</span>
                        {liveSearchResults.callHits.map(c => (
                          <button key={c.id} type="button" className="ttv2-search-hit" onClick={() => { setView("calls"); setCommSearch(""); openPhone(); }}>
                            <strong>${c.symbol}</strong>
                            <span>{c.note || c.name || c.address}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {liveSearchResults.feedHits.length > 0 && (
                      <div className="ttv2-search-group">
                        <span className="ttv2-search-label">Feed Posts</span>
                        {liveSearchResults.feedHits.map(p => (
                          <button key={p.id} type="button" className="ttv2-search-hit" onClick={() => { setView("feed"); setCommSearch(""); openPhone(); }}>
                            <span>{(p.text || "").slice(0, 110)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {liveSearchResults.msgHits.length > 0 && (
                      <div className="ttv2-search-group">
                        <span className="ttv2-search-label">Room Messages</span>
                        {liveSearchResults.msgHits.map(m => (
                          <button key={m.id} type="button" className="ttv2-search-hit" onClick={() => { setView("channel"); setCommSearch(""); openPhone(); setTimeout(() => revealPost(m.id), 120); }}>
                            <span>{(m.text || m.title || "").slice(0, 110)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );

  return (
    <CommunityCtx.Provider value={ctx}>
      <section className={`tt-cm-page tt-cm-view ${mobileHome ? (isPhone && !chatMode ? "tt23-home" : "tt23-chat") : `tt30-room ${isPhone ? ("tt23-chat tt30-phone tt30-phone-nav " + (phoneNav.open ? "is-room-open" : "")) : ""}`}`} ref={phoneNav.root}>
        {mobileHome && <MobileHomePanel ctx={ctx} community={community} struct={struct} marks={marks} prefs={prefs} action={member ? null : action}
          visibleChannels={visibleChannels} canIn={canIn} canRead={canRead} collapsed={collapsedCats} setCollapsed={setCollapsedCats}
          searchOpen={searchOpen} setSearchOpen={setSearchOpen} searchText={searchText} setSearchText={setSearchText}
          onOpen={(id) => { setActive(id); setView("channel"); setChatMode(true); window.scrollTo({ top: 0 }); }}
          onMenu={(id) => setMenuChannel(id)} onServerMenu={() => setSheet(true)}
          onMembers={() => setMembersSheet(true)} unreadFor={(id) => notifications.filter(n => !n.read && n.communityId === community.id && n.channel === id && (n.createdAt?.toMillis?.() || 0) > (marks.reads[`${community.id}/${id}`] || 0)).length} />}
        {mobileHome && <button type="button" className="tt-public-back tt-cm-back" onClick={onBack}><Icon name="back" size={16} /> Communities</button>}
        {!mobileHome && !isPhone && (
          <header
            className="ttv2-open-hero"
            style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined}
          >
            <div className="ttv2-open-hero-scrim" />
              <button type="button" className="ttv2-hero-back" aria-label="Back to communities" title="Back to communities" onClick={onBack}>
                <Icon name="back" size={18} stroke={2.4} />
                <span>Communities</span>
              </button>
              <div className="ttv2-open-hero-id">
                <CommunityIcon community={community} size={44} className="ttv2-open-hero-icon" />
                <div className="ttv2-open-hero-copy">
                  <h1 title={community.name}>{community.name}</h1>
                  <div className="ttv2-open-hero-pills">
                    <span>c/{community.id}</span>
                    <button type="button" className="ttv2-hero-member-pill" onClick={() => setInfoDrawerOpen(true)} title="View Community Info & Members"><Icon name="users" size={12} /> {memberCount} member{community.memberCount === 1 ? "" : "s"}</button>
                    <span>{community.visibility === "private" ? "Private" : "Public"}</span>
                    {community.token?.symbol && <span className="is-ticker">{"$" + community.token.symbol}</span>}
                  </div>
                </div>
              </div>
            <div className="ttv2-hero-top-actions">
                {onOpenRoom && (
                  <button
                    type="button"
                    className="ttv2-hero-pill-btn is-collapse-live"
                    title="Start a Voice Room for this community"
                    onClick={() => onOpenRoom({ title: community.name, coinTicker: community.token?.symbol || "", tag: "Community" })}
                  >
                    <Icon name="headphones" size={15} /><span>Voice Room</span>
                  </button>
                )}
                {onOpenLive && (
                  <button
                    type="button"
                    className="ttv2-hero-pill-btn is-live is-collapse-live"
                    title="Go Live for this community"
                    onClick={() => onOpenLive({ title: community.name, coinTicker: community.token?.symbol || "" })}
                  >
                    <Icon name="live" size={15} /><span>Go Live</span>
                  </button>
                )}
                {base.has("createInvite") && <button type="button" className="ttv2-hero-ghost is-collapse-small" onClick={invite}><Icon name="send" size={14} />{copiedInvite ? "Copied ✓" : "Invite"}</button>}
                {member && <button type="button" className="ttv2-hero-ghost is-collapse-secondary" onClick={() => setModal({ kind: "inviteDm" })}><Icon name="users" size={14} />Invite DM</button>}
                {manager && <button type="button" className="ttv2-hero-ghost is-collapse-secondary" onClick={() => { setAnnDraft(community.pinnedAnnouncement || ""); setEditingAnn(true); }}><Icon name="bookmark" size={14} />Pin Notice</button>}
                <button type="button" className="ttv2-hero-ghost is-collapse-small" onClick={() => setInfoDrawerOpen(true)} aria-label="Community info and members"><Icon name="users" size={14} />Info &amp; Members</button>
                {manager && <button type="button" className="ttv2-hero-ghost is-collapse-secondary" onClick={() => setModal({ kind: "settings" })}><Icon name="settings" size={14} />Settings</button>}
                <span className="ttv2-hero-join-slot">{action}</span>
                <CommunityMenu onPick={onMenu} prefs={prefs} extra={[
                  ["secondary", member && "Invite DM", () => setModal({ kind: "inviteDm" })],
                  ["secondary", manager && "Pin Notice", () => { setAnnDraft(community.pinnedAnnouncement || ""); setEditingAnn(true); }],
                  ["secondary", manager && "Settings", () => setModal({ kind: "settings" })],
                  ["live", onOpenRoom && "Voice Room", () => onOpenRoom({ title: community.name, coinTicker: community.token?.symbol || "", tag: "Community" })],
                  ["live", onOpenLive && "Go Live", () => onOpenLive({ title: community.name, coinTicker: community.token?.symbol || "" })],
                  ["small", base.has("createInvite") && (copiedInvite ? "Copied ✓" : "Invite"), invite],
                  ["small", "Info & Members", () => setInfoDrawerOpen(true)]
                ].filter(([, label]) => Boolean(label))} />
            </div>
          </header>
        )}
        {!mobileHome && isPhone && <div className="tt30-phome" aria-label={community.name} role="region" inert={phoneNav.open}>
          <div className="tt30-phome-banner" style={community.bannerUrl ? { backgroundImage: "url(" + JSON.stringify(community.bannerUrl) + ")" } : undefined}>
            <button type="button" className="tt30-phome-back" aria-label="Back to communities" onClick={onBack}><Icon name="back" size={21} /></button>
            <button type="button" className="tt30-phome-back tt30-phome-menu" aria-label="Community info" aria-haspopup="dialog" onClick={() => setInfoSheet(true)}><Icon name="more" size={21} stroke={2.6} /></button>
          </div>
          <div className="tt30-phome-body">
            <div className="tt30-phome-identity">
              <CommunityIcon community={community} size={52} className="tt30-phome-icon" />
              <button type="button" className="tt30-phome-name" aria-haspopup="dialog" title="Community Info & Members" onClick={() => setInfoDrawerOpen(true)}>
                <span><b>{community.name}</b><Icon name="chevron" size={17} /></span>
                <small>{memberCount} {community.memberCount === 1 ? "Member" : "Members"} · Community</small>
              </button>
            </div>
            {!member && !owner && <div className="tt30-phome-join">{action}</div>}
            {error && <p className="tt-cm-error" role="alert">{error}</p>}
            <div className="tt30-phome-searchrow">
              {phoneSearchOpen ? (
                <div className="tt30-phome-search">
                  <Icon name="search" size={17} />
                  <input type="search" autoFocus value={commSearch} onChange={e => setCommSearch(e.target.value)}
                    onKeyDown={e => { if (e.key === "Escape") endPhoneSearch(); }}
                    placeholder="Search community…" aria-label="Search in community" />
                  <button type="button" aria-label="Close search" onClick={endPhoneSearch}><Icon name="close" size={17} /></button>
                </div>
              ) : <button type="button" className="tt30-phome-search" onClick={() => setPhoneSearchOpen(true)}><Icon name="search" size={17} /><span>Search</span></button>}
              {member && base.has("createInvite") && <button type="button" className="tt30-phome-invite" onClick={invite}
                aria-label={copiedInvite ? "Invite link copied" : "Invite to community"} title={copiedInvite ? "Invite link copied" : "Invite to community"}>
                <Icon name={copiedInvite ? "check" : "send"} size={19} />
              </button>}
            </div>
            {phoneSearchOpen && searchResultsBlock}
            <button type="button" className="tt30-phome-quick" aria-haspopup="dialog" aria-expanded={phoneSheet === "quick"} onClick={() => setPhoneSheet("quick")}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m13 2-9 12h7l-1 8 9-12h-7l1-8Z" /></svg>
              <span>Quick Actions</span><small>Vote, token &amp; more</small><Icon name="chevron" size={17} />
            </button>
            <nav className="tt30-phome-views" aria-label="Community views">
              <button type="button" onClick={() => { setView("feed"); openPhone(); }}>Feed</button>
              <button type="button" onClick={() => { setView("calls"); openPhone(); }}>Alpha Calls</button>
              <button type="button" onClick={() => { setView("raids"); openPhone(); }}>Raids &amp; Pulse</button>
            </nav>
            {liveStrip}
            {announcementBanner}
            <div className="tt30-phome-roomshead"><span>Rooms</span>{canManageRooms && <button type="button" onClick={() => setModal({ kind: "channel" })}>+ Room</button>}</div>
            <div className="tt30-phone-roomlist" role="tablist" aria-label="Rooms">{phoneRooms}</div>
          </div>
        </div>}

        {mobileHome && <header className="tt-cm-header">
          <div className="tt-cm-banner" style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined} />
          <div className="tt-cm-header-row">
            <CommunityIcon community={community} size={84} className="tt-cm-header-icon" />
            <div className="tt-cm-header-copy">
              <h1>{community.name}</h1>
              <p className="tt-cm-header-meta"><span>c/{community.id}</span><span>·</span><span><b>{(community.memberCount || 0).toLocaleString()}</b> member{community.memberCount === 1 ? "" : "s"}</span><span>·</span><span>{community.visibility === "private" ? "🔒 Private" : "Public"}</span></p>
              {myRoles.length > 0 && <p className="tt-cm-myroles">{myRoles.slice(0, 4).map(id => <span key={id} className="tt-cm-rolechip" style={struct.roles[id].color ? { "--role-color": struct.roles[id].color } : undefined}><i aria-hidden="true" /><RoleIcon role={struct.roles[id]} size={12} />{struct.roles[id].name}</span>)}</p>}
            </div>
            <div className="tt-cm-header-actions">{action}</div>
          </div>
          {(community.description || community.tags?.length > 0) && <div className="tt-cm-header-about">
            {community.description && <p>{community.description}</p>}
            {community.tags?.length > 0 && <div className="tt-cm-tag-row">{community.tags.map(tag => <span key={tag} className="tt-cm-tag">#{tag}</span>)}</div>}
          </div>}
          {community.tokenMint && <div className="tt-cm-header-token"><TokenCard mint={community.tokenMint} /><HolderCheck community={community} member={member} user={user} /></div>}
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
        </header>}

        {!mobileHome && !isPhone && error && <p className="tt-cm-error tt30-desktop-error" role="alert">{error}</p>}
        {!mobileHome && !isPhone && liveStrip}
        {!mobileHome && !isPhone && announcementBanner}
        <div className="tt-cm-layout" inert={phoneEnabled && !phoneNav.open}>
          {mobileHome && <nav className="tt-cm-channels" aria-label="Channels">
            <CommunityMenu onPick={onMenu} prefs={prefs} />
            {tree}
          </nav>}
          <div className="tt-cm-main">
            <div className="tt-cm-chanbar">
              {mobileHome && <button type="button" className="tt23-iconbtn tt23-chanbar-back" aria-label="Back to channels" onClick={() => setChatMode(false)}><Icon name="back" size={20} /></button>}
              <button type="button" className="tt-cm-chanbar-pick" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-label="Choose channel">
                {view === "members" ? <b>Members</b> : channel ? <><ChannelGlyph channel={channel} /><b>{channel.name}</b></> : <b>Channels</b>}
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {view === "channel" && channel && <div className="tt-cm-chanbar-copy">
                <ChannelGlyph channel={channel} className="tt-cm-chanbar-glyph" />
                <h2>{channel.name}</h2>
                {channel.topic && <p title={channel.topic}>{channel.topic}</p>}
              </div>}
              <button type="button" className="tt-cm-chanbar-members" onClick={() => (window.matchMedia("(max-width: 750px)").matches ? setMembersSheet(true) : (setView("members"), setSheet(false)))} aria-haspopup="dialog" aria-label="Members" title="Members"><Icon name="users" size={17} /><span>{(community.memberCount || 0).toLocaleString()}</span></button>
              {view === "members" && <div className="tt-cm-chanbar-copy"><h2>Members</h2><p>{(community.memberCount || 0).toLocaleString()} in c/{community.id}</p></div>}
              <span className="tt-cm-chanbar-flags">
                {view === "channel" && channel?.slowmode > 0 && <span className="tt-cm-slowchip" title="Slowmode is on">Slowmode {slowLabel(channel.slowmode)}</span>}
                {view === "channel" && channel?.content === "nsfw" && <span className="tt-cm-chflag is-nsfw">18+</span>}
                {view === "channel" && channel && base.has("manageChannels") && <button type="button" className="tt-cm-icon-button" aria-label="Edit channel" title="Edit channel" onClick={() => setModal({ kind: "channelSettings", id: active })}>⚙</button>}
              </span>
              {canRead && visibleChannels.length > 1 && <div className="tt-cm-pills" role="tablist" aria-label="Channels">
                {visibleChannels.map(([id, ch]) => <button key={id} type="button" role="tab" aria-selected={view === "channel" && active === id} className={`tt-cm-pill ${view === "channel" && active === id ? "is-active" : ""}`} onClick={() => selectChannel(id)}><ChannelGlyph channel={ch} /><span>{ch.name}</span>{!(view === "channel" && active === id) && <MentionDot match={roomMention(id)} className="is-inline" />}</button>)}
              </div>}
            </div>
            {!mobileHome && isPhone && <div className="tt30-proom-head">
              <button type="button" className="tt30-iconbtn" aria-label="Back to community" onClick={closePhone}><Icon name="back" size={22} /></button>
              <div className="tt30-proom-title">
                <b>{view === "channel" ? (channel ? "#" + cleanRoomName(channel.name) : "Rooms") : ({ feed: "Feed", calls: "Alpha Calls", raids: "Raids & Pulse", members: "Members", paywall: "Unlock Access" }[view] || community.name)}</b>
                <small>{community.name}{view === "channel" && channel?.topic ? " · " + channel.topic : ""}</small>
              </div>
              <button type="button" className="tt30-iconbtn" aria-label="Room menu" aria-haspopup="dialog" onClick={() => setPhoneSheet("quick")}><Icon name="more" size={21} stroke={2.6} /></button>
            </div>}
            {!mobileHome && isPhone && error && <p className="tt-cm-error tt30-phone-error" role="alert">{error}</p>}
            {(mobileHome || !isPhone) && (
            <div className="ttv2-mode-tabs" role="tablist" aria-label="Community views">
              <button type="button" role="tab" aria-selected={view === "channel"} className={`ttv2-mode-tab ${view === "channel" ? "is-active" : ""}`} onClick={() => setView("channel")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
                Rooms
              </button>
              <button type="button" role="tab" aria-selected={view === "feed"} className={`ttv2-mode-tab ${view === "feed" ? "is-active" : ""}`} onClick={() => setView("feed")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="7" y1="8" x2="17" y2="8" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="7" y1="16" x2="13" y2="16" /></svg>
                Feed
              </button>
              <button type="button" role="tab" aria-selected={view === "calls"} className={`ttv2-mode-tab ${view === "calls" ? "is-active" : ""}`} onClick={() => setView("calls")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" /></svg>
                Alpha Calls
              </button>
              <button type="button" role="tab" aria-selected={view === "raids"} className={`ttv2-mode-tab ${view === "raids" ? "is-active" : ""}`} onClick={() => setView("raids")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                Raids &amp; Pulse
              </button>
              {(isPhone && !mobileHome) ? null : <label className="ttv2-comm-search">
                <Icon name="search" size={14} />
                <input
                  type="search"
                  value={commSearch}
                  onChange={e => setCommSearch(e.target.value)}
                  placeholder="Search community…"
                  aria-label="Search in community"
                />
                {commSearch && <button type="button" className="ttv2-comm-search-clear" onClick={() => setCommSearch("")} aria-label="Clear search">×</button>}
              </label>}
            </div>
            )}
            {/* Desktop: the room header (general + topic) sits BELOW the community tabs */}
            {!mobileHome && !isPhone && <div className="tt30-topbar is-subroom">
              <button type="button" className="tt30-iconbtn" aria-label="Back to communities" onClick={onBack}><Icon name="back" size={20} /></button>
              {isPhone ? <>
                <button type="button" className="tt30-topbar-id" onClick={() => setInfoSheet(true)} aria-haspopup="dialog">
                  <CommunityIcon community={community} size={34} />
                  <span><b>{community.name}</b><small>{memberCount} member{community.memberCount === 1 ? "" : "s"}{view === "channel" && channel ? ` · #${channel.name}` : view === "members" ? " · Members" : ""}</small></span>
                </button>
                {!member && !owner && <span className="tt30-topbar-action">{action}</span>}
                <button type="button" className="tt30-iconbtn" aria-label="Community info" onClick={() => setInfoSheet(true)}><Icon name="more" size={20} stroke={2.6} /></button>
              </> : <>
                <div className="tt30-topbar-room">
                  {view === "members" ? <b className="tt30-room-name">Members</b> : channel ? <><b className="tt30-room-name">{cleanRoomName(channel.name)}</b><RoomMark channel={channel} size={15} className="tt30-room-glyph" />{channel.topic && <span className="tt30-room-topic" title={channel.topic}>{channel.topic}</span>}</> : <b className="tt30-room-name">{community.name}</b>}
                  {view === "channel" && channel?.slowmode > 0 && <span className="tt-cm-slowchip" title="Slowmode is on">Slowmode {slowLabel(channel.slowmode)}</span>}
                  {view === "channel" && channel?.content === "nsfw" && <span className="tt-cm-chflag is-nsfw">18+</span>}
                  {view === "channel" && channel && canManageRooms && <button type="button" className="tt-cm-icon-button" aria-label="Edit channel" title="Edit channel" onClick={() => setModal({ kind: "channelSettings", id: active })}>⚙</button>}
                </div>
                <div className="tt30-topbar-actions">
                  {onOpenRoom && (
                    <button
                      type="button"
                      className="tt30-hero-btn ttv2-social-bridge-btn"
                      title="Start a Voice Room for this community"
                      onClick={() => onOpenRoom({ title: community.name, coinTicker: community.token?.symbol || "", tag: "Community" })}
                    >
                      <Icon name="headphones" size={15} /><span>Voice Room</span>
                    </button>
                  )}
                  {onOpenLive && (
                    <button
                      type="button"
                      className="tt30-hero-btn ttv2-social-bridge-btn is-live"
                      title="Go Live for this community"
                      onClick={() => onOpenLive({ title: community.name, coinTicker: community.token?.symbol || "" })}
                    >
                      <Icon name="live" size={15} /><span>Go Live</span>
                    </button>
                  )}
                  {action}
                  {base.has("createInvite") && <button type="button" className="tt30-hero-btn" onClick={invite}><Icon name="send" size={15} />{copiedInvite ? "Copied ✓" : "Invite link"}</button>}
                  {member && <button type="button" className="tt30-hero-btn" onClick={() => setModal({ kind: "inviteDm" })}><Icon name="users" size={15} />Invite DM</button>}
                  {manager && <button type="button" className="tt30-hero-btn" onClick={() => setModal({ kind: "settings" })}><Icon name="settings" size={15} />Settings</button>}
                  <CommunityMenu onPick={onMenu} prefs={prefs} />
                </div>
              </>}
            </div>}
            {(mobileHome || !isPhone) && searchResultsBlock}
            {(!canRead && !member && community.accessMode === "paywall") || view === "paywall" ? (
              <PaywallGateCard community={community} onUnlock={(kind) => { if (kind === "wallet_copied") setError("Payment wallet address copied to clipboard!"); else run(() => requestToJoin(user, community.id)); }} />
            ) : !canRead && !member && community.accessMode === "application" ? (
              <div className="ttv2-card" style={{ textAlign: "center", padding: 32, alignItems: "center" }}>
                <span className="ttv2-mode-badge is-app">APPLICATION ONLY</span>
                <h3 style={{ margin: "6px 0 2px" }}>{community.name} requires an application</h3>
                <p style={{ color: "var(--tt-text-muted)", margin: "0 0 12px" }}>Answer a few quick questions from the community owners to unlock rooms, feed, and alpha calls.</p>
                {myApp ? <span className="ttv2-btn">Application submitted · Pending review</span> : <button type="button" className="ttv2-btn is-primary" onClick={() => setModal({ kind: "apply" })}>Apply to Join</button>}
              </div>
            ) : view === "feed" ? (
              <CommunityFeedTab communityId={community.id} user={user} isMember={Boolean(member)} canMod={base.has("manageMessages") || base.has("pinMessages")} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} />
            ) : view === "calls" ? (
              <AlphaCallsTab communityId={community.id} user={user} isMember={Boolean(member)} canMod={base.has("manageMessages")} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} />
            ) : view === "raids" ? (
              <RaidsPulseTab communityId={community.id} user={user} isMember={Boolean(member)} canMod={base.has("manageMessages")} onOpenProfile={onOpenProfile} />
            ) : view === "members" ? (canRead ? <MembersView onOpenProfile={onOpenProfile} onManage={() => setModal({ kind: "settings", tab: "members" })} /> : <div className="tt-cm-locked"><h3>Members are private</h3><p>Join to see who's here.</p></div>)
              : active ? <Feed key={active} channelId={active} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} onBack={() => { const first = visibleChannels.find(([, ch]) => ch.content !== "nsfw"); if (first) setActive(first[0]); }} />
                : canRead ? <div className="tt-cm-empty"><h3>No channels you can see</h3><p>{base.has("manageChannels") ? "Create a channel to get started." : "Ask a mod for access."}</p>{base.has("manageChannels") && <button type="button" className="tt-button-primary" onClick={() => setModal({ kind: "channel" })}>Create channel</button>}</div>
                  : <Feed channelId="" onOpenProfile={onOpenProfile} />}
          </div>
          {!mobileHome && !isPhone && <aside className="tt30-rail" aria-label="Community rooms">
            <div className="tt30-roomlist-head"><span>Rooms</span>{canManageRooms && <button type="button" className="tt30-link" onClick={() => setModal({ kind: "channel" })}>+ Room</button>}</div>
            <div className="tt30-roomlist" role="tablist" aria-label="Rooms">
              {railRooms}
            </div>
            <RailQuickActions key={community.id}>
              {railQuick}
            </RailQuickActions>
          </aside>}
        </div>

        {!mobileHome && isPhone && phoneSheet === "quick" && (
          <PhoneCommunitySheet title="Quick Actions" onClose={() => setPhoneSheet(null)}>
            {!member && !owner && action && <div className="tt30-sheet-action">{action}</div>}
            {error && <p className="tt-cm-error" role="alert">{error}</p>}
            {railQuick}
          </PhoneCommunitySheet>
        )}

        {menuChannel && <ChannelSheet id={menuChannel} onClose={() => setMenuChannel("")} marks={marks} prefs={prefs}
          setMembershipPrefs={setMembershipPrefs}
          onNotify={() => setModal({ kind: "notify" })}
          onOpen={(id) => { setActive(id); setView("channel"); setChatMode(true); openPhone(); window.scrollTo({ top: 0 }); }} />}
        {sheet && <div className="tt-cm-sheet-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSheet(false); }}>
          <div className="tt-cm-sheet" role="dialog" aria-modal="true" aria-label="Channels" {...chanDrag}>
            <div className="tt-cm-sheet-grip" aria-hidden="true" />
            <CommunityMenu onPick={(key) => { setSheet(false); onMenu(key); }} prefs={prefs} />
            {tree}
          </div>
        </div>}

        {membersSheet && <div className="tt-cm-sheet-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setMembersSheet(false); }}>
          <div className="tt-cm-sheet tt-cm-sheet-members" role="dialog" aria-modal="true" aria-label="Members" {...memDrag}>
            <div className="tt-cm-sheet-grip" aria-hidden="true" />
            <div className="tt-cm-sheet-head"><b>Members</b><span>{(community.memberCount || 0).toLocaleString()}</span><button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={() => setMembersSheet(false)}><Icon name="close" size={16} /></button></div>
            {canRead ? <MembersView onOpenProfile={(uid) => { setMembersSheet(false); onOpenProfile?.(uid); }} onManage={() => { setMembersSheet(false); setModal({ kind: "settings", tab: "members" }); }} /> : <div className="tt-cm-locked"><span>🔒</span><h3>Members are private</h3><p>Join to see who's here.</p></div>}
          </div>
        </div>}

        {infoSheet && <div className="tt-cm-sheet-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setInfoSheet(false); }}>
          <div className="tt-cm-sheet tt30-sheet" role="dialog" aria-modal="true" aria-label={`${community.name} info`} {...infoDrag}>
            <div className="tt-cm-sheet-grip" aria-hidden="true" />
            <div className="tt30-sheet-hero" style={community.bannerUrl ? { backgroundImage: `linear-gradient(180deg, transparent, var(--tt-surface) 92%), url(${JSON.stringify(community.bannerUrl)})` } : undefined}>
              <CommunityIcon community={community} size={58} className="tt30-sheet-icon" />
              <div><b>{community.name}</b><small>c/{community.id} · {memberCount} member{community.memberCount === 1 ? "" : "s"} · {community.visibility === "private" ? "🔒 Private" : "Public"}</small></div>
              <button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={() => setInfoSheet(false)}><Icon name="close" size={16} /></button>
            </div>
            <div className="tt30-sheet-action">{action}</div>
            {community.tokenMint && <div className="tt30-sheet-token"><TokenCard mint={community.tokenMint} compact /><HolderCheck community={community} member={member} user={user} /></div>}
            {error && <p className="tt-cm-error" role="alert">{error}</p>}
            {pulse}
            <div className="tt30-sheet-menu"><CommunityMenu onPick={(key) => { setInfoSheet(false); onMenu(key); }} prefs={prefs} /></div>
          </div>
        </div>}

        {infoDrawerOpen && (
          <div className="ttv2-drawer-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setInfoDrawerOpen(false); }}>
            <aside className="ttv2-info-drawer" role="dialog" aria-modal="true" aria-label={`${community.name} info and members`}>
              <div className="ttv2-drawer-banner" style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined}>
                <button type="button" className="ttv2-drawer-close" aria-label="Close" onClick={() => setInfoDrawerOpen(false)}>
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="ttv2-drawer-body">
                <div className="ttv2-drawer-head">
                  <CommunityIcon community={community} size={60} className="ttv2-drawer-icon" />
                  <div>
                    <h2>{community.name}</h2>
                    <small>c/{community.id} · {memberCount} member{community.memberCount === 1 ? "" : "s"} · {community.visibility === "private" ? "Private" : "Public"}</small>
                  </div>
                </div>

                <div className="ttv2-drawer-actions">
                  {base.has("createInvite") && (
                    <button type="button" className="ttv2-btn is-primary is-sm" style={{ flex: 1 }} onClick={invite}>
                      <Icon name={copiedInvite ? "check" : "copy"} size={14} />
                      <span>{copiedInvite ? "Invite Link Copied ✓" : "Copy Invite Link"}</span>
                    </button>
                  )}
                  {member && (
                    <button type="button" className="ttv2-btn is-sm" onClick={() => { setInfoDrawerOpen(false); setModal({ kind: "inviteDm" }); }}>
                      <Icon name="send" size={14} />
                      <span>Invite DM</span>
                    </button>
                  )}
                </div>

                <div className="ttv2-drawer-section">
                  <h3>About</h3>
                  <p>{community.description || "Welcome to this TrenchTalk community."}</p>
                  {community.tags?.length > 0 && (
                    <div className="tt30-tags">{community.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>
                  )}
                </div>

                <div className="ttv2-drawer-section">
                  <h3>Community Rules</h3>
                  {Array.isArray(community.rules) && community.rules.length > 0 ? (
                    <ol className="ttv2-rules-list">{community.rules.map((r, i) => <li key={i}>{typeof r === "string" ? r : r.title || r.text}</li>)}</ol>
                  ) : (
                    <ol className="ttv2-rules-list">
                      <li>Be respectful to fellow trenchers — zero slurs or harassment.</li>
                      <li>Verify contract addresses before aping; alpha calls are not financial advice.</li>
                      <li>No scam links, wallet drainers, or unauthorized spam.</li>
                    </ol>
                  )}
                </div>

                <div className="ttv2-drawer-section">
                  <div className="ttv2-row" style={{ marginBottom: 8 }}>
                    <h3 style={{ margin: 0 }}>Members Directory</h3>
                    <span className="ttv2-count-pill">{memberCount}</span>
                  </div>
                  {canRead ? (
                    <MembersView
                      onOpenProfile={(uid) => { setInfoDrawerOpen(false); onOpenProfile?.(uid); }}
                      onManage={() => { setInfoDrawerOpen(false); setModal({ kind: "settings", tab: "members" }); }}
                    />
                  ) : (
                    <div className="tt-cm-locked"><h3>Members are private</h3><p>Join to see who is in this community.</p></div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}

        {modal?.kind === "settings" && <CommunitySettingsModal initialTab={modal.tab} onClose={() => setModal(null)} onDeleted={onBack} />}
        {modal?.kind === "channel" && <CreateChannelModal categoryId={modal.categoryId || ""} onClose={() => setModal(null)} onCreated={(id) => { setActive(id); setView("channel"); openPhone(); }} />}
        {modal?.kind === "category" && <CreateCategoryModal onClose={() => setModal(null)} />}
        {modal?.kind === "channelSettings" && struct.channels[modal.id] && <ChannelSettingsModal channelId={modal.id} onClose={() => setModal(null)} onDeleted={() => { setModal(null); setActive(""); }} />}
        {modal?.kind === "categorySettings" && struct.categories[modal.id] && <CategorySettingsModal categoryId={modal.id} onClose={() => setModal(null)} />}
        {modal?.kind === "notify" && <NotificationModal prefs={prefs} onClose={() => setModal(null)} />}
        {modal?.kind === "nick" && <NicknameModal onClose={() => setModal(null)} />}
        {modal?.kind === "apply" && <ApplyModal community={community} user={user} onClose={() => setModal(null)} onSubmitted={() => setMyApp({ status: "pending" })} />}
        {modal?.kind === "inviteDm" && <InviteToDmModal community={community} user={user} profile={profile} onClose={() => setModal(null)} />}
      </section>
    </CommunityCtx.Provider>
  );
}
