// Live Streams v3: Twitch x Kick x Solana Live Trading Terminal
// Live DexScreener Pinned Coin HUD, In-Chat Live Polls, Host Moderation (Slow Mode, Pin/Delete,
// Viewer List & Timeouts), Inline Solana CA Cards, Draggable Cross-Tab PiP Mini-Player,
// Stream Ending Summary + 1-Click Feed Recap, Keyboard Shortcuts, and Native Mobile Theater.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { MessageCoinCards, fetchCoinMeta, fmtCompact, fmtUsd } from "../components/MessageCoinCard.jsx";
import { createPost } from "../posts/postService.js";
import { createAudioLevelMonitor, formatDuration } from "./socialCounts.js";
import { stopStream } from "./webrtcCalls.js";
import {
  STREAM_REACTIONS,
  STREAM_TYPES,
  STREAM_TYPE_MAP,
  acquireBroadcastMedia,
  createBroadcasterSession,
  createLiveStreamDoc,
  createViewerSession,
  deleteStreamMessage,
  sendStreamMessage,
  sendStreamReaction,
  updateLiveStreamMeta,
  voteStreamPoll,
  watchActiveStreams,
  watchStreamMessages,
  watchStreamPollVotes,
  watchStreamReactions,
  watchStreamViewers,
} from "./webrtcStreams.js";
import "./social.css";

const SLOW_MODE_STEPS = [0, 5, 15];
const TIMEOUT_MS = 5 * 60 * 1000;

function StreamAvatar({ name, avatarUrl, size = "md" }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  const [failedUrl, setFailedUrl] = useState("");
  const showImg = Boolean(avatarUrl) && failedUrl !== avatarUrl;
  return (
    <div className={`ttsh-avatar is-${size}`}>
      {showImg ? <img src={avatarUrl} alt={name || "Host"} onError={() => setFailedUrl(avatarUrl)} /> : initial}
    </div>
  );
}

function shortCa(ca) {
  if (!ca || ca.length < 12) return ca || "";
  return `${ca.slice(0, 6)}…${ca.slice(-4)}`;
}

function LiveCoinHudStrip({ ca, ticker, calloutText, onOpenCoin }) {
  const [coin, setCoin] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const cleanCa = String(ca || "").trim();
    if (!cleanCa) {
      setCoin(null);
      return undefined;
    }
    let alive = true;
    const load = () => {
      fetchCoinMeta(cleanCa).then((meta) => {
        if (alive && meta) setCoin(meta);
      });
    };
    load();
    const id = setInterval(load, 45_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [ca]);

  const displaySymbol = coin?.symbol || ticker || "";
  const up = (coin?.change24h ?? 0) >= 0;

  const handleCopy = (e) => {
    e.stopPropagation();
    if (!ca) return;
    navigator.clipboard?.writeText(ca).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleOpen = () => {
    if (!onOpenCoin || !ca) return;
    if (coin) {
      onOpenCoin({
        source: "dexscreener",
        chainId: coin.chainId || "solana",
        mint: coin.mint,
        symbol: coin.symbol,
        name: coin.name,
        imageUrl: coin.imageUrl,
        market: {
          priceUsd: coin.priceUsd,
          change24h: coin.change24h,
          marketCap: coin.marketCap,
          liquidityUsd: coin.liquidity,
        },
      });
    } else {
      onOpenCoin({
        mint: ca,
        chainId: "solana",
        symbol: ticker || shortCa(ca),
        name: ticker || "Solana Token",
      });
    }
  };

  return (
    <div className="ttsh-live-coin-strip" role="region" aria-label="Pinned coin and callout">
      {ca ? (
        <div className="ttsh-live-coin-row">
          <div className="ttsh-live-coin-id">
            {coin?.imageUrl ? (
              <img src={coin.imageUrl} alt={displaySymbol} className="ttsh-live-coin-img" />
            ) : (
              <span className="ttsh-live-coin-fallback">
                <Icon name="trending" size={14} />
              </span>
            )}
            <div className="ttsh-live-coin-title">
              <strong>{displaySymbol ? `$${displaySymbol}` : shortCa(ca)}</strong>
              <span>{coin?.name && coin.name !== displaySymbol ? coin.name : shortCa(ca)}</span>
            </div>
          </div>

          {coin && (
            <div className="ttsh-live-coin-metrics">
              <span className="ttsh-live-coin-price">{fmtUsd(coin.priceUsd)}</span>
              <span className={`ttsh-live-coin-chg ${up ? "is-up" : "is-down"}`}>
                {up ? "+" : ""}{Number(coin.change24h || 0).toFixed(1)}%
              </span>
              {coin.marketCap > 0 && (
                <span className="ttsh-live-coin-mcap">MCap {fmtCompact(coin.marketCap)}</span>
              )}
            </div>
          )}

          <div className="ttsh-live-coin-actions">
            <button type="button" className="ttsh-ca-copy" onClick={handleCopy} title="Copy contract address">
              <Icon name={copied ? "check" : "copy"} size={13} />
              <span>{copied ? "Copied" : "Copy CA"}</span>
            </button>
            {onOpenCoin && (
              <button type="button" className="ttsh-open-coin-btn" onClick={handleOpen}>
                <span>Open Coin</span>
                <Icon name="trending" size={13} />
              </button>
            )}
          </div>
        </div>
      ) : null}

      {calloutText ? (
        <div className="ttsh-live-callout-line">
          <span className="ttsh-callout-pin"><Icon name="pin" size={13} /></span>
          {!ca && ticker && <span className="ttsh-badge is-accent">${ticker}</span>}
          <span className="ttsh-callout-text">{calloutText}</span>
        </div>
      ) : null}
    </div>
  );
}

export default function LiveStreamsPage({
  user,
  profile,
  isVisible = true,
  studioRequested = false,
  studioPrefill = null,
  onStudioHandled,
  onOpenCoin,
  onOpenProfile,
  onActiveStreamChange,
  onExpandStream,
  initialStreamId = "",
  onInitialStreamHandled,
  hasActiveRoom = false,
  hasActiveCall = false,
}) {
  const [streams, setStreams] = useState([]);
  const [filter, setFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [studioOpen, setStudioOpen] = useState(false);
  const [activeStream, setActiveStream] = useState(null);
  const [minimized, setMinimized] = useState(false);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [viewerCount, setViewerCount] = useState(0);
  const [peakViewers, setPeakViewers] = useState(0);
  const [reactionCount, setReactionCount] = useState(0);
  const [viewers, setViewers] = useState([]);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState("");
  const [floats, setFloats] = useState([]);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState("user");
  const [audioLevel, setAudioLevel] = useState(0);
  const [copiedShare, setCopiedShare] = useState(false);
  const [pinEditorOpen, setPinEditorOpen] = useState(false);
  const [pinDraftCallout, setPinDraftCallout] = useState("");
  const [pinDraftTicker, setPinDraftTicker] = useState("");
  const [pinDraftCa, setPinDraftCa] = useState("");

  // Live Poll state
  const [pollCreatorOpen, setPollCreatorOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollVotes, setPollVotes] = useState([]);
  const [localPollVote, setLocalPollVote] = useState(null); // { pollId, optionIndex }

  // Slow mode & timeout countdown
  const [slowUntil, setSlowUntil] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Stream Ending Summary modal
  const [summaryData, setSummaryData] = useState(null);
  const [recapPosting, setRecapPosting] = useState(false);
  const [recapPosted, setRecapPosted] = useState(false);

  // Draggable PiP position (offset from bottom-right)
  const [pipPos, setPipPos] = useState(null); // { x, y }
  const pipDragRef = useRef(null);
  const pipDragCleanupRef = useRef(null);

  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");

  // Escape closes studio modal, summary modal, and open popovers
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (studioOpen) setStudioOpen(false);
      if (summaryData) setSummaryData(null);
      if (viewersOpen) setViewersOpen(false);
      if (shortcutsOpen) setShortcutsOpen(false);
      if (pinEditorOpen) setPinEditorOpen(false);
      if (pollCreatorOpen) setPollCreatorOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [studioOpen, summaryData, viewersOpen, shortcutsOpen, pinEditorOpen, pollCreatorOpen]);
  const [busy, setBusy] = useState(false);

  // Studio form & live preview state
  const [formType, setFormType] = useState("trading");
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formTicker, setFormTicker] = useState("");
  const [formCa, setFormCa] = useState("");
  const [formCallout, setFormCallout] = useState("");
  const [previewLevel, setPreviewLevel] = useState(0);
  const [previewStatus, setPreviewStatus] = useState("idle");

  const stageWrapRef = useRef(null);
  const videoRef = useRef(null);
  const pipVideoRef = useRef(null);
  const audioRef = useRef(null);
  const previewVideoRef = useRef(null);
  const previewStreamRef = useRef(null);
  const previewLevelStopRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const broadcasterRef = useRef(null);
  const viewerRef = useRef(null);
  const levelStopRef = useRef(null);
  const chatListRef = useRef(null);

  const me = useMemo(() => ({
    uid: user?.uid || "",
    name: profile?.displayName || user?.displayName || profile?.username || "Member",
    username: profile?.username || "",
    avatarUrl: profile?.avatarUrl || "",
  }), [user?.uid, user?.displayName, profile?.displayName, profile?.username, profile?.avatarUrl]);

  useEffect(() => watchActiveStreams(setStreams), []);

  // Auto-watch from deep link /?live=<streamId>
  useEffect(() => {
    if (!initialStreamId || activeStream || busy || !streams.length) return;
    const match = streams.find((s) => s.id === initialStreamId);
    if (match) {
      onInitialStreamHandled?.();
      watchStream(match);
    }
  }, [initialStreamId, streams, activeStream, busy]);

  // Notify App.jsx whether a stream is active so PiP Mini-Player stays mounted across tabs
  useEffect(() => {
    onActiveStreamChange?.(Boolean(activeStream));
  }, [activeStream, onActiveStreamChange]);

  // Keep activeStream metadata synced when host updates pinned callout/CA/poll/slowMode/mutedUids
  useEffect(() => {
    if (!activeStream?.id) return;
    const latest = streams.find((s) => s.id === activeStream.id);
    if (latest) {
      setActiveStream((prev) => (prev ? { ...prev, ...latest } : prev));
    }
  }, [streams, activeStream?.id]);

  // Track peak viewers
  useEffect(() => {
    if (viewerCount > peakViewers) setPeakViewers(viewerCount);
  }, [viewerCount, peakViewers]);

  useEffect(() => {
    if (!studioRequested) return;
    setError("");
    if (studioPrefill) {
      if (studioPrefill.title) setFormTitle(String(studioPrefill.title).slice(0, 90));
      if (studioPrefill.coinTicker) setFormTicker(String(studioPrefill.coinTicker).slice(0, 12));
      if (studioPrefill.type && STREAM_TYPE_MAP[studioPrefill.type]) setFormType(studioPrefill.type);
    }
    setStudioOpen(true);
    onStudioHandled?.();
  }, [studioRequested, studioPrefill, onStudioHandled]);

  // Live camera/mic preview while Go Live Studio modal is open
  useEffect(() => {
    if (!studioOpen) {
      previewLevelStopRef.current?.();
      previewLevelStopRef.current = null;
      stopStream(previewStreamRef.current);
      previewStreamRef.current = null;
      setPreviewLevel(0);
      setPreviewStatus("idle");
      return undefined;
    }
    let cancelled = false;
    const wantVideo = formType !== "audio";
    (async () => {
      if (!navigator?.mediaDevices?.getUserMedia) {
        if (!cancelled) setPreviewStatus("unavailable");
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: wantVideo ? { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: "user" } : false,
        });
        if (cancelled) { stopStream(s); return; }
        previewStreamRef.current = s;
        if (previewVideoRef.current && wantVideo) {
          previewVideoRef.current.srcObject = s;
        }
        previewLevelStopRef.current = createAudioLevelMonitor(s, setPreviewLevel);
        setPreviewStatus(wantVideo && s.getVideoTracks().length ? "ready" : "audio");
      } catch {
        if (!cancelled) setPreviewStatus("unavailable");
      }
    })();
    return () => {
      cancelled = true;
      previewLevelStopRef.current?.();
      previewLevelStopRef.current = null;
      stopStream(previewStreamRef.current);
      previewStreamRef.current = null;
    };
  }, [studioOpen, formType]);

  // Active stream realtime subscriptions: messages, reactions, viewers, poll votes, timer
  useEffect(() => {
    if (!activeStream?.id) return undefined;
    const unsubMsgs = watchStreamMessages(activeStream.id, setMessages);
    const unsubViewers = watchStreamViewers(activeStream.id, setViewers);
    const unsubVotes = watchStreamPollVotes(activeStream.id, setPollVotes);
    const unsubRx = watchStreamReactions(activeStream.id, (rx) => {
      setReactionCount((c) => c + 1);
      const left = 10 + Math.random() * 76;
      setFloats((prev) => [...prev.slice(-20), { ...rx, left }]);
      setTimeout(() => {
        setFloats((prev) => prev.filter((item) => item.id !== rx.id));
      }, 2600);
    });
    const timer = setInterval(() => {
      setElapsed((e) => e + 1);
      setNowTick(Date.now());
    }, 1000);
    return () => {
      unsubMsgs();
      unsubViewers();
      unsubVotes();
      unsubRx();
      clearInterval(timer);
    };
  }, [activeStream?.id]);

  useEffect(() => {
    if (chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight;
    }
  }, [messages.length]);

  useEffect(() => () => {
    levelStopRef.current?.();
    previewLevelStopRef.current?.();
    broadcasterRef.current?.stop?.();
    viewerRef.current?.leave?.();
    pipDragCleanupRef.current?.();
    stopStream(mediaStreamRef.current);
    stopStream(previewStreamRef.current);
  }, []);

  const showMiniPlayer = Boolean(activeStream && (!isVisible || minimized));
  const showTheater = Boolean(activeStream && isVisible && !minimized);
  const isAudioOnly = activeStream?.type === "audio";

  // Keep video/audio elements synced when toggling between Theater and PiP Mini-Player
  useEffect(() => {
    const stream = mediaStreamRef.current;
    if (!activeStream || !stream) return;
    if (showTheater && videoRef.current && !isAudioOnly) {
      if (videoRef.current.srcObject !== stream) videoRef.current.srcObject = stream;
      videoRef.current.muted = isHost || muted;
    }
    if (showMiniPlayer && pipVideoRef.current && !isAudioOnly) {
      if (pipVideoRef.current.srcObject !== stream) pipVideoRef.current.srcObject = stream;
      pipVideoRef.current.muted = isHost || muted;
    }
    if (audioRef.current) {
      const wantAudio = !isHost;
      if (wantAudio && audioRef.current.srcObject !== stream) {
        audioRef.current.srcObject = stream;
        audioRef.current.play?.().catch(() => {});
      }
      audioRef.current.muted = isHost || muted;
    }
  }, [showTheater, showMiniPlayer, activeStream?.id, isAudioOnly, isHost, muted]);

  const filteredStreams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return streams.filter((s) => {
      if (filter !== "all" && s.type !== filter) return false;
      if (!q) return true;
      return (
        String(s.title || "").toLowerCase().includes(q) ||
        String(s.hostName || "").toLowerCase().includes(q) ||
        String(s.hostUsername || "").toLowerCase().includes(q) ||
        String(s.coinTicker || "").toLowerCase().includes(q) ||
        String(s.description || "").toLowerCase().includes(q)
      );
    });
  }, [streams, filter, searchQuery]);

  const featuredStream = filteredStreams[0] || null;
  const secondaryStreams = filteredStreams.slice(1);

  const attachMedia = (stream, mutePlayback = false) => {
    mediaStreamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream || null;
      videoRef.current.muted = mutePlayback;
    }
    if (pipVideoRef.current) {
      pipVideoRef.current.srcObject = stream || null;
      pipVideoRef.current.muted = mutePlayback;
    }
    if (audioRef.current) {
      audioRef.current.srcObject = mutePlayback ? null : stream || null;
      if (!mutePlayback) audioRef.current.play?.().catch(() => {});
    }
    levelStopRef.current?.();
    if (stream) {
      levelStopRef.current = createAudioLevelMonitor(stream, setAudioLevel);
    }
  };

  const openStudioWithType = (typeId = "trading") => {
    setError("");
    setFormType(typeId);
    setStudioOpen(true);
  };

  const handleGoLive = async (e) => {
    e.preventDefault();
    if (!formTitle.trim() || !user?.uid) return;
    setBusy(true);
    setError("");
    setWarning("");
    previewLevelStopRef.current?.();
    previewLevelStopRef.current = null;
    stopStream(previewStreamRef.current);
    previewStreamRef.current = null;
    try {
      const { mainStream, warning: w } = await acquireBroadcastMedia(formType);
      if (w) setWarning(w);
      const id = await createLiveStreamDoc({
        host: me,
        title: formTitle,
        type: formType,
        description: formDesc,
        coinTicker: formTicker,
        contractAddress: formCa,
        calloutText: formCallout,
      });

      const docObj = {
        id,
        title: formTitle.trim(),
        type: formType,
        description: formDesc.trim(),
        coinTicker: formTicker.trim().replace(/^\$+/, "").toUpperCase(),
        contractAddress: formCa.trim(),
        calloutText: formCallout.trim(),
        hostUid: me.uid,
        hostName: me.name,
        hostUsername: me.username,
        hostAvatarUrl: me.avatarUrl,
        slowModeSec: 0,
        activePoll: null,
        pinnedMessage: null,
        mutedUids: {},
      };

      const bc = createBroadcasterSession({
        streamId: id,
        hostUid: me.uid,
        mainStream,
        onViewerCount: setViewerCount,
      });
      broadcasterRef.current = bc;
      bc.start();

      setStudioOpen(false);
      setIsHost(true);
      setMinimized(false);
      setCamOff(false);
      setMuted(false);
      setElapsed(0);
      setViewerCount(0);
      setPeakViewers(0);
      setReactionCount(0);
      setSummaryData(null);
      setRecapPosted(false);
      setActiveStream(docObj);
      setTimeout(() => attachMedia(mainStream, true), 40);
    } catch (err) {
      setError(err?.message || "Could not start live stream.");
    } finally {
      setBusy(false);
    }
  };

  const watchStream = async (stream) => {
    if (!user?.uid || !stream?.id) return;
    setError("");
    setWarning("");
    setIsHost(false);
    setMinimized(false);
    setMuted(false);
    setElapsed(0);
    setViewerCount(Number(stream.viewerCount) || 0);
    setPeakViewers(Number(stream.viewerCount) || 0);
    setReactionCount(0);
    setSummaryData(null);
    setActiveStream(stream);

    const vs = createViewerSession({
      streamId: stream.id,
      viewer: me,
      hostUid: stream.hostUid,
      onRemoteStream: (rs) => attachMedia(rs, false),
      onViewerCount: setViewerCount,
      onStreamEnded: () => {
        leaveStream(false);
        setError("This live stream has ended.");
      },
    });
    viewerRef.current = vs;
    try {
      await vs.join();
    } catch (err) {
      setError(err?.message || "Could not join stream.");
    }
  };

  const leaveStream = useCallback(async (showSummaryIfHost = true) => {
    const wasHost = isHost;
    const snap = activeStream
      ? {
          title: activeStream.title,
          type: activeStream.type,
          duration: elapsed,
          peakViewers: Math.max(peakViewers, viewerCount),
          messageCount: messages.length,
          reactionCount,
          coinTicker: activeStream.coinTicker || "",
          contractAddress: activeStream.contractAddress || "",
        }
      : null;

    levelStopRef.current?.();
    levelStopRef.current = null;
    if (broadcasterRef.current) {
      await broadcasterRef.current.stop();
      broadcasterRef.current = null;
    }
    if (viewerRef.current) {
      await viewerRef.current.leave();
      viewerRef.current = null;
    }
    stopStream(mediaStreamRef.current);
    mediaStreamRef.current = null;
    setActiveStream(null);
    setMinimized(false);
    setMessages([]);
    setViewers([]);
    setPollVotes([]);
    setLocalPollVote(null);
    setFloats([]);
    setAudioLevel(0);
    setWarning("");
    setPinEditorOpen(false);
    setPollCreatorOpen(false);
    setViewersOpen(false);
    setShortcutsOpen(false);
    setIsHost(false);

    if (wasHost && showSummaryIfHost && snap) {
      setSummaryData(snap);
      setRecapPosted(false);
    }
  }, [isHost, activeStream, elapsed, peakViewers, viewerCount, messages.length, reactionCount]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    if (isHost) {
      mediaStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    } else {
      if (videoRef.current) videoRef.current.muted = next;
      if (pipVideoRef.current) pipVideoRef.current.muted = next;
      if (audioRef.current) audioRef.current.muted = next;
    }
  }, [muted, isHost]);

  const toggleHostCam = () => {
    if (!isHost || !mediaStreamRef.current) return;
    const tracks = mediaStreamRef.current.getVideoTracks();
    if (!tracks.length) return;
    const next = !camOff;
    tracks.forEach((t) => { t.enabled = !next; });
    setCamOff(next);
  };

  const flipHostCam = async () => {
    if (!isHost || !mediaStreamRef.current || activeStream?.type === "audio") return;
    const nextFacing = facingMode === "user" ? "environment" : "user";
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: nextFacing } } });
      const newTrack = s.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTrack = mediaStreamRef.current.getVideoTracks()[0];
      if (oldTrack) {
        mediaStreamRef.current.removeTrack(oldTrack);
        try { oldTrack.stop(); } catch {}
      }
      mediaStreamRef.current.addTrack(newTrack);
      await broadcasterRef.current?.replaceVideoTrack?.(newTrack);
      setFacingMode(nextFacing);
      if (videoRef.current) videoRef.current.srcObject = mediaStreamRef.current;
      if (pipVideoRef.current) pipVideoRef.current.srcObject = mediaStreamRef.current;
    } catch {
      setError("Could not switch camera on this device.");
    }
  };

  const toggleFullscreen = useCallback(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  // Theater Keyboard Shortcuts (M = mute, F = fullscreen, C = chat sidebar, Esc = close popover / minimize)
  useEffect(() => {
    if (!showTheater) return undefined;
    const onKey = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "m") {
        e.preventDefault();
        toggleMute();
      } else if (k === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (k === "c") {
        e.preventDefault();
        setChatCollapsed((v) => !v);
      } else if (k === "escape") {
        if (viewersOpen || shortcutsOpen || pinEditorOpen || pollCreatorOpen) {
          setViewersOpen(false);
          setShortcutsOpen(false);
          setPinEditorOpen(false);
          setPollCreatorOpen(false);
        } else {
          setMinimized(true);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showTheater, toggleMute, toggleFullscreen, viewersOpen, shortcutsOpen, pinEditorOpen, pollCreatorOpen]);

  const copyShareLink = () => {
    if (!activeStream?.id) return;
    const url = `${window.location.origin}/?live=${encodeURIComponent(activeStream.id)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  };

  const openPinEditor = () => {
    setPinDraftCallout(activeStream?.calloutText || "");
    setPinDraftTicker(activeStream?.coinTicker || "");
    setPinDraftCa(activeStream?.contractAddress || "");
    setPinEditorOpen((v) => !v);
  };

  const savePinnedMeta = async (e) => {
    e.preventDefault();
    if (!activeStream?.id) return;
    const patch = {
      calloutText: pinDraftCallout,
      coinTicker: pinDraftTicker,
      contractAddress: pinDraftCa,
    };
    await updateLiveStreamMeta(activeStream.id, patch);
    setActiveStream((prev) => prev ? {
      ...prev,
      calloutText: pinDraftCallout.trim(),
      coinTicker: pinDraftTicker.trim().replace(/^\$+/, "").toUpperCase(),
      contractAddress: pinDraftCa.trim(),
    } : prev);
    setPinEditorOpen(false);
  };

  // Host Moderation: Slow Mode
  const cycleSlowMode = async () => {
    if (!isHost || !activeStream?.id) return;
    const cur = Number(activeStream.slowModeSec) || 0;
    const next = SLOW_MODE_STEPS[(SLOW_MODE_STEPS.indexOf(cur) + 1) % SLOW_MODE_STEPS.length];
    setActiveStream((prev) => (prev ? { ...prev, slowModeSec: next } : prev));
    await updateLiveStreamMeta(activeStream.id, { slowModeSec: next });
  };

  // Host Moderation: Pin / Unpin Chat Message
  const handlePinMessage = async (msg) => {
    if (!isHost || !activeStream?.id) return;
    const pinned = msg ? { id: msg.id, uid: msg.uid, name: msg.name || "Member", text: msg.text } : null;
    setActiveStream((prev) => (prev ? { ...prev, pinnedMessage: pinned } : prev));
    await updateLiveStreamMeta(activeStream.id, { pinnedMessage: pinned });
  };

  // Host Moderation: Delete Chat Message
  const handleDeleteMessage = async (msgId) => {
    if (!isHost || !activeStream?.id || !msgId) return;
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
    if (activeStream.pinnedMessage?.id === msgId) {
      handlePinMessage(null);
    }
    await deleteStreamMessage(activeStream.id, msgId);
  };

  // Host Moderation: Timeout / Unmute Viewer in Chat
  const toggleViewerTimeout = async (targetUid) => {
    if (!isHost || !activeStream?.id || !targetUid || targetUid === me.uid) return;
    const currentMap = { ...(activeStream.mutedUids || {}) };
    const isCurrentlyMuted = Number(currentMap[targetUid] || 0) > Date.now();
    if (isCurrentlyMuted) {
      delete currentMap[targetUid];
    } else {
      currentMap[targetUid] = Date.now() + TIMEOUT_MS;
    }
    setActiveStream((prev) => (prev ? { ...prev, mutedUids: currentMap } : prev));
    await updateLiveStreamMeta(activeStream.id, { mutedUids: currentMap });
  };

  // Live Stream Polls
  const handleCreatePoll = async (e) => {
    e.preventDefault();
    if (!isHost || !activeStream?.id) return;
    const q = pollQuestion.trim().slice(0, 120);
    const opts = pollOptions.map((o) => o.trim().slice(0, 60)).filter(Boolean);
    if (!q || opts.length < 2) return;
    const poll = {
      id: `poll-${Date.now()}`,
      question: q,
      options: opts,
      createdAt: Date.now(),
      ended: false,
    };
    setActiveStream((prev) => (prev ? { ...prev, activePoll: poll } : prev));
    setPollCreatorOpen(false);
    setPollQuestion("");
    setPollOptions(["", ""]);
    setLocalPollVote(null);
    await updateLiveStreamMeta(activeStream.id, { activePoll: poll });
  };

  const handleVotePoll = async (optionIndex) => {
    const poll = activeStream?.activePoll;
    if (!activeStream?.id || !poll || poll.ended) return;
    setLocalPollVote({ pollId: poll.id, optionIndex });
    try {
      await voteStreamPoll(activeStream.id, me, poll.id, optionIndex);
    } catch {}
  };

  const handleEndPoll = async () => {
    if (!isHost || !activeStream?.id || !activeStream?.activePoll) return;
    const endedPoll = { ...activeStream.activePoll, ended: true };
    setActiveStream((prev) => (prev ? { ...prev, activePoll: endedPoll } : prev));
    await updateLiveStreamMeta(activeStream.id, { activePoll: endedPoll });
  };

  const handleClearPoll = async () => {
    if (!isHost || !activeStream?.id) return;
    setActiveStream((prev) => (prev ? { ...prev, activePoll: null } : prev));
    setLocalPollVote(null);
    await updateLiveStreamMeta(activeStream.id, { activePoll: null });
  };

  const activePoll = activeStream?.activePoll || null;
  const pollStats = useMemo(() => {
    if (!activePoll) return null;
    const map = new Map();
    for (const v of pollVotes) {
      if (v.pollId === activePoll.id && typeof v.optionIndex === "number") {
        map.set(v.uid, v.optionIndex);
      }
    }
    if (localPollVote && localPollVote.pollId === activePoll.id && me.uid) {
      map.set(me.uid, localPollVote.optionIndex);
    }
    const counts = activePoll.options.map(() => 0);
    for (const idx of map.values()) {
      if (idx >= 0 && idx < counts.length) counts[idx] += 1;
    }
    const total = counts.reduce((a, b) => a + b, 0);
    const myVote = me.uid && map.has(me.uid) ? map.get(me.uid) : null;
    return { counts, total, myVote };
  }, [activePoll, pollVotes, localPollVote, me.uid]);

  // Slow mode & viewer mute checks
  const myMutedUntil = !isHost ? Number(activeStream?.mutedUids?.[me.uid] || 0) : 0;
  const mutedRemainingSec = myMutedUntil > nowTick ? Math.ceil((myMutedUntil - nowTick) / 1000) : 0;
  const slowRemainingSec = !isHost && slowUntil > nowTick ? Math.ceil((slowUntil - nowTick) / 1000) : 0;
  const slowModeSec = Number(activeStream?.slowModeSec || 0);

  const handleChatSend = async (e) => {
    e.preventDefault();
    const txt = chatText.trim();
    if (!txt || !activeStream?.id || mutedRemainingSec > 0 || slowRemainingSec > 0) return;
    setChatText("");
    if (!isHost && slowModeSec > 0) {
      setSlowUntil(Date.now() + slowModeSec * 1000);
    }
    try {
      await sendStreamMessage(activeStream.id, me, txt);
    } catch {}
  };

  const handleReact = (emoji) => {
    if (!activeStream?.id) return;
    setReactionCount((c) => c + 1);
    const localId = `local-${Date.now()}-${Math.random()}`;
    const left = 12 + Math.random() * 74;
    setFloats((prev) => [...prev.slice(-20), { id: localId, emoji, left }]);
    setTimeout(() => {
      setFloats((prev) => prev.filter((item) => item.id !== localId));
    }, 2600);
    sendStreamReaction(activeStream.id, me, emoji).catch(() => {});
  };

  // Share Stream Recap to Home Feed
  const handleShareRecap = async () => {
    if (!summaryData || !user || recapPosting || recapPosted) return;
    setRecapPosting(true);
    try {
      const tickerTag = summaryData.coinTicker ? ` $${summaryData.coinTicker}` : "";
      const text = `Just wrapped a live stream on TrenchTalk: "${summaryData.title}"${tickerTag} — ${formatDuration(summaryData.duration)} live · ${summaryData.peakViewers} peak viewers · ${summaryData.messageCount} chat messages · ${summaryData.reactionCount} reactions.`;
      await createPost(user, profile, { text });
      setRecapPosted(true);
    } catch {
      setError("Could not share recap to feed right now.");
    } finally {
      setRecapPosting(false);
    }
  };

  // Draggable PiP Mini-Player handlers (desktop pointer drag)
  const onPipPointerDown = (e) => {
    if (e.target.closest("button")) return;
    if (window.innerWidth <= 760) return;
    const rect = e.currentTarget.getBoundingClientRect();
    pipDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      w: rect.width,
      h: rect.height,
    };
    const onMove = (ev) => {
      if (!pipDragRef.current) return;
      const d = pipDragRef.current;
      const nx = Math.max(12, Math.min(window.innerWidth - d.w - 12, d.origX + (ev.clientX - d.startX)));
      const ny = Math.max(12, Math.min(window.innerHeight - d.h - 12, d.origY + (ev.clientY - d.startY)));
      setPipPos({ x: nx, y: ny });
    };
    const onUp = () => {
      pipDragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      pipDragCleanupRef.current = null;
    };
    pipDragCleanupRef.current?.();
    pipDragCleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Always-mounted audio element for active stream so audio never drops in PiP across tabs
  const persistentAudio = activeStream ? (
    <audio ref={audioRef} autoPlay playsInline style={{ display: "none" }} />
  ) : null;

  // ---------------- Floating PiP Mini-Player (across all TrenchTalk tabs!) ----------------
  const miniPlayer = showMiniPlayer ? (
    <div
      className={`ttsh-stream-pip ${hasActiveRoom ? "has-room-dock" : ""} ${hasActiveCall ? "has-call-pip" : ""}`}
      role="region"
      aria-label="Live stream mini-player"
      style={pipPos ? { left: pipPos.x, top: pipPos.y, right: "auto", bottom: "auto" } : undefined}
      onPointerDown={onPipPointerDown}
    >
      <div className="ttsh-stream-pip-media">
        {isAudioOnly ? (
          <div className="ttsh-stream-pip-audio">
            <StreamAvatar name={activeStream.hostName} avatarUrl={activeStream.hostAvatarUrl} size="sm" />
            <div className="ttsh-stream-pip-wave" aria-hidden="true">
              {[0.5, 1, 0.7, 0.9, 0.45].map((m, i) => (
                <span key={i} style={{ height: `${Math.max(5, Math.min(20, 5 + audioLevel * 52 * m))}px` }} />
              ))}
            </div>
          </div>
        ) : (
          <video ref={pipVideoRef} autoPlay playsInline muted={isHost || muted} />
        )}
        <div className="ttsh-stream-pip-top">
          <span className="ttsh-badge is-live"><i className="ttsh-live-dot" />LIVE</span>
          <span className="ttsh-stream-pip-count">{viewerCount}</span>
        </div>
      </div>

      <div className="ttsh-stream-pip-bar">
        <button
          type="button"
          className="ttsh-stream-pip-info"
          onClick={() => {
            setMinimized(false);
            onExpandStream?.();
          }}
          title="Return to Theater Mode"
        >
          <strong>{activeStream.title}</strong>
          <small>{activeStream.hostName || "Host"}{activeStream.coinTicker ? ` · $${activeStream.coinTicker}` : ""}</small>
        </button>
        <div className="ttsh-stream-pip-actions">
          <button
            type="button"
            className={`ttsh-stream-pip-btn ${muted ? "is-muted" : ""}`}
            onClick={toggleMute}
            title={muted ? "Unmute" : "Mute"}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            <Icon name={muted ? "volumeOff" : "volume"} size={14} />
          </button>
          <button
            type="button"
            className="ttsh-stream-pip-btn"
            onClick={() => {
              setMinimized(false);
              onExpandStream?.();
            }}
            title="Expand to Theater"
            aria-label="Expand to Theater"
          >
            <Icon name="maximize" size={14} />
          </button>
          <button
            type="button"
            className="ttsh-stream-pip-btn is-danger"
            onClick={() => leaveStream(true)}
            title={isHost ? "End Stream" : "Leave Stream"}
            aria-label={isHost ? "End Stream" : "Leave Stream"}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // If on another TrenchTalk tab, render ONLY the persistent audio + PiP Mini-Player
  if (!isVisible) {
    return (
      <>
        {persistentAudio}
        {miniPlayer}
      </>
    );
  }

  // ---------------- Active Stream Theater Mode ----------------
  if (showTheater) {
    const typeMeta = STREAM_TYPE_MAP[activeStream.type] || STREAM_TYPES[0];
    const hasPinnedBar = Boolean(activeStream.calloutText || activeStream.contractAddress);

    return (
      <>
        {persistentAudio}
        <section className="ttsh-page is-theater">
          <div className={`ttsh-stage-shell is-live-theater ${chatCollapsed ? "is-chat-collapsed" : ""}`}>
            <div className="ttsh-stage-main">
              <div className="ttsh-stage-head">
                <div className="ttsh-stage-title-wrap">
                  <div className="ttsh-stage-sub">
                    <span className="ttsh-badge is-live"><i className="ttsh-live-dot" />LIVE</span>
                    <span className="ttsh-badge is-accent"><Icon name={typeMeta.icon} size={12} />{typeMeta.short}</span>
                    <button
                      type="button"
                      className={`ttsh-badge is-count is-interactive ${viewersOpen ? "is-open" : ""}`}
                      onClick={() => { setViewersOpen((v) => !v); setShortcutsOpen(false); }}
                      title="View active audience"
                    >
                      <Icon name="users" size={12} />
                      {viewerCount} watching
                    </button>
                    <span className="ttsh-badge is-count">{formatDuration(elapsed)}</span>
                  </div>
                  <h2>{activeStream.title}</h2>
                </div>
                <div className="ttsh-stage-head-actions">
                  <button
                    type="button"
                    className="ttsh-btn-ghost ttsh-desktop-only"
                    onClick={() => setChatCollapsed((v) => !v)}
                    title={chatCollapsed ? "Show Chat (C)" : "Hide Chat (C)"}
                  >
                    <Icon name="message" size={14} />
                    <span>{chatCollapsed ? "Chat" : "Theater"}</span>
                  </button>
                  <button
                    type="button"
                    className="ttsh-btn-ghost ttsh-desktop-only"
                    onClick={() => { setShortcutsOpen((v) => !v); setViewersOpen(false); }}
                    title="Keyboard shortcuts"
                    aria-label="Keyboard shortcuts"
                  >
                    <span>?</span>
                  </button>
                  <button
                    type="button"
                    className="ttsh-btn-ghost"
                    onClick={() => setMinimized(true)}
                    title="Minimize to PiP (Esc)"
                  >
                    <Icon name="minimize" size={14} />
                    <span className="ttsh-hide-xs">PiP</span>
                  </button>
                  <button type="button" className="ttsh-btn-ghost" onClick={copyShareLink} title="Copy stream link">
                    <Icon name={copiedShare ? "check" : "share"} size={14} />
                    <span className="ttsh-hide-xs">{copiedShare ? "Copied" : "Share"}</span>
                  </button>
                  <button type="button" className="ttsh-btn-secondary" onClick={() => leaveStream(true)}>
                    {isHost ? "End" : "Leave"}
                  </button>
                </div>

                {/* Viewer List Popover + Host Timeout Controls */}
                {viewersOpen && (
                  <div className="ttsh-theater-popover" role="dialog" aria-label="Active viewers">
                    <div className="ttsh-popover-head">
                      <strong>Audience ({viewers.length + 1})</strong>
                      <button type="button" className="ttsh-icon-close" onClick={() => setViewersOpen(false)} aria-label="Close">
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                    <div className="ttsh-viewer-list">
                      <div className="ttsh-viewer-row">
                        <StreamAvatar name={activeStream.hostName} avatarUrl={activeStream.hostAvatarUrl} size="sm" />
                        <div className="ttsh-viewer-meta">
                          <strong>{activeStream.hostName || "Host"}</strong>
                          {activeStream.hostUsername && <small>@{activeStream.hostUsername}</small>}
                        </div>
                        <span className="ttsh-badge is-accent">HOST</span>
                      </div>
                      {viewers.length === 0 ? (
                        <p className="ttsh-popover-empty">No other viewers joined yet.</p>
                      ) : (
                        viewers.map((v) => {
                          const isTimedOut = Number(activeStream.mutedUids?.[v.uid] || 0) > nowTick;
                          return (
                            <div className="ttsh-viewer-row" key={v.uid}>
                              <StreamAvatar name={v.name} avatarUrl={v.avatarUrl} size="sm" />
                              <div className="ttsh-viewer-meta">
                                <strong>{v.name || "Member"}</strong>
                                {v.username && <small>@{v.username}</small>}
                              </div>
                              {isHost && v.uid !== me.uid && (
                                <button
                                  type="button"
                                  className={`ttsh-mod-chip ${isTimedOut ? "is-active" : ""}`}
                                  onClick={() => toggleViewerTimeout(v.uid)}
                                  title={isTimedOut ? "Unmute in chat" : "Timeout in chat for 5 minutes"}
                                >
                                  {isTimedOut ? "Unmute" : "Timeout 5m"}
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Keyboard Shortcuts Tooltip Popover */}
                {shortcutsOpen && (
                  <div className="ttsh-theater-popover is-narrow" role="dialog" aria-label="Keyboard shortcuts">
                    <div className="ttsh-popover-head">
                      <strong>Shortcuts</strong>
                      <button type="button" className="ttsh-icon-close" onClick={() => setShortcutsOpen(false)} aria-label="Close">
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                    <ul className="ttsh-shortcut-list">
                      <li><kbd>M</kbd><span>Mute / Unmute audio</span></li>
                      <li><kbd>F</kbd><span>Toggle fullscreen</span></li>
                      <li><kbd>C</kbd><span>Toggle chat sidebar</span></li>
                      <li><kbd>Esc</kbd><span>Minimize to PiP</span></li>
                    </ul>
                  </div>
                )}
              </div>

              {warning && <div className="ttsh-warning">{warning}</div>}
              {error && <div className="ttsh-error">{error}</div>}

              <div ref={stageWrapRef} className={`ttsh-video-frame ${isAudioOnly ? "is-audio" : ""}`}>
                {/* Top glassmorphic HUD inside stage */}
                <div className="ttsh-stage-hud">
                  <button
                    type="button"
                    className="ttsh-hud-host"
                    onClick={() => activeStream.hostUid && onOpenProfile?.(activeStream.hostUid)}
                  >
                    <StreamAvatar name={activeStream.hostName} avatarUrl={activeStream.hostAvatarUrl} size="sm" />
                    <div className="ttsh-hud-host-meta">
                      <strong>{activeStream.hostName || "Host"}</strong>
                      {activeStream.hostUsername && <small>@{activeStream.hostUsername}</small>}
                    </div>
                  </button>
                  <div className="ttsh-hud-right">
                    {activeStream.coinTicker && <span className="ttsh-hud-ticker">${activeStream.coinTicker}</span>}
                    <button type="button" className="ttsh-hud-icon-btn" onClick={toggleFullscreen} title="Toggle fullscreen (F)" aria-label="Toggle fullscreen">
                      <Icon name="maximize" size={14} />
                    </button>
                  </div>
                </div>

                {isAudioOnly ? (
                  <div className="ttsh-audio-stage">
                    <div className={`ttsh-audio-ring ${audioLevel > 0.08 ? "is-speaking" : ""}`}>
                      <StreamAvatar name={activeStream.hostName} avatarUrl={activeStream.hostAvatarUrl} size="lg" />
                    </div>
                    <div className="ttsh-wave" aria-hidden="true">
                      {[0.38, 0.72, 1, 0.85, 0.52, 0.92, 0.6].map((mult, idx) => (
                        <span key={idx} style={{ height: `${Math.max(8, Math.min(48, 8 + audioLevel * 155 * mult))}px` }} />
                      ))}
                    </div>
                    <strong>{activeStream.hostName || "Host"}</strong>
                    <small>Audio Space · Live broadcast</small>
                  </div>
                ) : (
                  <video ref={videoRef} autoPlay playsInline muted={isHost || muted} />
                )}

                {/* Floating animated reaction bursts */}
                <div className="ttsh-float-layer" aria-hidden="true">
                  {floats.map((f) => (
                    <span key={f.id} className="ttsh-float-emoji" style={{ left: `${f.left}%` }}>{f.emoji}</span>
                  ))}
                </div>
              </div>

              {/* Live DexScreener Pinned Coin HUD + Callout Strip */}
              {hasPinnedBar && (
                <LiveCoinHudStrip
                  ca={activeStream.contractAddress}
                  ticker={activeStream.coinTicker}
                  calloutText={activeStream.calloutText}
                  onOpenCoin={onOpenCoin}
                />
              )}

              {isHost && pinEditorOpen && (
                <form className="ttsh-pin-editor" onSubmit={savePinnedMeta}>
                  <input
                    className="ttsh-input"
                    maxLength={140}
                    placeholder="Pinned on-screen callout banner…"
                    value={pinDraftCallout}
                    onChange={(e) => setPinDraftCallout(e.target.value)}
                  />
                  <div className="ttsh-pin-editor-row">
                    <input
                      className="ttsh-input"
                      maxLength={12}
                      placeholder="Ticker (e.g. SOL)"
                      value={pinDraftTicker}
                      onChange={(e) => setPinDraftTicker(e.target.value)}
                    />
                    <input
                      className="ttsh-input"
                      maxLength={80}
                      placeholder="Solana CA (optional)"
                      value={pinDraftCa}
                      onChange={(e) => setPinDraftCa(e.target.value)}
                    />
                    <button type="submit" className="ttsh-btn-primary">Update Pin</button>
                  </div>
                </form>
              )}

              <div className="ttsh-controls">
                <button type="button" className={`ttsh-ctrl ${muted ? "is-off" : ""}`} onClick={toggleMute} title="Mute / Unmute (M)">
                  <Icon name={muted ? (isHost ? "micOff" : "volumeOff") : (isHost ? "mic" : "volume")} size={17} />
                  <span>{isHost ? (muted ? "Unmute" : "Mic") : (muted ? "Unmute" : "Audio")}</span>
                </button>
                {isHost && !isAudioOnly && (
                  <>
                    <button type="button" className={`ttsh-ctrl ${camOff ? "is-off" : ""}`} onClick={toggleHostCam}>
                      <Icon name={camOff ? "videoOff" : "video"} size={17} />
                      <span>{camOff ? "Cam Off" : "Cam"}</span>
                    </button>
                    <button type="button" className="ttsh-ctrl" onClick={flipHostCam} title="Switch camera">
                      <Icon name="refresh" size={17} />
                      <span>Flip</span>
                    </button>
                  </>
                )}
                {isHost && (
                  <>
                    <button type="button" className={`ttsh-ctrl ${pinEditorOpen ? "is-active" : ""}`} onClick={openPinEditor}>
                      <Icon name="pin" size={17} />
                      <span>Pin CA</span>
                    </button>
                    <button type="button" className={`ttsh-ctrl ${pollCreatorOpen ? "is-active" : ""}`} onClick={() => setPollCreatorOpen((v) => !v)}>
                      <Icon name="trending" size={17} />
                      <span>Poll</span>
                    </button>
                  </>
                )}
                <div className="ttsh-reactions" role="group" aria-label="Send reaction">
                  {STREAM_REACTIONS.map((emoji) => (
                    <button key={emoji} type="button" className="ttsh-react-btn" onClick={() => handleReact(emoji)} title={`React ${emoji}`}>
                      {emoji}
                    </button>
                  ))}
                </div>
                <button type="button" className="ttsh-ctrl is-danger" onClick={() => leaveStream(true)}>
                  <Icon name="phoneOff" size={17} />
                  <span>{isHost ? "End" : "Leave"}</span>
                </button>
              </div>
            </div>

            {/* Live Stream Chat Rail (Always visible beside video on desktop, below video on mobile!) */}
            {!chatCollapsed && (
              <aside className="ttsh-chat-rail" aria-label="Live stream chat">
                <div className="ttsh-chat-head">
                  <div className="ttsh-chat-head-left">
                    <h3>Live Chat</h3>
                    <span className="ttsh-badge is-count">{messages.length}</span>
                  </div>
                  <div className="ttsh-chat-head-right">
                    {isHost ? (
                      <>
                        <button
                          type="button"
                          className={`ttsh-chat-tool ${slowModeSec > 0 ? "is-active" : ""}`}
                          onClick={cycleSlowMode}
                          title="Cycle chat slow mode (Off / 5s / 15s)"
                        >
                          Slow: {slowModeSec > 0 ? `${slowModeSec}s` : "Off"}
                        </button>
                        <button
                          type="button"
                          className={`ttsh-chat-tool ${pollCreatorOpen ? "is-active" : ""}`}
                          onClick={() => setPollCreatorOpen((v) => !v)}
                          title="Create a live poll"
                        >
                          + Poll
                        </button>
                      </>
                    ) : slowModeSec > 0 ? (
                      <span className="ttsh-chat-slow-tag">Slow · {slowModeSec}s</span>
                    ) : null}
                  </div>
                </div>

                {/* Host Inline Poll Creator */}
                {isHost && pollCreatorOpen && (
                  <form className="ttsh-poll-creator" onSubmit={handleCreatePoll}>
                    <div className="ttsh-poll-creator-head">
                      <strong>New Live Poll</strong>
                      <button type="button" className="ttsh-icon-close" onClick={() => setPollCreatorOpen(false)} aria-label="Close poll creator">
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                    <input
                      className="ttsh-input"
                      maxLength={120}
                      required
                      placeholder="Ask your audience…"
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                    />
                    <div className="ttsh-poll-creator-opts">
                      {pollOptions.map((opt, idx) => (
                        <div className="ttsh-poll-opt-input" key={idx}>
                          <input
                            className="ttsh-input"
                            maxLength={60}
                            required={idx < 2}
                            placeholder={`Option ${idx + 1}`}
                            value={opt}
                            onChange={(e) => setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                          />
                          {pollOptions.length > 2 && (
                            <button
                              type="button"
                              className="ttsh-poll-opt-del"
                              onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                              aria-label="Remove option"
                            >
                              <Icon name="close" size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="ttsh-poll-creator-foot">
                      {pollOptions.length < 4 ? (
                        <button type="button" className="ttsh-btn-ghost" onClick={() => setPollOptions((prev) => [...prev, ""])}>
                          + Option
                        </button>
                      ) : <span />}
                      <button type="submit" className="ttsh-btn-primary">Launch Poll</button>
                    </div>
                  </form>
                )}

                {/* Pinned Live Poll Card */}
                {activePoll && pollStats && (
                  <div className={`ttsh-live-poll ${activePoll.ended ? "is-ended" : ""}`}>
                    <div className="ttsh-live-poll-head">
                      <span className={`ttsh-badge ${activePoll.ended ? "is-count" : "is-live"}`}>
                        {!activePoll.ended && <i className="ttsh-live-dot" />}
                        {activePoll.ended ? "POLL ENDED" : "LIVE POLL"}
                      </span>
                      <span className="ttsh-live-poll-total">{pollStats.total} {pollStats.total === 1 ? "vote" : "votes"}</span>
                      {isHost && (
                        <div className="ttsh-live-poll-host">
                          {!activePoll.ended && (
                            <button type="button" className="ttsh-chat-tool" onClick={handleEndPoll}>End</button>
                          )}
                          <button type="button" className="ttsh-icon-close" onClick={handleClearPoll} title="Dismiss poll" aria-label="Dismiss poll">
                            <Icon name="close" size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="ttsh-live-poll-q">{activePoll.question}</p>
                    <div className="ttsh-live-poll-opts">
                      {activePoll.options.map((label, idx) => {
                        const count = pollStats.counts[idx] || 0;
                        const pct = pollStats.total > 0 ? Math.round((count / pollStats.total) * 100) : 0;
                        const chosen = pollStats.myVote === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={activePoll.ended}
                            className={`ttsh-poll-choice ${chosen ? "is-chosen" : ""}`}
                            onClick={() => handleVotePoll(idx)}
                          >
                            <span className="ttsh-poll-fill" style={{ width: `${pct}%` }} />
                            <span className="ttsh-poll-choice-label">
                              {chosen && <Icon name="check" size={12} />}
                              {label}
                            </span>
                            <span className="ttsh-poll-choice-pct">{pct}%</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pinned Chat Message Strip */}
                {activeStream.pinnedMessage && (
                  <div className="ttsh-pinned-chat-msg">
                    <span className="ttsh-callout-pin"><Icon name="pin" size={12} /></span>
                    <div className="ttsh-pinned-chat-body">
                      <strong>{activeStream.pinnedMessage.name}</strong>
                      <span>{activeStream.pinnedMessage.text}</span>
                    </div>
                    {isHost && (
                      <button type="button" className="ttsh-icon-close" onClick={() => handlePinMessage(null)} title="Unpin message" aria-label="Unpin message">
                        <Icon name="close" size={12} />
                      </button>
                    )}
                  </div>
                )}

                <div className="ttsh-chat-list" ref={chatListRef}>
                  {messages.length === 0 ? (
                    <div className="ttsh-chat-empty">
                      <Icon name="sparkle" size={20} />
                      <span>Chat is live — drop a message, Solana CA, or react!</span>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div className={`ttsh-chat-msg ${m.uid === activeStream.hostUid ? "is-host-msg" : ""}`} key={m.id}>
                        <StreamAvatar name={m.name} avatarUrl={m.avatarUrl} size="sm" />
                        <div className="ttsh-chat-msg-body">
                          <div className="ttsh-chat-msg-top">
                            <strong>{m.name || "Member"}</strong>
                            {m.uid === activeStream.hostUid && <span className="ttsh-host-tag">HOST</span>}
                            {isHost && (
                              <span className="ttsh-chat-msg-mod">
                                <button type="button" onClick={() => handlePinMessage(m)} title="Pin message" aria-label="Pin message">
                                  <Icon name="pin" size={11} />
                                </button>
                                <button type="button" onClick={() => handleDeleteMessage(m.id)} title="Delete message" aria-label="Delete message">
                                  <Icon name="trash" size={11} />
                                </button>
                              </span>
                            )}
                          </div>
                          <p>{m.text}</p>
                          <MessageCoinCards text={m.text} onOpenCoin={onOpenCoin} />
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {mutedRemainingSec > 0 ? (
                  <div className="ttsh-chat-locked" role="status">
                    <Icon name="shield" size={14} />
                    <span>Timed out in chat · {Math.floor(mutedRemainingSec / 60)}m {mutedRemainingSec % 60}s left</span>
                  </div>
                ) : (
                  <form className="ttsh-chat-form" onSubmit={handleChatSend}>
                    <input
                      className="ttsh-chat-input"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      maxLength={360}
                      disabled={slowRemainingSec > 0}
                      placeholder={slowRemainingSec > 0 ? `Slow mode · wait ${slowRemainingSec}s…` : "Say something or drop a Solana CA…"}
                      aria-label="Live chat message"
                    />
                    <button
                      type="submit"
                      className="ttsh-chat-send"
                      disabled={!chatText.trim() || slowRemainingSec > 0}
                      aria-label="Send message"
                    >
                      {slowRemainingSec > 0 ? <small>{slowRemainingSec}s</small> : <Icon name="send" size={15} />}
                    </button>
                  </form>
                )}
              </aside>
            )}
          </div>
        </section>
      </>
    );
  }

  // ---------------- Live Streams Discovery Stage ----------------
  const activeTypeMeta = STREAM_TYPE_MAP[formType] || STREAM_TYPES[0];

  return (
    <>
      {persistentAudio}
      {miniPlayer}
      <section className="ttsh-page">
        <div className="ttsh-header">
          <div>
            <div className="ttsh-header-eyebrow">
              <span className={`ttsh-badge ${streams.length > 0 ? "is-live" : "is-accent"}`}>
                {streams.length > 0 ? <><i className="ttsh-live-dot" />{streams.length} Live Now</> : "Broadcast Studio"}
              </span>
            </div>
            <h1>Live Streams</h1>
            <p>Charts, facecams, alpha calls, audio spaces and watch parties — broadcast straight from TrenchTalk.</p>
          </div>
          <div className="ttsh-header-actions">
            <button type="button" className="ttsh-btn-primary is-live-cta" onClick={() => openStudioWithType("trading")}>
              <Icon name="live" size={16} />
              Go Live
            </button>
          </div>
        </div>

        <div className="ttsh-discovery-bar">
          <div className="ttsh-filters" role="tablist" aria-label="Filter stream types">
            <button type="button" role="tab" aria-selected={filter === "all"} className={`ttsh-pill ${filter === "all" ? "is-active" : ""}`} onClick={() => setFilter("all")}>
              All {streams.length > 0 && <em>{streams.length}</em>}
            </button>
            {STREAM_TYPES.map((t) => {
              const count = streams.filter((s) => s.type === t.id).length;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={filter === t.id} className={`ttsh-pill ${filter === t.id ? "is-active" : ""}`} onClick={() => setFilter(t.id)}>
                  <Icon name={t.icon} size={13} />
                  {t.short}
                  {count > 0 && <em>{count}</em>}
                </button>
              );
            })}
          </div>

          <div className="ttsh-search-wrap">
            <Icon name="search" size={14} />
            <input
              type="search"
              className="ttsh-search-input"
              placeholder="Search streams, hosts, $TICKER…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search live streams"
            />
            {searchQuery && (
              <button type="button" className="ttsh-search-clear" onClick={() => setSearchQuery("")} aria-label="Clear search">
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
        </div>

        {error && <div className="ttsh-error">{error}</div>}

        {filteredStreams.length === 0 ? (
          <div className="ttsh-showcase">
            <div className="ttsh-showcase-hero">
              <div className="ttsh-showcase-copy">
                <span className="ttsh-badge is-accent"><Icon name="sparkle" size={12} /> Go Live in 10 Seconds</span>
                <h2>
                  {searchQuery
                    ? `No streams matching "${searchQuery}"`
                    : filter === "all"
                      ? "The stage is yours."
                      : `No ${STREAM_TYPE_MAP[filter]?.short || ""} streams right now`}
                </h2>
                <p>Share your TradingView charts, host an alpha call with a live DexScreener CA ticker, run in-chat polls, or spin up an Audio Space — zero downloads, instant WebRTC.</p>
                <div className="ttsh-showcase-actions">
                  <button type="button" className="ttsh-btn-primary is-live-cta" onClick={() => openStudioWithType(filter === "all" ? "trading" : filter)}>
                    <Icon name="live" size={16} />
                    Launch Studio
                  </button>
                  {(filter !== "all" || searchQuery) && (
                    <button type="button" className="ttsh-btn-secondary" onClick={() => { setFilter("all"); setSearchQuery(""); }}>
                      Show all streams
                    </button>
                  )}
                </div>
              </div>
              <div className="ttsh-showcase-visual" aria-hidden="true">
                <div className="ttsh-showcase-mock">
                  <div className="ttsh-showcase-mock-top">
                    <span className="ttsh-badge is-live"><i className="ttsh-live-dot" />LIVE</span>
                    <span className="ttsh-badge is-count">HD · WebRTC</span>
                  </div>
                  <div className="ttsh-showcase-wave">
                    {[26, 44, 34, 56, 40, 62, 36, 48, 28].map((h, i) => (
                      <span key={i} style={{ height: `${h}px`, animationDelay: `${i * 0.12}s` }} />
                    ))}
                  </div>
                  <div className="ttsh-showcase-mock-foot">
                    <span>Live Coin HUD</span>
                    <span>Live Polls</span>
                    <span>PiP Player</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="ttsh-format-grid">
              {STREAM_TYPES.map((t) => (
                <button key={t.id} type="button" className="ttsh-format-card" onClick={() => openStudioWithType(t.id)}>
                  <span className="ttsh-format-ico"><Icon name={t.icon} size={18} /></span>
                  <strong>{t.label}</strong>
                  <span>{t.desc}</span>
                  <em className="ttsh-format-go">Start {t.short} →</em>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Featured Live Hero Stage */}
            {featuredStream && (() => {
              const fMeta = STREAM_TYPE_MAP[featuredStream.type] || STREAM_TYPES[0];
              return (
                <article className="ttsh-featured-live" onClick={() => watchStream(featuredStream)}>
                  <div className="ttsh-featured-live-stage">
                    <div className="ttsh-featured-live-badges">
                      <span className="ttsh-badge is-live"><i className="ttsh-live-dot" />FEATURED LIVE</span>
                      <span className="ttsh-badge is-accent"><Icon name={fMeta.icon} size={12} />{fMeta.short}</span>
                      {featuredStream.coinTicker && <span className="ttsh-hud-ticker">${featuredStream.coinTicker}</span>}
                    </div>
                    <div className="ttsh-featured-live-center">
                      <span className="ttsh-featured-play"><Icon name="play" size={26} /></span>
                      <span className="ttsh-featured-viewers">{Number(featuredStream.viewerCount) || 0} watching now</span>
                    </div>
                  </div>
                  <div className="ttsh-featured-live-info">
                    <h2>{featuredStream.title}</h2>
                    {featuredStream.description && <p>{featuredStream.description}</p>}
                    {featuredStream.calloutText && (
                      <div className="ttsh-featured-callout">
                        <Icon name="pin" size={13} />
                        <span>{featuredStream.calloutText}</span>
                      </div>
                    )}
                    <div className="ttsh-card-foot">
                      <div className="ttsh-card-host">
                        <StreamAvatar name={featuredStream.hostName} avatarUrl={featuredStream.hostAvatarUrl} size="sm" />
                        <span>{featuredStream.hostName || "Host"}</span>
                      </div>
                      <span className="ttsh-btn-primary is-live-cta">Watch Now</span>
                    </div>
                  </div>
                </article>
              );
            })()}

            {/* Secondary Live Streams Grid */}
            {secondaryStreams.length > 0 && (
              <div className="ttsh-grid">
                {secondaryStreams.map((s) => {
                  const meta = STREAM_TYPE_MAP[s.type] || STREAM_TYPES[0];
                  return (
                    <article className="ttsh-card" key={s.id} onClick={() => watchStream(s)}>
                      <div className="ttsh-card-preview">
                        <span className="ttsh-badge is-live"><i className="ttsh-live-dot" />LIVE</span>
                        <span className="ttsh-badge is-count">{Number(s.viewerCount) || 0} watching</span>
                        <div className="ttsh-card-preview-ico"><Icon name={meta.icon} size={28} /></div>
                      </div>
                      <div className="ttsh-card-top">
                        <span className="ttsh-badge is-accent"><Icon name={meta.icon} size={12} />{meta.short}</span>
                        {s.coinTicker && <span className="ttsh-badge is-count">${s.coinTicker}</span>}
                      </div>
                      <h3 className="ttsh-card-title">{s.title}</h3>
                      {s.description && <p className="ttsh-card-desc">{s.description}</p>}
                      <div className="ttsh-card-foot">
                        <div className="ttsh-card-host">
                          <StreamAvatar name={s.hostName} avatarUrl={s.hostAvatarUrl} size="sm" />
                          <span>{s.hostName || "Host"}</span>
                        </div>
                        <span className="ttsh-card-cta">Watch →</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Go Live Studio Modal with Live Camera & Mic Preview */}
        {studioOpen && (
          <div className="ttsh-modal-backdrop" onClick={() => setStudioOpen(false)}>
            <form className="ttsh-modal is-studio" onClick={(e) => e.stopPropagation()} onSubmit={handleGoLive}>
              <div className="ttsh-modal-head">
                <div>
                  <h2>Go Live Studio</h2>
                  <small style={{ color: "var(--tt-text-muted)", fontSize: 12.5 }}>Check your mic & format before going live</small>
                </div>
                <button type="button" className="ttsh-icon-close" onClick={() => setStudioOpen(false)} aria-label="Close">
                  <Icon name="close" size={16} />
                </button>
              </div>

              <div className="ttsh-studio-preview">
                {previewStatus === "ready" ? (
                  <video ref={previewVideoRef} autoPlay playsInline muted className="ttsh-studio-preview-video" />
                ) : (
                  <div className="ttsh-studio-preview-placeholder">
                    <StreamAvatar name={me.name} avatarUrl={me.avatarUrl} size="md" />
                    <span>
                      {formType === "audio"
                        ? "Audio Space mode — mic only"
                        : previewStatus === "unavailable"
                          ? "Camera/mic preview unavailable — will request on start"
                          : "Checking camera & mic…"}
                    </span>
                  </div>
                )}
                <div className="ttsh-studio-meter" aria-label="Microphone level">
                  <Icon name="mic" size={13} />
                  <div className="ttsh-meter-bars">
                    {[0.15, 0.3, 0.45, 0.65, 0.85].map((thresh, i) => (
                      <span key={i} className={previewLevel >= thresh * 0.35 ? "is-lit" : ""} />
                    ))}
                  </div>
                  <small>{previewStatus === "unavailable" ? "No mic" : "Mic live"}</small>
                </div>
              </div>

              <div className="ttsh-field">
                <label>Broadcast format</label>
                <div className="ttsh-type-grid">
                  {STREAM_TYPES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`ttsh-type-opt ${formType === t.id ? "is-selected" : ""}`}
                      onClick={() => setFormType(t.id)}
                    >
                      <span className="ttsh-type-opt-head">
                        <Icon name={t.icon} size={14} />
                        {t.label}
                      </span>
                      <span className="ttsh-type-opt-desc">{t.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="ttsh-field">
                <label htmlFor="stream-title">Stream title</label>
                <input
                  id="stream-title"
                  className="ttsh-input"
                  required
                  maxLength={90}
                  placeholder={activeTypeMeta.id === "trading" ? "London session SOL scalps + live chart" : "What are you streaming today?"}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                />
              </div>

              <div className="ttsh-field">
                <label htmlFor="stream-desc">Description (optional)</label>
                <textarea
                  id="stream-desc"
                  className="ttsh-textarea"
                  maxLength={240}
                  placeholder="Give viewers context on your stream…"
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                />
              </div>

              {(activeTypeMeta.allowCoin || activeTypeMeta.allowCallout) && (
                <div className="ttsh-field-row">
                  {activeTypeMeta.allowCoin && (
                    <div className="ttsh-field">
                      <label htmlFor="stream-ticker">Coin ticker</label>
                      <input id="stream-ticker" className="ttsh-input" maxLength={12} placeholder="SOL" value={formTicker} onChange={(e) => setFormTicker(e.target.value)} />
                    </div>
                  )}
                  {activeTypeMeta.allowCoin && (
                    <div className="ttsh-field">
                      <label htmlFor="stream-ca">Solana CA (live DexScreener HUD)</label>
                      <input id="stream-ca" className="ttsh-input" maxLength={80} placeholder="Paste CA (optional)" value={formCa} onChange={(e) => setFormCa(e.target.value)} />
                    </div>
                  )}
                </div>
              )}

              {activeTypeMeta.allowCallout && (
                <div className="ttsh-field">
                  <label htmlFor="stream-callout">Pinned callout banner (optional)</label>
                  <input id="stream-callout" className="ttsh-input" maxLength={140} placeholder="e.g. Watching breakout above $1.2M mcap" value={formCallout} onChange={(e) => setFormCallout(e.target.value)} />
                </div>
              )}

              {error && <div className="ttsh-error">{error}</div>}

              <div className="ttsh-modal-foot">
                <button type="button" className="ttsh-btn-secondary" onClick={() => setStudioOpen(false)}>Cancel</button>
                <button type="submit" className="ttsh-btn-primary is-live-cta" disabled={busy || !formTitle.trim()}>
                  <Icon name="live" size={15} />
                  {busy ? "Starting…" : "Start Broadcast"}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Stream Ending Summary Modal */}
        {summaryData && (
          <div className="ttsh-modal-backdrop" onClick={() => setSummaryData(null)}>
            <div className="ttsh-modal is-summary" role="dialog" aria-label="Stream summary" onClick={(e) => e.stopPropagation()}>
              <div className="ttsh-modal-head">
                <div>
                  <span className="ttsh-badge is-accent"><Icon name="sparkle" size={12} /> Stream Wrapped</span>
                  <h2 style={{ marginTop: 6 }}>{summaryData.title}</h2>
                </div>
                <button type="button" className="ttsh-icon-close" onClick={() => setSummaryData(null)} aria-label="Close">
                  <Icon name="close" size={16} />
                </button>
              </div>

              <div className="ttsh-summary-grid">
                <div className="ttsh-summary-stat">
                  <strong>{formatDuration(summaryData.duration)}</strong>
                  <span>Duration</span>
                </div>
                <div className="ttsh-summary-stat">
                  <strong>{summaryData.peakViewers}</strong>
                  <span>Peak Viewers</span>
                </div>
                <div className="ttsh-summary-stat">
                  <strong>{summaryData.messageCount}</strong>
                  <span>Chat Messages</span>
                </div>
                <div className="ttsh-summary-stat">
                  <strong>{summaryData.reactionCount}</strong>
                  <span>Reactions</span>
                </div>
              </div>

              <div className="ttsh-modal-foot">
                <button type="button" className="ttsh-btn-secondary" onClick={() => setSummaryData(null)}>
                  Back to Live Hub
                </button>
                <button
                  type="button"
                  className="ttsh-btn-primary"
                  disabled={recapPosting || recapPosted}
                  onClick={handleShareRecap}
                >
                  <Icon name={recapPosted ? "check" : "share"} size={15} />
                  {recapPosted ? "Shared to Feed" : recapPosting ? "Sharing…" : "Share Recap to Feed"}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
