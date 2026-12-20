// Communities v2 interactive components:
// - CommunityFeedTab (attached community feed: posts, images, CAs, likes, comments, pinning)
// - AlphaCallsTab (live DexScreener alpha calls + PnL leaderboard)
// - RaidsPulseTab & SentimentMeterWidget (live Bullish/Bearish meter + Raid Board)
// - BotEmbedCard (Price/CA card, Interactive Poll card, Raid card, Welcome/Security/Rules/Help cards)
// - ApplyModal, PaywallGateCard, InviteToDmModal
import { useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase.js";
import Icon from "../components/Icon.jsx";
import { uploadPostImage } from "./communityService.js";
import {
  addFeedComment, createAlphaCall, createFeedPost, createRaid,
  deleteAlphaCall, deleteFeedComment, deleteFeedPost, deleteRaid,
  engageRaid, fetchLivePricesBatch, listFriendsForInvite,
  sendCommunityInviteToDm, submitApplication, toggleFeedLike,
  togglePinFeedPost, votePoll, voteSentiment, watchAlphaCalls,
  watchFeedComments, watchFeedLiked, watchFeedPosts, watchPollVotes,
  watchRaids, watchSentiment
} from "./communityV2Service.js";
import { formatUsdCompact } from "./communityBots.js";

const profCache = new Map();
function useMiniProfile(uid) {
  const [p, setP] = useState(() => profCache.get(uid) || null);
  useEffect(() => {
    if (!uid || profCache.has(uid)) { if (uid && profCache.has(uid)) setP(profCache.get(uid)); return; }
    let live = true;
    getDoc(doc(db, "publicProfiles", uid)).then(s => {
      const d = s.exists() ? s.data() : { displayName: "Member", username: "" };
      profCache.set(uid, d);
      if (live) setP(d);
    }).catch(() => {});
    return () => { live = false; };
  }, [uid]);
  return p;
}

function AuthorLine({ uid, onOpenProfile, extra }) {
  const p = useMiniProfile(uid);
  const name = p?.displayName || p?.username || "Member";
  return (
    <button type="button" onClick={() => onOpenProfile?.(uid)} style={{ display: "inline-flex", alignItems: "center", gap: 8, border: 0, background: "none", padding: 0, cursor: "pointer", color: "var(--tt-text)", font: "inherit" }}>
      {p?.avatarUrl
        ? <img src={p.avatarUrl} alt="" style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover" }} />
        : <span style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--tt-surface-2)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 800 }}>{name.slice(0, 1).toUpperCase()}</span>}
      <strong style={{ fontSize: 13.5 }}>{name}</strong>
      {p?.username && <small style={{ color: "var(--tt-text-muted)", fontSize: 12 }}>@{p.username}</small>}
      {extra}
    </button>
  );
}

export function SentimentMeterWidget({ communityId, user, isMember, compact = false }) {
  const [data, setData] = useState({ bullish: 0, bearish: 0, total: 0, byUid: {} });
  const [busy, setBusy] = useState(false);

  useEffect(() => watchSentiment(communityId, setData), [communityId]);

  const bullPct = data.total > 0 ? Math.round((data.bullish / data.total) * 100) : 50;
  const bearPct = 100 - bullPct;
  const myVote = user?.uid ? data.byUid[user.uid] : null;

  async function vote(stance) {
    if (!isMember || busy) return;
    setBusy(true);
    try { await voteSentiment(user, communityId, stance); }
    finally { setBusy(false); }
  }

  return (
    <div className={compact ? "tt30-card" : "ttv2-card"}>
      <div className="ttv2-row">
        <strong style={{ fontSize: 13.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" /></svg>
          Community Pulse
        </strong>
        <small style={{ color: "var(--tt-text-muted)", fontSize: 12 }}>{data.total} vote{data.total === 1 ? "" : "s"}</small>
      </div>
      <div className="ttv2-sentiment-bar" role="img" aria-label={`${bullPct}% bullish, ${bearPct}% bearish`}>
        <div className="ttv2-sentiment-bull" style={{ width: `${bullPct}%` }} />
        <div className="ttv2-sentiment-bear" style={{ width: `${bearPct}%` }} />
      </div>
      <div className="ttv2-row" style={{ fontSize: 12, fontWeight: 750 }}>
        <span style={{ color: "#16a34a" }}>Bullish {bullPct}%</span>
        <span style={{ color: "#ef4444" }}>Bearish {bearPct}%</span>
      </div>
      {isMember && (
        <div className="ttv2-sentiment-btns">
          <button type="button" disabled={busy} className={`ttv2-sent-btn is-bull ${myVote === "bullish" ? "is-on" : ""}`} onClick={() => vote("bullish")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            Bullish
          </button>
          <button type="button" disabled={busy} className={`ttv2-sent-btn is-bear ${myVote === "bearish" ? "is-on" : ""}`} onClick={() => vote("bearish")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M19 12l-7 7-7-7" /></svg>
            Bearish
          </button>
        </div>
      )}
    </div>
  );
}

function FeedPostCard({ communityId, post, user, isMember, canMod, onOpenProfile }) {
  const [liked, setLiked] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => watchFeedLiked(communityId, post.id, user?.uid, setLiked), [communityId, post.id, user?.uid]);
  useEffect(() => {
    if (!showComments) return undefined;
    return watchFeedComments(communityId, post.id, setComments);
  }, [communityId, post.id, showComments]);

  async function onComment(e) {
    e.preventDefault();
    if (!commentText.trim() || sending) return;
    setSending(true);
    try { await addFeedComment(user, communityId, post.id, commentText); setCommentText(""); }
    finally { setSending(false); }
  }

  return (
    <article className="ttv2-card">
      <div className="ttv2-feed-post-head">
        <AuthorLine uid={post.authorUid} onOpenProfile={onOpenProfile} extra={post.pinned ? <span className="ttv2-mode-badge">Pinned</span> : null} />
        <div className="ttv2-row" style={{ gap: 6 }}>
          {canMod && (
            <button type="button" className="ttv2-btn" style={{ height: 28, padding: "0 10px", fontSize: 12 }} onClick={() => togglePinFeedPost(communityId, post.id, !post.pinned)}>
              {post.pinned ? "Unpin" : "Pin"}
            </button>
          )}
          {(canMod || post.authorUid === user?.uid) && (
            <button type="button" className="ttv2-btn is-danger" style={{ height: 28, padding: "0 10px", fontSize: 12 }} onClick={() => deleteFeedPost(communityId, post.id)}>
              Delete
            </button>
          )}
        </div>
      </div>

      {post.text && <p className="ttv2-feed-post-text">{post.text}</p>}

      {post.imageUrls?.length > 0 && (
        <div className="ttv2-feed-imgs">
          {post.imageUrls.map((u, i) => <img key={i} src={u} alt="" loading="lazy" />)}
        </div>
      )}

      {post.coinMint && (
        <div>
          <a className="ttv2-pill-ca" href={`https://dexscreener.com/solana/${post.coinMint}`} target="_blank" rel="noreferrer">
            CA: {post.coinMint.slice(0, 6)}…{post.coinMint.slice(-4)} · DexScreener ↗
          </a>
        </div>
      )}

      <div className="ttv2-row" style={{ paddingTop: 4 }}>
        <div className="ttv2-row" style={{ gap: 8 }}>
          <button type="button" className="ttv2-btn" disabled={!isMember} onClick={() => toggleFeedLike(user, communityId, post.id, liked)}
            style={liked ? { borderColor: "var(--tt30-acc, var(--tt-primary))", color: "var(--tt30-acc, var(--tt-primary))" } : undefined}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill={liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
            {post.likeCount || 0}
          </button>
          <button type="button" className="ttv2-btn" onClick={() => setShowComments(v => !v)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            {post.commentCount || 0} Comment{(post.commentCount || 0) === 1 ? "" : "s"}
          </button>
        </div>
      </div>

      {showComments && (
        <div style={{ borderTop: "1px solid var(--tt-border)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          {comments.map(c => (
            <div key={c.id} className="ttv2-row" style={{ alignItems: "flex-start", padding: "6px 10px", borderRadius: 10, background: "var(--tt-surface-2)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <AuthorLine uid={c.authorUid} onOpenProfile={onOpenProfile} />
                <span style={{ fontSize: 13.5, color: "var(--tt-text)" }}>{c.text}</span>
              </div>
              {(canMod || c.authorUid === user?.uid) && (
                <button type="button" className="ttv2-btn" style={{ height: 24, padding: "0 8px", fontSize: 11 }} onClick={() => deleteFeedComment(communityId, post.id, c.id)}>×</button>
              )}
            </div>
          ))}
          {isMember && (
            <form onSubmit={onComment} style={{ display: "flex", gap: 8 }}>
              <input className="ttv2-input" value={commentText} onChange={e => setCommentText(e.target.value)} placeholder="Write a comment…" maxLength={1000} />
              <button type="submit" className="ttv2-btn is-primary" disabled={!commentText.trim() || sending}>Reply</button>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

export function CommunityFeedTab({ communityId, user, isMember, canMod, onOpenProfile }) {
  const [posts, setPosts] = useState(null);
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => watchFeedPosts(communityId, setPosts), [communityId]);

  async function pickImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setError("");
    try {
      const url = await uploadPostImage(file);
      if (url) setImages(prev => [...prev, url].slice(0, 4));
    } catch { setError("Image upload failed."); }
    finally { setUploading(false); e.target.value = ""; }
  }

  async function submit(e) {
    e.preventDefault();
    if ((!text.trim() && !images.length) || busy) return;
    setBusy(true); setError("");
    try {
      await createFeedPost(user, communityId, { text, imageUrls: images });
      setText(""); setImages([]);
    } catch (err) { setError(err?.message || "Couldn't publish post."); }
    finally { setBusy(false); }
  }

  return (
    <div className="ttv2-panel">
      {isMember && (
        <form className="ttv2-card ttv2-feed-composer" onSubmit={submit}>
          <textarea rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Share alpha, charts, CAs, or community updates…" maxLength={2000} />
          {images.length > 0 && (
            <div className="ttv2-feed-imgs">
              {images.map((u, i) => (
                <div key={i} style={{ position: "relative" }}>
                  <img src={u} alt="" />
                  <button type="button" className="ttv2-btn" style={{ position: "absolute", top: 6, right: 6, height: 26, padding: "0 8px" }} onClick={() => setImages(arr => arr.filter((_, idx) => idx !== i))}>×</button>
                </div>
              ))}
            </div>
          )}
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          <div className="ttv2-row">
            <label className="ttv2-btn" style={{ cursor: "pointer" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>
              {uploading ? "Uploading…" : "Add image"}
              <input type="file" accept="image/*" hidden disabled={uploading || images.length >= 4} onChange={pickImage} />
            </label>
            <button type="submit" className="ttv2-btn is-primary" disabled={busy || uploading || (!text.trim() && !images.length)}>
              {busy ? "Posting…" : "Publish to Feed"}
            </button>
          </div>
        </form>
      )}
      {posts === null && <div className="ttv2-card">Loading community feed…</div>}
      {posts && posts.length === 0 && (
        <div className="ttv2-card" style={{ textAlign: "center", padding: 32, color: "var(--tt-text-muted)" }}>
          <strong>No feed posts yet</strong>
          <span>Be the first to drop an update, chart, or contract address in this community feed.</span>
        </div>
      )}
      {(posts || []).map(p => (
        <FeedPostCard key={p.id} communityId={communityId} post={p} user={user} isMember={isMember} canMod={canMod} onOpenProfile={onOpenProfile} />
      ))}
    </div>
  );
}

export function AlphaCallsTab({ communityId, user, isMember, canMod, onOpenProfile }) {
  const [calls, setCalls] = useState([]);
  const [livePrices, setLivePrices] = useState({});
  const [ca, setCa] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => watchAlphaCalls(communityId, setCalls), [communityId]);

  useEffect(() => {
    const addrs = calls.map(c => c.address).filter(Boolean);
    if (!addrs.length) return;
    let alive = true;
    const load = () => fetchLivePricesBatch(addrs).then(map => { if (alive) setLivePrices(map); });
    load();
    const timer = setInterval(load, 25000);
    return () => { alive = false; clearInterval(timer); };
  }, [calls]);

  const enriched = useMemo(() => calls.map(c => {
    const live = livePrices[c.address];
    const currentPrice = live?.priceUsd || c.entryPriceUsd || 0;
    const currentMcap = live?.mcap || c.entryMcap || 0;
    const pct = c.entryPriceUsd > 0 ? ((currentPrice - c.entryPriceUsd) / c.entryPriceUsd) * 100 : 0;
    return { ...c, currentPrice, currentMcap, pct };
  }), [calls, livePrices]);

  const leaderboard = useMemo(() => {
    const byUid = new Map();
    for (const c of enriched) {
      const cur = byUid.get(c.callerUid) || { uid: c.callerUid, count: 0, sumPct: 0, bestPct: -Infinity };
      cur.count++;
      cur.sumPct += c.pct;
      if (c.pct > cur.bestPct) cur.bestPct = c.pct;
      byUid.set(c.callerUid, cur);
    }
    return [...byUid.values()]
      .map(x => ({ ...x, avgPct: x.sumPct / x.count }))
      .sort((a, b) => b.avgPct - a.avgPct)
      .slice(0, 8);
  }, [enriched]);

  async function submitCall(e) {
    e.preventDefault();
    if (!ca.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await createAlphaCall(user, communityId, { ca, note });
      setCa(""); setNote("");
    } catch (err) { setError(err?.message || "Couldn't log alpha call."); }
    finally { setBusy(false); }
  }

  return (
    <div className="ttv2-panel">
      {isMember && (
        <form className="ttv2-card" onSubmit={submitCall}>
          <strong style={{ fontSize: 15 }}>Drop an Alpha Call</strong>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input className="ttv2-input" value={ca} onChange={e => setCa(e.target.value)} placeholder="Token CA or $TICKER" required />
            <input className="ttv2-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Thesis / target (optional)" maxLength={280} />
          </div>
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          <div className="ttv2-row">
            <small style={{ color: "var(--tt-text-muted)" }}>Records live DexScreener entry price &amp; mcap automatically.</small>
            <button type="submit" className="ttv2-btn is-primary" disabled={busy || !ca.trim()}>{busy ? "Fetching…" : "Post Alpha Call"}</button>
          </div>
        </form>
      )}

      {leaderboard.length > 0 && (
        <div className="ttv2-card">
          <strong style={{ fontSize: 15 }}>Top Callers Leaderboard</strong>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {leaderboard.map((row, idx) => (
              <div key={row.uid} className="ttv2-leaderboard-row">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <strong style={{ width: 22, color: "var(--tt-text-muted)" }}>#{idx + 1}</strong>
                  <AuthorLine uid={row.uid} onOpenProfile={onOpenProfile} />
                  <small style={{ color: "var(--tt-text-muted)" }}>{row.count} call{row.count === 1 ? "" : "s"}</small>
                </div>
                <span className={`ttv2-pnl-badge ${row.avgPct >= 0 ? "is-up" : "is-down"}`}>
                  Avg {row.avgPct >= 0 ? "+" : ""}{row.avgPct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {enriched.length === 0 ? (
        <div className="ttv2-card" style={{ textAlign: "center", padding: 30, color: "var(--tt-text-muted)" }}>
          <strong>No alpha calls logged yet</strong>
          <span>Use the form above or type <code>/call &lt;CA&gt;</code> in any chat room.</span>
        </div>
      ) : enriched.map(c => (
        <div key={c.id} className="ttv2-card">
          <div className="ttv2-row">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {c.imageUrl && <img src={c.imageUrl} alt="" style={{ width: 34, height: 34, borderRadius: 10, objectFit: "cover" }} />}
              <div>
                <strong style={{ fontSize: 16 }}>{"$" + c.symbol} <small style={{ fontWeight: 600, color: "var(--tt-text-muted)" }}>{c.name}</small></strong>
                <div style={{ fontSize: 12, color: "var(--tt-text-muted)" }}>
                  Entry {formatUsdCompact(c.entryMcap)} MCap → Now {formatUsdCompact(c.currentMcap)} MCap
                </div>
              </div>
            </div>
            <span className={`ttv2-pnl-badge ${c.pct >= 0 ? "is-up" : "is-down"}`}>
              {c.pct >= 0 ? "+" : ""}{c.pct.toFixed(1)}%
            </span>
          </div>
          {c.note && <p className="ttv2-feed-post-text">{c.note}</p>}
          <div className="ttv2-row">
            <AuthorLine uid={c.callerUid} onOpenProfile={onOpenProfile} />
            <div className="ttv2-row" style={{ gap: 6 }}>
              <a className="ttv2-btn" href={c.pairUrl} target="_blank" rel="noreferrer" style={{ textDecoration: "none", height: 30, fontSize: 12 }}>DexScreener ↗</a>
              {(canMod || c.callerUid === user?.uid) && (
                <button type="button" className="ttv2-btn is-danger" style={{ height: 30, fontSize: 12 }} onClick={() => deleteAlphaCall(communityId, c.id)}>Delete</button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function RaidsPulseTab({ communityId, user, isMember, canMod, onOpenProfile }) {
  const [raids, setRaids] = useState([]);
  const [url, setUrl] = useState("");
  const [target, setTarget] = useState("25");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => watchRaids(communityId, setRaids), [communityId]);

  async function launch(e) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await createRaid(user, communityId, { url, target: Number(target) || 25, note });
      setUrl(""); setNote("");
    } catch (err) { setError(err?.message || "Couldn't launch raid."); }
    finally { setBusy(false); }
  }

  return (
    <div className="ttv2-panel">
      <SentimentMeterWidget communityId={communityId} user={user} isMember={isMember} />

      {isMember && (
        <form className="ttv2-card" onSubmit={launch}>
          <strong style={{ fontSize: 15 }}>Launch Coordinated Raid</strong>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8 }}>
            <input className="ttv2-input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://x.com/..." required />
            <input className="ttv2-input" type="number" min="5" max="10000" value={target} onChange={e => setTarget(e.target.value)} placeholder="Target" />
          </div>
          <input className="ttv2-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Raid instructions (e.g. Like, RT & comment $TICKER)" maxLength={200} />
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          <div className="ttv2-row">
            <small style={{ color: "var(--tt-text-muted)" }}>Or use <code>/raid &lt;url&gt; &lt;target&gt;</code> right in chat.</small>
            <button type="submit" className="ttv2-btn is-primary" disabled={busy || !url.trim()}>{busy ? "Starting…" : "Start Raid"}</button>
          </div>
        </form>
      )}

      {raids.length === 0 ? (
        <div className="ttv2-card" style={{ textAlign: "center", padding: 30, color: "var(--tt-text-muted)" }}>
          <strong>No active raids</strong>
          <span>Rally your community on X posts with live progress tracking.</span>
        </div>
      ) : raids.map(r => {
        const pct = Math.min(100, Math.round(((r.engageCount || 0) / (r.target || 25)) * 100));
        const engaged = (r.engagedUids || []).includes(user?.uid);
        return (
          <div key={r.id} className="ttv2-card">
            <div className="ttv2-row">
              <strong style={{ fontSize: 15 }}>Active Raid · {r.engageCount || 0}/{r.target || 25} ({pct}%)</strong>
              {(canMod || r.createdBy === user?.uid) && (
                <button type="button" className="ttv2-btn is-danger" style={{ height: 28, fontSize: 12 }} onClick={() => deleteRaid(communityId, r.id)}>End</button>
              )}
            </div>
            {r.note && <p className="ttv2-feed-post-text">{r.note}</p>}
            <div className="ttv2-progress"><i style={{ width: `${pct}%` }} /></div>
            <div className="ttv2-row" style={{ flexWrap: "wrap", gap: 8 }}>
              <AuthorLine uid={r.createdBy} onOpenProfile={onOpenProfile} />
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {extractXTweetId(r.url) && (
                  <>
                    <button type="button" className="ttv2-btn" style={{ height: 32, fontSize: 12.5, padding: "0 11px" }} onClick={async () => {
                      openRaidMiniPopup(buildXRaidIntent(r.url, "like"));
                      if (isMember && !engaged) await engageRaid(user, communityId, r.id).catch(() => {});
                    }}>Like</button>
                    <button type="button" className="ttv2-btn" style={{ height: 32, fontSize: 12.5, padding: "0 11px" }} onClick={async () => {
                      openRaidMiniPopup(buildXRaidIntent(r.url, "retweet"));
                      if (isMember && !engaged) await engageRaid(user, communityId, r.id).catch(() => {});
                    }}>Repost</button>
                  </>
                )}
                <button type="button" className={`ttv2-btn ${engaged ? "" : "is-primary"}`} onClick={async () => {
                  openRaidMiniPopup(buildXRaidIntent(r.url, "reply", r.note));
                  if (isMember && !engaged) await engageRaid(user, communityId, r.id).catch(() => {});
                }}>
                  {engaged ? "Raided ✓ · Reply" : "Raid Reply"}
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function extractXTweetId(rawUrl) {
  const m = String(rawUrl || "").match(/(?:x\.com|twitter\.com)\/[^\s/]+\/status(?:es)?\/(\d+)/i);
  return m ? m[1] : "";
}

function buildXRaidIntent(rawUrl, kind = "reply", note = "") {
  const tweetId = extractXTweetId(rawUrl);
  if (!tweetId) return rawUrl;
  if (kind === "like") return `https://x.com/intent/like?tweet_id=${tweetId}`;
  if (kind === "retweet") return `https://x.com/intent/retweet?tweet_id=${tweetId}`;
  const params = new URLSearchParams({ in_reply_to: tweetId });
  if (note && note.trim()) params.set("text", note.trim());
  return `https://x.com/intent/post?${params.toString()}`;
}

function openRaidMiniPopup(targetUrl) {
  const w = 560;
  const h = 480;
  const left = Math.max(0, Math.round((window.screenX || 0) + ((window.outerWidth || window.innerWidth || 1200) - w) / 2));
  const top = Math.max(0, Math.round((window.screenY || 0) + ((window.outerHeight || window.innerHeight || 800) - h) / 2));
  const features = `popup=yes,width=${w},height=${h},left=${left},top=${top},scrollbars=yes,resizable=yes`;
  const win = window.open(targetUrl, "trenchtalk_x_raid_popup", features);
  if (win && typeof win.focus === "function") win.focus();
}

export function BotEmbedCard({ communityId, botData, user, isMember }) {
  const [pollVotes, setPollVotes] = useState({});
  const [raidEngaged, setRaidEngaged] = useState(false);

  useEffect(() => {
    if (botData?.kind !== "poll" || !botData.pollId) return undefined;
    return watchPollVotes(communityId, botData.pollId, setPollVotes);
  }, [communityId, botData?.kind, botData?.pollId]);

  if (!botData || !botData.kind) return null;

  if (botData.kind === "price" || botData.kind === "alpha_call") {
    const up = (Number(botData.change24h) || 0) >= 0;
    return (
      <div className="ttv2-bot-card">
        <div className="ttv2-bot-head">
          <span className="ttv2-bot-tag">BOT</span>
          <span>{botData.botName || "Alpha Bot"}</span>
          {botData.kind === "alpha_call" && <span className="ttv2-mode-badge">Logged to PnL</span>}
        </div>
        <div className="ttv2-row">
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            {botData.imageUrl && <img src={botData.imageUrl} alt="" style={{ width: 32, height: 32, borderRadius: 9, objectFit: "cover" }} />}
            <div>
              <strong style={{ fontSize: 15 }}>{"$" + botData.symbol} <small style={{ color: "var(--tt-text-muted)" }}>{botData.name}</small></strong>
              <div style={{ fontSize: 12, color: "var(--tt-text-muted)" }}>
                Price {formatUsdCompact(botData.priceUsd)} · MCap {formatUsdCompact(botData.mcap)} · Liq {formatUsdCompact(botData.liquidityUsd)}
              </div>
            </div>
          </div>
          <span className={`ttv2-pnl-badge ${up ? "is-up" : "is-down"}`}>
            {up ? "+" : ""}{(Number(botData.change24h) || 0).toFixed(1)}% 24h
          </span>
        </div>
        {botData.pairUrl && (
          <div><a className="ttv2-pill-ca" href={botData.pairUrl} target="_blank" rel="noreferrer">View on DexScreener ↗</a></div>
        )}
      </div>
    );
  }

  if (botData.kind === "poll") {
    const vals = Object.values(pollVotes);
    const total = vals.length;
    const myChoice = user?.uid ? pollVotes[user.uid] : undefined;
    return (
      <div className="ttv2-bot-card">
        <div className="ttv2-bot-head"><span className="ttv2-bot-tag">BOT</span><span>Poll Bot · {total} vote{total === 1 ? "" : "s"}</span></div>
        <strong style={{ fontSize: 15 }}>{botData.question}</strong>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {(botData.options || []).map((opt, idx) => {
            const count = vals.filter(v => v === idx).length;
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <button key={idx} type="button" disabled={!isMember} className={`ttv2-poll-opt ${myChoice === idx ? "is-picked" : ""}`}
                onClick={() => votePoll(user, communityId, botData.pollId, idx)}>
                <i className="ttv2-poll-fill" style={{ width: `${pct}%` }} />
                <span>{opt}</span>
                <em>{pct}% ({count})</em>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (botData.kind === "raid") {
    return (
      <div className="ttv2-bot-card">
        <div className="ttv2-bot-head"><span className="ttv2-bot-tag">BOT</span><span>Raid Bot · Target {botData.target || 25}</span></div>
        {botData.note && <div style={{ fontSize: 13.5 }}>{botData.note}</div>}
        <div className="ttv2-row" style={{ flexWrap: "wrap", gap: 8 }}>
          <small style={{ color: "var(--tt-text-muted)", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "55%" }}>{botData.url}</small>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {extractXTweetId(botData.url) && (
              <>
                <button type="button" className="ttv2-btn" style={{ height: 30, fontSize: 12, padding: "0 10px" }} onClick={async () => {
                  openRaidMiniPopup(buildXRaidIntent(botData.url, "like"));
                  if (isMember && !raidEngaged && botData.raidId) {
                    setRaidEngaged(true);
                    await engageRaid(user, communityId, botData.raidId).catch(() => {});
                  }
                }}>Like</button>
                <button type="button" className="ttv2-btn" style={{ height: 30, fontSize: 12, padding: "0 10px" }} onClick={async () => {
                  openRaidMiniPopup(buildXRaidIntent(botData.url, "retweet"));
                  if (isMember && !raidEngaged && botData.raidId) {
                    setRaidEngaged(true);
                    await engageRaid(user, communityId, botData.raidId).catch(() => {});
                  }
                }}>Repost</button>
              </>
            )}
            <button type="button" className="ttv2-btn is-primary" style={{ height: 30, fontSize: 12 }} onClick={async () => {
              openRaidMiniPopup(buildXRaidIntent(botData.url, "reply", botData.note));
              if (isMember && !raidEngaged && botData.raidId) {
                setRaidEngaged(true);
                await engageRaid(user, communityId, botData.raidId).catch(() => {});
              }
            }}>
              {raidEngaged ? "Raided ✓" : "Raid Reply"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (botData.kind === "help") {
    return (
      <div className="ttv2-bot-card">
        <div className="ttv2-bot-head"><span className="ttv2-bot-tag">BOT</span><span>Help Bot · Available Commands</span></div>
        <div style={{ display: "grid", gap: 4 }}>
          {(botData.commands || []).map(c => (
            <div key={c.cmd} style={{ fontSize: 12.5 }}>
              <code style={{ fontWeight: 800, color: "var(--tt30-acc, var(--tt-primary))" }}>{c.cmd} {c.args}</code> — <span style={{ color: "var(--tt-text-muted)" }}>{c.desc}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="ttv2-bot-card">
      <div className="ttv2-bot-head"><span className="ttv2-bot-tag">BOT</span><span>{botData.botName || "Community Bot"}</span></div>
      {botData.title && <strong style={{ fontSize: 14 }}>{botData.title}</strong>}
      <div style={{ fontSize: 13.5, whiteSpace: "pre-wrap" }}>{botData.detail || botData.message || botData.rulesText}</div>
    </div>
  );
}

export function ApplyModal({ community, user, onClose, onSubmitted }) {
  const questions = (community.applicationQuestions?.length ? community.applicationQuestions : [
    "Why do you want to join this community?",
    "What alpha, experience, or value do you bring?",
  ]).slice(0, 3);
  const [answers, setAnswers] = useState(() => questions.map(q => ({ question: q, answer: "" })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    if (answers.some(a => !a.answer.trim())) { setError("Please answer all questions."); return; }
    setBusy(true); setError("");
    try {
      await submitApplication(user, community.id, answers);
      onSubmitted?.();
      onClose();
    } catch (err) { setError(err?.message || "Couldn't submit application."); }
    finally { setBusy(false); }
  }

  return (
    <div className="tt-cm-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tt-cm-modal" role="dialog" aria-modal="true">
        <header>
          <div>
            <span className="tt-eyebrow">APPLICATION REQUIRED</span>
            <h2>Apply to {community.name}</h2>
          </div>
          <button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 0" }}>
          {answers.map((item, i) => (
            <label key={i} className="tt-cm-field">
              <span>{item.question}</span>
              <textarea rows={3} className="ttv2-input" value={item.answer} onChange={e => setAnswers(arr => arr.map((x, idx) => idx === i ? { ...x, answer: e.target.value } : x))} maxLength={500} required />
            </label>
          ))}
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          <div className="tt-cm-form-actions">
            <button type="button" className="tt-button-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="tt-button-primary" disabled={busy}>{busy ? "Submitting…" : "Submit Application"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PaywallGateCard({ community, onUnlock }) {
  const pw = community.paywall || {};
  const currency = pw.currency || "USD";
  const price = pw.price || 15;
  const period = pw.billing === "onetime" ? "one-time" : "/ month";
  const perks = String(pw.perks || "Full access to private alpha rooms, community feed, and live calls.").split("\n").filter(Boolean);

  return (
    <div className="ttv2-paywall-card">
      <div className="ttv2-row">
        <span className="ttv2-mode-badge is-paywall">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
          PREMIUM PAYWALL
        </span>
      </div>
      <div>
        <h2 style={{ margin: "0 0 4px" }}>Unlock {community.name}</h2>
        <div className="ttv2-paywall-price">
          {currency === "SOL" ? `${price} SOL` : `$${price}`} <small>{period}</small>
        </div>
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, color: "var(--tt-text-muted)", fontSize: 14, display: "grid", gap: 6 }}>
        {perks.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
      <div className="ttv2-row" style={{ marginTop: 6 }}>
        {pw.checkoutUrl ? (
          <a href={pw.checkoutUrl} target="_blank" rel="noreferrer" className="ttv2-btn is-primary" style={{ textDecoration: "none", height: 42, padding: "0 20px" }}>
            Unlock with Stripe ↗
          </a>
        ) : pw.walletAddress ? (
          <button type="button" className="ttv2-btn is-primary" style={{ height: 42, padding: "0 20px" }} onClick={() => {
            navigator.clipboard?.writeText(pw.walletAddress).catch(() => {});
            onUnlock?.("wallet_copied");
          }}>
            Copy Payment Wallet ({pw.walletAddress.slice(0, 5)}…{pw.walletAddress.slice(-4)})
          </button>
        ) : (
          <button type="button" className="ttv2-btn is-primary" style={{ height: 42, padding: "0 20px" }} onClick={() => onUnlock?.("request")}>
            Request Access
          </button>
        )}
      </div>
    </div>
  );
}

export function InviteToDmModal({ community, user, profile, onClose }) {
  const [friends, setFriends] = useState(null);
  const [sentIds, setSentIds] = useState(() => new Set());
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    listFriendsForInvite(user.uid).then(list => { if (live) setFriends(list); });
    return () => { live = false; };
  }, [user.uid]);

  async function send(friend) {
    setBusyId(friend.uid); setError("");
    try {
      await sendCommunityInviteToDm(user, profile, friend, community);
      setSentIds(prev => new Set([...prev, friend.uid]));
    } catch (err) { setError(err?.message || "Couldn't send DM invite."); }
    finally { setBusyId(""); }
  }

  return (
    <div className="tt-cm-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tt-cm-modal" role="dialog" aria-modal="true">
        <header>
          <div>
            <span className="tt-eyebrow">INVITE TO COMMUNITY</span>
            <h2>Send {community.name} to a DM</h2>
          </div>
          <button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 360, overflowY: "auto" }}>
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          {friends === null && <p style={{ color: "var(--tt-text-muted)" }}>Loading your friends…</p>}
          {friends && friends.length === 0 && <p style={{ color: "var(--tt-text-muted)" }}>Add friends first to send community invites straight to their DMs.</p>}
          {(friends || []).map(f => {
            const sent = sentIds.has(f.uid);
            return (
              <div key={f.uid} className="ttv2-leaderboard-row">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {f.avatarUrl
                    ? <img src={f.avatarUrl} alt="" style={{ width: 34, height: 34, borderRadius: "50%", objectFit: "cover" }} />
                    : <span style={{ width: 34, height: 34, borderRadius: "50%", background: "var(--tt-surface)", display: "grid", placeItems: "center", fontWeight: 800 }}>{(f.displayName || "U").slice(0, 1)}</span>}
                  <div>
                    <strong style={{ display: "block", fontSize: 14 }}>{f.displayName || f.username || "User"}</strong>
                    {f.username && <small style={{ color: "var(--tt-text-muted)" }}>@{f.username}</small>}
                  </div>
                </div>
                <button type="button" className={`ttv2-btn ${sent ? "" : "is-primary"}`} disabled={sent || busyId === f.uid} onClick={() => send(f)}>
                  {sent ? "Invited ✓" : busyId === f.uid ? "Sending…" : "Send Invite"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
