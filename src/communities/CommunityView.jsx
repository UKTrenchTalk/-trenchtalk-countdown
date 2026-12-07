// One community: header, channels, feed (posts, likes, replies, pins), members,
// moderation and settings. Discord-style channel rail on desktop, tabs on phone.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { UserAvatar, UserName, useLiveProfile, profileName } from "../profiles/liveProfiles.jsx";
import CommunityForm from "./CommunityForm.jsx";
import { CommunityIcon } from "./CommunityIcon.jsx";
import {
  CHANNELS, MAX_IMAGES, MAX_POST, MAX_REPLY, addReply, approveRequest, cancelRequest, createPost, declineRequest,
  deleteCommunity, deletePost, deleteReply, extractMint, isStaff, joinCommunity, leaveCommunity, listBans, listMembers,
  listPosts, listRequests, listStaff, notify, removeMember, requestToJoin, setHolder, setPinned, setRole, toggleLike,
  unban, updateCommunitySettings, uploadPostImage, watchBan, watchCommunity, watchLiked, watchMembership, watchNewestPosts,
  watchPinned, watchReplies, watchRequest
} from "./communityService.js";
import { connectForAddress, detectWallets, formatUsd, tokenBalance, tokenInfo } from "./tokenGate.js";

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
const ROLE_LABEL = { owner: "Owner", mod: "Mod" };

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
function RichText({ text }) {
  const parts = String(text || "").split(/([1-9A-HJ-NP-Za-km-z]{32,44})/g);
  return <p className="tt-cm-post-text">{parts.map((part, index) => index % 2
    ? <a key={index} className="tt-cm-ca" href={`https://solscan.io/token/${part}`} target="_blank" rel="noreferrer">{short(part)}</a>
    : <span key={index}>{part}</span>)}</p>;
}

/* ---------- replies ---------- */
function Replies({ user, community, post, member, staff, onOpenProfile, profile }) {
  const [replies, setReplies] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => watchReplies(community.id, post.id, setReplies), [community.id, post.id]);
  const canReply = Boolean(member);
  async function send(event) {
    event.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true); setError("");
    try {
      await addReply(user, community.id, post, value);
      setText("");
      notify(user, post.authorUid, { type: "community_reply", communityId: community.id, communityName: community.name, postId: post.id, text: value, fromName: profile?.displayName });
    } catch (replyError) { setError(replyError?.code === "permission-denied" ? "Join the community to reply." : "Couldn't send that reply."); }
    finally { setBusy(false); }
  }
  return (
    <div className="tt-cm-replies">
      {replies === null ? <div className="tt-cm-skel-line" /> : replies.map(reply => (
        <div className="tt-cm-reply" key={reply.id}>
          <UserAvatar uid={reply.authorUid} size={28} onClick={() => onOpenProfile?.(reply.authorUid)} />
          <div className="tt-cm-reply-body">
            <div className="tt-cm-reply-meta"><UserName uid={reply.authorUid} onClick={() => onOpenProfile?.(reply.authorUid)} />{staff[reply.authorUid] && <span className={`tt-cm-role is-${staff[reply.authorUid]}`}>{ROLE_LABEL[staff[reply.authorUid]]}</span>}<time>{timeAgo(reply.createdAt)}</time>
              {(reply.authorUid === user.uid || isStaff(member?.role)) && <button type="button" className="tt-cm-reply-delete" aria-label="Delete reply" title="Delete reply" onClick={() => deleteReply(community.id, post.id, reply.id).catch(() => {})}><Icon name="trash" size={13} /></button>}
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
      ) : <p className="tt-cm-muted">Join to reply.</p>}
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
    </div>
  );
}

/* ---------- post ---------- */
const PostCard = memo(function PostCard({ user, profile, community, post, member, staff, onOpenProfile, onModerateUser }) {
  const [liked, setLiked] = useState(false);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(false);
  const staffMe = isStaff(member?.role);
  useEffect(() => watchLiked(community.id, post.id, user.uid, setLiked), [community.id, post.id, user.uid]);
  async function like() {
    if (!member || pending) return;
    setPending(true);
    try {
      await toggleLike(user, community.id, post, liked);
      if (!liked) notify(user, post.authorUid, { type: "community_like", communityId: community.id, communityName: community.name, postId: post.id, text: post.text?.slice(0, 80), fromName: profile?.displayName });
    } catch (error) { console.warn("Like failed", error?.code); }
    finally { setPending(false); }
  }
  const authorRole = staff[post.authorUid];
  const canDelete = post.authorUid === user.uid || staffMe;
  return (
    <article className={`tt-cm-post ${post.pinned ? "is-pinned" : ""}`}>
      <UserAvatar uid={post.authorUid} size={42} onClick={() => onOpenProfile?.(post.authorUid)} />
      <div className="tt-cm-post-body">
        <header className="tt-cm-post-meta">
          <UserName uid={post.authorUid} badge onClick={() => onOpenProfile?.(post.authorUid)} />
          {authorRole && <span className={`tt-cm-role is-${authorRole}`}>{ROLE_LABEL[authorRole]}</span>}
          <time>{timeAgo(post.createdAt)}</time>
          {post.pinned && <span className="tt-cm-pin-label"><Icon name="bookmark" size={12} /> Pinned</span>}
          {(canDelete || staffMe) && (
            <div className="tt-cm-post-menu">
              <button type="button" className="tt-cm-icon-button" aria-label="Post options" aria-expanded={menu} onClick={() => setMenu(value => !value)}><Icon name="more" size={18} stroke={3} /></button>
              {menu && <div className="tt-cm-menu" role="menu" onMouseLeave={() => setMenu(false)}>
                {staffMe && <button type="button" role="menuitem" onClick={() => { setMenu(false); setPinned(user, community.id, post.id, !post.pinned).catch(() => {}); }}>{post.pinned ? "Unpin post" : "Pin post"}</button>}
                {canDelete && <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); if (window.confirm("Delete this post?")) deletePost(community.id, post.id).catch(() => {}); }}>Delete post</button>}
                {staffMe && post.authorUid !== user.uid && authorRole !== "owner" && (member.role === "owner" || !authorRole) && <>
                  <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); onModerateUser(post.authorUid, false); }}>Kick author</button>
                  <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); onModerateUser(post.authorUid, true); }}>Ban author</button>
                </>}
              </div>}
            </div>
          )}
        </header>
        {post.text && <RichText text={post.text} />}
        {post.imageUrls?.length > 0 && <div className={`tt-cm-images n${post.imageUrls.length}`}>{post.imageUrls.map(url => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt="" loading="lazy" /></a>)}</div>}
        {post.coinMint && <TokenCard mint={post.coinMint} compact />}
        <footer className="tt-cm-post-actions">
          <button type="button" className={liked ? "is-liked" : ""} disabled={!member} title={member ? (liked ? "Unlike" : "Like") : "Join to like"} onClick={like} aria-pressed={liked}>
            <svg viewBox="0 0 24 24" width="17" height="17" fill={liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.8 1.3-1.7 2.9-2.8 4.9-2.8 3.5 0 5.6 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" /></svg>
            <span>{post.likeCount || 0}</span>
          </button>
          <button type="button" className={open ? "is-open" : ""} onClick={() => setOpen(value => !value)} aria-expanded={open}>
            <Icon name="reply" size={16} /><span>{post.replyCount || 0}</span>
          </button>
        </footer>
        {open && <Replies user={user} profile={profile} community={community} post={post} member={member} staff={staff} onOpenProfile={onOpenProfile} />}
      </div>
    </article>
  );
});

/* ---------- composer ---------- */
function PostComposer({ user, profile, community, channel, onPosted }) {
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const mint = extractMint(text);
  async function addImage(file) {
    if (!file || images.length >= MAX_IMAGES) return;
    setUploading(true); setError("");
    try { const url = await uploadPostImage(file); setImages(list => [...list, url].slice(0, MAX_IMAGES)); }
    catch (uploadError) { setError(uploadError.message); }
    finally { setUploading(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if ((!text.trim() && !images.length) || busy) return;
    setBusy(true); setError("");
    try {
      await createPost(user, community.id, { channel, text: text.trim(), imageUrls: images, coinMint: mint });
      setText(""); setImages([]); onPosted?.();
    } catch (postError) { setError(postError?.code === "permission-denied" ? "You can't post here." : "Couldn't post. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <form className="tt-cm-composer" onSubmit={submit}>
      <UserAvatar uid={user.uid} fallback={profile} size={40} />
      <div className="tt-cm-composer-main">
        <textarea value={text} onChange={e => setText(e.target.value)} maxLength={MAX_POST} rows={2}
          placeholder={channel === "announcements" ? "Post an announcement…" : `Share something with c/${community.id}… paste a CA to attach a price card`}
          onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); }} aria-label="Write a post" />
        {images.length > 0 && <div className="tt-cm-composer-images">{images.map(url => <span key={url}><img src={url} alt="" /><button type="button" aria-label="Remove image" onClick={() => setImages(list => list.filter(item => item !== url))}>×</button></span>)}</div>}
        {mint && <TokenCard mint={mint} compact />}
        <div className="tt-cm-composer-bar">
          <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => { addImage(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="tt-cm-icon-button" title={`Add image (up to ${MAX_IMAGES}, 8 MB each)`} aria-label="Add image" disabled={uploading || images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>{uploading ? <span className="ttdm-spinner" /> : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-4.8-4.8L7 19.5" /></svg>}</button>
          <span className="tt-cm-count">{text.length > MAX_POST - 200 ? `${MAX_POST - text.length}` : ""}</span>
          <button type="submit" className="tt-button-primary tt-cm-post-button" disabled={busy || uploading || (!text.trim() && !images.length)}>{busy ? "Posting…" : "Post"}</button>
        </div>
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
      </div>
    </form>
  );
}

/* ---------- feed ---------- */
function Feed({ user, profile, community, channel, member, staff, onOpenProfile, onModerateUser, canRead }) {
  const [latest, setLatest] = useState(null);
  const latestCursor = useRef(null);
  const [older, setOlder] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pinned, setPinnedPosts] = useState([]);
  useEffect(() => {
    if (!canRead) return undefined;
    setLatest(null); setOlder([]); setCursor(null); setDone(false);
    return watchNewestPosts(community.id, channel, (items, last) => { setLatest(items); latestCursor.current = last; });
  }, [community.id, channel, canRead]);
  useEffect(() => (canRead && channel === "general" ? watchPinned(community.id, setPinnedPosts) : (setPinnedPosts([]), undefined)), [community.id, channel, canRead]);
  const posts = useMemo(() => {
    const seen = new Set();
    return [...(latest || []), ...older].filter(post => (seen.has(post.id) ? false : seen.add(post.id)));
  }, [latest, older]);
  async function more() {
    setLoadingMore(true);
    try {
      const page = await listPosts(community.id, channel, cursor || latestCursor.current);
      setOlder(list => [...list, ...page.items]); setCursor(page.cursor); setDone(page.done);
    } catch (error) { console.warn(error); setDone(true); }
    finally { setLoadingMore(false); }
  }
  const channelInfo = CHANNELS.find(item => item.id === channel);
  const canPost = member && (!channelInfo?.modOnly || isStaff(member.role));
  if (!canRead) return <div className="tt-cm-locked"><span>🔒</span><h3>This community is private</h3><p>Request to join. Once a mod approves you, you'll see its posts and members.</p></div>;
  return (
    <div className="tt-cm-feed">
      {canPost ? <PostComposer user={user} profile={profile} community={community} channel={channel} /> : (
        <div className="tt-cm-composer-locked">{!member ? "Join the community to post." : "Only the owner and mods can post in #announcements."}</div>
      )}
      {pinned.length > 0 && <section className="tt-cm-pinned" aria-label="Pinned posts">
        <h4><Icon name="bookmark" size={13} /> Pinned</h4>
        {pinned.map(post => <PostCard key={`pin-${post.id}`} user={user} profile={profile} community={community} post={post} member={member} staff={staff} onOpenProfile={onOpenProfile} onModerateUser={onModerateUser} />)}
      </section>}
      {latest === null ? <div className="tt-cm-skel-post" /> : posts.length === 0 ? (
        <div className="tt-cm-empty"><span>{channel === "announcements" ? "📣" : "💬"}</span><h3>{channel === "announcements" ? "No announcements yet" : "No posts yet"}</h3><p>{canPost ? "Kick things off: say gm, drop a chart or paste a CA." : channel === "announcements" ? "Mods will post updates here." : "Be the first once you've joined."}</p></div>
      ) : posts.filter(post => channel !== "general" || !post.pinned).map(post => (
        <PostCard key={post.id} user={user} profile={profile} community={community} post={post} member={member} staff={staff} onOpenProfile={onOpenProfile} onModerateUser={onModerateUser} />
      ))}
      {posts.length >= 15 && !done && <button type="button" className="tt-cm-more" disabled={loadingMore} onClick={more}>{loadingMore ? "Loading…" : "Load older posts"}</button>}
    </div>
  );
}

/* ---------- members ---------- */
function MemberRow({ row, me, community, user, onOpenProfile, onChanged }) {
  const live = useLiveProfile(row.uid);
  const [busy, setBusy] = useState(false);
  const iAmOwner = me?.role === "owner";
  const canModerate = row.uid !== user.uid && row.role !== "owner" && (iAmOwner || (me?.role === "mod" && row.role === "member"));
  async function act(fn) { setBusy(true); try { await fn(); onChanged?.(); } catch (error) { window.alert(error?.code === "permission-denied" ? "You don't have permission to do that." : "That didn't work."); } finally { setBusy(false); } }
  return (
    <div className="tt-cm-member">
      <UserAvatar uid={row.uid} size={38} onClick={() => onOpenProfile?.(row.uid)} />
      <div className="tt-cm-member-copy">
        <span className="tt-cm-member-name"><UserName uid={row.uid} onClick={() => onOpenProfile?.(row.uid)} />{row.role !== "member" && <span className={`tt-cm-role is-${row.role}`}>{ROLE_LABEL[row.role]}</span>}{row.holder && <span className="tt-cm-role is-holder" title="Verified token holder">Holder</span>}</span>
        <small>{live.username ? `@${live.username}` : "Member"}</small>
      </div>
      {canModerate && <div className="tt-cm-member-actions">
        {iAmOwner && <button type="button" disabled={busy} onClick={() => act(() => setRole(community.id, row.uid, row.role === "mod" ? "member" : "mod"))}>{row.role === "mod" ? "Remove mod" : "Make mod"}</button>}
        <button type="button" disabled={busy} onClick={() => window.confirm(`Kick ${profileName(live)}?`) && act(() => removeMember(user, community.id, row.uid))}>Kick</button>
        <button type="button" className="danger" disabled={busy} onClick={() => window.confirm(`Ban ${profileName(live)}? They won't be able to rejoin.`) && act(() => removeMember(user, community.id, row.uid, { ban: true }))}>Ban</button>
      </div>}
    </div>
  );
}

function Members({ community, me, user, onOpenProfile, staffList, reloadStaff }) {
  const [rows, setRows] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  const load = useCallback(async (reset = false) => {
    const page = await listMembers(community.id, reset ? null : cursor).catch(() => ({ items: [], cursor: null, done: true }));
    setRows(list => reset ? page.items : [...(list || []), ...page.items]); setCursor(page.cursor); setDone(page.done);
  }, [community.id, cursor]);
  useEffect(() => { load(true); }, [community.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => { load(true); reloadStaff(); };
  const regular = (rows || []).filter(row => row.role === "member");
  return (
    <div className="tt-cm-members">
      <h4>Staff — {staffList.length}</h4>
      {staffList.sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : 0)).map(row => <MemberRow key={row.uid} row={row} me={me} community={community} user={user} onOpenProfile={onOpenProfile} onChanged={refresh} />)}
      <h4>Members — {Math.max(0, (community.memberCount || 0) - staffList.length)}</h4>
      {rows === null ? <div className="tt-cm-skel-line" /> : regular.length === 0 ? <p className="tt-cm-muted">No other members yet. Share c/{community.id} to grow it.</p> :
        regular.map(row => <MemberRow key={row.uid} row={row} me={me} community={community} user={user} onOpenProfile={onOpenProfile} onChanged={refresh} />)}
      {!done && rows && <button type="button" className="tt-cm-more" onClick={() => load(false)}>Load more</button>}
    </div>
  );
}

/* ---------- settings ---------- */
function Settings({ community, me, user, onDeleted, onOpenProfile }) {
  const [saved, setSaved] = useState(false);
  const [requests, setRequests] = useState([]);
  const [bans, setBans] = useState([]);
  const reload = useCallback(() => {
    if (community.visibility === "private") listRequests(community.id).then(setRequests).catch(() => setRequests([]));
    listBans(community.id).then(setBans).catch(() => setBans([]));
  }, [community.id, community.visibility]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <div className="tt-cm-settings">
      {community.visibility === "private" && <section className="tt-cm-panel">
        <h3>Join requests <span>{requests.length}</span></h3>
        {requests.length === 0 ? <p className="tt-cm-muted">No pending requests.</p> : requests.map(item => (
          <div className="tt-cm-member" key={item.uid}>
            <UserAvatar uid={item.uid} size={36} onClick={() => onOpenProfile?.(item.uid)} />
            <div className="tt-cm-member-copy"><UserName uid={item.uid} handle onClick={() => onOpenProfile?.(item.uid)} />{item.note && <small>“{item.note}”</small>}</div>
            <div className="tt-cm-member-actions">
              <button type="button" onClick={() => approveRequest(community.id, item.uid).then(reload).catch(() => window.alert("Couldn't approve."))}>Approve</button>
              <button type="button" className="danger" onClick={() => declineRequest(community.id, item.uid).then(reload).catch(() => {})}>Decline</button>
            </div>
          </div>
        ))}
      </section>}
      <section className="tt-cm-panel">
        <h3>Community settings</h3>
        <CommunityForm initial={community} isOwner={me?.role === "owner"} submitLabel={saved ? "Saved ✓" : "Save changes"} busyLabel="Saving…"
          onSubmit={async (form) => { await updateCommunitySettings(community.id, form); setSaved(true); setTimeout(() => setSaved(false), 1800); }} />
      </section>
      <section className="tt-cm-panel">
        <h3>Banned <span>{bans.length}</span></h3>
        {bans.length === 0 ? <p className="tt-cm-muted">Nobody is banned.</p> : bans.map(item => (
          <div className="tt-cm-member" key={item.uid}>
            <UserAvatar uid={item.uid} size={34} />
            <div className="tt-cm-member-copy"><UserName uid={item.uid} handle />{item.reason && <small>{item.reason}</small>}</div>
            <div className="tt-cm-member-actions"><button type="button" onClick={() => unban(community.id, item.uid).then(reload).catch(() => {})}>Unban</button></div>
          </div>
        ))}
      </section>
      {me?.role === "owner" && <section className="tt-cm-panel is-danger">
        <h3>Danger zone</h3>
        <p className="tt-cm-muted">Deleting removes the community for everyone. This can't be undone.</p>
        <button type="button" className="tt-cm-danger-button" onClick={async () => {
          if (window.prompt(`Type ${community.id} to delete this community`) !== community.id) return;
          try { await deleteCommunity(community.id); onDeleted?.(); } catch { window.alert("Couldn't delete the community."); }
        }}>Delete community</button>
      </section>}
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

/* ---------- page ---------- */
export default function CommunityView({ user, profile, communityId, onBack, onOpenProfile }) {
  const [community, setCommunity] = useState(undefined);
  const [member, setMember] = useState(undefined);
  const [banned, setBanned] = useState(false);
  const [requested, setRequested] = useState(false);
  const [tab, setTab] = useState("general");
  const [staffList, setStaffList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { setTab("general"); return watchCommunity(communityId, setCommunity, () => setCommunity(null)); }, [communityId]);
  useEffect(() => watchMembership(communityId, user.uid, setMember), [communityId, user.uid]);
  useEffect(() => watchBan(communityId, user.uid, setBanned), [communityId, user.uid]);
  useEffect(() => watchRequest(communityId, user.uid, setRequested), [communityId, user.uid]);
  const canRead = community && (community.visibility !== "private" || Boolean(member));
  const reloadStaff = useCallback(() => { if (canRead) listStaff(communityId).then(setStaffList).catch(() => setStaffList([])); }, [communityId, canRead]);
  useEffect(() => { reloadStaff(); }, [reloadStaff, member?.role]);
  const staff = useMemo(() => Object.fromEntries(staffList.map(row => [row.uid, row.role])), [staffList]);

  if (community === undefined) return <section className="tt-cm-page"><div className="tt-cm-skel-header" /></section>;
  if (community === null) return (
    <section className="tt-cm-page"><div className="tt-cm-empty"><span>🕳️</span><h3>Community not found</h3><p>It may have been deleted or the link is wrong.</p><button type="button" className="tt-button-primary" onClick={onBack}>Back to communities</button></div></section>
  );

  const staffMe = isStaff(member?.role);
  async function run(fn) { setBusy(true); setError(""); try { await fn(); } catch (runError) { console.error(runError); setError(runError?.code === "permission-denied" ? (banned ? "You're banned from this community." : "You don't have permission to do that.") : "Something went wrong. Try again."); } finally { setBusy(false); } }
  const moderateUser = (uid, ban) => {
    if (!window.confirm(ban ? "Ban this member? They won't be able to rejoin." : "Kick this member?")) return;
    run(async () => { await removeMember(user, community.id, uid, { ban }); reloadStaff(); });
  };

  let action;
  if (member?.role === "owner") action = <span className="tt-cm-owner-chip">You own this</span>;
  else if (member) action = <button type="button" className="tt-cm-join is-joined" disabled={busy} onClick={() => window.confirm(`Leave c/${community.id}?`) && run(() => leaveCommunity(user, community.id))}><span className="when-idle">Joined</span><span className="when-hover">Leave</span></button>;
  else if (banned) action = <span className="tt-cm-owner-chip is-danger">Banned</span>;
  else if (community.visibility === "private") action = requested
    ? <button type="button" className="tt-cm-join is-joined" disabled={busy} onClick={() => run(() => cancelRequest(user, community.id))}>Requested</button>
    : <button type="button" className="tt-cm-join" disabled={busy} onClick={() => run(() => requestToJoin(user, community.id))}>Request to join</button>;
  else action = <button type="button" className="tt-cm-join" disabled={busy} onClick={() => run(() => joinCommunity(user, community.id))}>Join</button>;

  const tabs = [
    ...CHANNELS.map(channel => ({ id: channel.id, label: `# ${channel.label}`, hint: channel.description, lock: channel.modOnly })),
    { id: "members", label: "Members", count: community.memberCount || 0 },
    ...(staffMe ? [{ id: "settings", label: "Settings" }] : [])
  ];

  return (
    <section className="tt-cm-page tt-cm-view">
      <button type="button" className="tt-public-back tt-cm-back" onClick={onBack}><Icon name="back" size={16} /> Communities</button>
      <header className="tt-cm-header">
        <div className="tt-cm-banner" style={community.bannerUrl ? { backgroundImage: `url(${JSON.stringify(community.bannerUrl)})` } : undefined} />
        <div className="tt-cm-header-row">
          <CommunityIcon community={community} size={84} className="tt-cm-header-icon" />
          <div className="tt-cm-header-copy">
            <h1>{community.name}</h1>
            <p className="tt-cm-header-meta"><span>c/{community.id}</span><span>·</span><span><b>{(community.memberCount || 0).toLocaleString()}</b> member{community.memberCount === 1 ? "" : "s"}</span><span>·</span><span>{community.visibility === "private" ? "🔒 Private" : "Public"}</span></p>
          </div>
          <div className="tt-cm-header-actions">{action}</div>
        </div>
        {(community.description || community.tags?.length > 0) && <div className="tt-cm-header-about">
          {community.description && <p>{community.description}</p>}
          {community.tags?.length > 0 && <div className="tt-cm-tag-row">{community.tags.map(tag => <span key={tag} className="tt-cm-tag">#{tag}</span>)}</div>}
        </div>}
        {community.tokenMint && <div className="tt-cm-header-token"><TokenCard mint={community.tokenMint} /><HolderCheck community={community} member={member} user={user} /></div>}
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
      </header>

      <div className="tt-cm-layout">
        <nav className="tt-cm-channels" aria-label="Channels">
          <span className="tt-cm-channels-label">CHANNELS</span>
          {tabs.map(item => (
            <button key={item.id} type="button" className={tab === item.id ? "active" : ""} aria-current={tab === item.id ? "page" : undefined} onClick={() => setTab(item.id)} title={item.hint}>
              <span>{item.label}</span>{item.lock && <i title="Mods post here">🔒</i>}{item.count != null && <em>{item.count}</em>}
            </button>
          ))}
        </nav>
        <div className="tt-cm-main">
          {(tab === "general" || tab === "announcements") && <Feed key={tab} user={user} profile={profile} community={community} channel={tab} member={member} staff={staff} onOpenProfile={onOpenProfile} onModerateUser={moderateUser} canRead={canRead} />}
          {tab === "members" && (canRead ? <Members community={community} me={member} user={user} onOpenProfile={onOpenProfile} staffList={staffList} reloadStaff={reloadStaff} /> : <div className="tt-cm-locked"><span>🔒</span><h3>Members are private</h3><p>Join to see who's here.</p></div>)}
          {tab === "settings" && staffMe && <Settings community={community} me={member} user={user} onOpenProfile={onOpenProfile} onDeleted={onBack} />}
        </div>
      </div>
    </section>
  );
}
