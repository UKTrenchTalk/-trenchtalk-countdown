// Direct messages (TC-44 rebuild of the chat view).
// Performance: the newest PAGE messages are live (one listener per conversation, ordered newest-first, so long
// chats show their latest messages), older history loads in pages as you scroll up with the scroll position kept.
// Rows are memoised and keep their identity across snapshots, so a new message, the presence clock, typing or
// the composer never re-render the whole history. Read receipts / unread clears only write when needed.
// Looks: grouped bubbles with in-bubble times and sent/seen ticks, day separators, send animation, a full-screen
// image viewer, and a photo-gallery picker with previews, removal and on-device compression before upload.
import SwipeRow from "./SwipeToReply.jsx"; // TC-55: swipe right on a message to reply
import { forwardRef, lazy, memo, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy,
  query, serverTimestamp, setDoc, startAfter, updateDoc, where, increment, writeBatch, arrayUnion
} from "firebase/firestore";
import { db } from "../firebase.js";
import { pushFor } from "../notifications/notifyServer.js"; // out16
import Icon from "./Icon.jsx";
import { isIncognito } from "../privacy/incognito.js"; // TC-102
import ImageViewer from "./ImageViewer.jsx";
import MessageMenu from "./MessageMenu.jsx";
import { cloudinaryVariant, imageDims, prepareImage, stripHash, withDims } from "./imageTools.js";
import { UserAvatar, UserName, getCachedProfile, useLiveProfile, profileName, subscribeProfile } from "../profiles/liveProfiles.jsx";
import { presenceLabel, isOnline } from "../presence25.js";
import { cleanText, limits, retryMessage, safeUrl } from "../security/guard.js";
import { addRateStamp, cooldownMessage } from "../security/rateStamp.js";
import { guardHuman } from "../security/suspicion.js";
import "../messages44.css";
import { useMentionPicker, renderMentions } from "../mentions/MentionPicker.jsx"; // TC-54
import { dispatchMentions, markMentionsRead, useUnreadMentions } from "../mentions/mentionService.js";
import { GroupSvg, MoneySvg, NativeGroupBadge, SettingsSvg } from "./ChatIcons.jsx";
const GroupInfoModal = lazy(() => import("./ChatExtras.jsx").then(m => ({ default: m.GroupInfoModal })));
const SendMoneyModal = lazy(() => import("./ChatExtras.jsx").then(m => ({ default: m.SendMoneyModal })));
const TransferCard = lazy(() => import("./ChatExtras.jsx").then(m => ({ default: m.TransferCard })));
const InviteCard = lazy(() => import("./ChatExtras.jsx").then(m => ({ default: m.InviteCard })));
import { REACTION_LABELS } from "./ReactionIcons.jsx";
import { uploadProfileImage } from "../Services/cloudinaryService.js";
import { checkWithYapMod, isYapModError } from "../yap/yapMod.js"; // TC-121
import { VoiceNoteBubble, VoiceRecorderBar, isVoiceMessage, encodeVoiceMeta } from "./VoiceNoteBubble.jsx";
import { MessageCoinCards } from "./MessageCoinCard.jsx";

const MAX_MESSAGE_LENGTH = 2000;

const CLOUDINARY_CLOUD_NAME = "uv53gojj";
const CLOUDINARY_UPLOAD_PRESET = "trenchtalk_uploads";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PHOTOS = 6;
const PAGE = 40;
const DM_GAP_MS = 350; // firestore.rules: 300 ms between DM writes
const EMOJIS = ["👍", "❤️", "😂", "🔥", "👀", "🎉"];
const QUICK_REACTIONS = ["👍", "😂", "🔥"];
const LONG_PRESS_MS = 500;
const PICKER_EMOJIS = ["😂", "🤣", "😭", "💀", "🔥", "🚀", "📈", "📉", "💎", "🙌", "👀", "🫡", "😎", "🤝", "❤️", "👍", "🎉", "🤡", "🐸", "🌙"];
const GROUP_WINDOW_MS = 2 * 60 * 1000;
const FILE_ACCEPT = "video/*,.pdf,.doc,.docx,.txt,.csv,.zip,.ppt,.pptx,.xls,.xlsx,image/*";

function toMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}
function dayLabel(ms) {
  const date = new Date(ms);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
function fullStamp(value) {
  const ms = toMillis(value);
  if (!ms) return "";
  const label = dayLabel(ms);
  const time = new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return label === "Today" || label === "Yesterday" ? `${label} at ${time}` : `${new Date(ms).toLocaleDateString()} ${time}`;
}
function listTime(value) {
  const ms = toMillis(value);
  if (!ms) return "";
  const diff = Date.now() - ms;
  if (diff < 60000) return "now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
  if (new Date(ms).toDateString() === new Date().toDateString()) return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (diff < 6 * 86400000) return new Date(ms).toLocaleDateString([], { weekday: "short" });
  return new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" });
}

function stamp(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
// Avatars and names resolve LIVE from publicProfiles/{uid}; the copies saved on
// inbox/message docs are only a fallback while the profile loads.
function Avatar({ contact, uid, size = "normal", onOpen }) {
  const id = uid || contact?.uid;
  const px = size === "large" ? 76 : 40;
  return <UserAvatar uid={id} fallback={contact} size={px} className={`ttdm-avatar-live ${size}`} onClick={onOpen && id ? () => onOpen(id) : undefined} />;
}
function usePresenceClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  return now;
}

function PresenceDot({ uid }) {
  const live = useLiveProfile(uid);
  if (isIncognito(live)) return null; // TC-102
  if (!isOnline(live?.lastActive, presenceNowShared())) return null;
  return <i className="tt25-online-dot" title="Online" aria-label="Online" />;
}
function presenceNowShared() { return Math.floor(Date.now() / 30000) * 30000; }

function LiveName({ uid, fallback }) {
  return profileName(useLiveProfile(uid, fallback));
}
function fileKind(file) {
  if (file?.type?.startsWith("image/")) return "image";
  if (file?.type?.startsWith("video/")) return "video";
  return "file";
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const msgTime = (m) => toMillis(m.createdAt) || 0;
const byTime = (a, b) => (msgTime(a) - msgTime(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// Cheap fingerprint of what a row shows, so unchanged messages keep the same object (and memoised row).
const sig = (m) => `${msgTime(m)}|${m.text || ""}|${m.edited ? 1 : 0}|${m.deleted ? 1 : 0}|${m.attachment?.url || ""}|${m.reactions ? JSON.stringify(m.reactions) : ""}|${(m.readBy || []).join(",")}|${m.replyTo?.id || ""}`;
const PHONE_QUERY = "(max-width: 750px)";
function useIsPhone() {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia?.(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE_QUERY);
    if (!mq) return undefined;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return phone;
}
function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}
const dimCache = new Map(); // url -> natural ratio learnt on first load (old uploads without #tt=WxH)

// Upload with progress (fetch can't report upload progress).
function uploadToCloudinary(file, kind, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    form.append("upload_preset", CLOUDINARY_UPLOAD_PRESET); // the preset places uploads in the trenchtalk folder
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${kind === "image" ? "image" : "auto"}/upload`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText || "{}"); } catch { /* not json */ }
      if (xhr.status >= 200 && xhr.status < 300 && body.secure_url) resolve(body);
      else reject(new Error(body.error?.message || "Cloudinary could not upload this file."));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.send(form);
  });
}

// ---- one chat image: reserved box (no jumps), small Cloudinary variant, tap to open the viewer ----
const ChatImage = memo(function ChatImage({ message, onOpen }) {
  const url = message.attachment?.url || "";
  const dims = imageDims(url) || message.localDims || null;
  // Box mode is fixed at mount so a loaded image can never change the row's height (no scroll jumps):
  // known size -> exact aspect box; unknown (older uploads) -> fixed height, only the width adapts.
  const learntAtMount = useRef(dimCache.get(url) || 0);
  const [ratio, setRatio] = useState(() => (dims ? dims.w / dims.h : learntAtMount.current || 0));
  const phone = typeof window !== "undefined" && window.innerWidth <= 750;
  const maxW = phone ? 260 : 340, maxH = phone ? 320 : 360, fixedH = 220;
  let style;
  if (dims || learntAtMount.current) {
    const r = Math.min(2.4, Math.max(0.5, dims ? dims.w / dims.h : learntAtMount.current));
    const w = Math.min(maxW, maxH * r, dims?.w || 4000);
    style = { width: Math.round(w), maxWidth: "100%", aspectRatio: `${r}` };
  } else {
    const r = Math.min(2.4, Math.max(0.6, ratio || 1.2));
    style = { width: Math.round(Math.min(maxW, fixedH * r)), maxWidth: "100%", height: fixedH };
  }
  const src = message.localUrl || cloudinaryVariant(url, 720);
  return (
    <button type="button" className={`ttdm-img ${message.optimistic ? "is-uploading" : ""}`} style={style} aria-label={`Open image ${message.attachment?.name || ""}`.trim()}
      onClick={(e) => { if (!message.optimistic) onOpen(message.id, e.currentTarget.getBoundingClientRect()); }}>
      <img src={src} alt={message.attachment?.name || "Image"} loading="lazy" decoding="async" draggable="false"
        onLoad={(e) => { const im = e.currentTarget; if (!dims && im.naturalWidth && !message.localUrl) { const r = im.naturalWidth / im.naturalHeight; if (!dimCache.has(url)) dimCache.set(url, r); if (!learntAtMount.current) setRatio(r); } im.classList.add("is-loaded"); }}
        onError={(e) => { const raw = url.split("#")[0]; if (raw && e.currentTarget.src !== raw && !message.localUrl) e.currentTarget.src = raw; }} />
      {message.optimistic && <span className="ttdm-img-progress" style={{ "--p": message.progress || 0 }} aria-hidden="true"><i /></span>}
    </button>
  );
});

function Ticks({ state }) {
  if (state === "sending") return <svg className="ttdm-tick is-sending" viewBox="0 0 16 16" width="13" height="13" aria-label="Sending"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 4.5V8l2.2 1.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;
  if (state === "seen") return <svg className="ttdm-tick is-seen" viewBox="0 0 20 16" width="17" height="13" aria-label="Seen"><path d="M1.5 8.5l3.5 3.5 7-8M8.5 12l7-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  return <svg className="ttdm-tick" viewBox="0 0 16 16" width="13" height="13" aria-label="Sent"><path d="M2.5 8.5l3.5 3.5 7.5-8.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function EditBox({ message, onSave, onCancel }) {
  const [value, setValue] = useState(message.text || "");
  return <div className="ttdm-edit-box">
    <input autoFocus value={value} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") onSave(message, value); if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }} aria-label="Edit message" />
    <div><span>Enter to save · Esc to cancel</span><button type="button" onClick={onCancel}>Cancel</button><button type="button" className="is-primary" onClick={() => onSave(message, value)}>Save</button></div>
  </div>;
}

// ---- one message row (memoised: only re-renders when its own message / flags change) ----
// Group chat "Seen by": names resolve live; 1-2 names inline, "3+" with a tooltip listing everyone.
function SeenByName({ uid }) {
  return <>{profileName(useLiveProfile(uid))}</>;
}
function SeenBy({ uids }) {
  const key = uids.join(",");
  const [, bump] = useState(0);
  useEffect(() => {
    if (uids.length <= 2) return undefined;
    const unsubs = key.split(",").map(uid => subscribeProfile(uid, () => bump(v => v + 1)));
    return () => unsubs.forEach(u => u && u());
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!uids.length) return null;
  if (uids.length > 2) {
    const all = uids.map(uid => profileName(getCachedProfile(uid) || {})).join(", ");
    return <small className="ttdm-seen-by is-many" title={all} tabIndex={0} aria-label={`Seen by ${all}`}>Seen by {uids.length}+<span className="ttdm-seen-tip" role="tooltip">{all}</span></small>;
  }
  return <small className="ttdm-seen-by">Seen by <SeenByName uid={uids[0]} />{uids[1] && <>, <SeenByName uid={uids[1]} /></>}</small>;
}

// "Who is typing": 1 -> "A is typing…", 2 -> "A and B are typing…", 3+ -> "A, B and N others are typing…".
function typingLabel(names) {
  if (names.length === 1) return <><b>{names[0]}</b> is typing…</>;
  if (names.length === 2) return <><b>{names[0]}</b> and <b>{names[1]}</b> are typing…</>;
  const others = names.length - 2;
  return <><b>{names[0]}</b>, <b>{names[1]}</b> and <b>{others} other{others === 1 ? "" : "s"}</b> are typing…</>;
}

const MessageRow = memo(function MessageRow({ message, mine, start, end, status, showStatusLabel, editing, quotedUid, peerUid, meUid, peer, me, actions, group, seenBy = "", isPinned = false, isSearchMatch = false, isSearchActive = false }) {
  if (message.type === "system") {
    return <div className="ttdm-system-row" data-id={message.id}><span>{message.text}</span></div>;
  }
  const isTransfer = message.type === "transfer" && Boolean(message.transferId);
  const pastedCommunityMatch = !message.deleted && typeof message.text === "string"
    ? message.text.match(/https?:\/\/(?:www\.)?trenchtalk\.live\/(?:\?[^\s]*[?&]c=|c\/)([a-z0-9_-]+)/i)
    : null;
  const isInvite = (message.type === "invite" && Boolean(message.inviteId || message.communityId)) || Boolean(pastedCommunityMatch);
  const inviteMessage = pastedCommunityMatch && message.type !== "invite"
    ? { ...message, type: "invite", inviteKind: "community", inviteId: pastedCommunityMatch[1].toLowerCase() }
    : message;
  const isRichCard = isTransfer || isInvite;
  const senderUid = message.senderUid || (mine ? meUid : peerUid);
  const isImage = message.type === "image" && (safeUrl(message.attachment?.url) || message.localUrl) && !message.deleted;
  const isVoice = isVoiceMessage(message);
  const hasText = Boolean(message.text) && !message.deleted;
  const reactions = message.reactions ? Object.entries(message.reactions).filter(([, ids]) => ids?.length) : [];
  const fallback = mine ? me : { ...peer, displayName: message.senderName || peer.displayName, avatarUrl: message.senderAvatarUrl || peer.avatarUrl };
  const meta = <span className="ttdm-meta" title={fullStamp(message.createdAt)}>
    {message.edited && !message.deleted && <span className="ttdm-edited">edited</span>}
    <time>{message.optimistic ? "" : stamp(message.createdAt)}</time>
    {mine && !message.deleted && <Ticks state={status} />}
  </span>;
  const onlyMedia = isImage && !hasText && !message.replyTo;
  return <SwipeRow as="article" data-msg-id={message.id} onReply={() => actions.reply(message)} disabled={Boolean(message.deleted || message.optimistic || editing)}
    className={`ttdm-row ${mine ? "mine" : "theirs"} ${start ? "is-start" : ""} ${end ? "is-end" : ""} ${message.optimistic ? "is-pending" : ""} ${message._fresh ? "is-new" : ""} ${isRichCard ? "has-card" : ""} ${isSearchMatch ? "is-search-match" : ""} ${isSearchActive ? "is-search-active" : ""}`}
    onContextMenu={event => actions.menu(event, message)}
    onTouchStart={event => actions.press(event, message)}
    onTouchMove={actions.cancelPress}
    onTouchEnd={actions.cancelPress}
    onTouchCancel={actions.cancelPress}
    data-id={message.id}
  >
    {!mine && <div className="ttdm-row-avatar">{end && <UserAvatar uid={senderUid} fallback={fallback} size={30} className="ttdm-avatar-live small" onClick={actions.openProfile ? () => actions.openProfile(senderUid) : undefined} />}</div>}
    <div className="ttdm-col">
      {group && !mine && start && <small className="ttdm-sender-name"><LiveName uid={senderUid} fallback={{ displayName: message.senderName || "Member" }} /></small>}
      <div className={`ttdm-bubble ${onlyMedia ? "is-media" : ""} ${message.deleted ? "is-deleted" : ""} ${isImage ? "has-media" : ""} ${isRichCard ? "is-transfer" : ""}`}>
        {message.replyTo && <button type="button" className="ttdm-reply-quote" title="Jump to original message" onClick={(e) => { e.stopPropagation(); actions.jumpToMessage?.(message.replyTo.id); }}><Icon name="reply" size={12} /><b>{quotedUid ? <LiveName uid={quotedUid} fallback={{ displayName: message.replyTo.senderName }} /> : message.replyTo.senderName}</b><span>{message.replyTo.text}</span></button>}
        {message.deleted ? <p className="ttdm-deleted">This message was deleted.</p> : editing ? <EditBox message={message} onSave={actions.saveEdit} onCancel={actions.cancelEdit} /> : <>
          {isImage && <ChatImage message={message} onOpen={actions.openImage} />}
          {!isImage && isVoice && <VoiceNoteBubble message={message} mine={mine} />}
          {!isImage && !isVoice && message.type === "video" && safeUrl(message.attachment?.url) && <video className="ttdm-video" src={message.attachment.url} controls preload="metadata" playsInline />}
          {!isImage && !isVoice && message.type !== "video" && safeUrl(message.attachment?.url) && <a className="ttdm-file-card" href={message.attachment.url} target="_blank" rel="noopener noreferrer" download><span><Icon name="paperclip" size={18} /></span><div><b>{message.attachment.name}</b><small>{((message.attachment.size || 0) / 1024 / 1024).toFixed(2)} MB · Download</small></div></a>}
          {isTransfer
            ? <Suspense fallback={null}><TransferCard message={message} mine={mine} meUid={meUid} myName={me?.displayName || "Member"} onToast={actions.toast} /></Suspense>
            : isInvite
            ? <Suspense fallback={null}><InviteCard message={inviteMessage} mine={mine} me={me} meUid={meUid} onJoinGroup={actions.openGroup} onToast={actions.toast} /></Suspense>
            : hasText && <>
                <p className="ttdm-text">{renderMentions(message.text, me?.username)}{meta}</p>
                <MessageCoinCards text={message.text} onOpenCoin={actions.openCoin} />
              </>}
        </>}
        {(!hasText || message.deleted) && !editing && meta}
      </div>
      {reactions.length > 0 && <div className="ttdm-reactions">{reactions.map(([emoji, ids]) => <button type="button" key={emoji} className={ids.includes(meUid) ? "selected" : ""} title={REACTION_LABELS[emoji] || emoji} onClick={() => actions.react(message, emoji)}>{emoji} <span>{ids.length}</span></button>)}</div>}
      {showStatusLabel && !(group && seenBy) && <small className={`ttdm-read-state ${status === "seen" ? "is-seen" : ""}`}>{status === "seen" ? "Seen" : status === "sending" ? "Sending…" : "Sent"}</small>}
      {group && seenBy && <SeenBy uids={seenBy.split(",")} />}
      {group && !seenBy && mine && message.optimistic && showStatusLabel && <small className="ttdm-read-state">Sending…</small>}
    </div>
    {!message.deleted && !message.optimistic && <div className="ttdm-hover-actions" role="toolbar" aria-label="Message actions">
      {QUICK_REACTIONS.map(emoji => <button type="button" key={emoji} title={REACTION_LABELS[emoji] || `React ${emoji}`} aria-label={REACTION_LABELS[emoji] || `React ${emoji}`} onClick={() => actions.react(message, emoji)}>{emoji}</button>)}
      <button type="button" title="Reply" aria-label="Reply" onClick={() => actions.reply(message)}><Icon name="reply" size={16} /></button>
      <button type="button" className={isPinned ? "is-pinned" : ""} title={isPinned ? "Unpin message" : "Pin message"} aria-label={isPinned ? "Unpin message" : "Pin message"} onClick={() => actions.pin?.(message)}><Icon name="pin" size={15} /></button>
      {mine && !isImage && !isVoice && !isRichCard && <button type="button" title="Edit" aria-label="Edit" onClick={() => actions.edit(message)}><Icon name="pen" size={15} /></button>}
      {mine && <button type="button" className="danger" title="Delete" aria-label="Delete" onClick={() => actions.remove(message)}><Icon name="trash" size={15} /></button>}
      <button type="button" title="More" aria-label="More actions" onClick={event => actions.menu(event, message)}><Icon name="more" size={18} stroke={3} /></button>
    </div>}
  </SwipeRow>;
});

// The message box owns its own text. Typing re-renders only this small component, never the conversation.
const Composer = memo(forwardRef(function Composer({ placeholder, resetKey, sending, uploading, hasReply, hasPhotos, onSend, onTyping, onPickPhotos, onAttach, onSendMoney, onSendVoice, onVoiceError, onEscape, peer, peerUid }, ref) {
  const [text, setText] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const areaRef = useRef(null);
  const photoRef = useRef(null);
  const fileRef = useRef(null);
  const heightRef = useRef(0);

  useImperativeHandle(ref, () => ({
    focus: () => areaRef.current?.focus(),
    restore: (value) => setText(current => current || value)
  }), []);

  // Auto-grow up to ~6 lines, only touching the DOM when the height changes.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, 160);
    el.style.height = `${next}px`;
    heightRef.current = next;
  }, [text, resetKey]);
  useEffect(() => { setEmojiOpen(false); setRecording(false); }, [resetKey]);

  const change = (value) => { setText(value); onTyping(value); };
  const mention = useMentionPicker({ value: text, onChange: change, inputRef: areaRef, members: useMemo(() => (peer?.username ? [{ uid: peerUid, ...peer }] : []), [peer, peerUid]) });
  const submit = (event) => {
    event?.preventDefault();
    const value = text.trim();
    if ((!value && !hasPhotos) || sending) return;
    setText("");
    onTyping("");
    onSend(value);
    // TC-97: keep the mobile keyboard open after sending.
    if (areaRef.current && document.activeElement !== areaRef.current) areaRef.current.focus({ preventScroll: true });
  };
  const keyDown = (event) => {
    if (mention.onKeyDown(event)) return;
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); return; }
    if (event.key === "Escape") { onEscape(); setEmojiOpen(false); }
  };
  const onPaste = (event) => {
    const direct = [...(event.clipboardData?.files || [])].filter(f => f.type.startsWith("image/"));
    const fromItems = direct.length ? [] : [...(event.clipboardData?.items || [])]
      .filter(it => it.kind === "file" && it.type.startsWith("image/"))
      .map(it => it.getAsFile())
      .filter(Boolean);
    const files = direct.length ? direct : fromItems;
    if (files.length) { event.preventDefault(); onPickPhotos(files); }
  };
  const insertEmoji = (emoji) => {
    change(`${text}${text && !text.endsWith(" ") ? " " : ""}${emoji}`);
    setEmojiOpen(false);
    areaRef.current?.focus();
  };

  if (recording) {
    return (
      <div className={`ttdm-composer is-recording ${hasReply ? "has-reply" : ""}`}>
        <VoiceRecorderBar
          onCancel={() => setRecording(false)}
          onSend={(payload) => { setRecording(false); onSendVoice?.(payload); }}
          onError={(msg) => { setRecording(false); onVoiceError?.(msg); }}
        />
      </div>
    );
  }

  const canSend = Boolean(text.trim() || hasPhotos);

  return <form className={`ttdm-composer ${hasReply ? "has-reply" : ""} ${canSend ? "has-content" : "is-empty"}`} onSubmit={submit}>
    {/* Photos: image/* with no "capture", so phones open the photo gallery / Photo Picker (not the Files app). */}
    <input ref={photoRef} type="file" hidden accept="image/*" multiple onChange={e => { const files = [...(e.target.files || [])]; e.target.value = ""; if (files.length) onPickPhotos(files); }} />
    <input ref={fileRef} type="file" hidden accept={FILE_ACCEPT} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onAttach(file); }} />
    <button type="button" className="ttdm-attach" title="Photos" aria-label="Add photos from your gallery" disabled={uploading} onClick={() => photoRef.current?.click()}>{uploading ? <span className="ttdm-spinner" /> : <Icon name="image" size={19} stroke={2.1} />}</button>
    <textarea
      ref={areaRef}
      rows={1}
      value={text}
      onChange={e => change(e.target.value)}
      onKeyDown={keyDown}
      onSelect={mention.onSelect}
      onPaste={onPaste}
      placeholder={hasPhotos ? "Add a message…" : placeholder}
      maxLength={MAX_MESSAGE_LENGTH}
      aria-label={placeholder}
      enterKeyHint="send"
      autoComplete="off"
    />
    <button type="button" className="ttdm-file-btn" title="Attach a file · video or documents up to 20 MB" aria-label="Attach a file" disabled={uploading} onClick={() => fileRef.current?.click()}><Icon name="paperclip" size={18} /></button>
    {onSendMoney && <button type="button" className="ttdm-pay-btn" title="Send money in chat" aria-label="Send money" onClick={onSendMoney}><MoneySvg size={18} /></button>}
    <div className="ttdm-emoji-wrap">
      <button type="button" className={`ttdm-emoji ${emojiOpen ? "is-open" : ""}`} title="Emoji" aria-label="Emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(open => !open)}><Icon name="smile" size={20} /></button>
      {emojiOpen && <div className="ttdm-emoji-picker" role="dialog" aria-label="Pick an emoji">{PICKER_EMOJIS.map(emoji => <button type="button" key={emoji} onClick={() => insertEmoji(emoji)}>{emoji}</button>)}</div>}
    </div>
    {mention.picker}
    {!canSend && onSendVoice && (
      <button
        type="button"
        className="ttdm-mic-btn"
        aria-label="Record voice note"
        title="Record voice note"
        disabled={uploading || sending}
        onClick={() => { setEmojiOpen(false); setRecording(true); }}
      >
        <Icon name="mic" size={18} stroke={2.1} />
      </button>
    )}
    <button className="ttdm-send" type="submit" aria-label="Send message" aria-disabled={!canSend || sending} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}><Icon name="send" size={18} stroke={2.1} /></button>
  </form>;
}));


function GroupBadge({ size, name, avatarUrl }) {
  return <NativeGroupBadge size={size} name={name} avatarUrl={avatarUrl} />;
}

// New group: name + 2 or more friends. Creates conversations/{autoId} (isGroup) and an inbox entry for every member.
function NewGroupModal({ me, profile, friends, onClose, onCreated }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [uploadingPic, setUploadingPic] = useState(false);
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const byUid = useMemo(() => new Map(friends.map(f => [f.uid, f])), [friends]);
  const matches = friends.filter(f => !picked.includes(f.uid) && ((f.displayName || "") + " " + (f.username || "")).toLowerCase().includes(term.trim().toLowerCase())).slice(0, 30);
  const canCreate = name.trim().length > 0 && picked.length >= 1 && !busy && !uploadingPic;

  async function onPickAvatar(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingPic) return;
    setUploadingPic(true); setErr("");
    try {
      // uploadProfileImage resolves to { url, publicId, imageType }, not a string.
      const result = await uploadProfileImage(file, "avatar");
      const url = String((typeof result === "string" ? result : result?.url || result?.secure_url) || "");
      if (!url) throw new Error("Image upload failed. Please try again.");
      setAvatarUrl(url);
    } catch (e2) {
      setErr(e2?.message || "Could not upload group photo.");
    } finally {
      setUploadingPic(false);
    }
  }

  async function create() {
    if (!canCreate) return;
    setBusy(true); setErr("");
    try {
      const groupName = name.trim().slice(0, 60);
      const groupDesc = description.trim().slice(0, 240);
      const participants = [me.uid, ...new Set(picked)];
      const ref = doc(collection(db, "conversations"));
      await setDoc(ref, {
        isGroup: true,
        name: groupName,
        description: groupDesc,
        avatarUrl: avatarUrl || "",
        participants,
        createdBy: me.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastMessage: "",
      });
      const batch = writeBatch(db);
      participants.forEach(uid => batch.set(doc(db, "users", uid, "conversations", ref.id), {
        uid: ref.id, displayName: groupName, username: "", avatarUrl: avatarUrl || "", conversationId: ref.id, isGroup: true, memberCount: participants.length,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastMessage: "", unreadCount: 0
      }));
      await batch.commit();
      onCreated(ref.id);
    } catch (e) {
      console.error("Create group failed:", e);
      setErr(e?.code === "permission-denied" ? "Could not create the group (permissions). Try again in a moment." : (e.message || "Could not create the group."));
      setBusy(false);
    }
  }
  return <div className="ttdm-gm-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="ttdm-gm" role="dialog" aria-modal="true" aria-label="New group chat">
      <div className="ttdm-gm-head"><strong>New group</strong><button type="button" className="ttdm-gm-x" aria-label="Close" onClick={onClose}>×</button></div>
      <div className="ttdm-gm-pic-row">
        <NativeGroupBadge size="md" name={name || "G"} avatarUrl={avatarUrl} />
        <label className="ttdm-ginfo-edit-btn">
          {uploadingPic ? "Uploading…" : avatarUrl ? "Change group pic" : "Add group pic"}
          <input type="file" accept="image/*" hidden disabled={uploadingPic} onChange={onPickAvatar} />
        </label>
        {avatarUrl && <button type="button" className="ttdm-ginfo-edit-btn is-subtle" onClick={() => setAvatarUrl("")}>Remove</button>}
      </div>
      <input className="ttdm-gm-input" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="Group name (required)" aria-label="Group name" autoFocus />
      <textarea className="ttdm-gm-input ttdm-gm-desc" value={description} maxLength={240} rows={2} onChange={e => setDescription(e.target.value)} placeholder="Short group bio / description (optional)" aria-label="Group description" />
      {picked.length > 0 && <div className="ttdm-gm-chips">{picked.map(uid => <span key={uid} className="ttdm-gm-chip">{byUid.get(uid)?.displayName || "Member"}<button type="button" aria-label="Remove" onClick={() => setPicked(p => p.filter(x => x !== uid))}>×</button></span>)}</div>}
      <input className="ttdm-gm-input" value={term} onChange={e => setTerm(e.target.value)} placeholder="Search friends to add (pick 2 or more)" aria-label="Search friends" />
      <div className="ttdm-gm-list">
        {matches.map(f => <button type="button" key={f.uid} className="ttdm-gm-row" onClick={() => { if (picked.length < 49) setPicked(p => [...p, f.uid]); }}><Avatar contact={f} /><span><b>{f.displayName || "Member"}</b>{f.username && <small> @{f.username}</small>}</span></button>)}
        {matches.length === 0 && <p className="ttdm-gm-empty">{friends.length ? "No friends match." : "Add some friends first to start a group."}</p>}
      </div>
      {err && <p className="ttdm-gm-err">{err}</p>}
      <button type="button" className="ttdm-gm-create" disabled={!canCreate} onClick={create}>{busy ? "Creating…" : "Create group" + (picked.length ? " (" + (picked.length + 1) + " members)" : "")}</button>
    </div>
  </div>;
}

export default function Messages({ user, profile, contacts = [], preferences = null, onOpenProfile, onOpenCoin, onStartCall, onStartGroupCall, focusUid = "", focusKey = 0 }) {
  const shellRef = useRef(null);
  const [activeUid, setActiveUid] = useState("");
  const [conversationReady, setConversationReady] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [editingId, setEditingId] = useState("");
  const [typingUsers, setTypingUsers] = useState([]);
  const presenceNow = usePresenceClock(); // out25
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [inboxFilter, setInboxFilter] = useState("all");
  const [infoOpen, setInfoOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1200);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [photos, setPhotos] = useState([]); // [{ id, file, url }] waiting in the tray
  const [viewer, setViewer] = useState(null); // { id, rect }
  const [older, setOlder] = useState({ loading: false, done: false });
  // Message store: id -> message object. `version` bumps when anything visible changes.
  const storeRef = useRef(new Map());
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion(v => v + 1), []);
  const oldestSnapRef = useRef(null);
  const loadedRef = useRef(false);
  const receiptsRef = useRef(new Set());
  const localUrlsRef = useRef([]);
  const lastDmWriteRef = useRef(0);
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const topSentinelRef = useRef(null);
  const composerRef = useRef(null);
  const nearBottomRef = useRef(true);
  const jumpOnLoadRef = useRef(true);
  const lastNewestRef = useRef("");
  const preserveRef = useRef(null);
  const [newBelow, setNewBelow] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false); // out25: round "jump to latest" button
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const touchHoldTimer = useRef(null);
  const typingTimer = useRef(null);
  const typingWroteAt = useRef(0);
  const typingLive = useRef({});
  const isPhone = useIsPhone();
  const pageVisible = usePageVisible();
  const activeContact = contacts.find(c => c.uid === activeUid) || null;
  const isGroup = Boolean(activeContact?.isGroup);
  const [groupMembers, setGroupMembers] = useState([]);
  const [groupMeta, setGroupMeta] = useState({ createdBy: "", name: "", avatarUrl: "", description: "" });
  // Once the group doc is loaded its avatarUrl is authoritative, so a removed photo doesn't fall back to a stale inbox copy.
  const groupAvatar = conversationReady && isGroup ? (groupMeta.avatarUrl || "") : (activeContact?.avatarUrl || "");
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [sendMoneyOpen, setSendMoneyOpen] = useState(false);
  const [payToast, setPayToast] = useState("");
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [chatSearchIdx, setChatSearchIdx] = useState(0);
  const chatSearchInputRef = useRef(null);
  const [pinnedMessage, setPinnedMessage] = useState(null);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);
  const [firstUnreadId, setFirstUnreadId] = useState("");
  const unreadCapturedRef = useRef(false);
  const showPayToast = useCallback((msg) => {
    setPayToast(msg);
    setTimeout(() => setPayToast((cur) => (cur === msg ? "" : cur)), 4200);
  }, []);
  const pendingActiveRef = useRef("");
  const memberCount = groupMembers.length || Number(activeContact?.memberCount) || 0;
  const otherMembers = () => groupMembers.filter(u => u !== user.uid);
  // TC-54: a "mentioned you" notification opens that exact conversation; an open conversation clears its DM mention dots.
  useEffect(() => { if (focusUid) { setActiveUid(focusUid); setMobileChatOpen(true); } }, [focusUid, focusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const dmMentions = useUnreadMentions();
  useEffect(() => {
    const match = (n) => n.surface === "dm" && n.fromUid === activeUid;
    if (activeUid && dmMentions.some(match)) markMentionsRead(match);
  }, [activeUid, dmMentions]);
  const conversationId = useMemo(() => activeUid && user?.uid ? (isGroup ? activeUid : [user.uid, activeUid].sort().join("_")) : "", [user?.uid, activeUid, isGroup]);
  // Only count a chat as "being read" when it is actually on screen (phones auto-select a chat behind the list).
  const viewing = Boolean(activeUid && pageVisible && (!isPhone || mobileChatOpen));
  const viewingRef = useRef(viewing);
  viewingRef.current = viewing;
  const unreadConvCount = useMemo(() => contacts.filter(c => Number(c.unreadCount) > 0).length, [contacts]);
  const filteredContacts = useMemo(() => contacts
    .filter(c => {
      if (inboxFilter === "dms" && c.isGroup) return false;
      if (inboxFilter === "groups" && !c.isGroup) return false;
      if (inboxFilter === "unread" && !(Number(c.unreadCount) > 0)) return false;
      const live = getCachedProfile(c.uid) || {};
      return `${live.displayName || c.displayName || ""} ${live.username || c.username || ""} ${c.displayName || ""}`.toLowerCase().includes(searchTerm.trim().toLowerCase());
    })
    .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)), [contacts, searchTerm, inboxFilter]);

  // Phones: size the open chat to the *visual* viewport, so the keyboard never covers the message box and the
  // bar never floats or sticks (iOS scrolls the layout viewport; Android resizes it). rAF-throttled.
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return undefined;
    const viewport = window.visualViewport;
    let frame = 0;
    const sync = () => {
      frame = 0;
      const height = viewport?.height || window.innerHeight;
      shell.style.setProperty("--ttdm-vh", `${Math.round(height)}px`);
      shell.style.setProperty("--ttdm-vtop", `${Math.max(0, Math.round(viewport?.offsetTop || 0))}px`);
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(sync); };
    sync();
    viewport?.addEventListener("resize", queue);
    viewport?.addEventListener("scroll", queue);
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", queue);
      viewport?.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, []);

  useEffect(() => {
    const newest = [...contacts].sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt))[0];
    if (!activeUid && newest) setActiveUid(newest.uid);
    if (activeUid && contacts.some(c => c.uid === activeUid)) pendingActiveRef.current = "";
    else if (activeUid && pendingActiveRef.current !== activeUid) setActiveUid(newest?.uid || "");
  }, [contacts, activeUid]);

  // Switching conversation: start from a clean store.
  useEffect(() => {
    storeRef.current = new Map();
    oldestSnapRef.current = null;
    loadedRef.current = false;
    loadingOlderRef.current = false;
    receiptsRef.current = new Set();
    setOlder({ loading: false, done: false });
    setEditingId("");
    setReplyTo(null);
    setViewer(null);
    setChatSearchOpen(false);
    setChatSearchQuery("");
    setChatSearchIdx(0);
    setFirstUnreadId("");
    unreadCapturedRef.current = false;
    try {
      const savedPin = conversationId ? localStorage.getItem(`tt_pinned_${conversationId}`) : null;
      setPinnedMessage(savedPin ? JSON.parse(savedPin) : null);
    } catch {
      setPinnedMessage(null);
    }
    bump();
  }, [conversationId, bump]);
  useEffect(() => () => { localUrlsRef.current.forEach(u => URL.revokeObjectURL(u)); }, []);

  // Watch the parent conversation first. A brand-new conversation has no messages/typing subcollections yet,
  // so those listeners must wait until the parent document exists.
  useEffect(() => {
    setTypingUsers([]);
    setConversationReady(false);
    setError("");
    if (!conversationId || !user?.uid) return undefined;
    const conversationRef = doc(db, "conversations", conversationId);
    const unsubscribe = onSnapshot(conversationRef, snapshot => {
      if (!snapshot.exists()) { setConversationReady(false); setTypingUsers([]); return; }
      const convData = snapshot.data() || {};
      const participants = convData.participants || [];
      setGroupMembers(convData.isGroup ? participants : []);
      setGroupMeta(convData.isGroup ? { createdBy: convData.createdBy || "", name: convData.name || "", avatarUrl: convData.avatarUrl || "", description: convData.description || "" } : { createdBy: "", name: "", avatarUrl: "", description: "" });
      if (convData.pinnedMessage !== undefined) {
        setPinnedMessage(convData.pinnedMessage || null);
        try {
          if (convData.pinnedMessage) localStorage.setItem(`tt_pinned_${conversationId}`, JSON.stringify(convData.pinnedMessage));
          else localStorage.removeItem(`tt_pinned_${conversationId}`);
        } catch {}
      }
      if (!participants.includes(user.uid) || (!convData.isGroup && !participants.includes(activeUid))) {
        setConversationReady(false);
        setError("You do not have access to this conversation.");
        return;
      }
      setConversationReady(true);
      setError("");
    }, err => {
      console.error("Conversation listener failed:", err);
      setConversationReady(false);
      setError(`Could not open this conversation: ${err.code || err.message}`);
    });
    return unsubscribe;
  }, [conversationId, user?.uid, activeUid]);

  // Read receipts: only for messages from the other person that we haven't already marked, and only while the
  // chat is actually on screen. Respects Settings → Privacy → Read receipts.
  const markRead = useCallback(() => {
    if (!viewingRef.current || !conversationId || !user?.uid) return;
    if (preferencesRef.current?.readReceipts === false) return;
    if (isIncognito(getCachedProfile(user.uid))) return; // TC-102: no read receipts while incognito
    for (const m of storeRef.current.values()) {
      if (m.optimistic || m.senderUid === user.uid || m.readBy?.includes(user.uid) || receiptsRef.current.has(m.id)) continue;
      receiptsRef.current.add(m.id);
      // arrayUnion is atomic on the server: if several members read at the same time, nobody's receipt is lost
      // (writing a locally-built array made the rules reject the stale write, and it was never retried).
      updateDoc(doc(db, "conversations", conversationId, "messages", m.id), { readBy: arrayUnion(user.uid), readAt: serverTimestamp() })
        .catch(err => { receiptsRef.current.delete(m.id); console.warn("Could not update message read receipt:", err); });
    }
  }, [conversationId, user?.uid]);

  const upsertDocs = useCallback((docs, { fresh = false } = {}) => {
    const store = storeRef.current;
    let changed = false;
    for (const d of docs) {
      const data = { id: d.id, ...d.data({ serverTimestamps: "estimate" }) };
      const prev = store.get(d.id);
      const s = sig(data);
      if (prev && !prev.optimistic && prev._sig === s) continue;
      data._sig = s;
      if (prev?.localUrl) { data.localUrl = prev.localUrl; data.localDims = prev.localDims; } // keep the on-device preview: no flash when the upload lands
      if (prev?._fresh || (fresh && !prev)) data._fresh = true;
      store.set(d.id, data);
      changed = true;
    }
    return changed;
  }, []);

  // One live listener per conversation: newest PAGE messages, newest first.
  useEffect(() => {
    if (!conversationId || !user?.uid || !conversationReady) return undefined;
    const messagesRef = collection(db, "conversations", conversationId, "messages");
    const q = query(messagesRef, orderBy("createdAt", "desc"), limit(PAGE));
    const unsubscribe = onSnapshot(q, snapshot => {
      const first = !loadedRef.current;
      const changed = upsertDocs(snapshot.docs, { fresh: !first });
      if (first) {
        loadedRef.current = true;
        oldestSnapRef.current = snapshot.docs[snapshot.docs.length - 1] || null;
        setOlder({ loading: false, done: snapshot.docs.length < PAGE });
        if (!unreadCapturedRef.current) {
          unreadCapturedRef.current = true;
          const ordered = [...storeRef.current.values()].sort(byTime);
          const firstUnread = ordered.find(m => !m.optimistic && !m.deleted && m.senderUid !== user.uid && !(m.readBy || []).includes(user.uid));
          if (firstUnread) setFirstUnreadId(firstUnread.id);
        }
      }
      if (changed || first) bump();
      markRead();
    }, err => {
      console.error("Message listener failed:", err);
      setError(`Could not load messages: ${err.code || err.message}`);
    });
    return unsubscribe;
  }, [conversationId, user?.uid, conversationReady, upsertDocs, bump, markRead]);
  useEffect(() => { if (viewing) markRead(); }, [viewing, markRead]);

  const loadingOlderRef = useRef(false);
  const olderRef = useRef(older);
  olderRef.current = older;
  const loadOlder = useCallback(async () => {
    const state = olderRef.current;
    if (loadingOlderRef.current || state.done || !oldestSnapRef.current || !conversationId) return;
    loadingOlderRef.current = true;
    setOlder(s => ({ ...s, loading: true }));
    try {
      const snap = await getDocs(query(collection(db, "conversations", conversationId, "messages"), orderBy("createdAt", "desc"), startAfter(oldestSnapRef.current), limit(PAGE)));
      const el = scrollRef.current;
      if (el) preserveRef.current = { h: el.scrollHeight, top: el.scrollTop };
      if (snap.docs.length) oldestSnapRef.current = snap.docs[snap.docs.length - 1];
      upsertDocs(snap.docs);
      setOlder({ loading: false, done: snap.docs.length < PAGE });
      bump();
      markRead();
    } catch (err) {
      console.warn("Could not load older messages:", err);
      setOlder(s => ({ ...s, loading: false }));
    } finally {
      loadingOlderRef.current = false;
    }
  }, [conversationId, upsertDocs, bump, markRead]);

  // Clear this chat's unread badge, only when there is something to clear and it's on screen.
  const unreadCount = Number(activeContact?.unreadCount) || 0;
  useEffect(() => {
    if (!user?.uid || !activeUid || !viewing || unreadCount <= 0) return;
    setDoc(doc(db, "users", user.uid, "conversations", activeUid), { uid: activeUid, unreadCount: 0 }, { merge: true })
      .catch(err => console.warn("Could not clear DM unread count:", err));
  }, [user?.uid, activeUid, viewing, unreadCount]);

  const messages = useMemo(() => [...storeRef.current.values()].sort(byTime), [version]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- scrolling ----
  // A chat opens at the latest message. New messages follow only while you're near the bottom (otherwise a
  // "new messages" pill appears); your own sends always scroll. Loading older history keeps your place.
  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    if (smooth) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    else el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    jumpOnLoadRef.current = true; nearBottomRef.current = true; lastNewestRef.current = "";
    setNewBelow(0);
    setAwayFromBottom(false);
    scrollToBottom();
  }, [activeUid, scrollToBottom]);
  // Phones hide the chat (display: none) when you go back, which resets its scroll position, so snap to the
  // bottom whenever it's shown again.
  useLayoutEffect(() => {
    if (!mobileChatOpen) return undefined;
    nearBottomRef.current = true;
    scrollToBottom();
    const id = requestAnimationFrame(() => scrollToBottom());
    return () => cancelAnimationFrame(id);
  }, [mobileChatOpen, scrollToBottom]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (preserveRef.current) {
      const p = preserveRef.current;
      preserveRef.current = null;
      el.scrollTop = el.scrollHeight - p.h + p.top;
      return;
    }
    const newest = messages[messages.length - 1];
    if (jumpOnLoadRef.current) {
      if (loadedRef.current) jumpOnLoadRef.current = false;
      lastNewestRef.current = newest?.id || "";
      el.scrollTop = el.scrollHeight;
      return;
    }
    if (!newest || newest.id === lastNewestRef.current) return;
    const prevIndex = messages.findIndex(m => m.id === lastNewestRef.current);
    const added = prevIndex >= 0 ? messages.length - 1 - prevIndex : 1;
    lastNewestRef.current = newest.id;
    if (newest.senderUid === user?.uid || nearBottomRef.current) {
      el.scrollTop = el.scrollHeight; // the new bubble animates in itself, so the jump is instant (no lagging smooth scroll)
      nearBottomRef.current = true;
      setNewBelow(0);
    } else {
      setNewBelow(count => count + added);
    }
  }, [messages, user?.uid]);
  // Anything that changes the list's size (keyboard opening, the photo tray, a reply bar, a video's metadata,
  // reactions...) keeps you pinned to the bottom if that's where you were.
  useEffect(() => {
    const el = scrollRef.current, content = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; if (nearBottomRef.current && !preserveRef.current) el.scrollTop = el.scrollHeight; });
    });
    ro.observe(el);
    if (content) ro.observe(content);
    return () => { ro.disconnect(); cancelAnimationFrame(frame); };
  }, [activeContact?.uid]);
  // Load older history a little before you reach the top.
  useEffect(() => {
    const root = scrollRef.current, target = topSentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting) && !jumpOnLoadRef.current) loadOlder();
    }, { root, rootMargin: "600px 0px 0px 0px" });
    io.observe(target);
    return () => io.disconnect();
  }, [loadOlder, activeContact?.uid, older.done]);
  useEffect(() => {
    if (typingUsers.length && nearBottomRef.current) scrollToBottom();
  }, [typingUsers.length, scrollToBottom]);
  const scrollFrame = useRef(0);
  function handleScroll() {
    clearTimeout(touchHoldTimer.current); // scrolling is never a long-press
    const el0 = scrollRef.current;
    if (el0) nearBottomRef.current = el0.scrollHeight - el0.scrollTop - el0.clientHeight < 140; // synchronous, so a resize can't re-pin you mid-scroll
    if (scrollFrame.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      nearBottomRef.current = gap < 140;
      if (gap < 140) setNewBelow(n => (n ? 0 : n));
      const away = gap > 150;
      setAwayFromBottom(current => (current === away ? current : away));
    });
  }
  function jumpToLatest() {
    const el = scrollRef.current;
    scrollToBottom(Boolean(el) && el.scrollHeight - el.scrollTop - el.clientHeight < el.clientHeight * 2);
    nearBottomRef.current = true;
    setNewBelow(0);
  }

  // Phones: an open chat goes full screen, so hide the app bars while it's open.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("tt-dm-chat-open", Boolean(mobileChatOpen && activeContact));
    return () => root.classList.remove("tt-dm-chat-open");
  }, [mobileChatOpen, activeContact]);

  useEffect(() => {
    if (!conversationId || !user?.uid || !conversationReady) { setTypingUsers([]); return undefined; }
    const typingRef = collection(db, "conversations", conversationId, "typing");
    const unsubscribe = onSnapshot(typingRef, snap => {
      const now = Date.now();
      const next = snap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(t => t.uid !== user.uid && t.updatedAt?.toMillis && now - t.updatedAt.toMillis() < 6000);
      setTypingUsers(current => (current.length === next.length && current.every((t, i) => t.uid === next[i].uid) ? current : next));
    }, err => console.warn("Typing listener failed:", err));
    return unsubscribe;
  }, [conversationId, user?.uid, conversationReady]);

  useEffect(() => () => { clearTimeout(typingTimer.current); clearTimeout(touchHoldTimer.current); }, []);

  useEffect(() => {
    if (!contextMenu) return undefined;
    const close = () => setContextMenu(null);
    const onKey = event => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  const ensureConversation = useCallback(async () => {
    if (!user?.uid || !activeUid) throw new Error("Choose a friend first.");
    if (isGroup) return activeUid;
    const id = [user.uid, activeUid].sort().join("_");
    const refDoc = doc(db, "conversations", id);
    const existing = await getDoc(refDoc);

    if (existing.exists()) {
      const participants = existing.data()?.participants || [];
      if (!participants.includes(user.uid) || !participants.includes(activeUid)) {
        throw new Error("This conversation does not belong to these two accounts.");
      }
      return id;
    }

    const [myFriend, theirFriend] = await Promise.all([
      getDoc(doc(db, "users", user.uid, "friends", activeUid)),
      getDoc(doc(db, "users", activeUid, "friends", user.uid))
    ]);
    if (!myFriend.exists() || !theirFriend.exists()) {
      throw new Error("You can only message accepted friends.");
    }

    try {
      await setDoc(refDoc, {
        participants: [user.uid, activeUid].sort(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastMessage: ""
      });
    } catch (createError) {
      // Another tab/device may have created it between getDoc and setDoc.
      const raced = await getDoc(refDoc);
      const participants = raced.exists() ? raced.data()?.participants || [] : [];
      if (!participants.includes(user.uid) || !participants.includes(activeUid)) {
        throw createError;
      }
    }
    return id;
  }, [user?.uid, activeUid, isGroup]);

  // Initialise the deterministic conversation document when an accepted friend is opened.
  useEffect(() => {
    if (!activeUid || !user?.uid) return;
    ensureConversation().catch(err => {
      console.error("Could not initialise conversation:", err);
      setError(`Could not initialise this conversation: ${err.code || err.message}`);
    });
  }, [ensureConversation, activeUid, user?.uid]);

  // Typing indicator: one write at most every ~2.5s while typing, and the "stopped typing" delete is debounced.
  typingLive.current = { conversationId, uid: user?.uid, ready: conversationReady, name: profile?.displayName || user?.displayName || "Someone" };
  const handleTyping = useCallback((value) => {
    const live = typingLive.current;
    if (!live.conversationId || !live.uid || !live.ready) return;
    if (isIncognito(getCachedProfile(live.uid))) return; // TC-102: no typing indicator while incognito
    const typingRef = doc(db, "conversations", live.conversationId, "typing", live.uid);
    clearTimeout(typingTimer.current);
    if (!value.trim()) { if (typingWroteAt.current) deleteDoc(typingRef).catch(() => {}); typingWroteAt.current = 0; return; }
    const now = Date.now();
    if (now - typingWroteAt.current > 2500) {
      typingWroteAt.current = now;
      setDoc(typingRef, { uid: live.uid, displayName: live.name, updatedAt: serverTimestamp() }).catch(() => {});
    }
    typingTimer.current = setTimeout(() => { typingWroteAt.current = 0; deleteDoc(typingRef).catch(() => {}); }, 3500);
  }, []);

  // The server only accepts a DM write 300 ms after the previous one (rate stamp), so space quick sends out.
  async function dmGap() {
    const wait = lastDmWriteRef.current + DM_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastDmWriteRef.current = Date.now();
  }
  function putLocal(message) { storeRef.current.set(message.id, message); bump(); }
  function dropLocal(id) { if (storeRef.current.delete(id)) bump(); }
  const notifyMembers = (extra) => (isGroup ? otherMembers() : [activeUid]).forEach(u => pushFor("message", u, extra));
  async function updateInboxes(id, preview) {
    await updateDoc(doc(db, "conversations", id), { lastMessage: preview.slice(0, 180), lastMessageAt: serverTimestamp(), updatedAt: serverTimestamp(), lastSenderUid: user.uid });
    if (isGroup) {
      await Promise.all(groupMembers.map(uid => setDoc(doc(db, "users", uid, "conversations", id), uid === user.uid
        ? { uid: id, conversationId: id, lastMessage: preview.slice(0, 180), updatedAt: serverTimestamp() }
        : { uid: id, conversationId: id, lastMessage: preview.slice(0, 180), updatedAt: serverTimestamp(), unreadCount: increment(1) }, { merge: true }).catch(err => console.warn("Group inbox update failed:", err))));
      return;
    }
    await Promise.all([
      setDoc(doc(db, "users", user.uid, "conversations", activeUid), { uid: activeUid, conversationId: id, lastMessage: preview.slice(0, 180), updatedAt: serverTimestamp() }, { merge: true }),
      setDoc(doc(db, "users", activeUid, "conversations", user.uid), { uid: user.uid, conversationId: id, lastMessage: preview.slice(0, 180), updatedAt: serverTimestamp(), unreadCount: increment(1) }, { merge: true })
    ]);
  }
  const senderName = () => profile?.displayName || user.displayName || user.email?.split("@")[0] || "Member";

  async function sendText(text, id, reply) {
    const messageRef = doc(collection(db, "conversations", id, "messages"));
    const optimistic = {
      id: messageRef.id, senderUid: user.uid, senderName: senderName(),
      senderAvatarUrl: profile?.avatarUrl || user.photoURL || "",
      text, type: "text", createdAt: new Date(), readBy: [user.uid],
      ...(reply ? { replyTo: reply } : {}),
      optimistic: true, _fresh: true
    };
    // Render immediately; the live snapshot replaces this copy (same id, so the bubble never flickers).
    putLocal(optimistic);
    try {
      await dmGap();
      const batch = writeBatch(db);
      batch.set(messageRef, {
        senderUid: user.uid, senderName: optimistic.senderName, senderAvatarUrl: optimistic.senderAvatarUrl,
        text, type: "text", createdAt: serverTimestamp(), readBy: [user.uid], ...(reply ? { replyTo: reply } : {})
      });
      addRateStamp(batch, db, user.uid, "dm"); // server-side cooldown (firestore.rules)
      await batch.commit();
      return messageRef.id;
    } catch (err) {
      dropLocal(messageRef.id);
      throw err;
    }
  }

  async function sendPhoto(entry, id, reply) {
    const messageRef = doc(collection(db, "conversations", id, "messages"));
    const base = {
      id: messageRef.id, senderUid: user.uid, senderName: senderName(), senderAvatarUrl: profile?.avatarUrl || "",
      text: "", type: "image", createdAt: new Date(), readBy: [user.uid], localUrl: entry.url, localDims: entry.w && entry.h ? { w: entry.w, h: entry.h } : null,
      attachment: { name: entry.file.name || "photo", url: entry.url }, ...(reply ? { replyTo: reply } : {}),
      optimistic: true, _fresh: true, progress: 0
    };
    putLocal(base);
    try {
      const prepared = await prepareImage(entry.file);
      if (prepared.file.size > MAX_FILE_BYTES) throw new Error("Photos must be 20 MB or smaller.");
      let lastPaint = 0;
      const uploaded = await uploadToCloudinary(prepared.file, "image", (p) => {
        const now = performance.now();
        if (now - lastPaint < 120 && p < 1) return;
        lastPaint = now;
        const cur = storeRef.current.get(messageRef.id);
        if (cur?.optimistic) { storeRef.current.set(messageRef.id, { ...cur, progress: p }); bump(); }
      });
      const w = uploaded.width || prepared.width, h = uploaded.height || prepared.height;
      const attachment = {
        name: cleanText(prepared.file.name, 180) || "photo", size: uploaded.bytes || prepared.file.size, contentType: prepared.file.type || "image/jpeg",
        url: withDims(uploaded.secure_url, w, h), publicId: uploaded.public_id, resourceType: uploaded.resource_type, format: uploaded.format
      };
      await dmGap();
      const batch = writeBatch(db);
      addRateStamp(batch, db, user.uid, "dm");
      batch.set(messageRef, {
        senderUid: user.uid, senderName: base.senderName, senderAvatarUrl: base.senderAvatarUrl,
        text: "", type: "image", attachment, createdAt: serverTimestamp(), readBy: [user.uid], ...(reply ? { replyTo: reply } : {})
      });
      await batch.commit();
      return messageRef.id; // TC-103: the push needs the message id
    } catch (err) {
      dropLocal(messageRef.id);
      throw err;
    }
  }

  // Send button: photos in the tray first (in order), then the text.
  async function sendAll(value) {
    const text = cleanText(value, MAX_MESSAGE_LENGTH);
    const queued = photos;
    if ((!text && !queued.length) || !activeUid || sending) return;
    // TC-121: Yap Auto-Mod runs before the optimistic bubble is drawn.
    if (text) { try { await checkWithYapMod({ text, uid: user?.uid, username: profile?.username, surface: isGroup ? "group_dm" : "dm" }); } catch (modError) { if (isYapModError(modError)) { composerRef.current?.restore(String(value || "")); return; } } }
    if (text) {
      const gate = limits.message.hit(user?.uid);
      if (!gate.ok) { composerRef.current?.restore(String(value || "")); setError(retryMessage(gate.retryIn, "sending")); return; }
      try { await guardHuman("message", text); }
      catch (checkError) { composerRef.current?.restore(String(value || "")); setError(checkError.message); return; }
    }
    if (queued.length) {
      const gate = limits.dmPhoto.hit(user?.uid);
      if (!gate.ok) { if (text) composerRef.current?.restore(text); setError(retryMessage(gate.retryIn, "sending more photos")); return; }
    }
    setSending(true); setError("");
    const reply = replyTo ? { id: replyTo.id, text: replyTo.text || (replyTo.type === "image" ? "📷 Photo" : replyTo.attachment?.name) || "Attachment", senderName: replyTo.senderName || "Member" } : null;
    setReplyTo(null);
    setPhotos([]);
    const failed = [];
    let sentPhotos = 0, sentText = "", lastPhotoId = "";
    try {
      const id = await ensureConversation();
      if (queued.length) setUploading(true);
      for (let i = 0; i < queued.length; i += 1) {
        try { lastPhotoId = (await sendPhoto(queued[i], id, i === 0 ? reply : null)) || lastPhotoId; sentPhotos += 1; }
        catch (err) { console.error("Photo upload failed:", err); failed.push(queued[i]); setError(err?.code === "permission-denied" ? cooldownMessage("sending") : (err.message || "A photo could not be sent.")); }
      }
      setUploading(false);
      if (text) {
        try {
          const mid = await sendText(text, id, queued.length ? null : reply); sentText = text; notifyMembers({ conversationId: id, messageId: mid });
          dispatchMentions(text, { uid: user.uid, name: senderName(), username: profile?.username || "", avatarUrl: profile?.avatarUrl || user.photoURL || "" },
            { surface: "dm", messageId: mid, chatId: id }, { only: isGroup ? otherMembers() : [activeUid] }).catch(() => {});
        }
        catch (err) { composerRef.current?.restore(text); console.error("Send message failed:", err); setError(err?.code === "permission-denied" ? cooldownMessage("sending") : (err.message || "Message could not be sent.")); }
      }
      if (sentText || sentPhotos) {
        const preview = sentText || (sentPhotos > 1 ? `📷 ${sentPhotos} photos` : "📷 Photo");
        await updateInboxes(id, preview);
        if (!sentText && lastPhotoId) notifyMembers({ conversationId: id, messageId: lastPhotoId }); // TC-103: photo-only sends were never pushed (no messageId)
      }
      deleteDoc(doc(db, "conversations", id, "typing", user.uid)).catch(() => {});
    } catch (err) {
      if (text && !sentText) composerRef.current?.restore(text);
      console.error("Send failed:", err);
      setError(err?.code === "permission-denied" ? cooldownMessage("sending") : (err.message || "Message could not be sent."));
      failed.push(...queued.slice(sentPhotos + failed.length));
    } finally {
      setUploading(false);
      setSending(false);
      if (failed.length) setPhotos(current => [...failed, ...current].slice(0, MAX_PHOTOS)); // keep them for a retry
    }
  }

  // Videos and documents (the paperclip). Photos picked here go to the tray like gallery picks.
  async function sendFile(file) {
    if (!file || !activeUid) return;
    if (file.type?.startsWith("image/")) { addPhotos([file]); return; }
    if (file.size > MAX_FILE_BYTES) { setError("Files must be 20 MB or smaller."); return; }
    const attachGate = limits.attachment.hit(user?.uid);
    if (!attachGate.ok) { setError(retryMessage(attachGate.retryIn, "uploading")); return; }
    setUploading(true); setError("");
    try {
      const id = await ensureConversation();
      const uploaded = await uploadToCloudinary(file, fileKind(file));
      const kind = fileKind(file);
      await dmGap();
      const attachBatch = writeBatch(db);
      addRateStamp(attachBatch, db, user.uid, "dm");
      const messageRef = doc(collection(db, "conversations", id, "messages"));
      attachBatch.set(messageRef, {
        senderUid: user.uid, senderName: senderName(), senderAvatarUrl: profile?.avatarUrl || "",
        text: "", type: kind, attachment: { name: cleanText(file.name, 180) || "file", size: file.size, contentType: file.type, url: uploaded.secure_url, publicId: uploaded.public_id, resourceType: uploaded.resource_type, format: uploaded.format },
        createdAt: serverTimestamp(), readBy: [user.uid]
      });
      await attachBatch.commit();
      await updateInboxes(id, kind === "video" ? "🎬 Video" : `📎 ${cleanText(file.name, 120)}`);
      notifyMembers({ conversationId: id, messageId: messageRef.id });
    } catch (err) { console.error("Attachment upload failed:", err); setError(err.message || "Attachment upload failed."); }
    finally { setUploading(false); }
  }

  async function sendVoiceNote({ blob, duration, waveform, mimeType }) {
    if (!blob || !activeUid) return;
    const attachGate = limits.attachment.hit(user?.uid);
    if (!attachGate.ok) { setError(retryMessage(attachGate.retryIn, "uploading")); return; }
    setUploading(true); setError("");
    const ext = mimeType?.includes("mp4") ? "m4a" : mimeType?.includes("ogg") ? "ogg" : "webm";
    const fileName = `voice-note-${duration}s.${ext}`;
    const file = new File([blob], fileName, { type: mimeType || "audio/webm" });
    const rawLocal = URL.createObjectURL(blob);
    localUrlsRef.current.push(rawLocal);
    const localUrl = encodeVoiceMeta(rawLocal, duration, waveform);
    const tempId = `opt-voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optMsg = {
      id: tempId,
      senderUid: user.uid,
      senderName: senderName(),
      senderAvatarUrl: profile?.avatarUrl || "",
      text: "",
      type: "file",
      attachment: { name: fileName, size: file.size, contentType: file.type, url: localUrl },
      localUrl,
      createdAt: Date.now(),
      readBy: [user.uid],
      optimistic: true,
      _fresh: true,
    };
    storeRef.current.set(tempId, optMsg);
    setFirstUnreadId("");
    bump();
    scrollToBottom(true);
    try {
      const id = await ensureConversation();
      const uploaded = await uploadToCloudinary(file, "auto");
      const finalUrl = encodeVoiceMeta(uploaded.secure_url, duration, waveform);
      await dmGap();
      const batch = writeBatch(db);
      addRateStamp(batch, db, user.uid, "dm");
      const messageRef = doc(collection(db, "conversations", id, "messages"));
      batch.set(messageRef, {
        senderUid: user.uid,
        senderName: senderName(),
        senderAvatarUrl: profile?.avatarUrl || "",
        text: "",
        type: "file",
        attachment: {
          name: fileName,
          size: file.size,
          contentType: file.type || "audio/webm",
          url: finalUrl,
          publicId: uploaded.public_id,
          resourceType: uploaded.resource_type,
          format: uploaded.format || ext,
        },
        createdAt: serverTimestamp(),
        readBy: [user.uid],
      });
      await batch.commit();
      storeRef.current.delete(tempId);
      bump();
      await updateInboxes(id, "🎤 Voice note");
      notifyMembers({ conversationId: id, messageId: messageRef.id });
    } catch (err) {
      storeRef.current.delete(tempId);
      bump();
      console.error("Voice note upload failed:", err);
      setError(err.message || "Could not send voice note.");
    } finally {
      setUploading(false);
    }
  }

  async function togglePinMessage(message) {
    if (!conversationId) return;
    const unpinning = !message || (pinnedMessage && pinnedMessage.id === message.id);
    const next = unpinning ? null : {
      id: message.id,
      text: cleanText(
        message.text || (isVoiceMessage(message) ? "🎤 Voice note" : message.type === "image" ? "📷 Photo" : message.attachment?.name || "Message"),
        160
      ),
      senderName: cleanText(message.senderName || (message.senderUid === user.uid ? senderName() : profileName(liveActive)) || "Member", 60),
      createdAt: msgTime(message) || Date.now(),
    };
    setPinnedMessage(next);
    try {
      if (next) localStorage.setItem(`tt_pinned_${conversationId}`, JSON.stringify(next));
      else localStorage.removeItem(`tt_pinned_${conversationId}`);
    } catch {}
    showPayToast(next ? "Message pinned" : "Message unpinned");
    try {
      await updateDoc(doc(db, "conversations", conversationId), { pinnedMessage: next, updatedAt: serverTimestamp() });
    } catch {
      // Live Firestore rules may not yet include pinnedMessage; localStorage mirror keeps pin functional cleanly.
    }
  }

  function onChatDragEnter(e) {
    if (!activeContact || !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDraggingFiles(true);
  }
  function onChatDragOver(e) {
    if (!activeContact || !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
  function onChatDragLeave(e) {
    if (!activeContact) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDraggingFiles(false);
  }
  function onChatDrop(e) {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDraggingFiles(false);
    if (!activeContact) return;
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    const imgs = files.filter(f => f.type?.startsWith("image/"));
    if (imgs.length) addPhotos(imgs);
    const other = files.find(f => !f.type?.startsWith("image/"));
    if (other) sendFile(other);
  }

  function addPhotos(files) {
    const images = files.filter(f => f && f.type?.startsWith("image/"));
    if (!images.length) { setError("Only photos can be added here."); return; }
    const tooBig = images.filter(f => f.size > 40 * 1024 * 1024);
    const usable = images.filter(f => f.size <= 40 * 1024 * 1024);
    setPhotos(current => {
      const room = Math.max(0, MAX_PHOTOS - current.length);
      const added = usable.slice(0, room).map(file => {
        const url = URL.createObjectURL(file);
        localUrlsRef.current.push(url);
        const entry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, file, url, w: 0, h: 0 };
        const probe = new Image();
        probe.onload = () => { entry.w = probe.naturalWidth; entry.h = probe.naturalHeight; };
        probe.src = url;
        return entry;
      });
      if (usable.length > room) setError(`You can send up to ${MAX_PHOTOS} photos at a time.`);
      else if (tooBig.length) setError("Photos over 40 MB were skipped.");
      else setError("");
      return [...current, ...added];
    });
    composerRef.current?.focus();
  }
  function removePhoto(id) { setPhotos(current => current.filter(p => p.id !== id)); }

  async function saveEdit(message, value) {
    const nextText = cleanText(value, MAX_MESSAGE_LENGTH);
    if (!nextText) return;
    try { await checkWithYapMod({ text: nextText, uid: user?.uid, username: profile?.username, surface: "dm_edit" }); } catch (modError) { if (isYapModError(modError)) return; } // TC-121
    try { await updateDoc(doc(db, "conversations", conversationId, "messages", message.id), { text: nextText, edited: true, editedAt: serverTimestamp() }); setEditingId(""); patchLocal(message.id, { text: nextText, edited: true }); }
    catch { setError("Could not edit this message."); }
  }
  // Older pages aren't live, so mirror our own changes into them.
  function patchLocal(id, patch) {
    const cur = storeRef.current.get(id);
    if (!cur) return;
    const next = { ...cur, ...patch };
    next._sig = sig(next);
    storeRef.current.set(id, next);
    bump();
  }
  async function removeMessage(message) {
    if (!window.confirm("Delete this message for everyone?")) return;
    try { await updateDoc(doc(db, "conversations", conversationId, "messages", message.id), { deleted: true, text: "This message was deleted.", attachment: null, deletedAt: serverTimestamp() }); patchLocal(message.id, { deleted: true, text: "This message was deleted.", attachment: null }); }
    catch { setError("Could not delete this message."); }
  }
  async function react(message, emoji) {
    const current = message.reactions || {};
    const users = current[emoji] || [];
    const next = users.includes(user.uid) ? users.filter(uid => uid !== user.uid) : [...users, user.uid];
    try { await updateDoc(doc(db, "conversations", conversationId, "messages", message.id), { [`reactions.${emoji}`]: next }); patchLocal(message.id, { reactions: { ...current, [emoji]: next } }); }
    catch { setError("Could not update reaction."); }
  }

  function startMessagePress(event, message) {
    if (event.pointerType === "mouse") return;
    clearTimeout(touchHoldTimer.current);
    const point = event.touches?.[0] || event;
    const x = point.clientX;
    const y = point.clientY;
    const target = event.currentTarget;
    touchHoldTimer.current = setTimeout(() => {
      navigator.vibrate?.(10);
      openMessageMenu({ preventDefault() {}, stopPropagation() {}, clientX: x, clientY: y, currentTarget: target.querySelector(".ttdm-bubble") || target }, message, true);
    }, 480);
  }
  function cancelMessagePress() { clearTimeout(touchHoldTimer.current); }

  function openMessageMenu(event, message, touch = false) {
    event.preventDefault();
    event.stopPropagation();
    const host = event.currentTarget;
    const bubble = host?.classList?.contains("ttdm-bubble") ? host : (host?.querySelector?.(".ttdm-bubble") || host);
    const row = host?.closest?.(".ttdm-row") || bubble?.closest?.(".ttdm-row");
    const rect = bubble?.getBoundingClientRect?.();
    // Touch layout when opened by long-press, on a touch-first device, or on a phone-sized screen.
    const coarse = touch || Boolean(window.matchMedia?.("(pointer: coarse)").matches && !window.matchMedia?.("(hover: hover)").matches) || window.innerWidth <= 750;
    let cloneHtml = "";
    if (coarse && bubble?.classList?.contains("ttdm-bubble")) {
      const copy = bubble.cloneNode(true);
      copy.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
      copy.querySelectorAll("video").forEach(v => { v.removeAttribute("controls"); v.pause?.(); });
      // Bubble colours depend on the row (mine/theirs, grouped corners), so wrap the copy in a stand-in row.
      const holder = document.createElement("div");
      const stand = document.createElement("div");
      stand.className = row ? row.className : "ttdm-row";
      stand.style.cssText = "display:block;padding:0;margin:0;background:transparent";
      copy.style.width = "100%";
      stand.appendChild(copy);
      holder.appendChild(stand);
      cloneHtml = holder.innerHTML;
    }
    setContextMenu({
      message,
      touch: coarse,
      mine: message.senderUid === user.uid,
      x: event.clientX, y: event.clientY,
      rect: rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height } : null,
      cloneHtml
    });
  }

  function chooseReply(message) {
    setReplyTo(message);
    setContextMenu(null);
  }

  // TC-106: pass the contact copy (name/handle/avatar we already show in the chat) along with the uid, so the
  // public profile can fall back to it instead of "member" if publicProfiles/{uid} is missing or incomplete.
  const openProfile = onOpenProfile ? (uid) => {
    if (!uid) return;
    const contact = contacts.find(c => c.uid === uid && !c.isGroup) || null;
    const live = getCachedProfile(uid) || {};
    onOpenProfile({
      uid,
      displayName: live.displayName || contact?.displayName || "",
      username: live.username || contact?.username || "",
      avatarUrl: live.avatarUrl || contact?.avatarUrl || ""
    });
  } : undefined;

  // Stable callbacks for the memoised rows / composer (they read the latest state through this ref).
  const live = useRef({});
  live.current = { sendAll, sendFile, sendVoiceNote, togglePinMessage, addPhotos, openMessageMenu, startMessagePress, cancelMessagePress, react, chooseReply, removeMessage, saveEdit, replyTo, onOpenProfile, openProfile, onOpenCoin };
  const onComposerSend = useCallback((text) => { setFirstUnreadId(""); live.current.sendAll(text); }, []);
  const onComposerVoice = useCallback((payload) => live.current.sendVoiceNote(payload), []);
  const onComposerVoiceError = useCallback((msg) => setError(msg || "Could not record voice note."), []);
  const onComposerAttach = useCallback((file) => live.current.sendFile(file), []);
  const onComposerPhotos = useCallback((files) => live.current.addPhotos(files), []);
  const onComposerEscape = useCallback(() => { if (live.current.replyTo) setReplyTo(null); }, []);
  const actions = useMemo(() => ({
    menu: (e, m) => live.current.openMessageMenu(e, m),
    press: (e, m) => live.current.startMessagePress(e, m),
    cancelPress: () => live.current.cancelMessagePress(),
    react: (m, emoji) => live.current.react(m, emoji),
    reply: (m) => { live.current.chooseReply(m); composerRef.current?.focus(); },
    edit: (m) => setEditingId(m.id),
    cancelEdit: () => setEditingId(""),
    saveEdit: (m, v) => live.current.saveEdit(m, v),
    remove: (m) => live.current.removeMessage(m),
    openImage: (id, rect) => setViewer({ id, rect }),
    jumpToMessage: (id) => {
      if (!id || !scrollRef.current) return;
      const el = scrollRef.current.querySelector(`[data-msg-id="${CSS.escape(String(id))}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("is-flash");
      void el.offsetWidth;
      el.classList.add("is-flash");
      setTimeout(() => el.classList.remove("is-flash"), 1600);
    },
    pin: (m) => live.current.togglePinMessage?.(m),
    openCoin: (coin) => live.current.onOpenCoin?.(coin),
    openProfile: onOpenProfile ? (uid) => live.current.openProfile?.(uid) : undefined, // TC-106
    toast: showPayToast, openGroup: (gid) => { pendingActiveRef.current = gid; setActiveUid(gid); setMobileChatOpen(true); setError(""); }
  }), [Boolean(onOpenProfile)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live (current) name, falling back to the copy saved on the inbox doc.
  const liveActive = useLiveProfile(activeContact?.uid, activeContact);
  const contactPressRef = useRef(null);
  const startContactPress = (contact) => {
    if (!openProfile || contact.isGroup) return;
    clearTimeout(contactPressRef.current?.timer);
    contactPressRef.current = { uid: contact.uid, fired: false, timer: setTimeout(() => { contactPressRef.current.fired = true; navigator.vibrate?.(12); openProfile(contact.uid); }, LONG_PRESS_MS) };
  };
  const cancelContactPress = () => clearTimeout(contactPressRef.current?.timer);

  // Primitive-only fallbacks so rows don't re-render when the contacts list object changes.
  const peerName = activeContact?.displayName || "", peerUser = activeContact?.username || "", peerAvatar = activeContact?.avatarUrl || "";
  const peer = useMemo(() => ({ displayName: peerName, username: peerUser, avatarUrl: peerAvatar }), [peerName, peerUser, peerAvatar]);
  const myName = profile?.displayName || "You", myUser = profile?.username || "", myAvatar = profile?.avatarUrl || "";
  const me = useMemo(() => ({ displayName: myName, username: myUser, avatarUrl: myAvatar }), [myName, myUser, myAvatar]);

  // In-conversation search: filter loaded messages live and jump between matches.
  const searchMatches = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!chatSearchOpen || !q) return [];
    const ids = [];
    for (const m of messages) {
      if (m.deleted || m.optimistic) continue;
      const hay = `${m.text || ""} ${m.attachment?.name || ""}`.toLowerCase();
      if (hay.includes(q)) ids.push(m.id);
    }
    return ids;
  }, [chatSearchOpen, chatSearchQuery, messages]);

  const searchMatchSet = useMemo(() => new Set(searchMatches), [searchMatches]);
  const activeSearchMsgId = searchMatches.length ? searchMatches[Math.min(chatSearchIdx, searchMatches.length - 1)] : "";

  useEffect(() => {
    if (!searchMatches.length) { setChatSearchIdx(0); return; }
    const clamped = Math.min(chatSearchIdx, searchMatches.length - 1);
    if (clamped !== chatSearchIdx) setChatSearchIdx(clamped);
    actions.jumpToMessage(searchMatches[clamped]);
  }, [searchMatches.length, chatSearchIdx]); // eslint-disable-line react-hooks/exhaustive-deps

  const stepSearch = useCallback((delta) => {
    if (!searchMatches.length) return;
    setChatSearchIdx((i) => (i + delta + searchMatches.length) % searchMatches.length);
  }, [searchMatches.length]);

  useEffect(() => {
    if (!activeContact) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setChatSearchOpen(true);
        requestAnimationFrame(() => chatSearchInputRef.current?.focus());
      } else if (e.key === "Escape" && chatSearchOpen) {
        setChatSearchOpen(false);
        setChatSearchQuery("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeContact, chatSearchOpen]);

  // Build the chat timeline: day separators + unread divider + consecutive messages grouped into a stack.
  const timeline = useMemo(() => {
    const out = [];
    const byId = new Map(messages.map(m => [m.id, m]));
    let lastMineId = "";
    for (const m of messages) if (m.senderUid === user.uid) lastMineId = m.id;
    // Group "Seen by": each reader is listed under the newest message they have read (readBy is written per message).
    const seenUnder = new Map();
    if (isGroup) {
      const latest = new Map();
      for (const m of messages) {
        if (m.optimistic) continue;
        for (const uid of m.readBy || []) if (uid !== m.senderUid && uid !== user.uid) latest.set(uid, m.id);
      }
      for (const [uid, id] of latest) seenUnder.set(id, [...(seenUnder.get(id) || []), uid]);
    }
    for (let i = 0; i < messages.length; i += 1) {
      const m = messages[i], prev = messages[i - 1], next = messages[i + 1];
      const ms = msgTime(m) || Date.now();
      const dayKey = new Date(ms).toDateString();
      const prevSameDay = prev && new Date(msgTime(prev) || Date.now()).toDateString() === dayKey;
      if (!prevSameDay) out.push({ kind: "day", key: `day-${dayKey}`, label: dayLabel(ms) });
      if (firstUnreadId && m.id === firstUnreadId) out.push({ kind: "unread", key: `unread-${m.id}` });
      const joinsPrev = Boolean(prev && prevSameDay && prev.senderUid === m.senderUid && ms - msgTime(prev) < GROUP_WINDOW_MS && !m.replyTo);
      const nextMs = next ? msgTime(next) || Date.now() : 0;
      const joinsNext = Boolean(next && new Date(nextMs).toDateString() === dayKey && next.senderUid === m.senderUid && nextMs - ms < GROUP_WINDOW_MS && !next.replyTo);
      const mine = m.senderUid === user.uid;
      const status = !mine ? "" : m.optimistic ? "sending" : (isGroup ? (m.readBy || []).length > 1 : (m.readBy || []).includes(activeUid)) ? "seen" : "sent";
      out.push({ kind: "message", key: m.id, message: m, mine, start: !joinsPrev, end: !joinsNext, status, showStatusLabel: mine && m.id === lastMineId, quotedUid: m.replyTo ? byId.get(m.replyTo.id)?.senderUid || "" : "", seenBy: (seenUnder.get(m.id) || []).join(",") });
    }
    return out;
  }, [messages, user.uid, activeUid, isGroup, firstUnreadId]);

  const [pastMedia, setPastMedia] = useState([]);
  const [brokenMediaIds, setBrokenMediaIds] = useState(() => new Set());
  useEffect(() => {
    setPastMedia([]);
    setBrokenMediaIds(new Set());
  }, [conversationId]);
  useEffect(() => {
    if (!conversationId || !user?.uid || !conversationReady || !infoOpen) return undefined;
    let alive = true;
    (async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, "conversations", conversationId, "messages"),
            where("type", "==", "image"),
            limit(50)
          )
        );
        if (!alive) return;
        const rows = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(m => !m.deleted && safeUrl(m.attachment?.url || m.imageUrl || m.mediaUrl || m.url))
          .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
        setPastMedia(rows);
      } catch {
        // Non-fatal: fall back to loaded messages window.
      }
    })();
    return () => { alive = false; };
  }, [conversationId, user?.uid, conversationReady, infoOpen]);

  const allMediaMsgs = useMemo(() => {
    const byId = new Map();
    const pickUrl = (m) => m.attachment?.url || m.imageUrl || m.mediaUrl || m.url || "";
    for (const m of [...pastMedia, ...messages]) {
      const url = pickUrl(m);
      if (m.type === "image" && !m.deleted && !m.optimistic && safeUrl(url)) {
        byId.set(m.id, { ...m, _mediaUrl: url });
      }
    }
    return [...byId.values()].sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
  }, [pastMedia, messages]);

  const sharedMedia = useMemo(() => allMediaMsgs
    .filter(m => !brokenMediaIds.has(m.id))
    .map(m => ({ id: m.id, url: m._mediaUrl, name: m.attachment?.name || "Image" })), [allMediaMsgs, brokenMediaIds]);
  const viewerImages = useMemo(() => viewer ? allMediaMsgs
    .filter(m => !brokenMediaIds.has(m.id))
    .map(m => ({ id: m.id, url: m._mediaUrl, name: m.attachment?.name || "Image", senderName: m.senderUid === user.uid ? "You" : (getCachedProfile(m.senderUid)?.displayName || m.senderName || peer.displayName), when: fullStamp(m.createdAt) })) : [], [viewer, allMediaMsgs, brokenMediaIds, user.uid, peer.displayName]);
  const sharedLinks = useMemo(() => {
    const seen = new Set();
    const out = [];
    const rx = /https?:\/\/[^\s<>()]+/gi;
    for (let i = messages.length - 1; i >= 0 && out.length < 10; i -= 1) {
      const m = messages[i];
      if (!m || m.deleted || !m.text) continue;
      const hits = m.text.match(rx);
      if (!hits) continue;
      for (const raw of hits) {
        const clean = raw.replace(/[.,!?;:)]+$/, "");
        if (seen.has(clean)) continue;
        seen.add(clean);
        let host = clean;
        try { host = new URL(clean).hostname.replace(/^www\./, ""); } catch {}
        out.push({ id: `${m.id}-${out.length}`, url: clean, host, when: listTime(m.createdAt) });
        if (out.length >= 10) break;
      }
    }
    return out;
  }, [messages]);
  const quickJumpContacts = useMemo(() => contacts.slice(0, 12), [contacts]);

  return <section ref={shellRef} className={`ttdm-shell tt44 ttdm-v3 ${mobileChatOpen && activeContact ? "is-chat-open" : ""} ${infoOpen && activeContact ? "has-info" : ""}`}>
    <aside className="ttdm-sidebar" aria-label="Conversations">
      <div className="ttdm-sidebar-head">
        <div className="ttdm-head-title-row"><h1>Messages</h1><span className="ttdm-count" title={`${contacts.length} conversations`}>{contacts.length}</span></div>
        <div className="ttdm-head-actions"><button type="button" className="ttdm-new-group is-icon" onClick={() => setGroupOpen(true)} title="Create a group chat" aria-label="Create a group chat"><Icon name="plus" size={16} stroke={2.4} /><span>Group</span></button></div>
      </div>
      {quickJumpContacts.length > 0 && (
        <div className="ttdm-quick-strip" aria-label="Quick jump">
          {quickJumpContacts.map((c) => {
            const isSel = activeUid === c.uid;
            const hasUnread = Number(c.unreadCount) > 0;
            return (
              <button
                key={c.uid}
                type="button"
                className={`ttdm-qjump ${isSel ? "is-active" : ""} ${hasUnread ? "is-unread" : ""}`}
                title={c.isGroup ? (c.displayName || "Group") : (getCachedProfile(c.uid)?.displayName || c.displayName || "Member")}
                onClick={() => { setActiveUid(c.uid); setMobileChatOpen(true); setError(""); }}
              >
                <span className="ttdm-qjump-ring">
                  {c.isGroup ? <GroupBadge name={c.displayName} avatarUrl={c.avatarUrl} /> : <Avatar contact={c} />}
                  {!c.isGroup && <PresenceDot uid={c.uid} />}
                </span>
                <span className="ttdm-qjump-name">
                  {c.isGroup ? (c.displayName || "Group") : (getCachedProfile(c.uid)?.displayName || c.displayName || c.username || "User")}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <label className="ttdm-search">
        <Icon name="search" size={16} />
        <input value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Find or start a conversation" aria-label="Search conversations" />
        {searchTerm && <button type="button" className="ttdm-search-clear" aria-label="Clear search" onClick={() => setSearchTerm("")}><Icon name="close" size={14} /></button>}
      </label>
      <div className="ttdm-filters" role="tablist" aria-label="Filter conversations">
        {[
          ["all", "All"],
          ["dms", "DMs"],
          ["groups", "Groups"],
          ["unread", "Unread"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={inboxFilter === id}
            className={`ttdm-filter-pill ${inboxFilter === id ? "is-on" : ""}`}
            onClick={() => setInboxFilter(id)}
          >
            <span>{label}</span>
            {id === "unread" && unreadConvCount > 0 && <em>{unreadConvCount}</em>}
          </button>
        ))}
      </div>
      <div className="ttdm-section-label">{inboxFilter === "groups" ? "GROUP CHATS" : inboxFilter === "unread" ? "UNREAD" : inboxFilter === "dms" ? "DIRECT MESSAGES" : "CONVERSATIONS"}</div>
      <div className="ttdm-contact-scroll">
        {filteredContacts.map(contact => {
          const unread = Number(contact.unreadCount) > 0;
          return <button
            type="button"
            key={contact.uid}
            className={`ttdm-contact ${activeUid === contact.uid ? "active" : ""} ${unread ? "is-unread" : ""}`}
            title={openProfile ? "Right-click or long-press to view profile" : undefined}
            onClick={() => { if (contactPressRef.current?.fired) { contactPressRef.current.fired = false; return; } setActiveUid(contact.uid); setMobileChatOpen(true); setError(""); }}
            onContextMenu={openProfile && !contact.isGroup ? (event) => { event.preventDefault(); openProfile(contact.uid); } : undefined}
            onTouchStart={() => startContactPress(contact)}
            onTouchMove={cancelContactPress}
            onTouchEnd={cancelContactPress}
            onTouchCancel={cancelContactPress}
          >
            <span className="ttdm-contact-avatar">{contact.isGroup ? <GroupBadge name={contact.displayName} avatarUrl={contact.avatarUrl} /> : <Avatar contact={contact} />}{unread && <i className="ttdm-unread-dot" aria-hidden="true" />}{!contact.isGroup && <PresenceDot uid={contact.uid} />}</span>
            <span className="ttdm-contact-meta">
              <span className="ttdm-contact-top"><strong>{contact.isGroup ? (contact.displayName || "Group") : <UserName uid={contact.uid} fallback={contact} />}</strong><time>{listTime(contact.updatedAt)}</time></span>
              <span className="ttdm-contact-bottom"><small>{contact.lastMessage || (contact.isGroup ? (contact.memberCount || "") + " members" : contact.username ? `@${contact.username}` : "Say hello 👋")}</small>{unread && <i className="ttdm-unread">{contact.unreadCount > 99 ? "99+" : contact.unreadCount}</i>}</span>
            </span>
          </button>;
        })}
        {filteredContacts.length === 0 && <div className="ttdm-no-contacts">
          <Icon name="mail" size={26} />
          <strong>{contacts.length ? "No matches" : "No conversations yet"}</strong>
          <span>{contacts.length ? "No friends match that search." : "Friends you accept will appear here so you can message them."}</span>
        </div>}
      </div>
    </aside>

    <main
      className={`ttdm-chat ${mobileChatOpen ? "mobile-open" : ""} ${draggingFiles ? "is-dragging" : ""}`}
      onDragEnter={onChatDragEnter}
      onDragOver={onChatDragOver}
      onDragLeave={onChatDragLeave}
      onDrop={onChatDrop}
    >
      {draggingFiles && (
        <div className="ttdm-drop-overlay" aria-live="polite">
          <div className="ttdm-drop-card">
            <Icon name="image" size={28} stroke={1.9} />
            <strong>Drop to send image</strong>
            <span>Photos open in the preview tray · files send directly</span>
          </div>
        </div>
      )}
      {activeContact ? <>
        <header className="ttdm-chat-head">
          <button type="button" className="ttdm-mobile-back" aria-label="Back to conversations" onClick={() => setMobileChatOpen(false)}><Icon name="back" size={22} stroke={2.2} /></button>
          {isGroup
            ? <button type="button" className="ttdm-head-group-trigger" onClick={() => setGroupInfoOpen(true)} title="Group settings & members"><GroupBadge name={groupMeta.name || activeContact.displayName} avatarUrl={groupAvatar} /></button>
            : <Avatar contact={activeContact} onOpen={openProfile} />}
          <div className="ttdm-chat-title">
            {isGroup
              ? <strong className="ttdm-group-title-btn" onClick={() => setGroupInfoOpen(true)}>{groupMeta.name || activeContact.displayName || "Group"}</strong>
              : <strong><UserName uid={activeContact.uid} fallback={activeContact} badge onClick={openProfile ? () => openProfile(activeContact.uid) : undefined} /></strong>}
            <small className={typingUsers.length ? "is-typing" : ""}>{typingUsers.length ? "typing…" : isGroup ? `${memberCount} member${memberCount === 1 ? "" : "s"}` : liveActive.username ? `@${liveActive.username}` : "Friend"}{!typingUsers.length && !isGroup && !isIncognito(liveActive) && presenceLabel(liveActive.lastActive, presenceNow) && <span className={`tt25-presence ${isOnline(liveActive.lastActive, presenceNow) ? "is-online" : ""}`}> · {presenceLabel(liveActive.lastActive, presenceNow)}</span>}</small>
          </div>
          <div className="ttdm-head-right">
            {isGroup ? (
              <>
                {onStartGroupCall && (
                  <>
                    <button
                      type="button"
                      className="ttdm-call-btn"
                      title="Start group voice room"
                      aria-label="Start group voice room"
                      onClick={() => onStartGroupCall({
                        title: groupMeta.name || activeContact.displayName || "Group Call",
                        type: "voice",
                        tag: "Community",
                      })}
                    >
                      <Icon name="phone" size={17} />
                    </button>
                    <button
                      type="button"
                      className="ttdm-call-btn"
                      title="Start group video room"
                      aria-label="Start group video room"
                      onClick={() => onStartGroupCall({
                        title: groupMeta.name || activeContact.displayName || "Group Video",
                        type: "video",
                        tag: "Community",
                      })}
                    >
                      <Icon name="video" size={17} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`ttdm-call-btn ${infoOpen ? "is-toggled" : ""}`}
                  title={infoOpen ? "Hide group info" : "Show group info"}
                  aria-label="Toggle group info"
                  onClick={() => { if (window.innerWidth <= 1100 && isGroup) { setGroupInfoOpen(true); return; } setInfoOpen((v) => !v); }}
                >
                  <Icon name="more" size={18} />
                </button>
              </>
            ) : (
              <>
                {onStartCall && (
                  <>
                    <button
                      type="button"
                      className="ttdm-call-btn"
                      title="Start voice call"
                      aria-label="Start voice call"
                      onClick={() => onStartCall({
                        uid: activeContact.uid,
                        name: profileName(liveActive) || activeContact.displayName || "Member",
                        username: liveActive.username || activeContact.username || "",
                        avatarUrl: liveActive.avatarUrl || activeContact.avatarUrl || "",
                      }, "voice")}
                    >
                      <Icon name="phone" size={17} />
                    </button>
                    <button
                      type="button"
                      className="ttdm-call-btn"
                      title="Start video call"
                      aria-label="Start video call"
                      onClick={() => onStartCall({
                        uid: activeContact.uid,
                        name: profileName(liveActive) || activeContact.displayName || "Member",
                        username: liveActive.username || activeContact.username || "",
                        avatarUrl: liveActive.avatarUrl || activeContact.avatarUrl || "",
                      }, "video")}
                    >
                      <Icon name="video" size={17} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`ttdm-call-btn ${chatSearchOpen ? "is-toggled" : ""}`}
                  title="Search in conversation (Ctrl+F)"
                  aria-label="Search in conversation"
                  onClick={() => {
                    setChatSearchOpen((v) => {
                      const next = !v;
                      if (next) requestAnimationFrame(() => chatSearchInputRef.current?.focus());
                      else setChatSearchQuery("");
                      return next;
                    });
                  }}
                >
                  <Icon name="search" size={17} />
                </button>
                <button
                  type="button"
                  className={`ttdm-call-btn ${infoOpen ? "is-toggled" : ""}`}
                  title={infoOpen ? "Hide details" : "Show details"}
                  aria-label="Toggle conversation details"
                  onClick={() => { if (window.innerWidth <= 1100 && isGroup) { setGroupInfoOpen(true); return; } setInfoOpen((v) => !v); }}
                >
                  <Icon name="more" size={18} />
                </button>
              </>
            )}
          </div>
        </header>

        {chatSearchOpen && (
          <div className="ttdm-chat-search" role="search" aria-label="Search messages in conversation">
            <Icon name="search" size={15} />
            <input
              ref={chatSearchInputRef}
              type="search"
              value={chatSearchQuery}
              onChange={(e) => { setChatSearchQuery(e.target.value); setChatSearchIdx(0); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); stepSearch(e.shiftKey ? -1 : 1); }
                else if (e.key === "Escape") { setChatSearchOpen(false); setChatSearchQuery(""); }
              }}
              placeholder="Search in conversation…"
              aria-label="Search messages"
            />
            {chatSearchQuery.trim() && (
              <span className="ttdm-chat-search-count">
                {searchMatches.length ? `${Math.min(chatSearchIdx + 1, searchMatches.length)} / ${searchMatches.length}` : "0 / 0"}
              </span>
            )}
            <button type="button" className="ttdm-chat-search-nav" disabled={!searchMatches.length} onClick={() => stepSearch(-1)} aria-label="Previous match" title="Previous match (Shift+Enter)">
              <Icon name="up" size={14} stroke={2.4} />
            </button>
            <button type="button" className="ttdm-chat-search-nav" disabled={!searchMatches.length} onClick={() => stepSearch(1)} aria-label="Next match" title="Next match (Enter)">
              <Icon name="down" size={14} stroke={2.4} />
            </button>
            <button type="button" className="ttdm-chat-search-close" onClick={() => { setChatSearchOpen(false); setChatSearchQuery(""); }} aria-label="Close search" title="Close (Esc)">
              <Icon name="close" size={14} stroke={2.4} />
            </button>
          </div>
        )}

        {pinnedMessage && (
          <div className="ttdm-pinned-bar" role="region" aria-label="Pinned message">
            <button
              type="button"
              className="ttdm-pinned-jump"
              onClick={() => actions.jumpToMessage(pinnedMessage.id)}
              title="Jump to pinned message"
            >
              <span className="ttdm-pinned-ico" aria-hidden="true"><Icon name="pin" size={13} /></span>
              <span className="ttdm-pinned-copy">
                <b>Pinned · {pinnedMessage.senderName}</b>
                <em>{pinnedMessage.text}</em>
              </span>
            </button>
            <button
              type="button"
              className="ttdm-pinned-unpin"
              onClick={() => togglePinMessage(null)}
              aria-label="Unpin message"
              title="Unpin message"
            >
              <Icon name="close" size={13} stroke={2.4} />
            </button>
          </div>
        )}

        <div className="ttdm-thread-stage">
        <div className="ttdm-message-scroll" ref={scrollRef} onScroll={handleScroll}>
          <div className="ttdm-content" ref={contentRef}>
            <div ref={topSentinelRef} className="ttdm-top-sentinel" aria-hidden="true" />
            {older.done || !loadedRef.current ? <div className="ttdm-welcome">
              {isGroup ? <GroupBadge size="large" name={groupMeta.name || activeContact.displayName} avatarUrl={groupAvatar} /> : <Avatar contact={activeContact} size="large" onOpen={openProfile} />}
              {isGroup ? <h2>{activeContact.displayName || "Group"}</h2> : <h2><UserName uid={activeContact.uid} fallback={activeContact} onClick={openProfile ? () => openProfile(activeContact.uid) : undefined} /></h2>}
              {isGroup ? <p>{groupMeta.description ? <>{groupMeta.description}<br /><small>{memberCount} members</small></> : <>This is the beginning of the <b>{activeContact.displayName}</b> group chat · {memberCount} members.</>}</p> : <p>This is the beginning of your direct message history with <b>{profileName(liveActive)}</b>.</p>}
              {loadedRef.current && messages.length === 0 && <span className="ttdm-welcome-hint">Say hi — your first message starts the conversation 👋</span>}
            </div> : <div className="ttdm-older">
              {older.loading ? <span className="ttdm-spinner" aria-label="Loading older messages" /> : <button type="button" onClick={loadOlder}>Load older messages</button>}
            </div>}

            {timeline.map(item => item.kind === "day"
              ? <div className="ttdm-day" key={item.key} role="separator"><span>{item.label}</span></div>
              : item.kind === "unread"
              ? <div className="ttdm-unread-divider" key={item.key} role="separator"><span>New messages</span></div>
              : <MessageRow
                key={item.key}
                message={item.message}
                mine={item.mine}
                start={item.start}
                end={item.end}
                status={item.status}
                showStatusLabel={item.showStatusLabel}
                seenBy={item.seenBy}
                editing={editingId === item.message.id}
                quotedUid={item.quotedUid}
                peerUid={activeContact.uid}
                meUid={user.uid}
                group={isGroup}
                peer={peer}
                me={me}
                actions={actions}
                isPinned={Boolean(pinnedMessage && pinnedMessage.id === item.message.id)}
                isSearchMatch={searchMatchSet.has(item.message.id)}
                isSearchActive={activeSearchMsgId === item.message.id}
              />)}
            {typingUsers.length > 0 && <div className="ttdm-typing-row" aria-live="polite"><span className="ttdm-typing-bubble"><span className="ttdm-typing-dots"><i /><i /><i /></span></span><small>{typingLabel(typingUsers.map(t => { const live = t.uid ? getCachedProfile(t.uid) : null; return (live && profileName(live)) || t.displayName || (!isGroup ? profileName(liveActive) : "Someone"); }))}</small></div>}
          </div>
        </div>

        {newBelow > 0 && <button type="button" className="ttdm-jump" onClick={jumpToLatest}><Icon name="down" size={15} stroke={2.4} /> {newBelow} new message{newBelow === 1 ? "" : "s"}</button>}
        <button type="button" className={`tt25-jump ${awayFromBottom && !newBelow ? "is-on" : ""}`} aria-label="Jump to latest message" title="Jump to latest" tabIndex={awayFromBottom && !newBelow ? 0 : -1} onClick={jumpToLatest}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
        </button>
        </div>

        {contextMenu && <MessageMenu
          menu={contextMenu}
          mine={contextMenu.mine}
          touch={contextMenu.touch}
          reactions={EMOJIS}
          onReact={(emoji) => { react(contextMenu.message, emoji); setContextMenu(null); }}
          onClose={() => setContextMenu(null)}
          actions={[
            { key: "reply", label: "Reply", icon: <Icon name="reply" size={18} />, run: () => { chooseReply(contextMenu.message); if (!contextMenu.touch) composerRef.current?.focus(); } },
            ...(!contextMenu.message.deleted ? [{ key: "pin", label: pinnedMessage?.id === contextMenu.message.id ? "Unpin message" : "Pin message", icon: <Icon name="pin" size={18} />, run: () => { togglePinMessage(contextMenu.message); setContextMenu(null); } }] : []),
            ...(contextMenu.message.type === "image" && contextMenu.message.attachment?.url && !contextMenu.message.deleted ? [{ key: "view", label: "View photo", icon: <Icon name="image" size={18} />, run: () => { setViewer({ id: contextMenu.message.id, rect: null }); setContextMenu(null); } }] : []),
            ...(contextMenu.message.text && !contextMenu.message.deleted ? [{ key: "copy", label: "Copy text", icon: <Icon name="check" size={18} />, run: () => { navigator.clipboard?.writeText(contextMenu.message.text).catch(() => {}); setContextMenu(null); } }] : []),
            ...(contextMenu.message.senderUid === user.uid && !contextMenu.message.deleted && contextMenu.message.type !== "image" ? [{ key: "edit", label: "Edit message", icon: <Icon name="pen" size={18} />, run: () => { setEditingId(contextMenu.message.id); setContextMenu(null); } }] : []),
            ...(contextMenu.message.senderUid === user.uid && !contextMenu.message.deleted ? [{ key: "delete", label: "Delete message", icon: <Icon name="trash" size={18} />, danger: true, run: () => { setContextMenu(null); removeMessage(contextMenu.message); } }] : [])
          ]}
        />}

        <div className="ttdm-composer-wrap">
          {replyTo && <div className="ttdm-replying"><span><Icon name="reply" size={14} /> Replying to <b>{replyTo.senderName || "message"}</b><em>{replyTo.text || (replyTo.type === "image" ? "📷 Photo" : replyTo.attachment?.name) || ""}</em></span><button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><Icon name="close" size={14} /></button></div>}
          {error && <div className="ttdm-error" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss" onClick={() => setError("")}><Icon name="close" size={14} /></button></div>}
          {photos.length > 0 && <div className="ttdm-tray" aria-label="Photos to send">
            {photos.map(p => <div className="ttdm-tray-item" key={p.id}>
              <img src={p.url} alt="" decoding="async" />
              <button type="button" aria-label="Remove photo" onClick={() => removePhoto(p.id)}><Icon name="close" size={13} stroke={2.6} /></button>
            </div>)}
            {photos.length < MAX_PHOTOS && <button type="button" className="ttdm-tray-add" aria-label="Add more photos" onClick={() => shellRef.current?.querySelector('.ttdm-composer input[accept="image/*"]')?.click()}><Icon name="plus" size={18} stroke={2.4} /></button>}
          </div>}
          <Composer
            ref={composerRef}
            placeholder={`Message ${profileName(liveActive)}`}
            resetKey={activeUid}
            peer={peer}
            peerUid={activeUid}
            sending={sending}
            uploading={uploading}
            hasReply={Boolean(replyTo)}
            hasPhotos={photos.length > 0}
            onSend={onComposerSend}
            onTyping={handleTyping}
            onPickPhotos={onComposerPhotos}
            onAttach={onComposerAttach}
            onSendMoney={() => setSendMoneyOpen(true)}
            onSendVoice={onComposerVoice}
            onVoiceError={onComposerVoiceError}
            onEscape={onComposerEscape}
          />
          <div className="ttdm-composer-hint" aria-hidden="true"><b>Enter</b> to send · <b>Shift + Enter</b> new line</div>
        </div>
      </> : <div className="ttdm-empty-chat"><div><Icon name="mail" size={34} /></div><h2>Your conversations, in one place.</h2><p>{contacts.length ? "Pick a conversation on the left to start chatting." : "Add friends from Explore — once they accept, you can message them here."}</p></div>}
    </main>

    {infoOpen && activeContact && (
      <aside className="ttdm-info-drawer" aria-label="Conversation details">
        <div className="ttdm-info-hero">
          <button type="button" className="ttdm-info-close" aria-label="Close details" onClick={() => setInfoOpen(false)}>
            <Icon name="close" size={15} />
          </button>
          <div className="ttdm-info-avatar">
            {isGroup
              ? <GroupBadge size="large" name={groupMeta.name || activeContact.displayName} avatarUrl={groupAvatar} />
              : <Avatar contact={activeContact} size="large" onOpen={openProfile} />}
          </div>
          <h3>{isGroup ? (groupMeta.name || activeContact.displayName || "Group") : <UserName uid={activeContact.uid} fallback={activeContact} badge />}</h3>
          <p>{isGroup ? (groupMeta.description || `${memberCount} member${memberCount === 1 ? "" : "s"}`) : (liveActive.username ? `@${liveActive.username}` : "Direct message")}</p>
          {isGroup && (
            <button type="button" className="ttdm-info-settings-btn" onClick={() => setGroupInfoOpen(true)}>
              <SettingsSvg size={13} /><span>Group settings</span>
            </button>
          )}
        </div>

        <div className="ttdm-info-actions">
          <button
            type="button"
            className="ttdm-info-act"
            onClick={() => {
              if (isGroup) {
                onStartGroupCall?.({ title: groupMeta.name || activeContact.displayName || "Group Call", type: "voice", tag: "Community" });
              } else {
                onStartCall?.({ uid: activeContact.uid, name: profileName(liveActive) || activeContact.displayName || "Member", username: liveActive.username || activeContact.username || "", avatarUrl: liveActive.avatarUrl || activeContact.avatarUrl || "" }, "voice");
              }
            }}
          >
            <Icon name="phone" size={17} />
            <span>Voice</span>
          </button>
          <button
            type="button"
            className="ttdm-info-act"
            onClick={() => {
              if (isGroup) {
                onStartGroupCall?.({ title: groupMeta.name || activeContact.displayName || "Group Video", type: "video", tag: "Community" });
              } else {
                onStartCall?.({ uid: activeContact.uid, name: profileName(liveActive) || activeContact.displayName || "Member", username: liveActive.username || activeContact.username || "", avatarUrl: liveActive.avatarUrl || activeContact.avatarUrl || "" }, "video");
              }
            }}
          >
            <Icon name="video" size={17} />
            <span>Video</span>
          </button>
          <button
            type="button"
            className="ttdm-info-act is-accent"
            onClick={() => setSendMoneyOpen(true)}
          >
            <MoneySvg size={17} />
            <span>Send SOL</span>
          </button>
        </div>

        <div className="ttdm-info-section">
          <div className="ttdm-info-sec-head">
            <span>Shared Media</span>
            <em>{sharedMedia.length}</em>
          </div>
          {sharedMedia.length > 0 ? (
            <div className="ttdm-media-grid">
              {sharedMedia.slice(-12).reverse().map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className="ttdm-media-thumb"
                  onClick={() => setViewer({ id: img.id, rect: null })}
                  title={img.name || "View image"}
                >
                  <img
                    src={cloudinaryVariant(img.url, 240) || stripHash(img.url)}
                    alt={img.name || ""}
                    loading="lazy"
                    decoding="async"
                    onError={(e) => {
                      const raw = stripHash(img.url);
                      if (raw && e.currentTarget.src !== raw) {
                        e.currentTarget.src = raw;
                      } else {
                        setBrokenMediaIds(prev => {
                          if (prev.has(img.id)) return prev;
                          const next = new Set(prev);
                          next.add(img.id);
                          return next;
                        });
                      }
                    }}
                  />
                </button>
              ))}
            </div>
          ) : (
            <div className="ttdm-info-empty">No media shared yet.</div>
          )}
        </div>

        <div className="ttdm-info-section">
          <div className="ttdm-info-sec-head">
            <span>Shared Links</span>
            <em>{sharedLinks.length}</em>
          </div>
          {sharedLinks.length > 0 ? (
            <div className="ttdm-links-list">
              {sharedLinks.map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ttdm-link-card"
                  title={item.url}
                >
                  <span className="ttdm-link-ico"><Icon name="link" size={14} /></span>
                  <span className="ttdm-link-copy">
                    <strong>{item.host}</strong>
                    <small>{item.url.replace(/^https?:\/\//, "")}</small>
                  </span>
                </a>
              ))}
            </div>
          ) : (
            <div className="ttdm-info-empty">No links shared yet.</div>
          )}
        </div>

        {isGroup && (
          <div className="ttdm-info-section">
            <div className="ttdm-info-sec-head">
              <span>Members</span>
              <button type="button" className="ttdm-info-link" onClick={() => setGroupInfoOpen(true)}>Manage</button>
            </div>
            <div className="ttdm-info-members">
              {groupMembers.slice(0, 8).map((uid) => (
                <button
                  key={uid}
                  type="button"
                  className="ttdm-info-member"
                  onClick={() => openProfile?.(uid)}
                >
                  <UserAvatar uid={uid} size={28} />
                  <span><UserName uid={uid} /></span>
                </button>
              ))}
              {groupMembers.length > 8 && (
                <button type="button" className="ttdm-info-more" onClick={() => setGroupInfoOpen(true)}>
                  +{groupMembers.length - 8} more members
                </button>
              )}
            </div>
          </div>
        )}
      </aside>
    )}
    {viewer && viewerImages.length > 0 && <ImageViewer
      key={viewer.id}
      images={viewerImages}
      startIndex={Math.max(0, viewerImages.findIndex(i => i.id === viewer.id))}
      originRect={viewer.rect}
      onClose={() => setViewer(null)}
    />}
  {groupOpen && <NewGroupModal me={user} profile={profile} friends={contacts.filter(c => !c.isGroup)} onClose={() => setGroupOpen(false)} onCreated={(id) => { pendingActiveRef.current = id; setActiveUid(id); setMobileChatOpen(true); setError(""); setGroupOpen(false); }} />}
  {groupInfoOpen && isGroup && activeContact && <Suspense fallback={null}><GroupInfoModal
    groupId={activeContact.uid}
    groupName={groupMeta.name || activeContact.displayName}
    groupAvatarUrl={groupAvatar}
    groupDescription={groupMeta.description || ""}
    createdBy={groupMeta.createdBy}
    myAvatar={profile?.avatarUrl || user.photoURL || ""}
    onToast={showPayToast}
    members={groupMembers}
    me={user}
    myName={senderName()}
    friends={contacts.filter(c => !c.isGroup)}
    onClose={() => setGroupInfoOpen(false)}
    onOpenProfile={openProfile}
    onLeftOrDeleted={() => { setActiveUid(""); setMobileChatOpen(false); }}
  /></Suspense>}
  {sendMoneyOpen && activeContact && conversationId && <Suspense fallback={null}><SendMoneyModal
    me={user}
    myName={senderName()}
    myAvatar={profile?.avatarUrl || user.photoURL || ""}
    conversationId={conversationId}
    isGroup={isGroup}
    peerUid={activeContact.uid}
    peerName={profileName(liveActive)}
    groupMembers={groupMembers}
    onClose={() => setSendMoneyOpen(false)}
    onSent={(res) => showPayToast(`Sent ${res.amount} ${res.asset} in chat!`)}
  /></Suspense>}
  {payToast && <button type="button" className="ttdm-pay-toast" role="status" title="Dismiss" onClick={() => setPayToast("")}><span className="ttpm-toast-dot" aria-hidden="true" /><span>{payToast}</span><span className="ttpm-toast-x" aria-hidden="true">×</span></button>}
  </section>;
}
