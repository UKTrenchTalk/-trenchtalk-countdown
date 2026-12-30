// TC-54: "@" autocomplete for any chat composer + @handle highlighting in messages.
//   const mention = useMentionPicker({ value, onChange, inputRef, members });
//   <textarea onKeyDown={e => { if (mention.onKeyDown(e)) return; ... }} onSelect={mention.onSelect} />  {mention.picker}
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { searchMembers, useUnreadMentions } from "./mentionService.js";
import "./mentions.css";

const TOKEN_RE = /(?:^|[\s(])@([a-z0-9_]{0,24})$/i;
const norm = (m) => ({ uid: m.uid || "", username: String(m.username || "").toLowerCase(), displayName: m.displayName || m.name || "", avatarUrl: m.avatarUrl || "" });

function Avatar({ m }) {
  return m.avatarUrl ? <img className="tt-mention-av" src={m.avatarUrl} alt="" loading="lazy" />
    : <span className="tt-mention-av is-fallback" aria-hidden="true">{(m.displayName || m.username || "?").slice(0, 1).toUpperCase()}</span>;
}

export function useMentionPicker({ value, onChange, inputRef, members = [], selfUid = "", everyone = false }) {
  const [caret, setCaret] = useState(null);
  const [index, setIndex] = useState(0);
  const [remote, setRemote] = useState([]);
  const [closedAt, setClosedAt] = useState(-1);
  const [rect, setRect] = useState(null);

  const pos = caret == null ? String(value || "").length : Math.min(caret, String(value || "").length);
  const match = TOKEN_RE.exec(String(value || "").slice(0, pos));
  const q = match ? match[1].toLowerCase() : null;
  const start = match ? pos - match[1].length - 1 : -1;
  const open = q != null && closedAt !== start;

  const local = useMemo(() => {
    const seen = new Set();
    return members.map(norm).filter((m) => m.username && m.uid !== selfUid && !seen.has(m.username) && seen.add(m.username));
  }, [members, selfUid]);

  useEffect(() => {
    if (!open) { setRemote([]); return undefined; }
    let live = true;
    const t = setTimeout(() => { searchMembers(q).then((rows) => { if (live) setRemote(rows); }); }, 160);
    return () => { live = false; clearTimeout(t); };
  }, [open, q]);

  const options = useMemo(() => {
    if (!open) return [];
    const hit = (m) => !q || m.username.startsWith(q) || m.displayName.toLowerCase().startsWith(q);
    const seen = new Set();
    const people = [...local.filter(hit), ...remote.map(norm).filter(hit)]
      .filter((m) => m.uid !== selfUid && !seen.has(m.username) && seen.add(m.username)).slice(0, 6);
    // TC-147: @everyone for owners / managers (community rooms only).
    return everyone && "everyone".startsWith(q || "") ? [{ uid: "__everyone__", username: "everyone", displayName: "everyone", everyone: true }, ...people] : people;
  }, [open, q, local, remote, selfUid, everyone]);

  useEffect(() => { setIndex(0); }, [q]);
  useLayoutEffect(() => {
    if (!open || !options.length) { setRect(null); return; }
    const el = inputRef.current;
    if (el) { const r = el.getBoundingClientRect(); setRect({ left: r.left, width: r.width, top: r.top }); }
  }, [open, options.length, inputRef]);

  const pick = useCallback((m) => {
    if (!m || start < 0) return;
    const text = String(value || "");
    const next = `${text.slice(0, start)}@${m.username} ${text.slice(pos).replace(/^\s+/, "")}`;
    const at = start + m.username.length + 2;
    onChange(next);
    setCaret(at);
    requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); try { el.setSelectionRange(at, at); } catch { /* ignore */ } } });
  }, [value, start, pos, onChange, inputRef]);

  const onKeyDown = useCallback((e) => {
    if (!open || !options.length || e.nativeEvent?.isComposing) return false;
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => (i + 1) % options.length); return true; }
    if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => (i - 1 + options.length) % options.length); return true; }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(options[index] || options[0]); return true; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setClosedAt(start); return true; }
    return false;
  }, [open, options, index, pick, start]);

  const onSelect = useCallback((e) => { setCaret(e.target.selectionStart ?? null); }, []);

  const picker = open && options.length && rect && typeof document !== "undefined" ? createPortal(
    <div className="tt-mention-pop" role="listbox" aria-label="Mention someone"
      style={{ left: Math.max(8, rect.left), width: Math.min(Math.max(rect.width, 240), 360), bottom: Math.max(8, window.innerHeight - rect.top + 6) }}
      onMouseDown={(e) => e.preventDefault()}>
      <div className="tt-mention-head">Mention a member</div>
      {options.map((m, i) => (
        <button key={m.username} type="button" role="option" aria-selected={i === index} className={`tt-mention-opt ${i === index ? "is-on" : ""}`}
          onMouseEnter={() => setIndex(i)} onClick={() => pick(m)}>
          {m.everyone ? <span className="tt-mention-av is-fallback" aria-hidden="true">@</span> : <Avatar m={m} />}
          <span className="tt-mention-copy"><b>{m.everyone ? "@everyone" : (m.displayName || m.username)}</b><small>{m.everyone ? "Ping everyone in this community" : `@${m.username}`}</small></span>
        </button>
      ))}
    </div>, document.body) : null;

  return { onKeyDown, onSelect, picker, open: Boolean(open && options.length) };
}

/** Split text into plain strings + highlighted @handle pills. */
export function renderMentions(text, myUsername = "", keyPrefix = "m") {
  const s = String(text || "");
  const me = String(myUsername || "").toLowerCase();
  const out = [];
  const re = /(^|[\s(])@([a-z0-9_]{2,24})/gi;
  let last = 0; let m;
  while ((m = re.exec(s))) {
    const at = m.index + m[1].length;
    if (at > last) out.push(s.slice(last, at));
    const handle = m[2].toLowerCase();
    out.push(<span key={`${keyPrefix}${at}`} className={`tt-mention-tag ${me && handle === me ? "is-me" : ""} ${handle === "everyone" ? "is-everyone" : ""}`}>@{m[2]}</span>);
    last = at + m[2].length + 1;
  }
  if (last < s.length) out.push(s.slice(last));
  return out.length ? out : [s];
}

/** Tiny red dot shown wherever an unread mention lives. Pass a matcher. */
export function MentionDot({ match, className = "", label = "You were mentioned" }) {
  const items = useUnreadMentions();
  if (!items.some(match)) return null;
  return <span className={`tt-mention-dot ${className}`} role="status" aria-label={label} title={label} />;
}
export function useHasMention(match) {
  const items = useUnreadMentions();
  return items.some(match);
}
