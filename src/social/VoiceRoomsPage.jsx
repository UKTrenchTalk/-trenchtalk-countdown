// Open Rooms v2 (Clubhouse x Discord Stage x Crypto Alpha Lounge):
// Live Topic/Agenda & Pinned Coin Card, Co-Host & Stage Lock Moderation, Live Room Polls,
// Synthesized Web Audio Soundboard & Reactions Popover, Room Chat Coin Cards,
// 1-Click Invite Links & Persistent Floating Mini Audio Dock across tabs.
import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { MessageCoinCards, fetchCoinMeta, fmtCompact, fmtUsd } from "../components/MessageCoinCard.jsx";
import { createAudioLevelMonitor, formatDuration } from "./socialCounts.js";
import { stopStream } from "./webrtcCalls.js";
import {
  ROOM_FILTERS,
  ROOM_REACTIONS,
  ROOM_TAGS,
  SOUNDBOARD_SFX,
  acquireRoomMedia,
  createRoomPoll,
  createRoomSession,
  createSocialRoom,
  demoteCoHost,
  endRoomPoll,
  muteAllSpeakers,
  muteParticipant,
  playSoundboardSfx,
  promoteCoHost,
  sendRoomMessage,
  sendRoomSfx,
  updateRoomMeta,
  voteRoomPoll,
  watchOpenRooms,
  watchRoomMessages,
  watchRoomPollVotes,
} from "./webrtcRooms.js";
import "./social.css";

const QUICK_PRESETS = [
  { id: "trading", title: "Live Trench & Chart Desk", type: "voice", tag: "Trading", icon: "trending", desc: "Talk entries, setups & live Solana runners" },
  { id: "alpha", title: "Alpha Call Lounge", type: "voice", tag: "Alpha", icon: "sparkle", desc: "Drop early CAs and debate plays with the room" },
  { id: "chill", title: "Late Night Chill Voice", type: "voice", tag: "Chill", icon: "headphones", desc: "Open mic hangout — drop in and talk" },
  { id: "video", title: "Facecam & Screen Hangout", type: "video", tag: "Community", icon: "video", desc: "Multi-cam room with instant screen sharing" },
];

function RoomAvatar({ name, avatarUrl, size = "md" }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  const [failedUrl, setFailedUrl] = useState("");
  const showImg = Boolean(avatarUrl) && failedUrl !== avatarUrl;
  return (
    <div className={`ttsh-avatar is-${size}`}>
      {showImg ? <img src={avatarUrl} alt={name || "Member"} onError={() => setFailedUrl(avatarUrl)} /> : initial}
    </div>
  );
}

function HiddenPeerAudio({ stream }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream) {
      ref.current.srcObject = stream;
      ref.current.play?.().catch(() => {});
    }
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline />;
}

function PinnedRoomCoinPill({ ca, onOpenCoin }) {
  const [coin, setCoin] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!ca) {
      setCoin(null);
      return undefined;
    }
    let alive = true;
    const load = () => {
      fetchCoinMeta(ca).then((res) => {
        if (alive && res) setCoin(res);
      });
    };
    load();
    const t = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [ca]);

  if (!ca) return null;

  const copyCa = (e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(ca).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const openCoin = () => {
    if (!onOpenCoin) return;
    onOpenCoin({
      id: ca,
      mint: ca,
      symbol: coin?.symbol || "TOKEN",
      name: coin?.name || ca.slice(0, 8),
      imageUrl: coin?.imageUrl || "",
      priceUsd: coin?.priceUsd || 0,
      marketCap: coin?.marketCap || 0,
      change24h: coin?.change24h || 0,
      liquidityUsd: coin?.liquidityUsd || 0,
      pairAddress: coin?.pairAddress || "",
    });
  };

  const up = (coin?.change24h ?? 0) >= 0;

  return (
    <div className="ttsh-vr-coin-pill" role="region" aria-label="Pinned room coin">
      <div className="ttsh-vr-coin-id">
        <span className="ttsh-vr-coin-pin-tag">
          <Icon name="pin" size={11} />
          PINNED
        </span>
        {coin?.imageUrl ? (
          <img className="ttsh-vr-coin-logo" src={coin.imageUrl} alt="" />
        ) : (
          <span className="ttsh-vr-coin-logo is-fallback">
            {(coin?.symbol || ca.slice(0, 2)).slice(0, 2).toUpperCase()}
          </span>
        )}
        <div className="ttsh-vr-coin-meta">
          <strong>{coin ? `$${coin.symbol}` : `${ca.slice(0, 5)}…${ca.slice(-4)}`}</strong>
          {coin && (
            <div className="ttsh-vr-coin-stats">
              <span>{fmtUsd(coin.priceUsd)}</span>
              <em className={up ? "is-up" : "is-down"}>
                {up ? "+" : ""}{coin.change24h.toFixed(1)}%
              </em>
              <small>MC {fmtCompact(coin.marketCap)}</small>
            </div>
          )}
        </div>
      </div>
      <div className="ttsh-vr-coin-actions">
        <button type="button" className="ttsh-vr-coin-btn" onClick={copyCa} title="Copy Solana CA">
          <Icon name={copied ? "check" : "copy"} size={12} />
          <span>{copied ? "Copied" : "Copy CA"}</span>
        </button>
        {onOpenCoin && (
          <button type="button" className="ttsh-vr-coin-btn is-open" onClick={openCoin}>
            <span>Open Coin →</span>
          </button>
        )}
      </div>
    </div>
  );
}

function RoomPollCard({ poll, votes, myUid, canModerate, onVote, onEnd }) {
  const [collapsed, setCollapsed] = useState(false);
  if (!poll || !Array.isArray(poll.options) || poll.options.length < 2) return null;

  const activeVotes = votes.filter((v) => v.pollId === poll.id);
  const totalVotes = activeVotes.length;
  const myVote = activeVotes.find((v) => v.uid === myUid)?.optionIndex;

  return (
    <div className={`ttsh-vr-poll ${collapsed ? "is-collapsed" : ""}`} role="region" aria-label="Live room poll">
      <div className="ttsh-vr-poll-head">
        <button type="button" className="ttsh-vr-poll-toggle" onClick={() => setCollapsed((v) => !v)}>
          <span className="ttsh-badge is-accent">
            <Icon name="poll" size={11} />
            LIVE POLL
          </span>
          <strong>{poll.question}</strong>
          <small>{totalVotes} {totalVotes === 1 ? "vote" : "votes"}</small>
        </button>
        <div className="ttsh-vr-poll-head-actions">
          <button type="button" className="ttsh-vr-mini-link" onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? "Show" : "Hide"}
          </button>
          {canModerate && onEnd && (
            <button type="button" className="ttsh-vr-mini-link is-danger" onClick={onEnd}>
              End Poll
            </button>
          )}
        </div>
      </div>
      {!collapsed && (
        <div className="ttsh-vr-poll-options">
          {poll.options.map((opt, idx) => {
            const count = activeVotes.filter((v) => v.optionIndex === idx).length;
            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
            const selected = myVote === idx;
            return (
              <button
                key={idx}
                type="button"
                className={`ttsh-vr-poll-opt ${selected ? "is-selected" : ""}`}
                onClick={() => onVote(idx)}
              >
                <span className="ttsh-vr-poll-bar" style={{ width: `${pct}%` }} aria-hidden="true" />
                <span className="ttsh-vr-poll-opt-text">
                  {selected && <Icon name="check" size={13} />}
                  {opt}
                </span>
                <span className="ttsh-vr-poll-pct">{pct}%</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PeerTile({
  participant,
  stream,
  isSelf,
  speaking,
  isHostViewer,
  canModerateViewer,
  isCoHost,
  spotlighted,
  menuOpen,
  onToggleMenu,
  onSpotlight,
  onMutePeer,
  onDemote,
  onPromoteCoHost,
  onDemoteCoHost,
}) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const hasVideo = Boolean((participant.cameraOn || participant.screenSharing) && stream?.getVideoTracks().some((t) => t.readyState === "live"));
  const freshReaction = participant.reactionEmoji && participant.reactionAt && (Date.now() - Number(participant.reactionAt) < 4200)
    ? participant.reactionEmoji
    : "";

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
    if (!isSelf && audioRef.current && stream) {
      audioRef.current.srcObject = stream;
      audioRef.current.play?.().catch(() => {});
    }
  }, [stream, hasVideo, isSelf]);

  const showModMenu = canModerateViewer && !isSelf && participant.role !== "host";

  return (
    <div
      className={`ttsh-tile ${hasVideo ? "has-video" : ""} ${speaking ? "is-speaking" : ""} ${spotlighted ? "is-spotlight" : ""}`}
      onClick={hasVideo && onSpotlight ? () => onSpotlight(participant.uid) : undefined}
      role={hasVideo ? "button" : undefined}
      tabIndex={hasVideo ? 0 : undefined}
    >
      {!isSelf && <audio ref={audioRef} autoPlay playsInline style={{ display: "none" }} />}
      {freshReaction && (
        <span className="ttsh-tile-reaction" aria-hidden="true">{freshReaction}</span>
      )}

      {/* Role & Status Badges */}
      <div className="ttsh-tile-badges">
        {participant.role === "host" && <span className="ttsh-role-pill is-host">HOST</span>}
        {participant.role !== "host" && isCoHost && <span className="ttsh-role-pill is-cohost">CO-HOST</span>}
        {participant.screenSharing && <span className="ttsh-role-pill is-sharing">SHARING</span>}
        {participant.handRaised && <span className="ttsh-role-pill is-hand">HAND RAISED</span>}
      </div>

      {hasVideo ? (
        <video ref={videoRef} autoPlay playsInline muted={isSelf} />
      ) : (
        <div className="ttsh-speaking-ring">
          <RoomAvatar name={participant.name} avatarUrl={participant.avatarUrl} size={spotlighted ? "lg" : "md"} />
        </div>
      )}

      <div className="ttsh-tile-flags">
        {participant.muted && (
          <span className="ttsh-flag is-muted" title="Muted">
            <Icon name="micOff" size={12} />
          </span>
        )}
        {showModMenu && (
          <button
            type="button"
            className="ttsh-flag is-action"
            title="Speaker actions"
            aria-label={`Actions for ${participant.name || "speaker"}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMenu?.(participant.uid);
            }}
          >
            <Icon name="more" size={13} />
          </button>
        )}
      </div>

      {showModMenu && menuOpen && (
        <div className="ttsh-tile-menu" role="menu" onClick={(e) => e.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => { onMutePeer?.(participant.uid, !participant.muted); onToggleMenu?.(null); }}>
            <Icon name={participant.muted ? "mic" : "micOff"} size={13} />
            <span>{participant.muted ? "Allow unmute" : "Mute speaker"}</span>
          </button>
          <button type="button" role="menuitem" onClick={() => { onDemote?.(participant.uid); onToggleMenu?.(null); }}>
            <Icon name="down" size={13} />
            <span>Move to listeners</span>
          </button>
          {isHostViewer && (
            isCoHost ? (
              <button type="button" role="menuitem" onClick={() => { onDemoteCoHost?.(participant.uid); onToggleMenu?.(null); }}>
                <Icon name="shield" size={13} />
                <span>Remove Co-Host</span>
              </button>
            ) : (
              <button type="button" role="menuitem" onClick={() => { onPromoteCoHost?.(participant.uid); onToggleMenu?.(null); }}>
                <Icon name="shield" size={13} />
                <span>Promote to Co-Host</span>
              </button>
            )
          )}
        </div>
      )}

      <span className="ttsh-tile-label">
        {participant.name || "Member"}
        {isSelf ? " (You)" : ""}
        {participant.muted && <em className="ttsh-tile-muted-txt">MUTED</em>}
      </span>
    </div>
  );
}

function ListenerChip({ participant, stream, isSelf, canModerateViewer, onPromote }) {
  const audioRef = useRef(null);
  const freshReaction = participant.reactionEmoji && participant.reactionAt && (Date.now() - Number(participant.reactionAt) < 4200)
    ? participant.reactionEmoji
    : "";

  useEffect(() => {
    if (!isSelf && audioRef.current && stream) {
      audioRef.current.srcObject = stream;
      audioRef.current.play?.().catch(() => {});
    }
  }, [stream, isSelf]);

  return (
    <div className={`ttsh-listener-chip ${participant.handRaised ? "is-raised" : ""}`}>
      {!isSelf && <audio ref={audioRef} autoPlay playsInline style={{ display: "none" }} />}
      <div className="ttsh-listener-ava">
        <RoomAvatar name={participant.name} avatarUrl={participant.avatarUrl} size="sm" />
        {freshReaction && <span className="ttsh-listener-rx">{freshReaction}</span>}
        {participant.handRaised && <span className="ttsh-listener-hand" title="Raised hand">✋</span>}
      </div>
      <span className="ttsh-listener-name">
        {participant.name || "Member"}{isSelf ? " (You)" : ""}
      </span>
      {canModerateViewer && !isSelf && onPromote && (
        <button type="button" className="ttsh-listener-invite" onClick={() => onPromote(participant.uid)} title="Invite to stage">
          + Stage
        </button>
      )}
    </div>
  );
}

export default function VoiceRoomsPage({
  user,
  profile,
  isVisible = true,
  createRequested = false,
  createPrefill = null,
  initialRoomId = "",
  hasLivePip = false,
  hasActiveCall = false,
  onInitialRoomHandled,
  onCreateHandled,
  onOpenCoin,
  onActiveRoomChange,
  onReturnToRooms,
}) {
  const [rooms, setRooms] = useState([]);
  const [filter, setFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [activeRoom, setActiveRoom] = useState(null);
  const [minimized, setMinimized] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [spotlightUid, setSpotlightUid] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [remoteStreams, setRemoteStreams] = useState(() => new Map());
  const [messages, setMessages] = useState([]);
  const [pollVotes, setPollVotes] = useState([]);
  const [chatText, setChatText] = useState("");
  const [mobileTab, setMobileTab] = useState("stage");
  const [muted, setMuted] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [speakingMap, setSpeakingMap] = useState({});
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  // Wave 4 interactive drawers/popovers
  const [openMenuUid, setOpenMenuUid] = useState(null);
  const [reactOpen, setReactOpen] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [topicEditorOpen, setTopicEditorOpen] = useState(false);
  const [topicDraft, setTopicDraft] = useState("");
  const [caDraft, setCaDraft] = useState("");
  const [pollEditorOpen, setPollEditorOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);

  // Create form
  const [formTitle, setFormTitle] = useState("");
  const [formType, setFormType] = useState("voice");
  const [formTag, setFormTag] = useState("Trading");
  const [formTicker, setFormTicker] = useState("");
  const [formTopic, setFormTopic] = useState("");
  const [formPinnedCa, setFormPinnedCa] = useState("");
  const [formStageLocked, setFormStageLocked] = useState(false);

  const sessionRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const monitorsRef = useRef(new Map());
  const chatEndRef = useRef(null);
  const lastForceMuteRef = useRef(0);
  const lastSfxAtRef = useRef(0);
  const toastTimerRef = useRef(null);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2600);
  };

  const me = useMemo(() => ({
    uid: user?.uid || "",
    name: profile?.displayName || user?.displayName || profile?.username || "Member",
    username: profile?.username || "",
    avatarUrl: profile?.avatarUrl || "",
  }), [user?.uid, user?.displayName, profile?.displayName, profile?.username, profile?.avatarUrl]);

  useEffect(() => watchOpenRooms(setRooms), []);

  useEffect(() => {
    onActiveRoomChange?.(Boolean(activeRoom));
  }, [activeRoom, onActiveRoomChange]);

  // Auto-join from invite link /?room=<id>
  useEffect(() => {
    if (!initialRoomId || activeRoom || busy || !rooms.length) return;
    const match = rooms.find((r) => r.id === initialRoomId);
    if (match) {
      onInitialRoomHandled?.();
      joinRoom(match);
    }
  }, [initialRoomId, rooms, activeRoom, busy]);

  useEffect(() => {
    if (createRequested) {
      setError("");
      if (createPrefill) {
        if (createPrefill.title) setFormTitle(String(createPrefill.title).slice(0, 80));
        if (createPrefill.coinTicker) setFormTicker(String(createPrefill.coinTicker).slice(0, 12));
        if (createPrefill.type === "video" || createPrefill.type === "voice") setFormType(createPrefill.type);
        if (createPrefill.tag && ROOM_TAGS.includes(createPrefill.tag)) setFormTag(createPrefill.tag);
      }
      setCreateOpen(true);
      onCreateHandled?.();
    }
  }, [createRequested, createPrefill, onCreateHandled]);

  useEffect(() => {
    if (!activeRoom?.id) return undefined;
    const unsubMsgs = watchRoomMessages(activeRoom.id, setMessages);
    const unsubVotes = watchRoomPollVotes(activeRoom.id, setPollVotes);
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => {
      unsubMsgs();
      unsubVotes();
      clearInterval(timer);
    };
  }, [activeRoom?.id]);

  // Play incoming Soundboard SFX from room doc
  useEffect(() => {
    const ev = activeRoom?.lastSfx;
    if (!ev || !ev.at || ev.at <= lastSfxAtRef.current) return;
    // Ignore stale SFX older than 5 seconds when first joining
    if (Date.now() - ev.at > 5000) {
      lastSfxAtRef.current = ev.at;
      return;
    }
    lastSfxAtRef.current = ev.at;
    const meta = SOUNDBOARD_SFX.find((s) => s.id === ev.id);
    if (!sfxMuted) playSoundboardSfx(ev.id);
    if (meta) showToast(`${meta.emoji} ${ev.by || "Member"} played ${meta.label}`);
  }, [activeRoom?.lastSfx, sfxMuted]);

  // Sync host/co-host force-mute or demote-to-listener onto local mic track
  useEffect(() => {
    const mine = participants.find((p) => p.uid === me.uid);
    if (!mine) return;
    if (mine.forceMutedAt && mine.forceMutedAt > lastForceMuteRef.current) {
      lastForceMuteRef.current = mine.forceMutedAt;
      localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
      setMuted(true);
      showToast("Muted by room host");
    }
    if (mine.role === "listener" && !muted) {
      localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
      setMuted(true);
    }
  }, [participants, me.uid]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  // Guarantee mic/camera/screen tracks stop on tab close or reload
  useEffect(() => {
    const onUnload = () => {
      stopStream(screenStreamRef.current);
      stopStream(localStreamRef.current);
      sessionRef.current?.leave?.({ endForAll: false });
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);
  // Escape key closes open popovers, modals, and drawers
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpenMenuUid(null);
      setReactOpen(false);
      setChatOpen(false);
      setCreateOpen(false);
      setTopicEditorOpen(false);
      setPollEditorOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Close menus on outside click
  useEffect(() => {
    if (!openMenuUid && !reactOpen) return undefined;
    const onDocClick = () => {
      setOpenMenuUid(null);
      setReactOpen(false);
    };
    window.addEventListener("click", onDocClick);
    return () => window.removeEventListener("click", onDocClick);
  }, [openMenuUid, reactOpen]);

  // Speaking level monitors for local + remote streams
  useEffect(() => {
    if (!activeRoom) return undefined;
    const activeIds = new Set();

    const attach = (uid, stream) => {
      activeIds.add(uid);
      if (monitorsRef.current.has(uid)) return;
      const stop = createAudioLevelMonitor(stream, (lvl) => {
        setSpeakingMap((prev) => {
          const nextVal = lvl > 0.07;
          if (Boolean(prev[uid]) === nextVal) return prev;
          return { ...prev, [uid]: nextVal };
        });
      });
      monitorsRef.current.set(uid, stop);
    };

    if (localStreamRef.current && me.uid) attach(me.uid, localStreamRef.current);
    for (const [uid, stream] of remoteStreams.entries()) attach(uid, stream);

    for (const [uid, stop] of Array.from(monitorsRef.current.entries())) {
      if (!activeIds.has(uid)) {
        stop();
        monitorsRef.current.delete(uid);
      }
    }
    return undefined;
  }, [activeRoom, remoteStreams, me.uid]);

  useEffect(() => () => {
    for (const stop of monitorsRef.current.values()) stop();
    monitorsRef.current.clear();
    sessionRef.current?.leave?.({ endForAll: false });
    stopStream(screenStreamRef.current);
    stopStream(localStreamRef.current);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (filter === "Video" && r.type !== "video") return false;
      if (filter !== "All" && filter !== "Video" && (r.tag || "").toLowerCase() !== filter.toLowerCase()) return false;
      if (q) {
        const hay = `${r.title || ""} ${r.topic || ""} ${r.hostName || ""} ${r.tag || ""} ${r.coinTicker || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rooms, filter, searchQuery]);

  const openPreset = (preset) => {
    setError("");
    setFormTitle(preset.title);
    setFormType(preset.type);
    setFormTag(preset.tag);
    setFormTicker("");
    setFormTopic("");
    setFormPinnedCa("");
    setFormStageLocked(false);
    setCreateOpen(true);
  };

  const joinRoom = async (room) => {
    if (!user?.uid || !room?.id) return;
    setBusy(true);
    setError("");
    try {
      const local = await acquireRoomMedia(room.type);
      localStreamRef.current = local;
      const hasCam = local.getVideoTracks().length > 0;
      const isHostUser = room.hostUid === user.uid;
      const isCoHostUser = Array.isArray(room.coHostUids) && room.coHostUids.includes(user.uid);
      const joinAsListener = Boolean(room.stageLocked && !isHostUser && !isCoHostUser);

      if (joinAsListener) {
        local.getAudioTracks().forEach((t) => { t.enabled = false; });
        local.getVideoTracks().forEach((t) => { t.enabled = false; });
      }

      const sess = createRoomSession({
        roomId: room.id,
        user: me,
        roomType: room.type,
        isHost: isHostUser,
        initialRole: isHostUser ? "host" : (joinAsListener ? "listener" : "speaker"),
        initialMuted: joinAsListener,
        localStream: local,
        onParticipants: setParticipants,
        onRemoteStreams: setRemoteStreams,
        onRoomUpdate: (updated) => {
          setActiveRoom((prev) => (prev ? { ...prev, ...updated } : updated));
        },
        onRoomEnded: () => {
          leaveRoom(false);
          setError("This room has ended.");
        },
      });
      sessionRef.current = sess;
      await sess.join();

      lastSfxAtRef.current = Date.now();
      setActiveRoom(room);
      setMinimized(false);
      setMuted(joinAsListener);
      setCamOn(!joinAsListener && hasCam);
      setScreenOn(false);
      setHandRaised(false);
      setElapsed(0);
      setSpotlightUid(null);
      setMobileTab("stage");
      setTopicEditorOpen(false);
      setPollEditorOpen(false);
    } catch (err) {
      stopStream(localStreamRef.current);
      localStreamRef.current = null;
      setError(err?.message || "Could not join room.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!formTitle.trim() || !user?.uid) return;
    setBusy(true);
    setError("");
    try {
      const id = await createSocialRoom({
        host: me,
        title: formTitle,
        type: formType,
        tag: formTag,
        coinTicker: formTicker,
        topic: formTopic,
        pinnedCa: formPinnedCa,
        stageLocked: formStageLocked,
      });
      const created = {
        id,
        title: formTitle.trim(),
        type: formType,
        tag: formTag,
        coinTicker: formTicker.trim().replace(/^\$+/, "").toUpperCase(),
        topic: formTopic.trim(),
        pinnedCa: formPinnedCa.trim(),
        stageLocked: formStageLocked,
        coHostUids: [],
        activePoll: null,
        hostUid: me.uid,
        hostName: me.name,
        hostUsername: me.username,
        hostAvatarUrl: me.avatarUrl,
      };
      setCreateOpen(false);
      setFormTitle("");
      setFormTicker("");
      setFormTopic("");
      setFormPinnedCa("");
      setFormStageLocked(false);
      await joinRoom(created);
    } catch (err) {
      setError(err?.message || "Could not create room.");
      setBusy(false);
    }
  };

  const leaveRoom = async (endForAll = false) => {
    for (const stop of monitorsRef.current.values()) stop();
    monitorsRef.current.clear();
    if (sessionRef.current) {
      await sessionRef.current.leave({ endForAll });
      sessionRef.current = null;
    }
    stopStream(screenStreamRef.current);
    screenStreamRef.current = null;
    stopStream(localStreamRef.current);
    localStreamRef.current = null;
    setActiveRoom(null);
    setMinimized(false);
    setParticipants([]);
    setRemoteStreams(new Map());
    setMessages([]);
    setPollVotes([]);
    setSpeakingMap({});
    setSpotlightUid(null);
    setMuted(false);
    setCamOn(false);
    setScreenOn(false);
    setHandRaised(false);
    setTopicEditorOpen(false);
    setPollEditorOpen(false);
    setReactOpen(false);
  };

  const toggleMute = () => {
    const mine = participants.find((p) => p.uid === me.uid);
    if (mine?.role === "listener" && muted) {
      showToast("Raise your hand to speak on stage");
      return;
    }
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    sessionRef.current?.updateSelf({ muted: next });
  };

  const toggleCam = async () => {
    const local = localStreamRef.current;
    if (!local) return;
    const existing = local.getVideoTracks()[0];
    if (existing) {
      const next = !camOn;
      existing.enabled = next;
      setCamOn(next);
      sessionRef.current?.updateSelf({ cameraOn: next });
      return;
    }
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } });
      const track = camStream.getVideoTracks()[0];
      if (!track) return;
      local.addTrack(track);
      await sessionRef.current?.replaceVideoTrack(track);
      setCamOn(true);
      sessionRef.current?.updateSelf({ cameraOn: true });
    } catch {
      setError("Camera access was blocked.");
    }
  };

  const toggleScreen = async () => {
    if (screenOn) {
      stopStream(screenStreamRef.current);
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
      await sessionRef.current?.replaceVideoTrack(camOn ? camTrack : null);
      setScreenOn(false);
      sessionRef.current?.updateSelf({ screenSharing: false });
      return;
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = screenStream.getVideoTracks()[0];
      if (!track) return;
      screenStreamRef.current = screenStream;
      await sessionRef.current?.replaceVideoTrack(track);
      setScreenOn(true);
      sessionRef.current?.updateSelf({ screenSharing: true });
      track.onended = () => {
        screenStreamRef.current = null;
        const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
        sessionRef.current?.replaceVideoTrack(camOn ? camTrack : null);
        setScreenOn(false);
        sessionRef.current?.updateSelf({ screenSharing: false });
      };
    } catch {}
  };

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    sessionRef.current?.updateSelf({ handRaised: next });
  };

  const sendReaction = (emoji) => {
    sessionRef.current?.updateSelf({ reactionEmoji: emoji, reactionAt: Date.now() });
    setReactOpen(false);
  };

  const triggerSfx = (sfxId) => {
    if (!activeRoom?.id) return;
    if (!sfxMuted) playSoundboardSfx(sfxId);
    sendRoomSfx(activeRoom.id, sfxId, me.name);
    setReactOpen(false);
  };

  const coHostUids = useMemo(() => (Array.isArray(activeRoom?.coHostUids) ? activeRoom.coHostUids : []), [activeRoom?.coHostUids]);
  const isHost = Boolean(activeRoom && activeRoom.hostUid === user?.uid);
  const isCoHost = Boolean(activeRoom && coHostUids.includes(user?.uid));
  const canModerate = isHost || isCoHost;

  const promoteToStage = (uid) => {
    sessionRef.current?.updateParticipantRole(uid, "speaker", canModerate);
  };

  const demoteToListener = (uid) => {
    sessionRef.current?.updateParticipantRole(uid, "listener", canModerate);
  };

  const handleMutePeer = (uid, nextMuted) => {
    if (!activeRoom?.id || !canModerate) return;
    muteParticipant(activeRoom.id, uid, nextMuted);
  };

  const handleMuteAll = async () => {
    if (!activeRoom?.id || !canModerate) return;
    await muteAllSpeakers(activeRoom.id, participants, activeRoom.hostUid);
    showToast("Muted all speakers");
  };

  const handleToggleStageLock = async () => {
    if (!activeRoom?.id || !canModerate) return;
    const next = !activeRoom.stageLocked;
    await updateRoomMeta(activeRoom.id, { stageLocked: next });
    showToast(next ? "Stage locked — listeners must raise hand" : "Stage unlocked");
  };

  const handlePromoteCoHost = async (uid) => {
    if (!activeRoom?.id || !isHost) return;
    await promoteCoHost(activeRoom.id, coHostUids, uid);
    showToast("Promoted to Co-Host");
  };

  const handleDemoteCoHost = async (uid) => {
    if (!activeRoom?.id || !isHost) return;
    await demoteCoHost(activeRoom.id, coHostUids, uid);
    showToast("Removed Co-Host");
  };

  const openTopicEditor = () => {
    setTopicDraft(activeRoom?.topic || "");
    setCaDraft(activeRoom?.pinnedCa || "");
    setTopicEditorOpen((v) => !v);
    setPollEditorOpen(false);
  };

  const saveTopicAndCa = async (e) => {
    e.preventDefault();
    if (!activeRoom?.id || !canModerate) return;
    await updateRoomMeta(activeRoom.id, {
      topic: topicDraft.trim().slice(0, 140),
      pinnedCa: caDraft.trim().slice(0, 64),
    });
    setTopicEditorOpen(false);
    showToast("Room agenda updated");
  };

  const handleCreatePoll = async (e) => {
    e.preventDefault();
    if (!activeRoom?.id || !canModerate) return;
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || cleanOpts.length < 2) return;
    await createRoomPoll(activeRoom.id, {
      question: pollQuestion,
      options: cleanOpts,
      createdBy: me.name,
    });
    setPollQuestion("");
    setPollOptions(["", ""]);
    setPollEditorOpen(false);
    showToast("Room poll launched");
  };

  const handleVotePoll = async (optionIndex) => {
    if (!activeRoom?.id || !activeRoom?.activePoll?.id || !me.uid) return;
    await voteRoomPoll(activeRoom.id, activeRoom.activePoll.id, me.uid, optionIndex);
  };

  const handleEndPoll = async () => {
    if (!activeRoom?.id || !canModerate) return;
    await endRoomPoll(activeRoom.id);
    showToast("Poll ended");
  };

  const copyInviteLink = () => {
    if (!activeRoom?.id) return;
    const url = `${window.location.origin}/?room=${encodeURIComponent(activeRoom.id)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setInviteCopied(true);
    showToast("Room invite link copied");
    setTimeout(() => setInviteCopied(false), 1800);
  };

  const handleOpenCoinFromRoom = (coinObj) => {
    if (!onOpenCoin) return;
    setMinimized(true);
    onOpenCoin(coinObj);
  };

  const handleChatSend = async (e) => {
    e.preventDefault();
    const txt = chatText.trim();
    if (!txt || !activeRoom?.id) return;
    setChatText("");
    try {
      await sendRoomMessage(activeRoom.id, me, txt);
    } catch {}
  };

  const effectiveParticipants = participants.length
    ? participants
    : (activeRoom ? [{ ...me, role: isHost ? "host" : "speaker", muted, cameraOn: camOn, screenSharing: screenOn, handRaised }] : []);

  const speakers = useMemo(
    () => effectiveParticipants.filter((p) => p.role !== "listener" || p.cameraOn || p.screenSharing),
    [effectiveParticipants]
  );
  const listeners = useMemo(
    () => effectiveParticipants.filter((p) => p.role === "listener" && !p.cameraOn && !p.screenSharing),
    [effectiveParticipants]
  );
  const raisedHands = useMemo(
    () => effectiveParticipants.filter((p) => p.handRaised && p.uid !== activeRoom?.hostUid && !coHostUids.includes(p.uid)),
    [effectiveParticipants, activeRoom?.hostUid, coHostUids]
  );

  // Active speaker for Persistent Mini Audio Dock
  const activeSpeaker = useMemo(() => {
    const talking = speakers.find((p) => Boolean(speakingMap[p.uid]) && !p.muted);
    if (talking) return { participant: talking, isTalking: true };
    const hostP = speakers.find((p) => p.role === "host") || speakers[0] || null;
    return { participant: hostP, isTalking: false };
  }, [speakers, speakingMap]);

  const hasLiveVideoStream = (p) => {
    if (!p || (!p.cameraOn && !p.screenSharing)) return false;
    const s = p.uid === me.uid ? (screenStreamRef.current || localStreamRef.current) : remoteStreams.get(p.uid);
    return Boolean(s?.getVideoTracks().some((t) => t.readyState === "live"));
  };

  const autoSpotlight = useMemo(() => {
    if (spotlightUid) {
      const found = speakers.find((p) => p.uid === spotlightUid && hasLiveVideoStream(p));
      if (found) return found;
    }
    return speakers.find((p) => p.screenSharing && hasLiveVideoStream(p)) || null;
  }, [spotlightUid, speakers, remoteStreams]);

  const showMiniDock = Boolean(activeRoom && (!isVisible || minimized));
  const showFullStage = Boolean(activeRoom && isVisible && !minimized);

  // Persistent hidden audio elements when minimized so WebRTC audio never drops across tabs
  const miniAudioBridge = showMiniDock ? (
    <div style={{ display: "none" }} aria-hidden="true">
      {Array.from(remoteStreams.entries()).map(([uid, stream]) => (
        <HiddenPeerAudio key={uid} stream={stream} />
      ))}
    </div>
  ) : null;

  // Floating Mini Audio Dock (persists across Messages / Communities / Live / Feed / Coin pages!)
  const miniDock = showMiniDock ? (
    <div
      className={`ttsh-room-minidock ${hasLivePip ? "has-live-pip" : ""} ${hasActiveCall ? "has-call-pip" : ""}`}
      role="region"
      aria-label="Active Open Room"
    >
      <div
        className="ttsh-room-minidock-main"
        onClick={() => {
          setMinimized(false);
          onReturnToRooms?.();
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setMinimized(false);
            onReturnToRooms?.();
          }
        }}
      >
        <div className={`ttsh-mini-avatar-wrap ${activeSpeaker.isTalking ? "is-speaking" : ""}`}>
          <RoomAvatar
            name={activeSpeaker.participant?.name || activeRoom.hostName || activeRoom.title}
            avatarUrl={activeSpeaker.participant?.avatarUrl || activeRoom.hostAvatarUrl}
            size="sm"
          />
          <span className="ttsh-mini-live-dot" aria-hidden="true" />
        </div>
        <div className="ttsh-room-minidock-copy">
          <strong>{activeRoom.title}</strong>
          <small>
            {activeSpeaker.isTalking && activeSpeaker.participant?.name
              ? `${activeSpeaker.participant.name} speaking`
              : `${effectiveParticipants.length} in room`}
            {" · "}
            {formatDuration(elapsed)}
          </small>
        </div>
      </div>
      <div className="ttsh-room-minidock-actions">
        <button type="button" className={`ttsh-mini-btn ${muted ? "is-off" : ""}`} onClick={toggleMute} title={muted ? "Unmute" : "Mute"} aria-label={muted ? "Unmute" : "Mute"}>
          <Icon name={muted ? "micOff" : "mic"} size={15} />
        </button>
        <button
          type="button"
          className="ttsh-mini-btn"
          onClick={() => { setMinimized(false); onReturnToRooms?.(); }}
          title="Return to room"
          aria-label="Return to room"
        >
          <Icon name="maximize" size={15} />
        </button>
        <button type="button" className="ttsh-mini-btn is-danger" onClick={() => leaveRoom(false)} title="Leave quietly" aria-label="Leave quietly">
          <Icon name="phoneOff" size={15} />
        </button>
      </div>
    </div>
  ) : null;

  if (!isVisible && !activeRoom) return null;

  return (
    <>
      {miniAudioBridge}
      {miniDock}

      {/* ---------------- Inside an Open Room ---------------- */}
      {showFullStage && (
        <section className="ttsh-page is-room-stage">
          <div className="ttsh-mobile-tabs">
            <button type="button" className={`ttsh-mobile-tab ${mobileTab === "stage" ? "is-active" : ""}`} onClick={() => setMobileTab("stage")}>
              <Icon name="headphones" size={14} /> Stage ({effectiveParticipants.length})
            </button>
            <button type="button" className={`ttsh-mobile-tab ${mobileTab === "chat" ? "is-active" : ""}`} onClick={() => setMobileTab("chat")}>
              <Icon name="message" size={14} /> Chat ({messages.length})
            </button>
          </div>

          <div className={`ttsh-stage-shell tab-${mobileTab} ${!chatOpen ? "is-chat-collapsed" : ""}`}>
            <div className="ttsh-stage-main">
              <div className="ttsh-stage-head">
                <div className="ttsh-stage-title-wrap">
                  <div className="ttsh-stage-sub">
                    <span className="ttsh-badge is-accent">
                      <Icon name={activeRoom.type === "video" ? "video" : "headphones"} size={12} />
                      {activeRoom.type === "video" ? "Video Room" : "Open Stage"}
                    </span>
                    {activeRoom.stageLocked && (
                      <span className="ttsh-badge is-locked">
                        <Icon name="lock" size={11} />
                        Locked Stage
                      </span>
                    )}
                    {activeRoom.tag && <span className="ttsh-badge">{activeRoom.tag}</span>}
                    {activeRoom.coinTicker && <span className="ttsh-badge is-count">${activeRoom.coinTicker}</span>}
                    <span className="ttsh-badge is-count">{effectiveParticipants.length} in room</span>
                    <span className="ttsh-badge is-count">{formatDuration(elapsed)}</span>
                  </div>
                  <h2>{activeRoom.title}</h2>
                </div>
                <div className="ttsh-stage-head-actions">
                  <button type="button" className="ttsh-btn-ghost" onClick={copyInviteLink} title="Copy room invite link">
                    <Icon name={inviteCopied ? "check" : "link"} size={14} />
                    <span>{inviteCopied ? "Link copied" : "Invite"}</span>
                  </button>
                  <button type="button" className="ttsh-btn-ghost" onClick={() => setMinimized(true)} title="Minimize to floating audio dock">
                    <Icon name="minimize" size={14} />
                    <span className="ttsh-hide-xs">Minimize</span>
                  </button>
                  <button type="button" className="ttsh-btn-secondary ttsh-desktop-only" onClick={() => leaveRoom(false)}>
                    Leave Quietly
                  </button>
                </div>
              </div>

              {/* Room Topic / Agenda Banner & Live Pinned Coin Pill */}
              {(activeRoom.topic || activeRoom.pinnedCa) && (
                <div className="ttsh-vr-agenda-stack">
                  {activeRoom.topic && (
                    <div className="ttsh-vr-topic-banner">
                      <Icon name="sparkle" size={14} />
                      <span>{activeRoom.topic}</span>
                    </div>
                  )}
                  {activeRoom.pinnedCa && (
                    <PinnedRoomCoinPill ca={activeRoom.pinnedCa} onOpenCoin={handleOpenCoinFromRoom} />
                  )}
                </div>
              )}

              {/* Host & Co-Host Stage Moderation Toolbar */}
              {canModerate && (
                <div className="ttsh-vr-modbar" role="toolbar" aria-label="Host stage controls">
                  <button type="button" className={`ttsh-vr-mod-btn ${topicEditorOpen ? "is-active" : ""}`} onClick={openTopicEditor}>
                    <Icon name="pin" size={13} />
                    <span>Topic &amp; Coin</span>
                  </button>
                  <button
                    type="button"
                    className={`ttsh-vr-mod-btn ${pollEditorOpen ? "is-active" : ""}`}
                    onClick={() => { setPollEditorOpen((v) => !v); setTopicEditorOpen(false); }}
                  >
                    <Icon name="poll" size={13} />
                    <span>Poll</span>
                  </button>
                  <button
                    type="button"
                    className={`ttsh-vr-mod-btn ${activeRoom.stageLocked ? "is-active" : ""}`}
                    onClick={handleToggleStageLock}
                  >
                    <Icon name={activeRoom.stageLocked ? "lock" : "unlock"} size={13} />
                    <span>{activeRoom.stageLocked ? "Stage Locked" : "Lock Stage"}</span>
                  </button>
                  <button type="button" className="ttsh-vr-mod-btn" onClick={handleMuteAll}>
                    <Icon name="micOff" size={13} />
                    <span>Mute All</span>
                  </button>
                </div>
              )}

              {/* Inline Topic & Pinned CA Editor */}
              {canModerate && topicEditorOpen && (
                <form className="ttsh-vr-inline-editor" onSubmit={saveTopicAndCa}>
                  <div className="ttsh-vr-inline-row">
                    <input
                      value={topicDraft}
                      onChange={(e) => setTopicDraft(e.target.value)}
                      maxLength={140}
                      placeholder="Room topic or agenda (e.g. Reviewing Solana breakouts + live Q&A)"
                    />
                    <input
                      value={caDraft}
                      onChange={(e) => setCaDraft(e.target.value)}
                      maxLength={64}
                      placeholder="Pin Solana CA (optional)"
                    />
                  </div>
                  <div className="ttsh-vr-inline-actions">
                    <button type="button" className="ttsh-btn-ghost" onClick={() => setTopicEditorOpen(false)}>Cancel</button>
                    <button type="submit" className="ttsh-btn-primary is-xs">Save Agenda</button>
                  </div>
                </form>
              )}

              {/* Inline Quick Poll Creator */}
              {canModerate && pollEditorOpen && (
                <form className="ttsh-vr-inline-editor" onSubmit={handleCreatePoll}>
                  <input
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    maxLength={120}
                    placeholder="Ask the room a question… (e.g. Bullish or bearish on this entry?)"
                    required
                  />
                  <div className="ttsh-vr-poll-draft-opts">
                    {pollOptions.map((opt, idx) => (
                      <input
                        key={idx}
                        value={opt}
                        onChange={(e) => setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                        maxLength={60}
                        placeholder={`Option ${idx + 1}`}
                        required={idx < 2}
                      />
                    ))}
                  </div>
                  <div className="ttsh-vr-inline-actions">
                    {pollOptions.length < 4 && (
                      <button type="button" className="ttsh-btn-ghost" onClick={() => setPollOptions((prev) => [...prev, ""])}>
                        + Add Option
                      </button>
                    )}
                    <button type="button" className="ttsh-btn-ghost" onClick={() => setPollEditorOpen(false)}>Cancel</button>
                    <button type="submit" className="ttsh-btn-primary is-xs">Launch Poll</button>
                  </div>
                </form>
              )}

              {toast && <div className="ttsh-vr-toast" role="status">{toast}</div>}
              {error && <div className="ttsh-error">{error}</div>}

              {/* Live Room Poll */}
              {activeRoom.activePoll && (
                <RoomPollCard
                  poll={activeRoom.activePoll}
                  votes={pollVotes}
                  myUid={me.uid}
                  canModerate={canModerate}
                  onVote={handleVotePoll}
                  onEnd={handleEndPoll}
                />
              )}

              {/* Host / Co-Host Hand-Raise Queue */}
              {canModerate && raisedHands.length > 0 && (
                <div className="ttsh-hand-queue">
                  <div className="ttsh-hand-queue-label">
                    <span>✋ Hand-Raise Queue</span>
                    <em>{raisedHands.length}</em>
                  </div>
                  <div className="ttsh-hand-queue-list">
                    {raisedHands.map((p) => (
                      <div key={p.uid} className="ttsh-hand-item">
                        <RoomAvatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
                        <span>{p.name || "Member"}</span>
                        <button type="button" className="ttsh-btn-primary is-xs" onClick={() => promoteToStage(p.uid)}>
                          Invite to Stage
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Optional Spotlight Video Tile */}
              {autoSpotlight && (() => {
                const isSelf = autoSpotlight.uid === me.uid;
                const stream = isSelf ? (screenStreamRef.current || localStreamRef.current) : remoteStreams.get(autoSpotlight.uid);
                return (
                  <div className="ttsh-spotlight-wrap">
                    <PeerTile
                      participant={autoSpotlight}
                      stream={stream}
                      isSelf={isSelf}
                      speaking={Boolean(speakingMap[autoSpotlight.uid]) && !autoSpotlight.muted}
                      isHostViewer={isHost}
                      canModerateViewer={canModerate}
                      isCoHost={coHostUids.includes(autoSpotlight.uid)}
                      spotlighted
                      menuOpen={openMenuUid === autoSpotlight.uid}
                      onToggleMenu={(uid) => setOpenMenuUid((cur) => (cur === uid ? null : uid))}
                      onSpotlight={() => setSpotlightUid(null)}
                      onMutePeer={handleMutePeer}
                      onDemote={demoteToListener}
                      onPromoteCoHost={handlePromoteCoHost}
                      onDemoteCoHost={handleDemoteCoHost}
                    />
                  </div>
                );
              })()}

              {/* Speakers Stage */}
              <div className="ttsh-section-head">
                <span>Speakers</span>
                <em>{speakers.length}</em>
              </div>
              <div className="ttsh-speakers">
                {speakers
                  .filter((p) => !autoSpotlight || p.uid !== autoSpotlight.uid)
                  .map((p) => {
                    const isSelf = p.uid === me.uid;
                    const stream = isSelf ? (screenStreamRef.current || localStreamRef.current) : remoteStreams.get(p.uid);
                    return (
                      <PeerTile
                        key={p.uid}
                        participant={p}
                        stream={stream}
                        isSelf={isSelf}
                        speaking={Boolean(speakingMap[p.uid]) && !p.muted}
                        isHostViewer={isHost}
                        canModerateViewer={canModerate}
                        isCoHost={coHostUids.includes(p.uid)}
                        menuOpen={openMenuUid === p.uid}
                        onToggleMenu={(uid) => setOpenMenuUid((cur) => (cur === uid ? null : uid))}
                        onSpotlight={(uid) => setSpotlightUid(uid)}
                        onMutePeer={handleMutePeer}
                        onDemote={demoteToListener}
                        onPromoteCoHost={handlePromoteCoHost}
                        onDemoteCoHost={handleDemoteCoHost}
                      />
                    );
                  })}
              </div>

              {/* Listeners Audience Grid */}
              {listeners.length > 0 && (
                <div className="ttsh-listeners-box">
                  <div className="ttsh-section-head">
                    <span>Listeners</span>
                    <em>{listeners.length}</em>
                  </div>
                  <div className="ttsh-listeners-grid">
                    {listeners.map((p) => {
                      const isSelf = p.uid === me.uid;
                      return (
                        <ListenerChip
                          key={p.uid}
                          participant={p}
                          stream={isSelf ? localStreamRef.current : remoteStreams.get(p.uid)}
                          isSelf={isSelf}
                          canModerateViewer={canModerate}
                          onPromote={promoteToStage}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Bottom Stage Controls Dock (Single-Row Thumb-Friendly on Mobile!) */}
              <div className="ttsh-controls is-room-dock">
                <button type="button" className={`ttsh-ctrl ${muted ? "is-off" : ""}`} onClick={toggleMute} title={muted ? "Unmute" : "Mute"}>
                  <Icon name={muted ? "micOff" : "mic"} size={17} />
                  <span>{muted ? "Unmute" : "Mic"}</span>
                </button>
                <button type="button" className={`ttsh-ctrl ${camOn ? "is-active" : ""}`} onClick={toggleCam} title={camOn ? "Turn camera off" : "Turn camera on"}>
                  <Icon name={camOn ? "video" : "videoOff"} size={17} />
                  <span>{camOn ? "Cam On" : "Cam"}</span>
                </button>
                <button type="button" className={`ttsh-ctrl ttsh-desktop-only ${screenOn ? "is-active" : ""}`} onClick={toggleScreen} title="Share screen">
                  <Icon name="screenShare" size={17} />
                  <span>{screenOn ? "Stop Share" : "Share"}</span>
                </button>
                <button type="button" className={`ttsh-ctrl ${handRaised ? "is-active" : ""}`} onClick={toggleHand} title="Raise hand">
                  <Icon name="hand" size={17} />
                  <span>{handRaised ? "Lower" : "Hand"}</span>
                </button>

                {/* Reactions + Soundboard Popover */}
                <div className="ttsh-vr-react-wrap" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`ttsh-ctrl ${reactOpen ? "is-active" : ""}`}
                    onClick={() => setReactOpen((v) => !v)}
                    aria-expanded={reactOpen}
                    title="Reactions & Soundboard"
                  >
                    <Icon name="smile" size={17} />
                    <span>React</span>
                  </button>
                  {reactOpen && (
                    <div className="ttsh-vr-react-popover" role="dialog" aria-label="Reactions and Soundboard">
                      <div className="ttsh-vr-pop-head">
                        <span>Quick React</span>
                        <button
                          type="button"
                          className={`ttsh-vr-sfx-mute ${sfxMuted ? "is-muted" : ""}`}
                          onClick={() => setSfxMuted((v) => !v)}
                          title={sfxMuted ? "Unmute soundboard SFX" : "Mute soundboard SFX"}
                        >
                          <Icon name={sfxMuted ? "volumeOff" : "volume"} size={13} />
                          <span>{sfxMuted ? "SFX Muted" : "SFX On"}</span>
                        </button>
                      </div>
                      <div className="ttsh-vr-pop-emojis">
                        {ROOM_REACTIONS.map((emoji) => (
                          <button key={emoji} type="button" className="ttsh-react-btn" onClick={() => sendReaction(emoji)}>
                            {emoji}
                          </button>
                        ))}
                      </div>
                      <div className="ttsh-vr-pop-sub">Soundboard</div>
                      <div className="ttsh-vr-sfx-grid">
                        {SOUNDBOARD_SFX.map((s) => (
                          <button key={s.id} type="button" className="ttsh-vr-sfx-btn" onClick={() => triggerSfx(s.id)}>
                            <span>{s.emoji}</span>
                            <small>{s.label}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className={`ttsh-ctrl ttsh-desktop-only ${chatOpen ? "is-active" : ""}`}
                  onClick={() => setChatOpen((v) => !v)}
                  title="Toggle room chat"
                >
                  <Icon name="message" size={17} />
                  <span>Chat</span>
                </button>
                <button
                  type="button"
                  className={`ttsh-ctrl ttsh-mobile-only ${mobileTab === "chat" ? "is-active" : ""}`}
                  onClick={() => setMobileTab((t) => (t === "chat" ? "stage" : "chat"))}
                  title="Room chat"
                >
                  <Icon name="message" size={17} />
                  <span>Chat</span>
                </button>

                {isHost ? (
                  <button type="button" className="ttsh-ctrl is-danger" onClick={() => leaveRoom(true)} title="End room for everyone">
                    <Icon name="phoneOff" size={17} />
                    <span>End</span>
                  </button>
                ) : (
                  <button type="button" className="ttsh-ctrl is-danger" onClick={() => leaveRoom(false)} title="Leave room">
                    <Icon name="phoneOff" size={17} />
                    <span>Leave</span>
                  </button>
                )}
              </div>
            </div>

            {chatOpen && (
              <aside className="ttsh-chat-rail" aria-label="Room chat">
                <div className="ttsh-chat-head">
                  <h3>Room Chat</h3>
                  <span className="ttsh-badge is-count">{messages.length}</span>
                </div>
                <div className="ttsh-chat-list">
                  {messages.length === 0 ? (
                    <div className="ttsh-chat-empty">
                      <Icon name="sparkle" size={20} />
                      <span>Drop links, Solana CAs or say hello to the room</span>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div className="ttsh-chat-msg" key={m.id}>
                        <RoomAvatar name={m.name} avatarUrl={m.avatarUrl} size="sm" />
                        <div className="ttsh-chat-msg-body">
                          <strong>{m.name || "Member"}</strong>
                          <p>{m.text}</p>
                          <MessageCoinCards text={m.text} onOpenCoin={handleOpenCoinFromRoom} />
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>
                <form className="ttsh-chat-form" onSubmit={handleChatSend}>
                  <input
                    className="ttsh-chat-input"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={400}
                    placeholder="Message or paste Solana CA…"
                    aria-label="Room chat message"
                  />
                  <button type="submit" className="ttsh-chat-send" disabled={!chatText.trim()} aria-label="Send message">
                    <Icon name="send" size={15} />
                  </button>
                </form>
              </aside>
            )}
          </div>
        </section>
      )}

      {/* ---------------- Open Rooms Discovery Directory ---------------- */}
      {isVisible && (!activeRoom || minimized) && (
        <section className="ttsh-page">
          <div className="ttsh-header">
            <div>
              <div className="ttsh-header-eyebrow">
                <span className={`ttsh-badge ${rooms.length > 0 ? "is-room-live" : "is-accent"}`}>
                  {rooms.length > 0 ? <><i className="ttsh-green-dot" />{rooms.length} Open Now</> : "Drop-in Audio & Video"}
                </span>
              </div>
              <h1>Open Rooms</h1>
              <p>Jump into live voice stages and video hangouts with traders, devs, and TrenchTalk communities.</p>
            </div>
            <div className="ttsh-header-actions">
              <button type="button" className="ttsh-btn-primary" onClick={() => { setError(""); setCreateOpen(true); }}>
                <Icon name="plus" size={16} />
                Start Room
              </button>
            </div>
          </div>

          <div className="ttsh-vr-discover-bar">
            <div className="ttsh-vr-search">
              <Icon name="search" size={15} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search rooms, hosts, topics or $tickers…"
                aria-label="Search open rooms"
              />
              {searchQuery && (
                <button type="button" className="ttsh-vr-search-clear" onClick={() => setSearchQuery("")} aria-label="Clear search">
                  <Icon name="close" size={13} />
                </button>
              )}
            </div>
            <div className="ttsh-filters" role="tablist" aria-label="Room filters">
              {ROOM_FILTERS.map((f) => {
                const count = f === "All"
                  ? rooms.length
                  : f === "Video"
                    ? rooms.filter((r) => r.type === "video").length
                    : rooms.filter((r) => (r.tag || "").toLowerCase() === f.toLowerCase()).length;
                return (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={filter === f}
                    className={`ttsh-pill ${filter === f ? "is-active" : ""}`}
                    onClick={() => setFilter(f)}
                  >
                    {f}
                    {count > 0 && <em>{count}</em>}
                  </button>
                );
              })}
            </div>
          </div>

          {error && <div className="ttsh-error">{error}</div>}

          {filteredRooms.length === 0 ? (
            <div className="ttsh-showcase">
              <div className="ttsh-showcase-hero is-rooms">
                <div className="ttsh-showcase-copy">
                  <span className="ttsh-badge is-accent"><Icon name="headphones" size={12} /> Instant Drop-In Stage</span>
                  <h2>
                    {searchQuery
                      ? `No rooms matching "${searchQuery}"`
                      : filter === "All"
                        ? "Start an Open Room."
                        : `No ${filter} rooms open right now`}
                  </h2>
                  <p>Host a live voice lounge or multi-cam hangout with active speaker rings, pinned Solana coin cards, live room polls, hand-raise queue, and persistent background audio.</p>
                  <div className="ttsh-showcase-actions">
                    <button type="button" className="ttsh-btn-primary" onClick={() => { setError(""); setCreateOpen(true); }}>
                      <Icon name="plus" size={16} />
                      Start Open Room
                    </button>
                    {(filter !== "All" || searchQuery) && (
                      <button type="button" className="ttsh-btn-secondary" onClick={() => { setFilter("All"); setSearchQuery(""); }}>
                        Show all rooms
                      </button>
                    )}
                  </div>
                </div>
                <div className="ttsh-showcase-visual" aria-hidden="true">
                  <div className="ttsh-room-mock">
                    <div className="ttsh-room-mock-avatars">
                      <span className="is-ring">T</span>
                      <span className="is-ring">A</span>
                      <span>+</span>
                    </div>
                    <strong>Live Stage · WebRTC</strong>
                    <small>Keep listening while browsing TrenchTalk</small>
                  </div>
                </div>
              </div>

              <div className="ttsh-format-grid is-four">
                {QUICK_PRESETS.map((p) => (
                  <button key={p.id} type="button" className="ttsh-format-card" onClick={() => openPreset(p)}>
                    <span className="ttsh-format-ico"><Icon name={p.icon} size={18} /></span>
                    <strong>{p.title}</strong>
                    <span>{p.desc}</span>
                    <em className="ttsh-format-go">Launch {p.tag} →</em>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="ttsh-grid">
              {filteredRooms.map((room) => {
                const count = Math.max(1, Number(room.participantCount) || 1);
                const isJoined = activeRoom?.id === room.id;
                const extraSpeakers = Math.min(2, Math.max(0, count - 1));
                return (
                  <article className={`ttsh-card is-room-card ${isJoined ? "is-joined" : ""}`} key={room.id}>
                    <div className="ttsh-card-top">
                      <div className="ttsh-badges">
                        <span className="ttsh-badge is-room-live">
                          <i className="ttsh-green-dot" />
                          {room.type === "video" ? "VIDEO" : "OPEN STAGE"}
                        </span>
                        {room.stageLocked && (
                          <span className="ttsh-badge is-locked">
                            <Icon name="lock" size={10} />
                            LOCKED STAGE
                          </span>
                        )}
                        {room.tag && <span className="ttsh-badge">{room.tag}</span>}
                        {room.coinTicker && <span className="ttsh-badge is-count">${room.coinTicker}</span>}
                      </div>
                      <span className="ttsh-badge is-count">{count} live</span>
                    </div>

                    <h3 className="ttsh-card-title">{room.title}</h3>
                    {room.topic && <p className="ttsh-vr-card-topic">{room.topic}</p>}

                    <div className="ttsh-room-cluster">
                      <div className="ttsh-vr-avatar-stack">
                        <div className="ttsh-room-cluster-ring is-animated">
                          <RoomAvatar name={room.hostName} avatarUrl={room.hostAvatarUrl} size="md" />
                        </div>
                        {extraSpeakers > 0 && (
                          <span className="ttsh-vr-stack-more">+{count - 1}</span>
                        )}
                      </div>
                      <div className="ttsh-room-cluster-meta">
                        <strong>Hosted by {room.hostName || "Host"}</strong>
                        <small>{count === 1 ? "1 speaker on stage" : `${count} listening & speaking`}</small>
                      </div>
                    </div>

                    <div className="ttsh-card-foot">
                      <span className="ttsh-room-type-hint">
                        <Icon name={room.type === "video" ? "video" : "mic"} size={13} />
                        {room.type === "video" ? "Camera & Screen ready" : "Drop-in voice stage"}
                      </span>
                      <button
                        type="button"
                        className="ttsh-btn-primary"
                        disabled={busy}
                        onClick={() => {
                          if (isJoined) {
                            setMinimized(false);
                          } else {
                            joinRoom(room);
                          }
                        }}
                      >
                        {isJoined ? "Return to Stage" : "Join Room"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ---------------- Start Room Modal ---------------- */}
      {createOpen && (
        <div className="ttsh-modal-backdrop ttsh-modal-bg" role="dialog" aria-modal="true" aria-label="Start an Open Room" onClick={() => setCreateOpen(false)}>
          <div className="ttsh-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ttsh-modal-head">
              <div>
                <h2>Start an Open Room</h2>
                <p className="ttsh-modal-sub">Anyone on TrenchTalk can drop in, listen, raise their hand, and talk live.</p>
              </div>
              <button type="button" className="ttsh-icon-close" onClick={() => setCreateOpen(false)} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="ttsh-field">
                <label htmlFor="ttsh-room-title">Room title</label>
                <input
                  id="ttsh-room-title"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Late night trench talk & setups"
                  required
                  autoFocus
                />
              </div>

              <div className="ttsh-field">
                <label htmlFor="ttsh-room-topic">Room topic / agenda (optional)</label>
                <input
                  id="ttsh-room-topic"
                  value={formTopic}
                  onChange={(e) => setFormTopic(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Breaking down today's top Solana runners"
                />
              </div>

              <div className="ttsh-field">
                <label>Room format</label>
                <div className="ttsh-seg">
                  <button type="button" className={formType === "voice" ? "is-active" : ""} onClick={() => setFormType("voice")}>
                    <Icon name="headphones" size={14} /> Voice Stage
                  </button>
                  <button type="button" className={formType === "video" ? "is-active" : ""} onClick={() => setFormType("video")}>
                    <Icon name="video" size={14} /> Video Room
                  </button>
                </div>
              </div>

              <div className="ttsh-field">
                <label>Topic tag</label>
                <div className="ttsh-filters">
                  {ROOM_TAGS.map((t) => (
                    <button key={t} type="button" className={`ttsh-pill ${formTag === t ? "is-active" : ""}`} onClick={() => setFormTag(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ttsh-vr-form-grid">
                <div className="ttsh-field">
                  <label htmlFor="ttsh-room-ticker">Coin ticker (optional)</label>
                  <input
                    id="ttsh-room-ticker"
                    value={formTicker}
                    onChange={(e) => setFormTicker(e.target.value)}
                    maxLength={12}
                    placeholder="SOL, BONK…"
                  />
                </div>
                <div className="ttsh-field">
                  <label htmlFor="ttsh-room-ca">Pin Solana CA (optional)</label>
                  <input
                    id="ttsh-room-ca"
                    value={formPinnedCa}
                    onChange={(e) => setFormPinnedCa(e.target.value)}
                    maxLength={64}
                    placeholder="Paste mint address"
                  />
                </div>
              </div>

              <label className="ttsh-vr-check-row">
                <input
                  type="checkbox"
                  checked={formStageLocked}
                  onChange={(e) => setFormStageLocked(e.target.checked)}
                />
                <span>
                  <strong>Lock Stage</strong> — new joiners start as listeners and raise their hand to speak
                </span>
              </label>

              {error && <div className="ttsh-error">{error}</div>}

              <div className="ttsh-modal-foot">
                <button type="button" className="ttsh-btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
                <button type="submit" className="ttsh-btn-primary" disabled={busy || !formTitle.trim()}>
                  {busy ? "Starting…" : "Open Room"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
