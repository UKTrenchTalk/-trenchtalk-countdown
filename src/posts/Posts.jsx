// out20: home feed, post cards, post detail, saved posts and profile post tabs, all live from Firestore.
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { UserAvatar, UserName, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { hasPremiumAccess, limitsFor, openPremium } from "../premium/premium.js"; // TC-46
import { uploadTieredImage } from "../premium/uploads.js"; // TC-46
import PremiumLock from "../premium/PremiumLock.jsx"; // TC-46
import { PostInsights } from "../premium/Insights.jsx"; // TC-46
import { CallCard, CallChip, CallPicker, TargetIcon } from "../premium/CallCard.jsx"; // TC-47
import { callFromCoin, detectAddress, resolveAddress } from "../premium/calls.js"; // TC-47
import { refreshCoin } from "../coins/coinData.js"; // TC-47
import { openReport } from "../admin/ReportDialog.jsx"; // out29
import { adminDeletePost, isStaffProfile } from "../admin/adminService.js"; // out29
import { safeUrl, EXTERNAL_LINK, limits, retryMessage } from "../security/guard.js";
import { cooldownMessage } from "../security/rateStamp.js";
import {
  MAX_MEDIA, MAX_REPLY, addReply, byNewest, createPost, deletePost, deleteReply, loadPosts,
  editPost, recordView, setProfilePin, toggleBookmark, toggleLike, toggleRepost, watchAuthor, watchByAuthors, watchFollowing, watchLatest, watchMine, watchPost, watchReplies, watchUserReposts,
} from "./postService.js";
import "./posts.css";
import { isIncognito } from "../privacy/incognito.js"; // TC-102
import "../privacy/incognito.css"; // TC-102
import { filterCryptoFeeds, noteMirrorAuthors, useHiddenCryptoFeeds } from "../feeds/cryptoFeeds.js"; // TC-50
import { OPEN_CRYPTO_FEEDS } from "../feeds/CryptoFeeds.jsx"; // TC-50
import { useMentionPicker } from "../mentions/MentionPicker.jsx"; // TC-104: @mentions in comments
import { resolveHandle } from "../mentions/mentionService.js"; // TC-104
import "../mentions/mentions.css"; // TC-104

const denied = (e) => /permission|denied/i.test(String(e?.code || e?.message || ""));
function ago(value) {
  const t = value?.toMillis ? value.toMillis() : null;
  if (!t) return "now";
  const d = Date.now() - t;
  if (d < 45_000) return "now";
  if (d < 3_600_000) return `${Math.max(1, Math.floor(d / 60_000))}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  if (d < 7 * 86_400_000) return `${Math.floor(d / 86_400_000)}d`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
const fullDate = (v) => (v?.toDate ? v.toDate().toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short", year: "numeric" }) : "");
const count = (n) => { const v = Number(n) || 0; if (v <= 0) return ""; if (v < 1000) return String(v); if (v < 1e6) return `${(v / 1000).toFixed(v < 1e4 ? 1 : 0).replace(/\.0$/, "")}K`; return `${(v / 1e6).toFixed(1).replace(/\.0$/, "")}M`; };

/* ---------- your likes / reposts / saves, shared by every card ---------- */
const PostsCtx = createContext(null);
export function PostsProvider({ user, profile, onOpenPost, onOpenProfile, onProfilePatch, children }) {
  const uid = user?.uid;
  const [liked, setLiked] = useState(() => new Set());
  const [reposted, setReposted] = useState(() => new Set());
  const [saved, setSaved] = useState(() => new Set());
  const [savedRows, setSavedRows] = useState([]);
  const [toast, setToast] = useState("");
  useEffect(() => watchMine(uid, "likedPosts", setLiked), [uid]);
  useEffect(() => watchMine(uid, "reposts", setReposted), [uid]);
  useEffect(() => watchMine(uid, "bookmarks", (set, list) => { setSaved(set); setSavedRows(list || []); }), [uid]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(""), 2600); return () => clearTimeout(t); }, [toast]);
  const value = useMemo(() => ({ user, profile, liked, reposted, saved, savedRows, onOpenPost, onOpenProfile, onProfilePatch, say: setToast }), [user, profile, liked, reposted, saved, savedRows, onOpenPost, onOpenProfile, onProfilePatch]);
  return (
    <PostsCtx.Provider value={value}>
      {children}
      {toast && <div className="ttp-toast" role="status">{toast}</div>}
    </PostsCtx.Provider>
  );
}
const usePosts = () => useContext(PostsCtx) || { liked: new Set(), reposted: new Set(), saved: new Set(), savedRows: [], say: () => {} };

/* ---------- text with $cashtags and links ---------- */
// TC-104: @handles in comments are highlighted mention chips (existing .tt-mention-tag styling, readable in
// every theme) and open that member's profile when tapped.
function MentionChip({ handle, me }) {
  const { onOpenProfile } = usePosts();
  const mine = Boolean(me) && handle.toLowerCase() === me;
  return (
    <button type="button" className={"tt-mention-tag ttp-mention-link" + (mine ? " is-me" : "")} aria-label={"Open @" + handle + "'s profile"}
      onClick={async (e) => {
        e.stopPropagation();
        if (!onOpenProfile) return;
        const uid = await resolveHandle(handle);
        if (uid) onOpenProfile(uid);
      }}>@{handle}</button>
  );
}
function RichText({ text, mentions = false }) {
  const { profile } = usePosts();
  const me = String(profile?.username || "").toLowerCase();
  const parts = useMemo(() => {
    const out = []; const re = /(https?:\/\/[^\s<>"]+)|(\$[A-Za-z][A-Za-z0-9]{1,9}\b)|(@[A-Za-z0-9_]{2,20})/g;
    let last = 0; let m; const s = String(text || "");
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      if (m[1]) { const url = safeUrl(m[1].replace(/[.,!?)]+$/, "")); out.push(url ? <a key={m.index} href={url} {...EXTERNAL_LINK} onClick={(e) => e.stopPropagation()}>{url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}{url.length > 48 ? "…" : ""}</a> : m[1]); }
      else if (m[3] && mentions && (m.index === 0 || /[\s(]/.test(s[m.index - 1]))) out.push(<MentionChip key={m.index} handle={m[3].slice(1)} me={me} />);
      else out.push(<span key={m.index} className={m[2] ? "ttp-cashtag" : "ttp-mention"}>{m[0]}</span>);
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  }, [text, mentions, me]);
  return <>{parts}</>;
}

function Lightbox({ src, onClose }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="ttp-lightbox" role="dialog" aria-modal="true" aria-label="Image" onClick={onClose}>
      <button type="button" className="ttp-lightbox-close" aria-label="Close image" onClick={onClose}><Icon name="close" size={22} /></button>
      <img src={src} alt="" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
export function Media({ urls }) {
  const [open, setOpen] = useState("");
  const list = (urls || []).map((u) => safeUrl(u)).filter(Boolean).slice(0, MAX_MEDIA);
  if (!list.length) return null;
  return (
    <>
      <div className={`ttp-media n${list.length}`}>
        {list.map((u) => <button type="button" key={u} className="ttp-media-item" aria-label="Open image" onClick={(e) => { e.stopPropagation(); setOpen(u); }}><img src={u} alt="" loading="lazy" decoding="async" draggable="false" /></button>)}
      </div>
      {open && <Lightbox src={open} onClose={() => setOpen("")} />}
    </>
  );
}

function InsightsIcon() { return <svg className="tt-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>; }
function PinIcon() { return <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6zM12 15v6" /></svg>; }

/* ---------- composer ---------- */
export function PostComposer({ user, profile, autoFocus = false, placeholder = "What's happening in the trenches?", onPosted, className = "", rows = 2 }) {
  const { say } = usePosts();
  const [text, setText] = useState("");
  const [media, setMedia] = useState([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const areaRef = useRef(null);
  const premium = hasPremiumAccess(useLiveProfile(user?.uid)); // TC-46
  const lim = limitsFor(premium);
  const MAX_POST = lim.postChars, MAX_MEDIA = lim.postMedia;
  // TC-47: call tracking. A pasted contract address is picked up automatically; or tag one from search.
  const [call, setCall] = useState(null); // { coin, address, auto }
  const [callBusy, setCallBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const dismissedRef = useRef("");
  const detected = premium ? detectAddress(text) : "";
  useEffect(() => {
    if (!detected || detected === dismissedRef.current || (call && (!call.auto || call.address === detected))) return undefined;
    let live = true;
    setCallBusy(true);
    const t = setTimeout(() => {
      resolveAddress(detected).then((coin) => { if (live && coin) setCall({ coin, address: detected, auto: true }); }).finally(() => { if (live) setCallBusy(false); });
    }, 450);
    return () => { live = false; clearTimeout(t); setCallBusy(false); };
  }, [detected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (call?.auto && !detected) setCall(null); }, [detected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = areaRef.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 320)}px`; }, [text]);
  async function addFiles(files) {
    setError("");
    const room = MAX_MEDIA - media.length;
    const list = [...files].slice(0, room);
    if (!list.length) { setError(premium ? `Up to ${MAX_MEDIA} images per post.` : `Up to ${MAX_MEDIA} images per post. Premium posts can have 4.`); return; }
    const gate = limits.attachment.hit(user?.uid);
    if (!gate.ok) { setError(retryMessage(gate.retryIn, "adding images")); return; }
    setUploading((n) => n + list.length);
    for (const f of list) {
      try { const url = await uploadTieredImage(f, premium); setMedia((m) => (m.length < MAX_MEDIA ? [...m, url] : m)); }
      catch (e) { setError(e?.message || "Image upload failed."); }
      finally { setUploading((n) => n - 1); }
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (!user || busy || uploading) return;
    const clean = text.trim();
    if (!clean) { setError(media.length ? "Add a caption to post your images." : ""); return; }
    const gate = limits.post.hit(user.uid);
    if (!gate.ok) { setError(retryMessage(gate.retryIn, "posting")); return; }
    setBusy(true); setError("");
    try {
      let callData = null;
      if (premium && call?.coin) { const fresh = await refreshCoin(call.coin).catch(() => call.coin); callData = callFromCoin(fresh || call.coin); }
      const id = await createPost(user, profile, { text: clean, media, premium, callData });
      setText(""); setMedia([]); setCall(null); dismissedRef.current = ""; say(callData ? `Posted · tracking $${callData.symbol}` : "Posted"); onPosted?.(id);
    }
    catch (err) { setError(denied(err) ? cooldownMessage("posting") : "Couldn't post that. Check your connection and try again."); }
    finally { setBusy(false); }
  }
  const left = MAX_POST - text.length;
  return (
    <form className={`tt-composer ttp-composer ${className}`} onSubmit={submit}>
      <div className="tt-composer-main">
        <UserAvatar uid={user?.uid} fallback={profile} size={44} />
        <textarea ref={areaRef} placeholder={placeholder} value={text} rows={rows} autoFocus={autoFocus} maxLength={MAX_POST}
          onChange={(e) => { setText(e.target.value); if (error) setError(""); }}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") submit(e); }}
          onPaste={(e) => { const f = [...(e.clipboardData?.files || [])].filter((x) => x.type.startsWith("image/")); if (f.length) { e.preventDefault(); addFiles(f); } }} />
      </div>
      {(media.length > 0 || uploading > 0) && (
        <div className={`ttp-composer-media n${media.length + uploading}`}>
          {media.map((u) => <div key={u} className="ttp-composer-thumb"><img src={u} alt="" /><button type="button" aria-label="Remove image" onClick={() => setMedia((m) => m.filter((x) => x !== u))}><Icon name="close" size={14} stroke={2.6} /></button></div>)}
          {Array.from({ length: uploading }).map((_, i) => <div key={`u${i}`} className="ttp-composer-thumb is-loading" aria-label="Uploading image"><span className="ttp-spinner" /></div>)}
        </div>
      )}
      {picker && <CallPicker onClose={() => setPicker(false)} onPick={(coin) => { setPicker(false); setCall({ coin, address: coin.mint, auto: false }); }} />}
      {(call || (callBusy && detected)) && !picker && <CallChip coin={call?.coin} loading={!call} onRemove={call ? () => { dismissedRef.current = detected; setCall(null); } : undefined} />}
      {error && <p className="ttp-error" role="alert">{error}</p>}
      {isIncognito(useLiveProfile(user?.uid)) && (text.length > 0 || media.length > 0) && <p className="tt-incog-compose-note">Incognito Mode is on. Your profile is hidden, but posts still show your name.</p>}
      <div className="tt-composer-footer">
        <div className="tt-composer-tools">
          <button type="button" className="tt-composer-tool" title="Add images" aria-label="Add images" disabled={media.length + uploading >= MAX_MEDIA} onClick={() => fileRef.current?.click()}><Icon name="image" size={19} /></button>
          <button type="button" className="tt-composer-tool" title="Add emoji" aria-label="Add emoji" onClick={() => setText((t) => (t + " 🚀").slice(0, MAX_POST))}><Icon name="smile" size={19} /></button>
          <button type="button" className="tt-composer-tool" title="Tag a coin" aria-label="Tag a coin" onClick={() => { setText((t) => (t && !/\s$/.test(t) ? `${t} $` : `${t}$`)); setTimeout(() => areaRef.current?.focus(), 0); }}><span className="ttp-tool-dollar">$</span></button>
          <button type="button" className={`tt-composer-tool ttpm-calltool ${call ? "is-on" : ""}`} title={premium ? "Track a coin call" : "Call tracking (Premium)"} aria-label="Track a coin call"
            onClick={() => { if (!premium) { openPremium(); return; } setPicker((v) => !v); }}><TargetIcon size={18} />{!premium && <span className="ttpm-tool-lock" aria-hidden="true" />}</button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => { addFiles(e.target.files || []); e.target.value = ""; }} />
        </div>
        {!premium && text.length > MAX_POST - 150 && <PremiumLock small interactive label="2,000 chars" />}
        {text.length > 0 && <span className={`tt-composer-count ${left < 100 ? "is-near" : ""}`}>{left < 100 ? left : `${text.length}/${MAX_POST}`}</span>}
        <button type="submit" disabled={!text.trim() || busy || uploading > 0}>{busy ? "Posting…" : "Post"}</button>
      </div>
    </form>
  );
}

/* ---------- a post ---------- */
function Action({ icon, label, n, active, tone, onClick, disabled }) {
  return (
    <button type="button" className={`ttp-action ${tone} ${active ? "is-active" : ""}`} aria-label={label} aria-pressed={active ?? undefined} title={label} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick?.(e); }}>
      <span className="ttp-action-icon">{icon}</span>{n !== undefined && <span className="ttp-action-n">{count(n)}</span>}
    </button>
  );
}
const ReplyBubbleIcon = () => <svg className="tt-icon" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4c-4.7 0-8.5 3.1-8.5 7 0 1.9.9 3.6 2.4 4.8L5 20l4.1-1.8c.9.3 1.9.4 2.9.4 4.7 0 8.5-3.1 8.5-7s-3.8-7.6-8.5-7.6Z" /></svg>;
const Heart = ({ on }) => <svg className="tt-icon" width="19" height="19" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-9.2-9.4C1.6 7.2 3.8 4 7.2 4c2 0 3.5 1.1 4.8 2.8C13.3 5.1 14.8 4 16.8 4c3.4 0 5.6 3.2 4.4 6.6C19.5 15.4 12 20 12 20Z" /></svg>;
const RepostIcon = () => <svg className="tt-icon" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3M18 7v5M6 17v-5" /></svg>;
const ShareIcon = () => <svg className="tt-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7" /></svg>;
const BookmarkIcon = ({ on }) => <svg className="tt-icon" width="18" height="18" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 3.5h11V21L12 17l-5.5 4V3.5Z" /></svg>;

export const PostCard = memo(function PostCard({ post, detail = false, repostedBy = "", pinned = false }) {
  const { user, profile, liked, reposted, saved, onOpenPost, onOpenProfile, onProfilePatch, say } = usePosts();
  const isPinned = Boolean(profile?.pinnedPostId) && profile.pinnedPostId === post.id;
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState("");
  const isLiked = liked.has(post.id), isReposted = reposted.has(post.id), isSaved = saved.has(post.id);
  const mine = user?.uid && post.authorUid === user.uid;
  const meLive = useLiveProfile(user?.uid);
  const staff = isStaffProfile(user?.uid, meLive.verified); // out29
  const premium = hasPremiumAccess(meLive); // TC-46
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [insights, setInsights] = useState(false);
  const cardRef = useRef(null);
  // TC-46: count a view once the card has been on screen for a moment (feeds Premium Insights).
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !user?.uid || post.authorUid === user.uid || typeof IntersectionObserver === "undefined") return undefined;
    let t = null;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) t = setTimeout(() => { recordView(post, user.uid); io.disconnect(); }, 900);
      else clearTimeout(t);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [post.id, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = detail ? undefined : () => onOpenPost?.(post.id);
  const author = { displayName: post.authorName, username: post.authorUsername, avatarUrl: post.authorAvatarUrl };
  const run = (key, fn) => async () => {
    if (!user) { say("Log in to do that."); return; }
    if (busy) return;
    setBusy(key);
    try { await fn(); } catch (e) { say(denied(e) ? "That didn't go through. Try again in a moment." : "Couldn't reach TrenchTalk. Try again."); }
    finally { setBusy(""); }
  };
  async function share() {
    const url = `${window.location.origin}/?page=post&id=${encodeURIComponent(post.id)}`;
    try { if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) { await navigator.share({ title: "TrenchTalk", text: String(post.text || "").slice(0, 100), url }); return; } } catch { return; }
    try { await navigator.clipboard.writeText(url); say("Link copied"); } catch { say(url); }
  }
  return (
    <article ref={cardRef} className={`ttp-card ${detail ? "is-detail" : ""} ${open ? "is-clickable" : ""} ${menu ? "is-menu-open" : ""}`} onClick={open}
      role={open ? "link" : undefined} tabIndex={open ? 0 : undefined} onKeyDown={open ? (e) => { if (e.key === "Enter" && e.target === e.currentTarget) open(); } : undefined}>
      {pinned && <div className="ttp-reposted ttp-pinned"><PinIcon /> Pinned</div>}
      {repostedBy && <div className="ttp-reposted"><RepostIcon /> {repostedBy}</div>}
      <div className="ttp-row">
        <UserAvatar uid={post.authorUid} fallback={author} size={detail ? 48 : 44} onClick={onOpenProfile ? () => onOpenProfile(post.authorUid) : undefined} />
        <div className="ttp-main">
          <header className="ttp-head">
            <UserName uid={post.authorUid} fallback={author} badge handle={!detail} onClick={onOpenProfile ? () => onOpenProfile(post.authorUid) : undefined} />
            {!detail && <span className="ttp-dot" aria-hidden="true">·</span>}
            {!detail && <time className="ttp-time" title={fullDate(post.createdAt)}>{ago(post.createdAt)}</time>}
            <div className="ttp-menu-wrap">
              <button type="button" className="ttp-more" aria-label="Post options" aria-expanded={menu} onClick={(e) => { e.stopPropagation(); setMenu((m) => !m); setConfirm(false); }}><Icon name="more" size={18} /></button>
              {menu && (
                <>
                  <div className="ttp-menu-scrim" onClick={(e) => { e.stopPropagation(); setMenu(false); }} />
                  <div className="ttp-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); share(); }}><ShareIcon /> Copy link</button>
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); run("save", () => toggleBookmark(user, post, isSaved).then(() => say(isSaved ? "Removed from Saved" : "Saved")))(); }}><BookmarkIcon on={isSaved} /> {isSaved ? "Remove from Saved" : "Save post"}</button>
                    {mine && <button type="button" role="menuitem" onClick={() => { setMenu(false); if (!premium && !isPinned) { openPremium(); return; } run("pin", () => setProfilePin(user.uid, isPinned ? "" : post.id).then((id) => { onProfilePatch?.({ pinnedPostId: id }); say(id ? "Pinned to your profile" : "Unpinned from your profile"); }))(); }}><PinIcon /> {isPinned ? "Unpin from profile" : "Pin to profile"}{!premium && !isPinned && <PremiumLock small />}</button>}
                    {mine && <button type="button" role="menuitem" onClick={() => { setMenu(false); if (!premium) { openPremium(); return; } setDraft(post.text || ""); setEditing(true); }}><Icon name="pen" size={18} /> Edit post{!premium && <PremiumLock small />}</button>}
                    {mine && <button type="button" role="menuitem" onClick={() => { setMenu(false); setInsights(true); }}><InsightsIcon /> Post insights{!premium && <PremiumLock small />}</button>}
                    {mine && !confirm && <button type="button" role="menuitem" className="is-danger" onClick={() => setConfirm(true)}><Icon name="trash" size={18} /> Delete post</button>}
                    {mine && confirm && <button type="button" role="menuitem" className="is-danger is-confirm" onClick={() => { setMenu(false); run("delete", () => deletePost(post.id).then(() => say("Post deleted")))(); }}><Icon name="trash" size={18} /> Tap again to delete</button>}
                    {!mine && user && <button type="button" role="menuitem" onClick={() => { setMenu(false); openReport({ targetType: "post", targetId: post.id, targetUid: post.authorUid, preview: String(post.text || "").slice(0, 200), label: String(post.text || "").slice(0, 120) || "Post" }); }}><Icon name="flag" size={18} /> Report post</button>}
                    {!mine && staff && !confirm && <button type="button" role="menuitem" className="is-danger" onClick={() => setConfirm(true)}><Icon name="shield" size={18} /> Delete post (admin)</button>}
                    {!mine && staff && confirm && <button type="button" role="menuitem" className="is-danger is-confirm" onClick={() => { setMenu(false); run("delete", () => adminDeletePost(user.uid, { targetType: "post", targetId: post.id, targetUid: post.authorUid, preview: String(post.text || "").slice(0, 200) }).then(() => say("Post deleted")))(); }}><Icon name="shield" size={18} /> Tap again to delete</button>}
                  </div>
                </>
              )}
            </div>
          </header>
          {detail && post.authorUsername && <div className="ttp-handle">@{post.authorUsername}</div>}
          {editing ? (
            <div className="ttp-edit" onClick={(e) => e.stopPropagation()}>
              <textarea value={draft} maxLength={2000} rows={4} autoFocus onChange={(e) => setDraft(e.target.value)} aria-label="Edit post" />
              <div className="ttp-edit-row">
                <span className="ttp-edit-count">{draft.length}/2000</span>
                <button type="button" className="tt-button-ghost" onClick={() => setEditing(false)}>Cancel</button>
                <button type="button" className="ttp-edit-save" disabled={!draft.trim() || busy === "edit"} onClick={run("edit", () => editPost(post, draft).then(() => { setEditing(false); say("Post updated"); }))}>{busy === "edit" ? "Saving…" : "Save"}</button>
              </div>
            </div>
          ) : <div className="ttp-body tt-post-body"><RichText text={post.text} />{post.edited && <span className="ttp-edited"> (edited)</span>}</div>}
          <Media urls={post.media} />
          {post.callData?.address && <CallCard call={post.callData} />}
          {detail && <div className="ttp-detail-time">{fullDate(post.createdAt)}</div>}
          <footer className="ttp-actions">
            <Action tone="reply" label="Reply" n={post.replyCount} icon={<ReplyBubbleIcon />} onClick={() => (detail ? document.querySelector(".ttp-reply-box textarea")?.focus() : onOpenPost?.(post.id, { reply: true }))} />
            <Action tone="repost" label={isReposted ? "Undo repost" : "Repost"} n={post.repostCount} active={isReposted} disabled={busy === "repost"} icon={<RepostIcon />} onClick={run("repost", () => toggleRepost(user, post, isReposted).then(() => say(isReposted ? "Repost removed" : "Reposted to your profile")))} />
            <Action tone="like" label={isLiked ? "Unlike" : "Like"} n={post.likeCount} active={isLiked} disabled={busy === "like"} icon={<Heart on={isLiked} />} onClick={run("like", () => toggleLike(user, post, isLiked))} />
            <Action tone="save" label={isSaved ? "Remove from Saved" : "Save"} active={isSaved} icon={<BookmarkIcon on={isSaved} />} onClick={run("save", () => toggleBookmark(user, post, isSaved).then(() => say(isSaved ? "Removed from Saved" : "Saved")))} />
            <Action tone="share" label="Share" icon={<ShareIcon />} onClick={share} />
            {mine && <Action tone="insights" label="Post insights" n={post.viewCount} icon={<InsightsIcon />} onClick={() => setInsights(true)} />}
          </footer>
        </div>
      </div>
      {insights && <PostInsights post={post} premium={premium} onClose={() => setInsights(false)} />}
    </article>
  );
});

function Skeleton({ n = 3 }) {
  return <div className="ttp-skeletons" aria-busy="true" aria-label="Loading posts">{Array.from({ length: n }).map((_, i) => <div className="ttp-skel" key={i}><span className="a" /><div><span className="l1" /><span className="l2" /><span className="l3" /></div></div>)}</div>;
}
export function PostList({ posts, loading, error, empty, onRetry, pinnedId = "" }) {
  if (loading && !posts.length) return <Skeleton />;
  if (error && !posts.length) return (
    <div className="ttp-state"><strong>Couldn't load posts.</strong><span>Check your connection and try again.</span>{onRetry && <button type="button" className="tt-button-ghost" onClick={onRetry}>Retry</button>}</div>
  );
  if (!posts.length) return empty || null;
  return <div className="ttp-list">{posts.map((p) => <PostCard key={p.id} post={p} repostedBy={p.__repostedBy || ""} pinned={Boolean(pinnedId) && p.id === pinnedId} />)}</div>;
}

/* ---------- home feed ---------- */
// TC-113: tiny in-memory snapshot cache so returning to Home renders immediately with zero skeleton flash.
let _homeCache = { uid: "", latest: null, following: null, follow: null };
if (typeof window !== "undefined") {
  window.addEventListener("tt-account-changed", () => { _homeCache = { uid: "", latest: null, following: null, follow: null }; });
}
export function HomeFeed({ user, tab, emptyForYou, emptyFollowing }) {
  const uid = user?.uid || "";
  const warm = _homeCache.uid === uid ? _homeCache : null;
  const [latest, setLatest] = useState(() => warm?.latest ? { posts: warm.latest, loading: false, error: null } : { posts: [], loading: true, error: null });
  const [following, setFollowing] = useState(() => warm?.following ?? null);
  const [follow, setFollow] = useState(() => warm?.follow ? { posts: warm.follow, loading: false, error: null } : { posts: [], loading: true, error: null });
  const [reload, setReload] = useState(0);
  useEffect(() => watchLatest((posts, error) => {
    if (!error) _homeCache = { ..._homeCache, uid, latest: posts };
    setLatest({ posts, loading: false, error });
  }), [reload, uid]);
  useEffect(() => watchFollowing(user?.uid, (list) => {
    _homeCache = { ..._homeCache, uid, following: list };
    setFollowing(list);
  }), [user?.uid, uid]);
  const key = (following || []).slice().sort().join(",");
  useEffect(() => {
    if (tab !== "following" || following === null) return undefined;
    setFollow((f) => (f.posts.length ? f : { ...f, loading: true }));
    return watchByAuthors([...(following || []), user?.uid], (posts, error) => {
      if (!error) _homeCache = { ..._homeCache, uid, follow: posts };
      setFollow({ posts, loading: false, error });
    });
  }, [tab, key, user?.uid, uid, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const hidden = useHiddenCryptoFeeds(user?.uid);
  useEffect(() => { noteMirrorAuthors(latest.posts); }, [latest.posts]);
  useEffect(() => { noteMirrorAuthors(follow.posts); }, [follow.posts]);
  const s = tab === "following" ? follow : latest;
  const posts = useMemo(() => filterCryptoFeeds(s.posts, hidden), [s.posts, hidden]);
  // TC-50: everything loaded is a mirrored crypto post the member hid.
  const filteredOut = !s.loading && !posts.length && s.posts.length > 0;
  const empty = filteredOut ? (
    <div className="ttp-state tt-cf-feed-empty">
      <strong>Your crypto feeds are hidden.</strong>
      <span>Turn some crypto accounts back on to see their posts here.</span>
      <button type="button" className="tt-button-primary" onClick={() => window.dispatchEvent(new Event(OPEN_CRYPTO_FEEDS))}>Choose crypto feeds</button>
    </div>
  ) : (tab === "following" ? emptyFollowing : emptyForYou);
  return <PostList posts={posts} loading={s.loading} error={s.error} empty={empty} onRetry={() => setReload((n) => n + 1)} />;
}

/* ---------- one post + replies (TC-104: @mentions + replies to replies) ---------- */
const msOf = (v) => (v?.toMillis ? v.toMillis() : typeof v === "number" ? v : 0);
/** Group flat replies into threads: roots (no parent, or parent gone) + every descendant under its root comment. */
function buildThreads(replies) {
  const byId = new Map(replies.map((r) => [r.id, r]));
  const rootOf = (r) => {
    let cur = r; const seen = new Set([r.id]);
    while (cur?.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) { seen.add(cur.parentId); cur = byId.get(cur.parentId); }
    return cur?.id || r.id;
  };
  const roots = []; const kids = new Map();
  for (const r of replies) {
    const root = r.parentId ? rootOf(r) : r.id;
    if (root === r.id) roots.push(r);
    else { if (!kids.has(root)) kids.set(root, []); kids.get(root).push(r); }
  }
  for (const list of kids.values()) list.sort((a, b) => msOf(a.createdAt) - msOf(b.createdAt));
  return { roots, kids, byId };
}

function ReplyRow({ reply, post, byId, nested = false, onReply }) {
  const { user, onOpenProfile, say } = usePosts();
  const canDelete = user?.uid && (reply.authorUid === user.uid || post.authorUid === user.uid);
  const [confirm, setConfirm] = useState(false);
  const author = useLiveProfile(reply.authorUid);
  // A reply to another reply (not directly to the root comment) says who it answers.
  const toReply = nested && reply.replyToId && reply.replyToId !== reply.parentId;
  const target = toReply ? byId.get(reply.replyToId) : null;
  const targetLive = useLiveProfile(toReply ? (reply.replyToUid || target?.authorUid || "") : "");
  const targetHandle = toReply ? (targetLive?.username || reply.replyToHandle || "") : "";
  return (
    <div className={`ttp-reply ${nested ? "is-nested" : ""}`}>
      <UserAvatar uid={reply.authorUid} size={nested ? 30 : 36} onClick={onOpenProfile ? () => onOpenProfile(reply.authorUid) : undefined} />
      <div className="ttp-reply-main">
        <div className="ttp-head"><UserName uid={reply.authorUid} badge handle onClick={onOpenProfile ? () => onOpenProfile(reply.authorUid) : undefined} /><span className="ttp-dot">·</span><time className="ttp-time">{ago(reply.createdAt)}</time>
          {canDelete && <button type="button" className={`ttp-reply-del ${confirm ? "is-confirm" : ""}`} aria-label={confirm ? "Confirm delete reply" : "Delete reply"} onClick={() => { if (!confirm) { setConfirm(true); setTimeout(() => setConfirm(false), 3000); return; } deleteReply(post.id, reply.id).catch(() => say("Couldn't delete that reply.")); }}>{confirm ? "Delete?" : <Icon name="trash" size={15} />}</button>}
        </div>
        {toReply && (
          <div className="ttp-reply-to">↳ Replying to {targetHandle
            ? <button type="button" className="tt-mention-tag ttp-mention-link" onClick={() => (reply.replyToUid || target?.authorUid) && onOpenProfile?.(reply.replyToUid || target?.authorUid)}>@{targetHandle}</button>
            : <span>a reply</span>}</div>
        )}
        <div className="ttp-body"><RichText text={reply.text} mentions /></div>
        {user && onReply && <button type="button" className="ttp-reply-btn" onClick={() => onReply(reply, author?.username || "")}><ReplyBubbleIcon /> Reply</button>}
      </div>
    </div>
  );
}

function Thread({ root, kids, byId, post, expanded, onReply }) {
  const [open, setOpen] = useState(false);
  const show = open || expanded || kids.length <= 1;
  return (
    <div className="ttp-thread">
      <ReplyRow reply={root} post={post} byId={byId} onReply={onReply} />
      {kids.length > 0 && (
        <div className="ttp-thread-kids">
          {show ? kids.map((k) => <ReplyRow key={k.id} reply={k} post={post} byId={byId} nested onReply={onReply} />) : (
            <button type="button" className="ttp-thread-toggle" aria-expanded="false" onClick={() => setOpen(true)}><span className="ttp-thread-line" aria-hidden="true" />View {kids.length} replies</button>
          )}
          {show && kids.length > 1 && open && !expanded && (
            <button type="button" className="ttp-thread-toggle is-hide" aria-expanded="true" onClick={() => setOpen(false)}><span className="ttp-thread-line" aria-hidden="true" />Hide replies</button>
          )}
        </div>
      )}
    </div>
  );
}

function ReplyBox({ post, autoFocus, target, onCancelTarget, onSent, registerFocus }) {
  const { user, profile, say } = usePosts();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const mention = useMentionPicker({ value: text, onChange: setText, inputRef, selfUid: user?.uid || "" });
  useEffect(() => { registerFocus?.(() => { const el = inputRef.current; if (!el) return; el.focus(); try { el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ignore */ } }); }, [registerFocus]);
  useEffect(() => { const el = inputRef.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 140)}px`; }, [text]);
  async function send(e) {
    e?.preventDefault?.();
    if (!text.trim() || busy || !user) return;
    const gate = limits.message.hit(user.uid);
    if (!gate.ok) { say(retryMessage(gate.retryIn, "replying")); return; }
    setBusy(true);
    try { await addReply(user, post, text, target, profile); setText(""); onSent?.(target); }
    catch (err) { say(denied(err) ? cooldownMessage("replying") : "Couldn't send your reply."); }
    finally { setBusy(false); }
  }
  return (
    <div className="ttp-reply-wrap">
      {target && (
        <div className="ttp-replying" role="status">
          <span>Replying to <b>@{target.replyToHandle || "member"}</b></span>
          <button type="button" className="ttp-replying-x" aria-label="Cancel replying" onClick={onCancelTarget}><Icon name="close" size={13} stroke={2.6} /></button>
        </div>
      )}
      <form className="ttp-reply-box" onSubmit={send}>
        <UserAvatar uid={user?.uid} fallback={profile} size={36} />
        <textarea ref={inputRef} rows={1} placeholder={target ? `Reply to @${target.replyToHandle || "member"}` : "Post your reply"} value={text} maxLength={MAX_REPLY} autoFocus={autoFocus}
          onChange={(e) => setText(e.target.value)} onSelect={mention.onSelect} onClick={mention.onSelect} onKeyUp={mention.onSelect}
          onKeyDown={(e) => { if (mention.onKeyDown(e)) return; if (e.key === "Escape" && target) { onCancelTarget?.(); return; } if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(hover: hover)").matches) send(e); }} />
        <button type="submit" disabled={!text.trim() || busy} aria-label="Send reply"><Icon name="send" size={17} /><span>Reply</span></button>
      </form>
      {mention.picker}
    </div>
  );
}
export function PostDetail({ postId, focusReply = false, onBack }) {
  const { user, say } = usePosts();
  const [post, setPost] = useState(undefined);
  const [replies, setReplies] = useState([]);
  const [target, setTarget] = useState(null); // { parentId, replyToId, replyToUid, replyToHandle }
  const [expanded, setExpanded] = useState(() => new Set());
  const focusRef = useRef(null);
  useEffect(() => { setPost(undefined); setTarget(null); setExpanded(new Set()); return watchPost(postId, (p) => setPost(p)); }, [postId]);
  useEffect(() => { try { window.scrollTo({ top: 0 }); } catch { /* ignore */ } }, [postId]);
  useEffect(() => watchReplies(postId, setReplies), [postId]);
  const { roots, kids, byId } = useMemo(() => buildThreads(replies), [replies]);
  const registerFocus = useMemo(() => (fn) => { focusRef.current = fn; }, []);
  function startReply(reply, handle) {
    if (!user) { say("Log in to reply."); return; }
    // Keep every nested reply under the root comment of its thread.
    let root = reply; const seen = new Set([reply.id]);
    while (root.parentId && byId.has(root.parentId) && !seen.has(root.parentId)) { seen.add(root.parentId); root = byId.get(root.parentId); }
    setTarget({ parentId: root.id, replyToId: reply.id, replyToUid: reply.authorUid || "", replyToHandle: handle || "" });
    setTimeout(() => focusRef.current?.(), 0);
  }
  function sent(t) {
    if (t?.parentId) setExpanded((s) => new Set(s).add(t.parentId));
    setTarget(null);
  }
  return (
    <section className="ttp-detail">
      <header className="ttp-detail-bar">
        <button type="button" className="ttp-back" onClick={onBack} aria-label="Back"><Icon name="back" size={20} /></button>
        <h1>Post</h1>
      </header>
      {post === undefined ? <Skeleton n={1} /> : post === null ? (
        <div className="ttp-state"><strong>This post isn't available.</strong><span>It may have been deleted.</span><button type="button" className="tt-button-ghost" onClick={onBack}>Go back</button></div>
      ) : (
        <>
          <PostCard post={post} detail />
          <ReplyBox post={post} autoFocus={focusReply} target={target} onCancelTarget={() => setTarget(null)} onSent={sent} registerFocus={registerFocus} />
          <div className="ttp-replies" aria-label="Replies">
            {roots.length ? roots.map((r) => <Thread key={r.id} root={r} kids={kids.get(r.id) || []} byId={byId} post={post} expanded={expanded.has(r.id)} onReply={startReply} />) : <p className="ttp-noreplies">No replies yet. Start the conversation.</p>}
          </div>
        </>
      )}
    </section>
  );
}

/* ---------- saved + profile tabs ---------- */
function useResolved(ids) {
  const [state, setState] = useState({ posts: [], loading: true });
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    if (!ids.length) { setState({ posts: [], loading: false }); return undefined; }
    loadPosts(ids).then((posts) => { if (live) setState({ posts, loading: false }); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
export function SavedPosts({ empty }) {
  const { savedRows } = usePosts();
  const ids = useMemo(() => (savedRows || []).map((r) => r.id), [savedRows]);
  const { posts, loading } = useResolved(ids);
  return <PostList posts={posts} loading={loading && ids.length > 0} empty={empty} />;
}
export function ProfilePosts({ uid, empty, onCount, pinnedId: rawPin = "" }) {
  // TC-46: pinned posts are a Premium perk; a lapsed member's pin just stops showing.
  const pinnedId = hasPremiumAccess(useLiveProfile(uid)) ? rawPin : "";
  const [s, setS] = useState({ posts: [], loading: true, error: null });
  useEffect(() => watchAuthor(uid, (posts, error) => setS({ posts: posts.sort(byNewest), loading: false, error })), [uid]);
  useEffect(() => { if (!s.loading) onCount?.(s.posts.length); }, [s.loading, s.posts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const ordered = useMemo(() => {
    if (!pinnedId) return s.posts;
    const top = s.posts.find((p) => p.id === pinnedId);
    return top ? [top, ...s.posts.filter((p) => p.id !== pinnedId)] : s.posts;
  }, [s.posts, pinnedId]);
  return <div className="ttp-profile-list"><PostList posts={ordered} loading={s.loading} error={s.error} empty={empty} pinnedId={pinnedId} /></div>;
}
export function ProfileReposts({ uid, empty }) {
  const [ids, setIds] = useState(null);
  useEffect(() => watchUserReposts(uid, setIds), [uid]);
  const { posts, loading } = useResolved(ids || []);
  return <div className="ttp-profile-list"><PostList posts={posts} loading={ids === null || loading} empty={empty} /></div>;
}
/** Post count for a profile header (same query as the Posts tab, so they agree). */
export function useAuthorPostCount(uid) {
  const [n, setN] = useState(null);
  useEffect(() => { setN(null); if (!uid) return undefined; return watchAuthor(uid, (posts) => setN(posts.length)); }, [uid]);
  return n;
}
