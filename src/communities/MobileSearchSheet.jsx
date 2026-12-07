// out24: phone community search overlay. Sits to the right of the floating rail; lists every community as compact rows.
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { joinCommunity, listCommunities } from "./communityService.js";
import { CommunityIcon } from "./CommunityIcon.jsx";

export default function MobileSearchSheet({ user, joinedIds, onClose, onOpen }) {
  const [all, setAll] = useState(null);
  const [text, setText] = useState("");
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState("");
  const [joined, setJoined] = useState(() => new Set(joinedIds));
  const input = useRef(null);
  useEffect(() => {
    let live = true;
    listCommunities({ sort: "trending" }).then(async (page) => {
      let items = page.items, cursor = page.cursor, done = page.done, n = 0;
      while (!done && n < 4) { const next = await listCommunities({ sort: "trending", cursor }); items = [...items, ...next.items]; cursor = next.cursor; done = next.done; n += 1; }
      if (live) setAll(items);
    }).catch(() => { if (live) setAll([]); });
    const t = setTimeout(() => input.current?.focus(), 150);
    return () => { live = false; clearTimeout(t); };
  }, []);
  useEffect(() => { setJoined(new Set(joinedIds)); }, [joinedIds]);
  const tags = useMemo(() => {
    const c = new Map(); (all || []).forEach(x => (x.tags || []).forEach(t => c.set(t, (c.get(t) || 0) + 1)));
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  }, [all]);
  const q = text.trim().toLowerCase().replace(/^c\//, "");
  const list = (all || []).filter(c => (!q || String(c.name || "").toLowerCase().includes(q) || String(c.id).toLowerCase().includes(q)) && (!tag || (c.tags || []).includes(tag)));
  async function join(c) {
    if (c.visibility === "private") { onOpen(c.id); return; }
    setBusy(c.id);
    try { await joinCommunity(user, c.id); setJoined(s => new Set([...s, c.id])); }
    catch { onOpen(c.id); }
    finally { setBusy(""); }
  }
  return (
    <div className="tt24-search" role="dialog" aria-modal="true" aria-label="Find communities">
      <div className="tt24-search-head">
        <label className="tt24-search-input"><Icon name="search" size={17} />
          <input ref={input} type="search" value={text} onChange={e => setText(e.target.value)} placeholder="Search communities or c/url" aria-label="Search communities" autoComplete="off" />
          {text && <button type="button" aria-label="Clear" onClick={() => { setText(""); input.current?.focus(); }}><Icon name="close" size={15} /></button>}
        </label>
        <button type="button" className="tt24-search-close" onClick={onClose} aria-label="Close search"><Icon name="close" size={18} /></button>
      </div>
      {tags.length > 0 && <div className="tt24-search-tags">
        {tags.map(t => <button key={t} type="button" className={`tt24-chip ${tag === t ? "is-on" : ""}`} onClick={() => setTag(v => (v === t ? "" : t))}>#{t}</button>)}
      </div>}
      <div className="tt24-search-label">{q || tag ? `${list.length} result${list.length === 1 ? "" : "s"}` : "All communities"}</div>
      <div className="tt24-search-list">
        {all === null ? <p className="tt24-search-empty">Loading…</p>
          : !list.length ? <p className="tt24-search-empty">No communities match.</p>
            : list.map(c => {
              const isJoined = joined.has(c.id);
              return (
                <div key={c.id} className="tt24-row">
                  <button type="button" className="tt24-row-main" onClick={() => onOpen(c.id)}>
                    <CommunityIcon community={c} size={42} className="tt24-row-icon" />
                    <span className="tt24-row-copy"><b>{c.name}</b><small>c/{c.id} · {(c.memberCount || 0).toLocaleString()} member{c.memberCount === 1 ? "" : "s"}{c.visibility === "private" ? " · 🔒" : ""}</small></span>
                  </button>
                  {isJoined
                    ? <span className="tt24-joined"><Icon name="check" size={13} stroke={3} /> Joined</span>
                    : <button type="button" className="tt24-join" disabled={busy === c.id} onClick={() => join(c)}>{c.visibility === "private" ? "View" : busy === c.id ? "…" : "Join"}</button>}
                </div>
              );
            })}
      </div>
    </div>
  );
}
