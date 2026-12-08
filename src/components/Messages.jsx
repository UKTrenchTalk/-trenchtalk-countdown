import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addDoc, collection, deleteDoc, doc, getDoc, limit, onSnapshot, orderBy,
  query, serverTimestamp, setDoc, updateDoc, where, increment, writeBatch
} from "firebase/firestore";
import { db } from "../firebase.js";
import { pushFor } from "../notifications/notifyServer.js"; // out16
import Icon from "./Icon.jsx";
import { UserAvatar, UserName, getCachedProfile, useLiveProfile, profileName } from "../profiles/liveProfiles.jsx";
import { presenceLabel, isOnline } from "../presence25.js";
import { cleanText, limits, retryMessage, safeUrl } from "../security/guard.js";
import { addRateStamp, cooldownMessage } from "../security/rateStamp.js";
import { guardHuman } from "../security/suspicion.js";

const MAX_MESSAGE_LENGTH = 2000;

const CLOUDINARY_CLOUD_NAME = "uv53gojj";
const CLOUDINARY_UPLOAD_PRESET = "trenchtalk_uploads";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const EMOJIS = ["👍", "❤️", "😂", "🔥", "👀", "🎉"];
const QUICK_REACTIONS = ["👍", "😂", "🔥"];
const LONG_PRESS_MS = 500;
const PICKER_EMOJIS = ["😂", "🤣", "😭", "💀", "🔥", "🚀", "📈", "📉", "💎", "🙌", "👀", "🫡", "😎", "🤝", "❤️", "👍", "🎉", "🤡", "🐸", "🌙"];
const GROUP_WINDOW_MS = 5 * 60 * 1000;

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

// The message box owns its own text. Typing re-renders only this small
// component, never the whole conversation (that was the keyboard lag). Typing
// indicator writes are throttled by the parent through onTyping.
const Composer = memo(forwardRef(function Composer({ placeholder, resetKey, sending, uploading, hasReply, onSend, onTyping, onAttach, onEscape }, ref) {
  const [text, setText] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const areaRef = useRef(null);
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
  useEffect(() => { setEmojiOpen(false); }, [resetKey]);

  const change = (value) => { setText(value); onTyping(value); };
  const submit = (event) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value || sending) return;
    setText("");
    onTyping("");
    onSend(value);
  };
  const keyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); return; }
    if (event.key === "Escape") { onEscape(); setEmojiOpen(false); }
  };
  const insertEmoji = (emoji) => {
    change(`${text}${text && !text.endsWith(" ") ? " " : ""}${emoji}`);
    setEmojiOpen(false);
    areaRef.current?.focus();
  };

  return <form className={`ttdm-composer ${hasReply ? "has-reply" : ""}`} onSubmit={submit}>
    <input ref={fileRef} type="file" hidden onChange={e => { onAttach(e.target.files?.[0]); e.target.value = ""; }} accept="image/*,video/*,.pdf,.doc,.docx,.txt,.csv,.zip,.ppt,.pptx,.xls,.xlsx" />
    <button type="button" className="ttdm-attach" title="Attach a file · images, video or documents up to 20 MB" aria-label="Attach a file" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? <span className="ttdm-spinner" /> : <Icon name="plus" size={18} stroke={2.4} />}</button>
    <textarea
      ref={areaRef}
      rows={1}
      value={text}
      onChange={e => change(e.target.value)}
      onKeyDown={keyDown}
      placeholder={placeholder}
      maxLength={MAX_MESSAGE_LENGTH}
      aria-label={placeholder}
      enterKeyHint="send"
      autoComplete="off"
    />
    <div className="ttdm-emoji-wrap">
      <button type="button" className={`ttdm-emoji ${emojiOpen ? "is-open" : ""}`} title="Emoji" aria-label="Emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(open => !open)}><Icon name="smile" size={20} /></button>
      {emojiOpen && <div className="ttdm-emoji-picker" role="dialog" aria-label="Pick an emoji">{PICKER_EMOJIS.map(emoji => <button type="button" key={emoji} onClick={() => insertEmoji(emoji)}>{emoji}</button>)}</div>}
    </div>
    <button className="ttdm-send" type="submit" aria-label="Send message" disabled={!text.trim() || sending}><Icon name="send" size={18} stroke={2.1} /></button>
  </form>;
}));

export default function Messages({ user, profile, contacts = [], preferences = null, onOpenProfile }) {
  const shellRef = useRef(null);
  const [activeUid, setActiveUid] = useState("");
  const [messages, setMessages] = useState([]);
  const [conversationReady, setConversationReady] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [editingId, setEditingId] = useState("");
  const [editingText, setEditingText] = useState("");
  const [typingUsers, setTypingUsers] = useState([]);
  const presenceNow = usePresenceClock(); // out25
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [filePreview, setFilePreview] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const bottomRef = useRef(null);
  const scrollRef = useRef(null);
  const composerRef = useRef(null);
  const nearBottomRef = useRef(true);
  const lastCountRef = useRef(0);
  const jumpOnLoadRef = useRef(true);
  const [newBelow, setNewBelow] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false); // out25: round "jump to latest" button
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const touchHoldTimer = useRef(null);
  const typingTimer = useRef(null);
  const typingWroteAt = useRef(0);
  const typingLive = useRef({});
  const sendRef = useRef(null);
  const attachRef = useRef(null);
  const escapeRef = useRef(null);
  const fileInput = useRef(null);
  const activeContact = contacts.find(c => c.uid === activeUid) || null;
  const conversationId = useMemo(() => activeUid && user?.uid ? [user.uid, activeUid].sort().join("_") : "", [user?.uid, activeUid]);
  const filteredContacts = useMemo(() => contacts
    .filter(c => { const live = getCachedProfile(c.uid) || {}; return `${live.displayName || c.displayName || ""} ${live.username || c.username || ""} ${c.displayName || ""}`.toLowerCase().includes(searchTerm.trim().toLowerCase()); })
    .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)), [contacts, searchTerm]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const syncKeyboard = () => {
      const focused = document.activeElement?.closest?.(".ttdm-composer");
      const offset = focused && viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      document.documentElement.style.setProperty("--ttdm-keyboard-offset", `${Math.round(offset)}px`);
    };
    const onFocusOut = () => setTimeout(syncKeyboard, 80);
    viewport?.addEventListener("resize", syncKeyboard);
    viewport?.addEventListener("scroll", syncKeyboard);
    window.addEventListener("resize", syncKeyboard);
    document.addEventListener("focusin", syncKeyboard);
    document.addEventListener("focusout", onFocusOut);
    syncKeyboard();
    return () => {
      viewport?.removeEventListener("resize", syncKeyboard);
      viewport?.removeEventListener("scroll", syncKeyboard);
      window.removeEventListener("resize", syncKeyboard);
      document.removeEventListener("focusin", syncKeyboard);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);


  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const viewport = window.visualViewport;
    const syncViewport = () => {
      const height = viewport?.height || window.innerHeight;
      shell.style.setProperty("--ttdm-vh", `${Math.round(height)}px`);
    };
    syncViewport();
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, []);

  useEffect(() => {
    const newest = [...contacts].sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt))[0];
    if (!activeUid && newest) setActiveUid(newest.uid);
    if (activeUid && !contacts.some(c => c.uid === activeUid)) setActiveUid(newest?.uid || "");
  }, [contacts, activeUid]);

  // Watch the parent conversation first. A brand-new conversation has no
  // messages/typing subcollections yet, so those listeners must wait until the
  // parent document exists.
  useEffect(() => {
    setMessages([]);
    setTypingUsers([]);
    setConversationReady(false);
    setError("");
    if (!conversationId || !user?.uid) return;

    const conversationRef = doc(db, "conversations", conversationId);
    const unsubscribe = onSnapshot(conversationRef, snapshot => {
      if (!snapshot.exists()) {
        setConversationReady(false);
        setMessages([]);
        setTypingUsers([]);
        return;
      }
      const participants = snapshot.data()?.participants || [];
      if (!participants.includes(user.uid) || !participants.includes(activeUid)) {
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

  useEffect(() => {
    if (!conversationId || !user?.uid || !conversationReady) {
      setMessages([]);
      return;
    }
    const messagesRef = collection(db, "conversations", conversationId, "messages");
    const q = query(messagesRef, orderBy("createdAt", "asc"), limit(200));
    const unsubscribe = onSnapshot(q, snapshot => {
      const incoming = snapshot.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
      const incomingIds = new Set(incoming.map(item => item.id));
      setMessages(current => {
        // Keep locally-rendered outgoing messages visible until the server
        // query includes their document (including while timestamps resolve).
        const pending = current.filter(item => item.optimistic && !incomingIds.has(item.id));
        return [...incoming, ...pending].sort((a, b) => {
          const at = a.createdAt?.toMillis?.() ?? new Date(a.createdAt || 0).getTime();
          const bt = b.createdAt?.toMillis?.() ?? new Date(b.createdAt || 0).getTime();
          return at - bt;
        });
      });
      setDoc(doc(db, "users", user.uid, "conversations", activeUid), {
        uid: activeUid, unreadCount: 0
      }, { merge: true }).catch(err => console.warn("Could not clear DM unread count:", err));
      snapshot.docs.forEach(messageDoc => {
        const data = messageDoc.data();
        // Respect Settings → Privacy → Read receipts (users/{uid}/preferences/app).
        if (preferencesRef.current?.readReceipts === false) return;
        if (data.senderUid !== user.uid && !data.readBy?.includes(user.uid)) {
          updateDoc(messageDoc.ref, { readBy: [...(data.readBy || []), user.uid], readAt: serverTimestamp() }).catch(err => {
            console.warn("Could not update message read receipt:", err);
          });
        }
      });
    }, err => {
      console.error("Message listener failed:", err);
      setError(`Could not load messages: ${err.code || err.message}`);
    });
    return unsubscribe;
  }, [conversationId, user?.uid, activeUid, conversationReady]);

  // Smart autoscroll. A chat always opens at the latest message (also when
  // re-opened on a phone, and after images/videos finish loading). After that
  // we only follow new messages while you're already near the bottom, otherwise
  // a "new messages" pill appears. Your own sends always scroll.
  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    if (smooth) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    else el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    jumpOnLoadRef.current = true; nearBottomRef.current = true; lastCountRef.current = 0;
    setNewBelow(0);
    setAwayFromBottom(false);
    scrollToBottom();
  }, [activeUid, scrollToBottom]);
  // Phones hide the chat (display: none) when you go back, which resets its
  // scroll position to the top, so snap to the bottom whenever it's shown again.
  useLayoutEffect(() => {
    if (!mobileChatOpen) return;
    nearBottomRef.current = true;
    scrollToBottom();
    const id = requestAnimationFrame(() => scrollToBottom());
    return () => cancelAnimationFrame(id);
  }, [mobileChatOpen, scrollToBottom]);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const added = messages.length - lastCountRef.current;
    lastCountRef.current = messages.length;
    const last = messages[messages.length - 1];
    if (jumpOnLoadRef.current) {
      if (messages.length) jumpOnLoadRef.current = false;
      scroller.scrollTop = scroller.scrollHeight;
      requestAnimationFrame(() => { if (nearBottomRef.current) scroller.scrollTop = scroller.scrollHeight; });
      return;
    }
    if (added <= 0) return;
    if (nearBottomRef.current || last?.senderUid === user?.uid) {
      requestAnimationFrame(() => scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }));
      setNewBelow(0);
    } else {
      setNewBelow(count => count + added);
    }
  }, [messages, user?.uid]);
  useEffect(() => {
    if (typingUsers.length && nearBottomRef.current) scrollToBottom(true);
  }, [typingUsers.length, scrollToBottom]);
  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    nearBottomRef.current = near;
    if (near && newBelow) setNewBelow(0);
    const away = el.scrollHeight - el.scrollTop - el.clientHeight > 150;
    setAwayFromBottom(current => (current === away ? current : away));
  }
  // Images and videos change height after they load; stay pinned if we were at the bottom.
  function handleMediaLoad() {
    if (nearBottomRef.current) scrollToBottom();
  }
  function jumpToLatest() {
    scrollToBottom(true);
    setNewBelow(0);
  }

  // Phones: an open chat goes full screen, so hide the app bars while it's open.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("tt-dm-chat-open", Boolean(mobileChatOpen && activeContact));
    return () => root.classList.remove("tt-dm-chat-open");
  }, [mobileChatOpen, activeContact]);

  useEffect(() => {
    if (!conversationId || !user?.uid || !conversationReady) {
      setTypingUsers([]);
      return;
    }
    const typingRef = collection(db, "conversations", conversationId, "typing");
    const unsubscribe = onSnapshot(typingRef, snap => {
      const now = Date.now();
      setTypingUsers(snap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(t => t.uid !== user.uid && t.updatedAt?.toMillis && now - t.updatedAt.toMillis() < 6000));
    }, err => {
      console.warn("Typing listener failed:", err);
    });
    return unsubscribe;
  }, [conversationId, user?.uid, conversationReady]);

  useEffect(() => () => { clearTimeout(typingTimer.current); clearTimeout(touchHoldTimer.current); }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = event => { if (event.key === "Escape") close(); };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [contextMenu]);

  // Clear the selected conversation's unread badge for this account.
  useEffect(() => {
    if (!user?.uid || !activeUid) return;
    setDoc(doc(db, "users", user.uid, "conversations", activeUid), {
      uid: activeUid, unreadCount: 0
    }, { merge: true }).catch(err => console.warn("Could not clear DM unread count:", err));
  }, [user?.uid, activeUid]);

  const ensureConversation = useCallback(async () => {
    if (!user?.uid || !activeUid) throw new Error("Choose a friend first.");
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
  }, [user?.uid, activeUid]);

  // Initialise the deterministic conversation document when an accepted friend is opened.
  useEffect(() => {
    if (!activeUid || !user?.uid) return;
    ensureConversation().catch(err => {
      console.error("Could not initialise conversation:", err);
      setError(`Could not initialise this conversation: ${err.code || err.message}`);
    });
  }, [ensureConversation, activeUid, user?.uid]);

  // Typing indicator: one write at most every ~2.5s while typing, and the
  // "stopped typing" delete is debounced. Nothing here re-renders the chat.
  typingLive.current = { conversationId, uid: user?.uid, ready: conversationReady, name: profile?.displayName || user?.displayName || "Someone" };
  const handleTyping = useCallback((value) => {
    const live = typingLive.current;
    if (!live.conversationId || !live.uid || !live.ready) return;
    const typingRef = doc(db, "conversations", live.conversationId, "typing", live.uid);
    clearTimeout(typingTimer.current);
    if (!value.trim()) { typingWroteAt.current = 0; deleteDoc(typingRef).catch(() => {}); return; }
    const now = Date.now();
    if (now - typingWroteAt.current > 2500) {
      typingWroteAt.current = now;
      setDoc(typingRef, { uid: live.uid, displayName: live.name, updatedAt: serverTimestamp() }).catch(() => {});
    }
    typingTimer.current = setTimeout(() => { typingWroteAt.current = 0; deleteDoc(typingRef).catch(() => {}); }, 3500);
  }, []);

  async function sendMessage(value) {
    const text = cleanText(value, MAX_MESSAGE_LENGTH);
    if (!text || !activeUid || sending) return;
    const gate = limits.message.hit(user?.uid);
    if (!gate.ok) { composerRef.current?.restore(String(value || "")); setError(retryMessage(gate.retryIn, "sending")); return; }
    try { await guardHuman("message", text); }
    catch (checkError) { composerRef.current?.restore(String(value || "")); setError(checkError.message); return; }
    setSending(true); setError("");
    let optimisticId = "";
    try {
      const id = await ensureConversation();
      const senderName = profile?.displayName || user.displayName || user.email?.split("@")[0] || "Member";
      const messageRef = doc(collection(db, "conversations", id, "messages"));
      optimisticId = messageRef.id;
      const optimisticMessage = {
        id: optimisticId, senderUid: user.uid, senderName,
        senderAvatarUrl: profile?.avatarUrl || user.photoURL || "",
        text, type: "text", createdAt: new Date(), readBy: [user.uid],
        ...(replyTo ? { replyTo: { id: replyTo.id, text: replyTo.text || replyTo.attachment?.name || "Attachment", senderName: replyTo.senderName || "Member" } } : {}),
        optimistic: true
      };
      // Render immediately. The live Firestore snapshot replaces this local
      // copy when the server confirms the write.
      setMessages(current => [...current.filter(item => item.id !== optimisticId), optimisticMessage]);
      setReplyTo(null);
      const sendBatch = writeBatch(db);
      sendBatch.set(messageRef, {
        senderUid: user.uid, senderName,
        senderAvatarUrl: profile?.avatarUrl || user.photoURL || "",
        text, type: "text", createdAt: serverTimestamp(),
        readBy: [user.uid], ...(optimisticMessage.replyTo ? { replyTo: optimisticMessage.replyTo } : {})
      });
      addRateStamp(sendBatch, db, user.uid, "dm"); // server-side cooldown (firestore.rules)
      await sendBatch.commit();
      await updateDoc(doc(db, "conversations", id), { lastMessage: text.slice(0, 180), lastMessageAt: serverTimestamp(), updatedAt: serverTimestamp(), lastSenderUid: user.uid });
      await Promise.all([
        setDoc(doc(db, "users", user.uid, "conversations", activeUid), { uid: activeUid, conversationId: id, lastMessage: text.slice(0, 180), updatedAt: serverTimestamp() }, { merge: true }),
        setDoc(doc(db, "users", activeUid, "conversations", user.uid), { uid: user.uid, conversationId: id, lastMessage: text.slice(0, 180), updatedAt: serverTimestamp(), unreadCount: increment(1) }, { merge: true })
      ]);
      pushFor("message", activeUid, { conversationId: id, messageId: messageRef.id }); // out16: server reads the message itself
      deleteDoc(doc(db, "conversations", id, "typing", user.uid)).catch(() => {});
    } catch (err) {
      composerRef.current?.restore(text);
      if (optimisticId) setMessages(current => current.filter(item => item.id !== optimisticId));
      console.error("Send message failed:", err); setError(err?.code === "permission-denied" ? cooldownMessage("sending") : (err.message || "Message could not be sent."));
    } finally { setSending(false); }
  }

  async function sendAttachment(file) {
    if (!file || !activeUid) return;
    if (file.size > MAX_FILE_BYTES) { setError("Files must be 20 MB or smaller."); return; }
    const attachGate = limits.attachment.hit(user?.uid);
    if (!attachGate.ok) { setError(retryMessage(attachGate.retryIn, "uploading")); if (fileInput.current) fileInput.current.value = ""; return; }
    setUploading(true); setError("");
    try {
      const id = await ensureConversation();
      const formData = new FormData();
      formData.append("file", file);
      formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
      // The preset places uploads in the configured trenchtalk folder.
      const uploadResponse = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`, {
        method: "POST",
        body: formData
      });
      const uploaded = await uploadResponse.json();
      if (!uploadResponse.ok || !uploaded.secure_url) {
        throw new Error(uploaded.error?.message || "Cloudinary could not upload this file.");
      }
      const kind = fileKind(file);
      const attachBatch = writeBatch(db);
      addRateStamp(attachBatch, db, user.uid, "dm");
      attachBatch.set(doc(collection(db, "conversations", id, "messages")), {
        senderUid: user.uid, senderName: profile?.displayName || user.displayName || "Member", senderAvatarUrl: profile?.avatarUrl || "",
        text: "", type: kind, attachment: { name: cleanText(file.name, 180) || "file", size: file.size, contentType: file.type, url: uploaded.secure_url, publicId: uploaded.public_id, resourceType: uploaded.resource_type, format: uploaded.format },
        createdAt: serverTimestamp(), readBy: [user.uid]
      });
      await attachBatch.commit();
      await updateDoc(doc(db, "conversations", id), { lastMessage: kind === "image" ? "📷 Image" : kind === "video" ? "🎬 Video" : `📎 ${cleanText(file.name, 120)}`, lastMessageAt: serverTimestamp(), updatedAt: serverTimestamp(), lastSenderUid: user.uid });
      await Promise.all([
        setDoc(doc(db, "users", user.uid, "conversations", activeUid), { uid: activeUid, conversationId: id, lastMessage: kind === "image" ? "📷 Image" : `📎 ${cleanText(file.name, 120)}`, updatedAt: serverTimestamp() }, { merge: true }),
        setDoc(doc(db, "users", activeUid, "conversations", user.uid), { uid: user.uid, conversationId: id, lastMessage: kind === "image" ? "📷 Image" : `📎 ${cleanText(file.name, 120)}`, updatedAt: serverTimestamp(), unreadCount: increment(1) }, { merge: true })
      ]);
    } catch (err) { console.error("Attachment upload failed:", err); setError(err.message || "Attachment upload failed."); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ""; }
  }

  attachRef.current = sendAttachment;

  async function editMessage(message) {
    const nextText = cleanText(editingText, MAX_MESSAGE_LENGTH);
    if (!nextText) return;
    try { await updateDoc(doc(db, "conversations", conversationId, "messages", message.id), { text: nextText, edited: true, editedAt: serverTimestamp() }); setEditingId(""); setEditingText(""); }
    catch (err) { setError("Could not edit this message."); }
  }
  async function removeMessage(message) {
    if (!window.confirm("Delete this message for everyone?")) return;
    try { await updateDoc(doc(db, "conversations", conversationId, "messages", message.id), { deleted: true, text: "This message was deleted.", attachment: null, deletedAt: serverTimestamp() }); }
    catch (err) { setError("Could not delete this message."); }
  }
  async function react(message, emoji) {
    const current = message.reactions || {};
    const users = current[emoji] || [];
    const next = users.includes(user.uid) ? users.filter(uid => uid !== user.uid) : [...users, user.uid];
    try { await updateDoc(doc(db, "conversations", conversationId, "messages", message.id), { [`reactions.${emoji}`]: next }); }
    catch (err) { setError("Could not update reaction."); }
  }

  function startMessagePress(event, message) {
    if (event.pointerType === "mouse") return;
    clearTimeout(touchHoldTimer.current);
    const point = event.touches?.[0] || event;
    const x = point.clientX;
    const y = point.clientY;
    touchHoldTimer.current = setTimeout(() => {
      openMessageMenu({ preventDefault() {}, stopPropagation() {}, clientX: x, clientY: y, currentTarget: event.currentTarget }, message);
    }, 480);
  }
  function cancelMessagePress() { clearTimeout(touchHoldTimer.current); }

  function openMessageMenu(event, message) {
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 238;
    const menuHeight = message.senderUid === user.uid ? 190 : 150;
    const target = event.currentTarget?.getBoundingClientRect?.();
    const anchorX = target ? target.left + target.width / 2 : event.clientX;
    const anchorY = target ? target.top : event.clientY;
    const placeAbove = anchorY > menuHeight + 28;
    setContextMenu({
      message,
      x: Math.max(8, Math.min(anchorX - menuWidth / 2, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(placeAbove ? anchorY - menuHeight - 10 : (target ? target.bottom + 10 : anchorY), window.innerHeight - menuHeight - 8))
    });
  }

  function chooseReply(message) {
    setReplyTo(message);
    setContextMenu(null);
  }

  sendRef.current = sendMessage;
  const onComposerSend = useCallback((text) => sendRef.current?.(text), []);
  const onComposerAttach = useCallback((file) => attachRef.current?.(file), []);
  const onComposerEscape = useCallback(() => escapeRef.current?.(), []);
  escapeRef.current = () => { if (replyTo) setReplyTo(null); };

  // Live (current) name, falling back to the copy saved on the inbox doc.
  const contactName = contact => profileName({ ...(contact || {}), ...(getCachedProfile(contact?.uid) || {}) });
  const liveActive = useLiveProfile(activeContact?.uid, activeContact);
  const openProfile = onOpenProfile ? (uid) => onOpenProfile(uid) : undefined;
  const contactPressRef = useRef(null);
  const startContactPress = (contact) => {
    if (!openProfile) return;
    clearTimeout(contactPressRef.current?.timer);
    contactPressRef.current = { uid: contact.uid, fired: false, timer: setTimeout(() => { contactPressRef.current.fired = true; navigator.vibrate?.(12); openProfile(contact.uid); }, LONG_PRESS_MS) };
  };
  const cancelContactPress = () => clearTimeout(contactPressRef.current?.timer);

  // Build the chat timeline: day dividers + consecutive messages grouped like Discord.
  const timeline = [];
  let previous = null;
  let lastMineId = "";
  for (const message of messages) {
    const ms = toMillis(message.createdAt) || Date.now();
    const dayKey = new Date(ms).toDateString();
    if (!previous || previous.dayKey !== dayKey) timeline.push({ kind: "day", key: `day-${dayKey}`, label: dayLabel(ms) });
    const grouped = Boolean(previous && previous.dayKey === dayKey && previous.senderUid === message.senderUid && ms - previous.ms < GROUP_WINDOW_MS && !message.replyTo);
    timeline.push({ kind: "message", key: message.id, message, grouped });
    previous = { dayKey, senderUid: message.senderUid, ms };
    if (message.senderUid === user.uid) lastMineId = message.id;
  }

  return <section ref={shellRef} className={`ttdm-shell ${mobileChatOpen && activeContact ? "is-chat-open" : ""}`}>
    <aside className="ttdm-sidebar" aria-label="Conversations">
      <div className="ttdm-sidebar-head">
        <div><span className="tt-eyebrow">YOUR INBOX</span><h1>Messages</h1></div>
        <span className="ttdm-count" title={`${contacts.length} conversations`}>{contacts.length}</span>
      </div>
      <label className="ttdm-search">
        <Icon name="search" size={16} />
        <input value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Find or start a conversation" aria-label="Search conversations" />
        {searchTerm && <button type="button" className="ttdm-search-clear" aria-label="Clear search" onClick={() => setSearchTerm("")}><Icon name="close" size={14} /></button>}
      </label>
      <div className="ttdm-section-label">DIRECT MESSAGES</div>
      <div className="ttdm-contact-scroll">
        {filteredContacts.map(contact => {
          const unread = Number(contact.unreadCount) > 0;
          return <button
            type="button"
            key={contact.uid}
            className={`ttdm-contact ${activeUid === contact.uid ? "active" : ""} ${unread ? "is-unread" : ""}`}
            title={openProfile ? "Right-click or long-press to view profile" : undefined}
            onClick={() => { if (contactPressRef.current?.fired) { contactPressRef.current.fired = false; return; } setActiveUid(contact.uid); setMobileChatOpen(true); setError(""); }}
            onContextMenu={openProfile ? (event) => { event.preventDefault(); openProfile(contact.uid); } : undefined}
            onTouchStart={() => startContactPress(contact)}
            onTouchMove={cancelContactPress}
            onTouchEnd={cancelContactPress}
            onTouchCancel={cancelContactPress}
          >
            <span className="ttdm-contact-avatar"><Avatar contact={contact} />{unread && <i className="ttdm-unread-dot" aria-hidden="true" />}<PresenceDot uid={contact.uid} /></span>
            <span className="ttdm-contact-meta">
              <span className="ttdm-contact-top"><strong><UserName uid={contact.uid} fallback={contact} /></strong><time>{listTime(contact.updatedAt)}</time></span>
              <span className="ttdm-contact-bottom"><small>{contact.lastMessage || (contact.username ? `@${contact.username}` : "Say hello 👋")}</small>{unread && <i className="ttdm-unread">{contact.unreadCount > 99 ? "99+" : contact.unreadCount}</i>}</span>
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

    <main className={`ttdm-chat ${mobileChatOpen ? "mobile-open" : ""}`}>
      {activeContact ? <>
        <header className="ttdm-chat-head">
          <button type="button" className="ttdm-mobile-back" aria-label="Back to conversations" onClick={() => setMobileChatOpen(false)}><Icon name="back" size={22} stroke={2.2} /></button>
          <Avatar contact={activeContact} onOpen={openProfile} />
          <div className="ttdm-chat-title">
            <strong><UserName uid={activeContact.uid} fallback={activeContact} badge onClick={openProfile ? () => openProfile(activeContact.uid) : undefined} /></strong>
            <small className={typingUsers.length ? "is-typing" : ""}>{typingUsers.length ? "typing…" : liveActive.username ? `@${liveActive.username}` : "Friend"}{!typingUsers.length && presenceLabel(liveActive.lastActive, presenceNow) && <span className={`tt25-presence ${isOnline(liveActive.lastActive, presenceNow) ? "is-online" : ""}`}> · {presenceLabel(liveActive.lastActive, presenceNow)}</span>}</small>
          </div>
          <span className="ttdm-encrypted-label">DIRECT MESSAGE</span>
        </header>

        <div className="ttdm-message-scroll" ref={scrollRef} onScroll={handleScroll} onLoadCapture={handleMediaLoad} onLoadedMetadataCapture={handleMediaLoad}>
          <div className="ttdm-welcome">
            <Avatar contact={activeContact} size="large" onOpen={openProfile} />
            <h2><UserName uid={activeContact.uid} fallback={activeContact} onClick={openProfile ? () => openProfile(activeContact.uid) : undefined} /></h2>
            <p>This is the beginning of your direct message history with <b>{profileName(liveActive)}</b>.</p>
            {messages.length === 0 && <span className="ttdm-welcome-hint">Say hi — your first message starts the conversation 👋</span>}
          </div>

          {timeline.map(item => {
            if (item.kind === "day") return <div className="ttdm-day-divider" key={item.key} role="separator"><span>{item.label}</span></div>;
            const { message, grouped } = item;
            const mine = message.senderUid === user.uid;
            const senderUid = message.senderUid || (mine ? user.uid : activeContact.uid);
            const fallbackSender = mine
              ? { displayName: profile?.displayName || message.senderName || "You", username: profile?.username, avatarUrl: profile?.avatarUrl || message.senderAvatarUrl }
              : { displayName: message.senderName || activeContact.displayName, username: activeContact.username, avatarUrl: message.senderAvatarUrl || activeContact.avatarUrl };
            const openSender = openProfile ? () => openProfile(senderUid) : undefined;
            const quoted = message.replyTo ? messages.find(item => item.id === message.replyTo.id) : null;
            return <article
              key={item.key}
              onContextMenu={event => openMessageMenu(event, message)}
              onTouchStart={event => startMessagePress(event, message)}
              onTouchMove={cancelMessagePress}
              onTouchEnd={cancelMessagePress}
              onTouchCancel={cancelMessagePress}
              className={`ttdm-message ${mine ? "mine" : "theirs"} ${grouped ? "is-grouped" : ""} ${message.optimistic ? "is-pending" : ""}`}
            >
              <div className="ttdm-message-gutter">
                {grouped ? <time className="ttdm-gutter-time" title={fullStamp(message.createdAt)}>{stamp(message.createdAt)}</time> : <Avatar uid={senderUid} contact={fallbackSender} onOpen={openProfile} />}
              </div>
              <div className="ttdm-message-body">
                {!grouped && <div className="ttdm-message-meta"><strong><UserName uid={senderUid} fallback={fallbackSender} onClick={openSender} /></strong><time title={fullStamp(message.createdAt)}>{fullStamp(message.createdAt)}</time></div>}
                {message.replyTo && <div className="ttdm-reply-quote"><Icon name="reply" size={13} /><b>{quoted?.senderUid ? <LiveName uid={quoted.senderUid} fallback={{ displayName: message.replyTo.senderName }} /> : message.replyTo.senderName}</b><span>{message.replyTo.text}</span></div>}
                {message.deleted ? <p className="ttdm-deleted">This message was deleted.</p> : editingId === message.id ? <div className="ttdm-edit-box">
                  <input autoFocus value={editingText} onChange={e => setEditingText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") editMessage(message); if (e.key === "Escape") setEditingId(""); }} aria-label="Edit message" />
                  <div><span>Enter to save · Esc to cancel</span><button type="button" onClick={() => setEditingId("")}>Cancel</button><button type="button" className="is-primary" onClick={() => editMessage(message)}>Save</button></div>
                </div> : <>
                  {message.text && <p className="ttdm-message-text">{message.text}{message.edited && <small className="ttdm-edited"> (edited)</small>}</p>}
                  {safeUrl(message.attachment?.url) && <div className="ttdm-attachment">{message.type === "image" ? <a href={message.attachment.url} target="_blank" rel="noopener noreferrer"><img src={message.attachment.url} alt={message.attachment.name} loading="lazy" /></a> : message.type === "video" ? <video src={message.attachment.url} controls preload="metadata" /> : <a className="ttdm-file-card" href={message.attachment.url} target="_blank" rel="noopener noreferrer" download><span><Icon name="paperclip" size={18} /></span><div><b>{message.attachment.name}</b><small>{(message.attachment.size / 1024 / 1024).toFixed(2)} MB · Download</small></div></a>}</div>}
                </>}
                {message.reactions && <div className="ttdm-reactions">{Object.entries(message.reactions).filter(([, ids]) => ids?.length).map(([emoji, ids]) => <button type="button" key={emoji} className={ids.includes(user.uid) ? "selected" : ""} onClick={() => react(message, emoji)}>{emoji} <span>{ids.length}</span></button>)}</div>}
                {mine && message.optimistic && <small className="ttdm-read-state is-sending">Sending…</small>}
                {mine && !message.optimistic && message.id === lastMineId && <small className="ttdm-read-state">{(message.readBy || []).includes(activeUid) ? <><Icon name="check" size={12} stroke={2.6} /> Seen</> : "Sent"}</small>}
              </div>
              {!message.deleted && !message.optimistic && <div className="ttdm-hover-actions" role="toolbar" aria-label="Message actions">
                {QUICK_REACTIONS.map(emoji => <button type="button" key={emoji} title={`React ${emoji}`} onClick={() => react(message, emoji)}>{emoji}</button>)}
                <button type="button" title="Reply" aria-label="Reply" onClick={() => { chooseReply(message); composerRef.current?.focus(); }}><Icon name="reply" size={16} /></button>
                {mine && <button type="button" title="Edit" aria-label="Edit" onClick={() => { setEditingId(message.id); setEditingText(message.text || ""); }}><Icon name="pen" size={15} /></button>}
                {mine && <button type="button" className="danger" title="Delete" aria-label="Delete" onClick={() => removeMessage(message)}><Icon name="trash" size={15} /></button>}
                <button type="button" title="More" aria-label="More actions" onClick={event => openMessageMenu(event, message)}><Icon name="more" size={18} stroke={3} /></button>
              </div>}
            </article>;
          })}
          {typingUsers.length > 0 && <div className="ttdm-typing" aria-live="polite"><span className="ttdm-typing-dots"><i /><i /><i /></span><b>{profileName(liveActive)}</b> is typing…</div>}
          <div ref={bottomRef} />
        </div>

        {newBelow > 0 && <button type="button" className="ttdm-jump" onClick={jumpToLatest}><Icon name="down" size={15} stroke={2.4} /> {newBelow} new message{newBelow === 1 ? "" : "s"}</button>}
        <button type="button" className={`tt25-jump ${awayFromBottom && !newBelow ? "is-on" : ""}`} aria-label="Jump to latest message" title="Jump to latest" tabIndex={awayFromBottom && !newBelow ? 0 : -1} onClick={jumpToLatest}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
        </button>

        {contextMenu && <div className="ttdm-context-backdrop" onClick={() => setContextMenu(null)}>
          <div className="ttdm-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onClick={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}>
            <div className="ttdm-context-reactions">{EMOJIS.map(emoji => <button key={emoji} type="button" title={`React ${emoji}`} onClick={() => { react(contextMenu.message, emoji); setContextMenu(null); }}>{emoji}</button>)}</div>
            <button type="button" onClick={() => { chooseReply(contextMenu.message); composerRef.current?.focus(); }}><Icon name="reply" size={16} /> Reply</button>
            {contextMenu.message.text && <button type="button" onClick={() => { navigator.clipboard?.writeText(contextMenu.message.text).catch(() => {}); setContextMenu(null); }}><Icon name="check" size={16} /> Copy text</button>}
            {contextMenu.message.senderUid === user.uid && !contextMenu.message.deleted && <>
              <button type="button" onClick={() => { setEditingId(contextMenu.message.id); setEditingText(contextMenu.message.text || ""); setContextMenu(null); }}><Icon name="pen" size={16} /> Edit message</button>
              <button type="button" className="danger" onClick={() => { removeMessage(contextMenu.message); setContextMenu(null); }}><Icon name="trash" size={16} /> Delete message</button>
            </>}
          </div>
        </div>}

        <div className="ttdm-composer-wrap">
          {replyTo && <div className="ttdm-replying"><span><Icon name="reply" size={14} /> Replying to <b>{replyTo.senderName || "message"}</b><em>{replyTo.text || replyTo.attachment?.name || ""}</em></span><button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><Icon name="close" size={14} /></button></div>}
          {error && <div className="ttdm-error" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss" onClick={() => setError("")}><Icon name="close" size={14} /></button></div>}
          <Composer
            ref={composerRef}
            placeholder={`Message ${profileName(liveActive)}`}
            resetKey={activeUid}
            sending={sending}
            uploading={uploading}
            hasReply={Boolean(replyTo)}
            onSend={onComposerSend}
            onTyping={handleTyping}
            onAttach={onComposerAttach}
            onEscape={onComposerEscape}
          />
          <div className="ttdm-composer-hint" aria-hidden="true"><b>Enter</b> to send · <b>Shift + Enter</b> new line</div>
        </div>
      </> : <div className="ttdm-empty-chat"><div><Icon name="mail" size={34} /></div><h2>Your conversations, in one place.</h2><p>{contacts.length ? "Pick a conversation on the left to start chatting." : "Add friends from Explore — once they accept, you can message them here."}</p></div>}
    </main>
  </section>;
}