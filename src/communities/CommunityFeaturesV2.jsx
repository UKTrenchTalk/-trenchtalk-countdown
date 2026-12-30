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
import { MessageCoinCards, fetchCoinMeta, fmtCompact, fmtUsd } from "../components/MessageCoinCard.jsx";
import { uploadPostImage } from "./communityService.js";
import {
  addFeedComment, createAlphaCall, createFeedPost, createPoll, createRaid,
  deleteAlphaCall, deleteFeedComment, deleteFeedPost, deletePoll, deleteRaid,
  engageRaid, fetchLivePricesBatch, listFriendsForInvite,
  sendCommunityInviteToDm, submitApplication, toggleFeedLike,
  togglePinFeedPost, votePoll, voteSentiment, watchAlphaCalls,
  watchFeedComments, watchFeedLiked, watchFeedPosts, watchPolls, watchPollVotes,
  watchRaids, watchSentiment
} from "./communityV2Service.js";
import { formatUsdCompact } from "./communityBots.js";
import { renderMentions } from "../mentions/MentionPicker.jsx";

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

function FeedPostCard({ communityId, post, user, isMember, canMod, onOpenProfile, onOpenCoin }) {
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
      {post.text && <MessageCoinCards text={post.text} onOpenCoin={onOpenCoin} />}

      {post.imageUrls?.length > 0 && (
        <div className="ttv2-feed-imgs">
          {post.imageUrls.map((u, i) => <img key={i} src={u} alt="" loading="lazy" />)}
        </div>
      )}

      {post.raidData?.url && (
        <div className="ttv2-bot-card" style={{ marginTop: 4 }}>
          <div className="ttv2-row" style={{ alignItems: "center", gap: 10 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <strong style={{ fontSize: 14 }}>Raid Started · Target {post.raidData.target || 25}</strong>
              {post.raidData.note && <span style={{ fontSize: 13, color: "var(--tt-text-muted)" }}>{post.raidData.note}</span>}
            </div>
            <button type="button" className="ttv2-btn is-primary" style={{ height: 34, fontSize: 13, flexShrink: 0 }} onClick={async () => {
              openRaidMiniPopup(buildXRaidIntent(post.raidData.url, "reply", post.raidData.note));
              if (isMember && post.raidData.raidId) await engageRaid(user, communityId, post.raidData.raidId).catch(() => {});
            }}>
              Raid
            </button>
          </div>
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
          <button type="button" className={`ttv2-btn ${liked ? "is-liked" : ""}`} disabled={!isMember} onClick={() => toggleFeedLike(user, communityId, post.id, liked)} aria-pressed={liked}>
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

export function CommunityFeedTab({ communityId, user, isMember, canMod, onOpenProfile, onOpenCoin }) {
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
        <FeedPostCard key={p.id} communityId={communityId} post={p} user={user} isMember={isMember} canMod={canMod} onOpenProfile={onOpenProfile} onOpenCoin={onOpenCoin} />
      ))}
    </div>
  );
}

function fmtRelativeTime(ts) {
  const ms = ts?.toMillis ? ts.toMillis() : (typeof ts === "number" ? ts : 0);
  if (!ms) return "";
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function fmtPollRemaining(endsAt) {
  if (!endsAt) return { label: "Open", closed: false };
  const ms = typeof endsAt === "number" ? endsAt : (endsAt?.toMillis ? endsAt.toMillis() : 0);
  if (!ms) return { label: "Open", closed: false };
  const left = ms - Date.now();
  if (left <= 0) return { label: "Closed", closed: true };
  const mins = Math.ceil(left / 60000);
  if (mins < 60) return { label: `${mins}m left`, closed: false };
  const hrs = Math.ceil(mins / 60);
  if (hrs < 48) return { label: `${hrs}h left`, closed: false };
  return { label: `${Math.ceil(hrs / 24)}d left`, closed: false };
}

function parseRaidPreview(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, "");
    const xMatch = rawUrl.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status(?:es)?\/(\d+)/i);
    if (xMatch) {
      return { host: "x.com", handle: `@${xMatch[1]}`, label: `Post by @${xMatch[1]}`, isX: true };
    }
    return { host, handle: "", label: u.pathname && u.pathname !== "/" ? `${host}${u.pathname.slice(0, 34)}` : host, isX: false };
  } catch {
    return { host: "link", handle: "", label: String(rawUrl || "").slice(0, 44), isX: false };
  }
}

export function AlphaCallsTab({ communityId, user, isMember, canMod, onOpenProfile, onOpenCoin }) {
  const [calls, setCalls] = useState([]);
  const [livePrices, setLivePrices] = useState({});
  const [ca, setCa] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => watchAlphaCalls(communityId, setCalls), [communityId]);

  // Auto-preview Solana CA on paste / type using cached MessageCoinCard DexScreener fetcher
  useEffect(() => {
    const trimmed = ca.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      setPreview(null);
      setPreviewLoading(false);
      return undefined;
    }
    let alive = true;
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      fetchCoinMeta(trimmed)
        .then(meta => { if (alive) { setPreview(meta); setPreviewLoading(false); } })
        .catch(() => { if (alive) { setPreview(null); setPreviewLoading(false); } });
    }, 220);
    return () => { alive = false; clearTimeout(timer); };
  }, [ca]);

  // Live DexScreener MC & price refresh (uses batch + cached fetchCoinMeta)
  useEffect(() => {
    const addrs = [...new Set(calls.map(c => c.address).filter(Boolean))];
    if (!addrs.length) return undefined;
    let alive = true;
    const load = async () => {
      const batch = await fetchLivePricesBatch(addrs).catch(() => ({}));
      const missing = addrs.filter(a => !batch[a]);
      if (missing.length) {
        const fetched = await Promise.all(missing.slice(0, 8).map(a => fetchCoinMeta(a).then(m => [a, m]).catch(() => [a, null])));
        for (const [addr, m] of fetched) {
          if (m) batch[addr] = { priceUsd: m.priceUsd, mcap: m.marketCap, change24h: m.change24h, imageUrl: m.imageUrl, pairUrl: m.pairUrl };
        }
      }
      if (alive) setLivePrices(prev => ({ ...prev, ...batch }));
    };
    load();
    const timer = setInterval(load, 25000);
    return () => { alive = false; clearInterval(timer); };
  }, [calls]);

  const enriched = useMemo(() => calls.map(c => {
    const live = livePrices[c.address];
    const currentPrice = live?.priceUsd || c.currentPriceUsd || c.entryPriceUsd || 0;
    const entryMcap = Number(c.entryMcap) || 0;
    const currentMcap = live?.mcap || c.currentMcap || entryMcap;
    const mult = entryMcap > 0 && currentMcap > 0
      ? currentMcap / entryMcap
      : (c.entryPriceUsd > 0 && currentPrice > 0 ? currentPrice / c.entryPriceUsd : 1);
    const pct = (mult - 1) * 100;
    return { ...c, currentPrice, currentMcap, entryMcap, mult, pct, imageUrl: c.imageUrl || live?.imageUrl || "" };
  }), [calls, livePrices]);

  const leaderboard = useMemo(() => {
    const byUid = new Map();
    for (const c of enriched) {
      const cur = byUid.get(c.callerUid) || { uid: c.callerUid, count: 0, sumPct: 0, sumMult: 0, bestMult: 0 };
      cur.count++;
      cur.sumPct += c.pct;
      cur.sumMult += c.mult;
      if (c.mult > cur.bestMult) cur.bestMult = c.mult;
      byUid.set(c.callerUid, cur);
    }
    return [...byUid.values()]
      .map(x => ({ ...x, avgPct: x.sumPct / x.count, avgMult: x.sumMult / x.count }))
      .sort((a, b) => b.avgPct - a.avgPct)
      .slice(0, 6);
  }, [enriched]);

  async function submitCall(e) {
    e.preventDefault();
    if (!ca.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await createAlphaCall(user, communityId, { ca, note });
      setCa(""); setNote(""); setPreview(null);
    } catch (err) {
      setError(err?.message || "Couldn't post alpha call.");
    } finally { setBusy(false); }
  }

  function copyCa(id, address) {
    if (!address) return;
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(cur => (cur === id ? "" : cur)), 1500);
  }

  function handleOpenCoin(c) {
    if (onOpenCoin) {
      onOpenCoin({
        source: "dexscreener",
        chainId: "solana",
        mint: c.address,
        symbol: c.symbol,
        name: c.name,
        imageUrl: c.imageUrl,
        market: {
          priceUsd: c.currentPrice,
          marketCap: c.currentMcap,
        },
      });
    } else if (c.pairUrl) {
      window.open(c.pairUrl, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <div className="ttv2-panel">
      {isMember && (
        <form className="ttv2-card ttv2-alpha-composer" onSubmit={submitCall}>
          <div className="ttv2-row">
            <strong style={{ fontSize: 15 }}>Post Alpha Call</strong>
            <span className="ttv2-alpha-hint">Paste CA for instant live preview</span>
          </div>
          <div className="ttv2-alpha-inputs">
            <input
              className="ttv2-input"
              value={ca}
              onChange={e => setCa(e.target.value)}
              placeholder="Paste Solana contract address (CA)…"
              required
            />
            <input
              className="ttv2-input"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Thesis / target (optional)"
              maxLength={240}
            />
          </div>
          {previewLoading && (
            <div className="ttv2-alpha-preview is-loading">
              <span className="ttv2-skel-dot" /> Looking up token on DexScreener…
            </div>
          )}
          {!previewLoading && preview && (
            <div className="ttv2-alpha-preview">
              <div className="ttv2-alpha-preview-id">
                {preview.imageUrl
                  ? <img src={preview.imageUrl} alt="" />
                  : <span className="ttv2-alpha-fallback">{(preview.symbol || "?").slice(0, 2).toUpperCase()}</span>}
                <div>
                  <strong>${preview.symbol} <span>{preview.name}</span></strong>
                  <small>Price {fmtUsd(preview.priceUsd)} · MCap {fmtCompact(preview.marketCap)} · Liq {fmtCompact(preview.liquidity)}</small>
                </div>
              </div>
              <span className={`ttv2-pnl-badge ${preview.change24h >= 0 ? "is-up" : "is-down"}`}>
                {preview.change24h >= 0 ? "+" : ""}{preview.change24h.toFixed(1)}% 24h
              </span>
            </div>
          )}
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          <div className="ttv2-row">
            <small style={{ color: "var(--tt-text-muted)" }}>Or type <code>/call &lt;CA&gt;</code> in any room chat.</small>
            <button type="submit" className="ttv2-btn is-primary" disabled={busy || !ca.trim()}>
              {busy ? "Logging call…" : preview ? `Call $${preview.symbol}` : "Log Alpha Call"}
            </button>
          </div>
        </form>
      )}

      {leaderboard.length > 0 && (
        <div className="ttv2-card">
          <div className="ttv2-row">
            <strong style={{ fontSize: 15 }}>Top Alpha Callers</strong>
            <small style={{ color: "var(--tt-text-muted)" }}>Live PnL · {enriched.length} call{enriched.length === 1 ? "" : "s"}</small>
          </div>
          <div className="ttv2-leaderboard">
            {leaderboard.map((row, idx) => (
              <div key={row.uid || `caller-${idx}`} className="ttv2-leaderboard-row">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className={`ttv2-rank-badge rank-${idx + 1}`}>#{idx + 1}</span>
                  <AuthorLine uid={row.uid} onOpenProfile={onOpenProfile} extra={<small style={{ color: "var(--tt-text-muted)" }}>{row.count} call{row.count === 1 ? "" : "s"}</small>} />
                </div>
                <span className={`ttv2-pnl-badge ${row.avgPct >= 0 ? "is-up" : "is-down"}`}>
                  {row.avgMult >= 1.05 ? `${row.avgMult.toFixed(1)}× · ` : ""}{row.avgPct >= 0 ? "+" : ""}{row.avgPct.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {enriched.length === 0 ? (
        <div className="ttv2-card ttv2-empty-state">
          <strong>No alpha calls logged yet</strong>
          <span>Paste a Solana CA above or type <code>/call &lt;CA&gt;</code> in any chat room to start tracking live multipliers.</span>
        </div>
      ) : enriched.map(c => {
        const up = c.pct >= 0;
        const multLabel = c.mult >= 10 ? `${c.mult.toFixed(0)}×` : `${c.mult.toFixed(2).replace(/\.00$/, "")}×`;
        const pctLabel = `${up ? "+" : ""}${Math.abs(c.pct) >= 100 ? Math.round(c.pct) : c.pct.toFixed(1)}%`;
        const copied = copiedId === c.id;
        return (
          <article key={c.id} className="ttv2-card ttv2-alpha-card">
            <div className="ttv2-alpha-top">
              <div className="ttv2-alpha-id">
                {c.imageUrl
                  ? <img src={c.imageUrl} alt="" className="ttv2-alpha-logo" loading="lazy" />
                  : <span className="ttv2-alpha-logo is-fallback">{(c.symbol || "?").slice(0, 2).toUpperCase()}</span>}
                <div className="ttv2-alpha-names">
                  <div className="ttv2-alpha-title-row">
                    <strong>${c.symbol}</strong>
                    <span>{c.name}</span>
                  </div>
                  <div className="ttv2-alpha-mc-track">
                    <span>Called <b>{formatUsdCompact(c.entryMcap)}</b></span>
                    <span className="ttv2-mc-arrow" aria-hidden="true">→</span>
                    <span>Now <b className={up ? "is-up" : "is-down"}>{formatUsdCompact(c.currentMcap)}</b></span>
                  </div>
                </div>
              </div>
              <div className={`ttv2-pnl-badge is-rich ${up ? "is-up" : "is-down"}`}>
                <b>{multLabel}</b>
                <span>{pctLabel}</span>
              </div>
            </div>

            {c.note && <p className="ttv2-feed-post-text">{c.note}</p>}

            <div className="ttv2-alpha-foot">
              <AuthorLine uid={c.callerUid} onOpenProfile={onOpenProfile} extra={fmtRelativeTime(c.createdAt) ? <small style={{ color: "var(--tt-text-muted)", fontSize: 11.5 }}>· {fmtRelativeTime(c.createdAt)}</small> : null} />
              <div className="ttv2-alpha-actions">
                {c.address && (
                  <button type="button" className={`ttv2-btn is-sm ${copied ? "is-success" : ""}`} onClick={() => copyCa(c.id, c.address)} title="Copy contract address">
                    <Icon name={copied ? "check" : "copy"} size={13} />
                    <span>{copied ? "Copied ✓" : `${c.address.slice(0, 4)}…${c.address.slice(-4)}`}</span>
                  </button>
                )}
                <button type="button" className="ttv2-btn is-sm is-primary" onClick={() => handleOpenCoin(c)}>
                  <span>Open Coin</span>
                  <span aria-hidden="true">→</span>
                </button>
                {(canMod || c.callerUid === user?.uid) && (
                  <button type="button" className="ttv2-btn is-sm is-danger" onClick={() => deleteAlphaCall(communityId, c.id)} aria-label="Delete alpha call">
                    Delete
                  </button>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function LivePollCard({ communityId, poll, user, isMember, canMod, onOpenProfile }) {
  const [votes, setVotes] = useState({});
  const [votingIdx, setVotingIdx] = useState(-1);

  useEffect(() => watchPollVotes(communityId, poll.id, setVotes), [communityId, poll.id]);

  const vals = Object.values(votes);
  const total = vals.length;
  const myChoice = user?.uid !== undefined ? votes[user.uid] : undefined;
  const { label: timeLabel, closed } = fmtPollRemaining(poll.endsAt);

  async function pick(idx) {
    if (!isMember || closed || votingIdx >= 0) return;
    setVotingIdx(idx);
    try { await votePoll(user, communityId, poll.id, idx); }
    finally { setVotingIdx(-1); }
  }

  return (
    <article className="ttv2-card ttv2-poll-card">
      <div className="ttv2-row" style={{ alignItems: "flex-start" }}>
        <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="ttv2-bot-tag">POLL</span>
            <span className={`ttv2-time-pill ${closed ? "is-closed" : ""}`}>{timeLabel}</span>
          </div>
          <strong style={{ fontSize: 15.5, lineHeight: 1.3 }}>{poll.question}</strong>
        </div>
        {(canMod || poll.createdBy === user?.uid) && (
          <button type="button" className="ttv2-btn is-sm is-danger" onClick={() => deletePoll(communityId, poll.id)}>Delete</button>
        )}
      </div>

      <div className="ttv2-poll-options">
        {(poll.options || []).map((opt, idx) => {
          const count = vals.filter(v => v === idx).length;
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          const picked = myChoice === idx;
          return (
            <button
              key={idx}
              type="button"
              disabled={!isMember || closed}
              className={`ttv2-poll-opt ${picked ? "is-picked" : ""} ${closed ? "is-closed" : ""}`}
              onClick={() => pick(idx)}
            >
              <i className="ttv2-poll-fill" style={{ width: `${pct}%` }} />
              <span className="ttv2-poll-opt-label">
                {picked && <span className="ttv2-poll-check" aria-label="Your vote">✓</span>}
                <span>{opt}</span>
              </span>
              <em>{pct}% <small>({count})</small></em>
            </button>
          );
        })}
      </div>

      <div className="ttv2-row" style={{ fontSize: 12, color: "var(--tt-text-muted)" }}>
        <AuthorLine uid={poll.createdBy} onOpenProfile={onOpenProfile} />
        <span><strong>{total}</strong> total vote{total === 1 ? "" : "s"}</span>
      </div>
    </article>
  );
}

export function RaidsPulseTab({ communityId, user, isMember, canMod, onOpenProfile }) {
  const [raids, setRaids] = useState([]);
  const [polls, setPolls] = useState([]);
  const [url, setUrl] = useState("");
  const [target, setTarget] = useState("50");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedRaidId, setCopiedRaidId] = useState("");

  // Poll composer state
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQ, setPollQ] = useState("");
  const [pollOpts, setPollOpts] = useState(["", ""]);
  const [pollHrs, setPollHrs] = useState("24");
  const [pollBusy, setPollBusy] = useState(false);
  const [pollErr, setPollErr] = useState("");

  useEffect(() => watchRaids(communityId, setRaids), [communityId]);
  useEffect(() => watchPolls(communityId, setPolls), [communityId]);

  async function launch(e) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true); setError("");
    try {
      await createRaid(user, communityId, { url, target: Number(target) || 50, note });
      setUrl(""); setNote("");
    } catch (err) { setError(err?.message || "Couldn't launch raid."); }
    finally { setBusy(false); }
  }

  async function submitPoll(e) {
    e.preventDefault();
    if (!pollQ.trim() || pollBusy) return;
    setPollBusy(true); setPollErr("");
    try {
      await createPoll(user, communityId, { question: pollQ, options: pollOpts, durationHours: Number(pollHrs) || 24 });
      setPollQ(""); setPollOpts(["", ""]); setPollOpen(false);
    } catch (err) { setPollErr(err?.message || "Couldn't create poll."); }
    finally { setPollBusy(false); }
  }

  function copyRaidText(r) {
    const text = r.note || r.url || "";
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedRaidId(r.id);
    setTimeout(() => setCopiedRaidId(cur => (cur === r.id ? "" : cur)), 1500);
  }

  return (
    <div className="ttv2-panel">
      <SentimentMeterWidget communityId={communityId} user={user} isMember={isMember} />

      {/* Interactive Polls Section */}
      <div className="ttv2-section-head">
        <div>
          <h3>Community Polls</h3>
          <small>{polls.length} active poll{polls.length === 1 ? "" : "s"}</small>
        </div>
        {isMember && (
          <button type="button" className="ttv2-btn is-sm" onClick={() => setPollOpen(v => !v)}>
            {pollOpen ? "Close" : "+ New Poll"}
          </button>
        )}
      </div>

      {isMember && pollOpen && (
        <form className="ttv2-card" onSubmit={submitPoll}>
          <strong style={{ fontSize: 15 }}>Create Community Poll</strong>
          <input className="ttv2-input" value={pollQ} onChange={e => setPollQ(e.target.value)} placeholder="Ask the community a question…" maxLength={180} required />
          <div style={{ display: "grid", gap: 6 }}>
            {pollOpts.map((opt, idx) => (
              <div key={idx} style={{ display: "flex", gap: 6 }}>
                <input
                  className="ttv2-input"
                  style={{ flex: 1 }}
                  value={opt}
                  onChange={e => setPollOpts(list => list.map((v, i) => (i === idx ? e.target.value : v)))}
                  placeholder={`Option ${idx + 1}`}
                  maxLength={80}
                  required={idx < 2}
                />
                {pollOpts.length > 2 && (
                  <button type="button" className="ttv2-btn is-sm" onClick={() => setPollOpts(list => list.filter((_, i) => i !== idx))} aria-label="Remove option">×</button>
                )}
              </div>
            ))}
          </div>
          {pollErr && <p className="tt-cm-error" role="alert">{pollErr}</p>}
          <div className="ttv2-row" style={{ flexWrap: "wrap", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {pollOpts.length < 6 && (
                <button type="button" className="ttv2-btn is-sm" onClick={() => setPollOpts(list => [...list, ""])}>+ Option</button>
              )}
              <select className="ttv2-select" value={pollHrs} onChange={e => setPollHrs(e.target.value)} aria-label="Poll duration">
                <option value="12">12 hours</option>
                <option value="24">24 hours</option>
                <option value="48">48 hours</option>
                <option value="168">7 days</option>
              </select>
            </div>
            <button type="submit" className="ttv2-btn is-primary is-sm" disabled={pollBusy || !pollQ.trim()}>
              {pollBusy ? "Publishing…" : "Publish Poll"}
            </button>
          </div>
        </form>
      )}

      {polls.length > 0 && (
        <div style={{ display: "grid", gap: 12 }}>
          {polls.map(p => (
            <LivePollCard key={p.id} communityId={communityId} poll={p} user={user} isMember={isMember} canMod={canMod} onOpenProfile={onOpenProfile} />
          ))}
        </div>
      )}

      {/* Coordinated Raids Section */}
      <div className="ttv2-section-head">
        <div>
          <h3>Coordinated Raids</h3>
          <small>{raids.length} active raid{raids.length === 1 ? "" : "s"}</small>
        </div>
      </div>

      {isMember && (
        <form className="ttv2-card" onSubmit={launch}>
          <strong style={{ fontSize: 15 }}>Launch Coordinated Raid</strong>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8 }}>
            <input className="ttv2-input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://x.com/..." required />
            <input className="ttv2-input" type="number" min="5" max="10000" value={target} onChange={e => setTarget(e.target.value)} placeholder="Goal (e.g. 50)" />
          </div>
          <input className="ttv2-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Raid copy / instructions (e.g. Like, RT & comment $TICKER)" maxLength={200} />
          {error && <p className="tt-cm-error" role="alert">{error}</p>}
          <div className="ttv2-row">
            <small style={{ color: "var(--tt-text-muted)" }}>Or use <code>/raid &lt;url&gt; &lt;target&gt;</code> right in chat.</small>
            <button type="submit" className="ttv2-btn is-primary" disabled={busy || !url.trim()}>{busy ? "Starting…" : "Start Raid"}</button>
          </div>
        </form>
      )}

      {raids.length === 0 ? (
        <div className="ttv2-card ttv2-empty-state">
          <strong>No active raids</strong>
          <span>Rally your community on X posts with live participation tracking.</span>
        </div>
      ) : raids.map(r => {
        const count = r.engageCount || 0;
        const goal = r.target || 25;
        const pct = Math.min(100, Math.round((count / goal) * 100));
        const engaged = (r.engagedUids || []).includes(user?.uid);
        const targetInfo = parseRaidPreview(r.url);
        const copied = copiedRaidId === r.id;
        return (
          <article key={r.id} className="ttv2-card ttv2-raid-card">
            <div className="ttv2-row">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="ttv2-bot-tag">RAID</span>
                <strong style={{ fontSize: 15 }}>{count} / {goal} raiders</strong>
                <span className={`ttv2-raid-pct ${pct >= 100 ? "is-done" : ""}`}>{pct >= 100 ? "Goal Hit ✓" : `${pct}%`}</span>
              </div>
              {(canMod || r.createdBy === user?.uid) && (
                <button type="button" className="ttv2-btn is-sm is-danger" onClick={() => deleteRaid(communityId, r.id)}>End</button>
              )}
            </div>

            <a className="ttv2-raid-target-preview" href={r.url} target="_blank" rel="noreferrer">
              <span className="ttv2-raid-target-badge">{targetInfo.isX ? "𝕏" : "↗"}</span>
              <span className="ttv2-raid-target-copy">
                <strong>{targetInfo.label}</strong>
                <small>{r.url}</small>
              </span>
              <span className="ttv2-raid-target-open">Open Target ↗</span>
            </a>

            {r.note && <p className="ttv2-feed-post-text">{r.note}</p>}

            <div className="ttv2-progress is-animated" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${pct}%` }} />
            </div>

            <div className="ttv2-row" style={{ flexWrap: "wrap", gap: 8 }}>
              <AuthorLine uid={r.createdBy} onOpenProfile={onOpenProfile} />
              <div className="ttv2-raid-actions">
                {r.note && (
                  <button type="button" className={`ttv2-btn is-sm ${copied ? "is-success" : ""}`} onClick={() => copyRaidText(r)}>
                    <Icon name={copied ? "check" : "copy"} size={13} />
                    <span>{copied ? "Copied ✓" : "Copy Raid Text"}</span>
                  </button>
                )}
                {extractXTweetId(r.url) && (
                  <>
                    <button type="button" className="ttv2-btn is-sm" onClick={async () => {
                      openRaidMiniPopup(buildXRaidIntent(r.url, "like"));
                      if (isMember && !engaged) await engageRaid(user, communityId, r.id).catch(() => {});
                    }}>Like</button>
                    <button type="button" className="ttv2-btn is-sm" onClick={async () => {
                      openRaidMiniPopup(buildXRaidIntent(r.url, "retweet"));
                      if (isMember && !engaged) await engageRaid(user, communityId, r.id).catch(() => {});
                    }}>Repost</button>
                  </>
                )}
                <button
                  type="button"
                  className={`ttv2-btn is-sm ${engaged ? "is-success" : "is-primary"}`}
                  onClick={async () => {
                    if (isMember && !engaged) {
                      await engageRaid(user, communityId, r.id).catch(() => {});
                    } else if (!engaged) {
                      openRaidMiniPopup(buildXRaidIntent(r.url, "reply", r.note));
                    }
                  }}
                >
                  {engaged ? "I Raided ✓" : "I Raided ✓"}
                </button>
              </div>
            </div>
          </article>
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
                <span className="ttv2-poll-opt-label">{myChoice === idx && <span className="ttv2-poll-check">✓</span>}<span>{opt}</span></span>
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
        <div className="ttv2-row" style={{ alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
            <div className="ttv2-bot-head"><span className="ttv2-bot-tag">RAID</span><span>Raid Started · Target {botData.target || 25}</span></div>
            {botData.note && <div style={{ fontSize: 13.5 }}>{botData.note}</div>}
          </div>
          <button type="button" className="ttv2-btn is-primary" style={{ height: 34, fontSize: 13, flexShrink: 0 }} onClick={async () => {
            openRaidMiniPopup(buildXRaidIntent(botData.url, "reply", botData.note));
            if (isMember && !raidEngaged && botData.raidId) {
              setRaidEngaged(true);
              await engageRaid(user, communityId, botData.raidId).catch(() => {});
            }
          }}>
            {raidEngaged ? "Raided ✓" : "Raid"}
          </button>
        </div>
      </div>
    );
  }

  if (botData.kind === "welcome") {
    // The welcome text lives here only; the message body is not repeated above it.
    return (
      <div className="ttv2-bot-card tt-welcome-bot-card">
        <div style={{ fontSize: 14, whiteSpace: "pre-wrap" }}><span className="tt-cm-post-text">{renderMentions(botData.message || "")}</span></div>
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
