// Lazy-loaded Voice & Video Call Overlay: Incoming Ring Card, Active Call Stage & Floating Mini-Bar.
import { useEffect, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { createAudioLevelMonitor, formatDuration } from "./socialCounts.js";
import {
  acquireCallMedia,
  createCallSession,
  declineCall,
  endCallDoc,
  playConnectChime,
  playEndChime,
  sampleConnectionStats,
  startRingtone,
  stopRingtone,
  stopStream,
} from "./webrtcCalls.js";
import "./social.css";

const SOUND_PREF_KEY = "tt_call_sounds_muted";

function CallAvatar({ name, avatarUrl, size = "lg" }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  const [failedUrl, setFailedUrl] = useState("");
  const showImg = Boolean(avatarUrl) && failedUrl !== avatarUrl;
  return (
    <div className={`ttsh-avatar is-${size}`}>
      {showImg ? <img src={avatarUrl} alt={name || "User"} onError={() => setFailedUrl(avatarUrl)} /> : initial}
    </div>
  );
}

export default function CallOverlay({
  user,
  profile,
  incomingCall,
  outgoingTarget,
  onClearIncoming,
  onCallClosed,
  onQuickChat,
}) {
  const [phase, setPhase] = useState(() => (outgoingTarget ? "connecting" : incomingCall ? "ringing" : "idle"));
  const [mode, setMode] = useState(() => outgoingTarget?.mode || incomingCall?.mode || "voice");
  const [callId, setCallId] = useState(() => incomingCall?.id || "");
  const [peer, setPeer] = useState(() => {
    if (outgoingTarget?.callee) return outgoingTarget.callee;
    if (incomingCall) {
      return {
        uid: incomingCall.callerUid,
        name: incomingCall.callerName || incomingCall.callerUsername || "Member",
        username: incomingCall.callerUsername || "",
        avatarUrl: incomingCall.callerAvatarUrl || "",
      };
    }
    return null;
  });
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [camOn, setCamOn] = useState((outgoingTarget?.mode || incomingCall?.mode) === "video");
  const [facingMode, setFacingMode] = useState("user");
  const [screenOn, setScreenOn] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(false);
  const [statusLabel, setStatusLabel] = useState("Calling…");
  const [netStats, setNetStats] = useState({ rttMs: null, quality: "good" });
  const [soundsMuted, setSoundsMuted] = useState(() => {
    try { return localStorage.getItem(SOUND_PREF_KEY) === "1"; } catch { return false; }
  });

  const sessionRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const localMonStopRef = useRef(null);
  const remoteMonStopRef = useRef(null);
  const startedOutgoingRef = useRef(false);
  const connectedChimePlayedRef = useRef(false);
  const callIdRef = useRef(callId);
  callIdRef.current = callId;
  const userUidRef = useRef(user?.uid);
  userUidRef.current = user?.uid;
  const soundsMutedRef = useRef(soundsMuted);
  soundsMutedRef.current = soundsMuted;

  const myInfo = {
    uid: user?.uid || "",
    name: profile?.displayName || user?.displayName || profile?.username || "Member",
    username: profile?.username || "",
    avatarUrl: profile?.avatarUrl || "",
  };

  const toggleSoundsMuted = () => {
    setSoundsMuted((prev) => {
      const next = !prev;
      try { localStorage.setItem(SOUND_PREF_KEY, next ? "1" : "0"); } catch {}
      if (next) stopRingtone();
      return next;
    });
  };

  const attachLocalPreview = (stream) => {
    if (localVideoRef.current) localVideoRef.current.srcObject = stream || null;
  };
  const attachRemoteMedia = (stream) => {
    remoteStreamRef.current = stream;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = stream || null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = stream || null;
      remoteAudioRef.current.play?.().catch(() => {});
    }
  };

  const stopMonitors = () => {
    try { localMonStopRef.current?.(); } catch {}
    try { remoteMonStopRef.current?.(); } catch {}
    localMonStopRef.current = null;
    remoteMonStopRef.current = null;
  };

  const teardown = (skipDoc = false) => {
    stopRingtone();
    stopMonitors();
    playEndChime(soundsMutedRef.current);
    const id = callIdRef.current;
    if (!skipDoc && id) endCallDoc(id, userUidRef.current, "ended");
    sessionRef.current?.cleanup?.();
    sessionRef.current = null;
    stopStream(screenStreamRef.current);
    screenStreamRef.current = null;
    stopStream(localStreamRef.current);
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    onCallClosed?.();
  };

  // Ensure browser mic/camera red dot always clears on tab close/refresh
  useEffect(() => {
    const onUnload = () => {
      stopStream(screenStreamRef.current);
      stopStream(localStreamRef.current);
      sessionRef.current?.cleanup?.();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  // Esc minimizes an active full-screen call to PiP (never accidentally hangs up)
  useEffect(() => {
    if (phase !== "active" || minimized) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setMinimized(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, minimized]);

  // Ringtone while incoming
  useEffect(() => {
    if (phase === "ringing" && incomingCall && !outgoingTarget) {
      startRingtone(soundsMuted);
      return () => stopRingtone();
    }
    stopRingtone();
    return undefined;
  }, [phase, incomingCall, outgoingTarget, soundsMuted]);

  // Connect chime once when entering active phase
  useEffect(() => {
    if (phase === "active" && !connectedChimePlayedRef.current) {
      connectedChimePlayedRef.current = true;
      playConnectChime(soundsMutedRef.current);
    }
  }, [phase]);

  // Timer + WebRTC RTT / quality polling when active
  useEffect(() => {
    if (phase !== "active") return undefined;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    const poll = setInterval(async () => {
      const pc = sessionRef.current?.pc;
      if (!pc) return;
      const sample = await sampleConnectionStats(pc);
      if (sample) setNetStats(sample);
    }, 2500);
    return () => {
      clearInterval(t);
      clearInterval(poll);
    };
  }, [phase]);

  // Sync video refs when toggling minimize or mode
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = screenStreamRef.current || localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
  }, [minimized, camOn, screenOn, phase]);

  // Outgoing call auto-start
  useEffect(() => {
    if (!outgoingTarget || startedOutgoingRef.current) return;
    startedOutgoingRef.current = true;
    const nextMode = outgoingTarget.mode || "voice";
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setCallId(id);
    setMode(nextMode);
    setCamOn(nextMode === "video");
    setPeer(outgoingTarget.callee);
    setStatusLabel("Requesting microphone…");

    let cancelled = false;
    (async () => {
      try {
        const local = await acquireCallMedia(nextMode);
        if (cancelled) { stopStream(local); return; }
        localStreamRef.current = local;
        attachLocalPreview(local);
        localMonStopRef.current = createAudioLevelMonitor(local, (lvl) => setLocalSpeaking(lvl > 0.08));

        setStatusLabel("Ringing…");
        const sess = createCallSession({
          callId: id,
          role: "caller",
          mode: nextMode,
          localStream: local,
          onRemoteStream: (rs) => {
            attachRemoteMedia(rs);
            remoteMonStopRef.current?.();
            remoteMonStopRef.current = createAudioLevelMonitor(rs, (lvl) => setRemoteSpeaking(lvl > 0.08));
          },
          onConnectionState: (st) => {
            if (st === "connected") {
              setPhase("active");
              setStatusLabel("Connected");
            } else if (st === "disconnected" || st === "failed") {
              setStatusLabel("Reconnecting…");
            }
          },
          onCallUpdate: (data) => {
            if (data.status === "accepted") {
              setPhase("active");
              setStatusLabel("Connected");
            } else if (data.status === "declined" || data.status === "ended" || data.status === "missed") {
              setError(data.status === "declined" ? "Call declined." : "Call ended.");
              setPhase("ended");
              setTimeout(() => teardown(true), 900);
            }
          },
        });
        sessionRef.current = sess;
        await sess.startCaller({ caller: myInfo, callee: outgoingTarget.callee });
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Could not start call.");
          setPhase("error");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [outgoingTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup on unmount
  useEffect(() => () => {
    stopRingtone();
    stopMonitors();
    sessionRef.current?.cleanup?.();
    stopStream(screenStreamRef.current);
    stopStream(localStreamRef.current);
  }, []);

  const handleAccept = async (requestedMode) => {
    if (!incomingCall) return;
    stopRingtone();
    const callMode = requestedMode || incomingCall.mode || "voice";
    setMode(callMode);
    setCamOn(callMode === "video");
    setCallId(incomingCall.id);
    setPhase("connecting");
    setStatusLabel("Connecting…");
    setError("");
    onClearIncoming?.();

    try {
      const local = await acquireCallMedia(callMode);
      localStreamRef.current = local;
      attachLocalPreview(local);
      localMonStopRef.current = createAudioLevelMonitor(local, (lvl) => setLocalSpeaking(lvl > 0.08));

      const sess = createCallSession({
        callId: incomingCall.id,
        role: "callee",
        mode: callMode,
        localStream: local,
        onRemoteStream: (rs) => {
          attachRemoteMedia(rs);
          remoteMonStopRef.current?.();
          remoteMonStopRef.current = createAudioLevelMonitor(rs, (lvl) => setRemoteSpeaking(lvl > 0.08));
        },
        onConnectionState: (st) => {
          if (st === "connected") {
            setPhase("active");
            setStatusLabel("Connected");
          } else if (st === "disconnected" || st === "failed") {
            setStatusLabel("Reconnecting…");
          }
        },
        onCallUpdate: (data) => {
          if (data.status === "ended" || data.status === "declined") {
            setPhase("ended");
            setTimeout(() => teardown(true), 600);
          }
        },
      });
      sessionRef.current = sess;
      await sess.startCallee(incomingCall);
      setPhase("active");
      setStatusLabel("Connected");
    } catch (err) {
      setError(err?.message || "Could not answer call.");
      setPhase("error");
    }
  };

  const handleDecline = async () => {
    stopRingtone();
    playEndChime(soundsMutedRef.current);
    if (incomingCall?.id) await declineCall(incomingCall.id, user?.uid);
    onClearIncoming?.();
    onCallClosed?.();
  };

  const handleQuickChat = () => {
    setMinimized(true);
    if (peer?.uid) onQuickChat?.(peer.uid);
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    const next = !muted;
    setMuted(next);
    if (!next && deafened) {
      setDeafened(false);
      if (remoteAudioRef.current) remoteAudioRef.current.muted = false;
      if (remoteVideoRef.current) remoteVideoRef.current.muted = false;
    }
    stream?.getAudioTracks().forEach((t) => { t.enabled = !next; });
  };

  const toggleDeafen = () => {
    const next = !deafened;
    setDeafened(next);
    if (remoteAudioRef.current) remoteAudioRef.current.muted = next;
    if (remoteVideoRef.current) remoteVideoRef.current.muted = next;
    if (next && !muted) {
      setMuted(true);
      localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
    }
  };

  const flipCamera = async () => {
    const stream = localStreamRef.current;
    if (!stream || !camOn || screenOn) return;
    const nextFacing = facingMode === "user" ? "environment" : "user";
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing } },
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTrack = stream.getVideoTracks()[0];
      if (oldTrack) {
        stream.removeTrack(oldTrack);
        try { oldTrack.stop(); } catch {}
      }
      stream.addTrack(newTrack);
      await sessionRef.current?.replaceVideoTrack?.(newTrack);
      setFacingMode(nextFacing);
      attachLocalPreview(stream);
    } catch {
      setError("Could not switch camera on this device.");
    }
  };

  const toggleCamera = async () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const existing = stream.getVideoTracks()[0];
    if (existing) {
      const next = !camOn;
      existing.enabled = next;
      setCamOn(next);
      return;
    }
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
      const track = camStream.getVideoTracks()[0];
      if (track) {
        stream.addTrack(track);
        await sessionRef.current?.replaceVideoTrack?.(track);
        setCamOn(true);
        setMode("video");
        attachLocalPreview(stream);
      }
    } catch (err) {
      setError(err?.message || "Camera unavailable.");
    }
  };

  const toggleScreen = async () => {
    if (screenOn) {
      stopStream(screenStreamRef.current);
      screenStreamRef.current = null;
      setScreenOn(false);
      const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
      await sessionRef.current?.replaceVideoTrack?.(camTrack);
      attachLocalPreview(localStreamRef.current);
      return;
    }
    if (!navigator?.mediaDevices?.getDisplayMedia) {
      setError("Screen sharing is not supported in this browser.");
      return;
    }
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = ds.getVideoTracks()[0];
      if (!track) return;
      screenStreamRef.current = ds;
      setScreenOn(true);
      await sessionRef.current?.replaceVideoTrack?.(track);
      attachLocalPreview(ds);
      track.onended = () => {
        screenStreamRef.current = null;
        setScreenOn(false);
        const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
        sessionRef.current?.replaceVideoTrack?.(camTrack);
        attachLocalPreview(localStreamRef.current);
      };
    } catch {}
  };

  if (!peer) return null;

  const qualityLabel = netStats.rttMs ? `${netStats.rttMs} ms` : phase === "active" ? "HD" : statusLabel;

  // Incoming ring card with animated pulse + Accept Audio / Accept Video / Decline
  if (phase === "ringing" && incomingCall && !outgoingTarget) {
    return (
      <div className="ttsh-incoming-card" role="alertdialog" aria-label="Incoming call">
        <div className="ttsh-incoming-top">
          <div className="ttsh-incoming-ring-wrap">
            <span className="ttsh-incoming-pulse" aria-hidden="true" />
            <CallAvatar name={peer.name} avatarUrl={peer.avatarUrl} size="sm" />
          </div>
          <div className="ttsh-incoming-meta">
            <strong>{peer.name}</strong>
            <span>
              <Icon name={mode === "video" ? "video" : "phone"} size={13} />
              Incoming {mode === "video" ? "video" : "voice"} call…
            </span>
          </div>
          <button
            type="button"
            className="ttsh-incoming-sound-btn"
            onClick={toggleSoundsMuted}
            aria-label={soundsMuted ? "Unmute ringtone" : "Mute ringtone"}
            title={soundsMuted ? "Unmute ringtone" : "Mute ringtone"}
          >
            <Icon name={soundsMuted ? "volumeOff" : "volume"} size={15} />
          </button>
        </div>
        <div className="ttsh-incoming-actions-bar">
          <button type="button" className="ttsh-inc-btn is-decline" onClick={handleDecline}>
            <Icon name="phoneOff" size={16} />
            <span>Decline</span>
          </button>
          <button type="button" className="ttsh-inc-btn is-accept" onClick={() => handleAccept("voice")}>
            <Icon name="phone" size={16} />
            <span>Audio</span>
          </button>
          <button type="button" className="ttsh-inc-btn is-video" onClick={() => handleAccept("video")}>
            <Icon name="video" size={16} />
            <span>Video</span>
          </button>
        </div>
      </div>
    );
  }

  // Always keep hidden audio element mounted so voice works even when minimized
  const hiddenAudio = <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: "none" }} />;

  // Minimized floating PiP mini-bar
  if (minimized) {
    return (
      <>
        {hiddenAudio}
        <div className={`ttsh-call-minibar ${remoteSpeaking || localSpeaking ? "is-speaking" : ""}`} role="region" aria-label="Active call controls">
          <div className={`ttsh-mini-avatar-wrap ${remoteSpeaking ? "is-speaking" : ""}`} onClick={() => setMinimized(false)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") setMinimized(false); }}>
            <CallAvatar name={peer.name} avatarUrl={peer.avatarUrl} size="sm" />
            <span className={`ttsh-mini-live-dot is-${netStats.quality}`} aria-hidden="true" />
          </div>
          <div className="ttsh-call-minibar-info" onClick={() => setMinimized(false)} style={{ cursor: "pointer" }}>
            <strong>{peer.name}</strong>
            <small>
              {deafened ? "Deafened · " : muted ? "Muted · " : ""}
              {phase === "active" ? formatDuration(elapsed) : statusLabel}
              {netStats.rttMs ? ` · ${netStats.rttMs}ms` : ""}
            </small>
          </div>
          <div className="ttsh-mini-btns">
            <button type="button" className={`ttsh-mini-btn ${muted ? "is-off" : ""}`} onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"} title={muted ? "Unmute" : "Mute"}>
              <Icon name={muted ? "micOff" : "mic"} size={15} />
            </button>
            <button type="button" className={`ttsh-mini-btn ${deafened ? "is-off" : ""}`} onClick={toggleDeafen} aria-label={deafened ? "Undeafen" : "Deafen"} title={deafened ? "Undeafen" : "Deafen"}>
              <Icon name="headphones" size={15} />
            </button>
            <button type="button" className="ttsh-mini-btn" onClick={() => setMinimized(false)} aria-label="Expand call" title="Expand call">
              <Icon name="maximize" size={15} />
            </button>
            <button type="button" className="ttsh-mini-btn is-danger" onClick={() => teardown(false)} aria-label="End call" title="End call">
              <Icon name="phoneOff" size={15} />
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="ttsh-call-overlay" role="dialog" aria-modal="true" aria-label={`${mode === "video" ? "Video" : "Voice"} call with ${peer.name}`}>
      {hiddenAudio}
      <div className="ttsh-call-panel">
        <div className="ttsh-call-head">
          <div className="ttsh-call-head-left">
            <span className="ttsh-badge is-accent">
              <Icon name={mode === "video" ? "video" : "phone"} size={12} />
              {mode === "video" ? "Video call" : "Voice call"}
            </span>
            <span className="ttsh-call-timer">
              {phase === "active" ? formatDuration(elapsed) : statusLabel}
            </span>
            {phase === "active" && (
              <span className={`ttsh-net-pill is-${netStats.quality}`} title="Connection quality">
                <Icon name="signal" size={12} stroke={2.3} />
                <span>{qualityLabel}</span>
              </span>
            )}
          </div>
          <div className="ttsh-call-head-right">
            <button
              type="button"
              className="ttsh-icon-close"
              onClick={toggleSoundsMuted}
              title={soundsMuted ? "Unmute call chimes" : "Mute call chimes"}
              aria-label={soundsMuted ? "Unmute call chimes" : "Mute call chimes"}
            >
              <Icon name={soundsMuted ? "volumeOff" : "volume"} size={16} />
            </button>
            <button type="button" className="ttsh-icon-close" onClick={() => setMinimized(true)} title="Minimize to mini-bar" aria-label="Minimize call">
              <Icon name="minimize" size={16} />
            </button>
          </div>
        </div>

        <div className="ttsh-call-stage">
          {mode === "video" ? (
            <>
              <video ref={remoteVideoRef} autoPlay playsInline className="ttsh-call-remote-video" />
              <div className="ttsh-call-local-pip">
                <video ref={localVideoRef} autoPlay playsInline muted />
              </div>
            </>
          ) : (
            <>
              <div className={`ttsh-call-avatar-wrap ${remoteSpeaking || localSpeaking ? "is-speaking" : ""}`}>
                <CallAvatar name={peer.name} avatarUrl={peer.avatarUrl} size="lg" />
              </div>
              <strong className="ttsh-call-peer-name">{peer.name}</strong>
              <span className="ttsh-call-peer-sub">
                {phase === "active" ? formatDuration(elapsed) : statusLabel}
              </span>
            </>
          )}
        </div>

        {error && <div className="ttsh-error">{error}</div>}

        <div className="ttsh-controls">
          <button type="button" className={`ttsh-ctrl ${muted ? "is-off" : ""}`} onClick={toggleMute}>
            <Icon name={muted ? "micOff" : "mic"} size={18} />
            <span>{muted ? "Unmute" : "Mute"}</span>
          </button>
          <button type="button" className={`ttsh-ctrl ${deafened ? "is-off" : ""}`} onClick={toggleDeafen} title={deafened ? "Undeafen" : "Deafen audio"}>
            <Icon name="headphones" size={18} />
            <span>{deafened ? "Deafened" : "Deafen"}</span>
          </button>
          <button type="button" className={`ttsh-ctrl ${!camOn ? "is-off" : ""}`} onClick={toggleCamera}>
            <Icon name={camOn ? "video" : "videoOff"} size={18} />
            <span>{camOn ? "Cam On" : "Cam Off"}</span>
          </button>
          {camOn && !screenOn && (
            <button type="button" className="ttsh-ctrl" onClick={flipCamera} title="Switch front/back camera">
              <Icon name="refresh" size={18} />
              <span>Flip</span>
            </button>
          )}
          <button type="button" className={`ttsh-ctrl ${screenOn ? "is-active" : ""}`} onClick={toggleScreen}>
            <Icon name="screenShare" size={18} />
            <span>{screenOn ? "Stop Share" : "Share"}</span>
          </button>
          <button type="button" className="ttsh-ctrl" onClick={handleQuickChat} title="Minimize call and open chat">
            <Icon name="message" size={18} />
            <span>Chat</span>
          </button>
          <button type="button" className="ttsh-ctrl is-danger" onClick={() => teardown(false)}>
            <Icon name="phoneOff" size={18} />
            <span>End</span>
          </button>
        </div>
      </div>
    </div>
  );
}
