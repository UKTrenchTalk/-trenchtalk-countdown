// TC-49: live Global Chat for one coin. Newest 50 stream in real time; older pages load on demand.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { UserAvatar, UserName, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { TTIcon } from "../components/TTLogo.jsx";
import { isStaffProfile } from "../admin/adminService.js";
import { useMentionPicker, renderMentions } from "../mentions/MentionPicker.jsx"; // TC-54
import { dispatchMentions } from "../mentions/mentionService.js";
import SwipeRow from "../components/SwipeToReply.jsx"; // TC-55
import { CHAT_MAX, deleteMessage, loadOlder, sendMessage, watchMessages } from "./coinChat.js";

function ago(ms, now) {
  if (!ms) return "now";
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 45) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
const msOf = (row) => (row?.createdAt?.toMillis ? row.createdAt.toMillis() : 0);

export default function CoinChat({ coinKey, symbol, uid, onRequireLogin, coinAddress = "", coinChain = "" }) {
  const me = useLiveProfile(uid);
  const canModerate = isStaffProfile(uid, me?.verified);
  const [live, setLive] = useState([]);
  const [older, setOlder] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [more, setMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sentiment, setSentiment] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState(null); // TC-55: { id, uid, name, text }
  const [unseen, setUnseen] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const atBottomRef = useRef(true);
  const prevCountRef = useRef(0);
  const prependRef = useRef(null);
  const olderCursorSet = useRef(false);

  useEffect(() => {
    olderCursorSet.current = false; // one CoinChat per coin (remounted by CoinDetail), so no state reset needed
    return watchMessages(coinKey, (rows, oldest, full) => {
      setLive(rows); setReady(true); setError("");
      if (!olderCursorSet.current) { setCursor(oldest); setMore(full); olderCursorSet.current = true; }
    }, () => { setReady(true); setError("Chat is unavailable right now."); });
  }, [coinKey]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  const rows = useMemo(() => {
    const seen = new Set();
    return [...older, ...live].filter((row) => !seen.has(row.id) && seen.add(row.id));
  }, [older, live]);

  // TC-54: recent chatters first in the @ picker; also a handle -> uid map so mentions skip a lookup.
  const chatters = useMemo(() => {
    const seen = new Map();
    for (let i = rows.length - 1; i >= 0; i -= 1) { const r = rows[i]; if (r.username && !seen.has(r.username.toLowerCase())) seen.set(r.username.toLowerCase(), { uid: r.uid, username: r.username, displayName: r.name, avatarUrl: r.avatarUrl }); }
    return [...seen.values()];
  }, [rows]);
  const mention = useMentionPicker({ value: text, onChange: setText, inputRef, members: chatters, selfUid: uid });
  const myHandle = String(me?.username || "").toLowerCase();

  // Stick to the bottom when already there; otherwise count unseen messages.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (prependRef.current != null) { el.scrollTop = el.scrollHeight - prependRef.current; prependRef.current = null; prevCountRef.current = rows.length; return; }
    const added = rows.length - prevCountRef.current;
    prevCountRef.current = rows.length;
    const mine = rows.at(-1)?.uid === uid && rows.at(-1)?.pending;
    if (atBottomRef.current || mine) { el.scrollTop = el.scrollHeight; setUnseen(0); }
    else if (added > 0) setUnseen((n) => n + added);
  }, [rows, uid]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (atBottomRef.current && unseen) setUnseen(0);
  };
  const jumpDown = () => { const el = listRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); setUnseen(0); };

  async function showOlder() {
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await loadOlder(coinKey, cursor);
      prependRef.current = listRef.current ? listRef.current.scrollHeight : null;
      setOlder((prev) => [...page.rows, ...prev]);
      setCursor(page.cursor); setMore(page.more);
    } catch { /* ignore */ } finally { setLoadingOlder(false); }
  }

  async function send(event) {
    event.preventDefault();
    if (!uid) { onRequireLogin?.(); return; }
    const body = text.trim();
    if (!body || sending) return;
    setSending(true); setError("");
    try {
      const from = { uid, name: me?.displayName || me?.username || "", username: me?.username || "", avatarUrl: me?.avatarUrl || "" };
      const messageId = await sendMessage(coinKey, from, body, sentiment, replyTo);
      dispatchMentions(body, from, { surface: "coin", messageId, coinKey, coinSymbol: symbol, coinAddress, coinChain },
        { known: new Map(chatters.map((c) => [c.username.toLowerCase(), c.uid])) }).catch(() => {});
      setText(""); setSentiment(""); setReplyTo(null);
      atBottomRef.current = true;
    } catch (err) {
      setError(err?.code === "permission-denied" ? "Slow down a second, or your account can't chat right now." : "Message didn't send. Try again.");
    } finally { setSending(false); }
  }

  const startReply = (row) => {
    if (!uid) { onRequireLogin?.(); return; }
    setReplyTo({ id: row.id, uid: row.uid, name: row.name || row.username || "", text: String(row.text || "").slice(0, 140) });
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const remove = async (row) => { try { await deleteMessage(coinKey, row.id); setOlder((prev) => prev.filter((r) => r.id !== row.id)); } catch { setError("Couldn't delete that message."); } };

  return (
    <section className="tt-cchat" aria-label={`${symbol} global chat`}>
      <header className="tt-cchat-head">
        <strong><TTIcon size={18} stroke="currentColor" strokeWidth={6.5} className="tt-cchat-mark" />Global chat<span className="tt-cchat-live" aria-hidden="true" /></strong>
        <span>${symbol} holders &amp; watchers</span>
      </header>
      <div className="tt-cchat-list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite">
        {more && <button type="button" className="tt-cchat-older" onClick={showOlder} disabled={loadingOlder}>{loadingOlder ? "Loading…" : "Load older messages"}</button>}
        {!ready && <div className="tt-cchat-skel">{[0, 1, 2, 3].map((i) => <div key={i}><span /><p><i /><i /></p></div>)}</div>}
        {ready && !rows.length && !error && (
          <div className="tt-cchat-empty"><TTIcon size={34} stroke="currentColor" strokeWidth={4.2} className="tt-cchat-empty-mark" /><strong>No messages yet</strong><p>Be the first to talk ${symbol}.</p></div>
        )}
        {rows.map((row, index) => {
          const prev = rows[index - 1];
          const grouped = prev && prev.uid === row.uid && msOf(row) - msOf(prev) < 120_000 && !row.sentiment;
          const fallback = { displayName: row.name, username: row.username, avatarUrl: row.avatarUrl };
          return (
            <SwipeRow as="article" key={row.id} onReply={() => startReply(row)} disabled={!uid || row.pending} className={`tt-cchat-msg ${grouped ? "is-grouped" : ""} ${row.pending ? "is-pending" : ""} ${row.uid === uid ? "is-mine" : ""} ${myHandle && row.uid !== uid && new RegExp(`(^|[\\s(])@${myHandle}\\b`, "i").test(row.text || "") ? "tt-msg-mentions-me" : ""}`}>
              <div className="tt-cchat-ava">{!grouped && <UserAvatar uid={row.uid} fallback={fallback} size={32} decoration={false} />}</div>
              <div className="tt-cchat-main">
                {!grouped && (
                  <div className="tt-cchat-meta">
                    <UserName uid={row.uid} fallback={fallback} badge handle />
                    <time dateTime={msOf(row) ? new Date(msOf(row)).toISOString() : undefined}>{ago(msOf(row), now)}</time>
                  </div>
                )}
                {row.replyTo?.id && <div className="tt-cchat-quote"><b>{row.replyTo.name || "Member"}</b><span>{row.replyTo.text}</span></div>}
                <p className="tt-cchat-text">
                  {row.sentiment && <span className={`tt-cchat-tag is-${row.sentiment}`}>{row.sentiment === "bull" ? "▲ Bullish" : "▼ Bearish"}</span>}
                  {renderMentions(row.text, myHandle)}
                </p>
              </div>
              {(row.uid === uid || canModerate) && !row.pending && (
                <button type="button" className="tt-cchat-del" aria-label="Delete message" title="Delete" onClick={() => remove(row)}>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
                </button>
              )}
            </SwipeRow>
          );
        })}
      </div>
      {unseen > 0 && <button type="button" className="tt-cchat-new" onClick={jumpDown}>{unseen} new message{unseen === 1 ? "" : "s"} ↓</button>}
      {error && <p className="tt-cchat-error" role="alert">{error}</p>}
      {uid && replyTo && <div className="tt-cchat-replybar"><span>Replying to <b>{replyTo.name || "Member"}</b><em>{replyTo.text}</em></span><button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>×</button></div>}
      {uid ? (
        <form className="tt-cchat-compose" onSubmit={send}>
          <div className="tt-cchat-sent" role="group" aria-label="Sentiment">
            <button type="button" className={`is-bull ${sentiment === "bull" ? "is-on" : ""}`} aria-pressed={sentiment === "bull"} title="Bullish" onClick={() => setSentiment((s) => (s === "bull" ? "" : "bull"))}>▲</button>
            <button type="button" className={`is-bear ${sentiment === "bear" ? "is-on" : ""}`} aria-pressed={sentiment === "bear"} title="Bearish" onClick={() => setSentiment((s) => (s === "bear" ? "" : "bear"))}>▼</button>
          </div>
          <input ref={inputRef} value={text} maxLength={CHAT_MAX} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { mention.onKeyDown(e); if (e.key === "Escape" && replyTo) setReplyTo(null); }} onSelect={mention.onSelect} autoComplete="off" placeholder={`Chat about $${symbol}…`} aria-label="Message" enterKeyHint="send" />
          {mention.picker}
          {text.length > CHAT_MAX - 80 && <span className="tt-cchat-count">{CHAT_MAX - text.length}</span>}
          <button type="submit" className="tt-cchat-send" disabled={!text.trim() || sending} aria-label="Send">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      ) : (
        <div className="tt-cchat-compose is-guest"><span>Log in to join the ${symbol} chat.</span></div>
      )}
    </section>
  );
}
