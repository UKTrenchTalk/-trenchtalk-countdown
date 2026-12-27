// Custom Voice Note Recorder Bar + Waveform Audio Bubble for Messages.
// Compatible with existing Firestore message rules (type: "file", audio/* attachment,
// metadata encoded safely in URL fragment #voice=1&dur=..&wf=..).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icon.jsx";

const DEFAULT_BARS = [
  24, 42, 68, 52, 84, 62, 38, 76, 92, 58, 44, 80, 66, 36,
  54, 88, 72, 46, 64, 90, 56, 40, 74, 60, 48, 70, 44, 30,
];
const MAX_RECORD_SECONDS = 120;
const BAR_COUNT = 28;
const SPEEDS = [1, 1.5, 2];

// Only one voice note plays at a time across the conversation.
let activePauseFn = null;

export function formatVoiceTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function isVoiceMessage(message) {
  if (!message || message.deleted) return false;
  const att = message.attachment;
  const url = att?.url || message.localUrl || "";
  if (!url) return false;
  if (message.type === "voice" || message.type === "audio") return true;
  if (typeof att?.contentType === "string" && att.contentType.startsWith("audio/")) return true;
  if (typeof att?.name === "string" && /^voice-note/i.test(att.name)) return true;
  if (/#[^#]*voice=1/.test(url)) return true;
  return false;
}

export function encodeVoiceMeta(url, durationSec, waveform = []) {
  const clean = String(url || "").split("#")[0];
  const dur = Math.max(1, Math.round(Number(durationSec) || 1));
  const wf = (waveform.length ? waveform : DEFAULT_BARS)
    .slice(0, BAR_COUNT)
    .map((v) => Math.max(12, Math.min(100, Math.round(v))))
    .join(",");
  return `${clean}#voice=1&dur=${dur}&wf=${wf}`;
}

export function parseVoiceMeta(url) {
  const raw = String(url || "");
  const hashIdx = raw.indexOf("#");
  const cleanUrl = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  const hash = hashIdx >= 0 ? raw.slice(hashIdx + 1) : "";
  const params = new URLSearchParams(hash);
  const dur = Number(params.get("dur")) || 0;
  const wfRaw = params.get("wf");
  let bars = DEFAULT_BARS;
  if (wfRaw) {
    const parsed = wfRaw
      .split(",")
      .map((n) => Math.max(14, Math.min(100, Number(n) || 24)))
      .filter((n) => Number.isFinite(n));
    if (parsed.length >= 8) bars = parsed.slice(0, BAR_COUNT);
  }
  return { cleanUrl, duration: dur, bars };
}

export const VoiceNoteBubble = memo(function VoiceNoteBubble({ message, mine }) {
  const rawUrl = message.localUrl || message.attachment?.url || "";
  const { cleanUrl, duration: metaDur, bars } = useMemo(() => parseVoiceMeta(rawUrl), [rawUrl]);
  const audioRef = useRef(null);
  const waveRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(metaDur || 0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [loadErr, setLoadErr] = useState(false);

  const pauseSelf = useCallback(() => {
    const a = audioRef.current;
    if (a && !a.paused) a.pause();
    setPlaying(false);
  }, []);

  useEffect(() => {
    const a = audioRef.current;
    return () => {
      if (activePauseFn === pauseSelf) activePauseFn = null;
      if (a) {
        a.pause();
        a.src = "";
      }
    };
  }, [pauseSelf]);

  const togglePlay = async (e) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a || !cleanUrl) return;
    if (playing) {
      a.pause();
      setPlaying(false);
      if (activePauseFn === pauseSelf) activePauseFn = null;
      return;
    }
    if (activePauseFn && activePauseFn !== pauseSelf) activePauseFn();
    activePauseFn = pauseSelf;
    try {
      setLoadErr(false);
      a.playbackRate = SPEEDS[speedIdx];
      await a.play();
      setPlaying(true);
    } catch {
      setLoadErr(true);
      setPlaying(false);
    }
  };

  const cycleSpeed = (e) => {
    e.stopPropagation();
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[next];
  };

  const seekAtClientX = (clientX) => {
    const el = waveRef.current;
    const a = audioRef.current;
    if (!el || !a) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const total = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : duration;
    if (total > 0) {
      a.currentTime = ratio * total;
      setCurrentTime(ratio * total);
    }
  };

  const onWaveClick = (e) => {
    e.stopPropagation();
    seekAtClientX(e.clientX);
  };

  const totalDur = duration || metaDur || 0;
  const progress = totalDur > 0 ? Math.min(1, currentTime / totalDur) : 0;

  return (
    <div className={`ttdm-voice ${mine ? "is-mine" : "is-theirs"} ${playing ? "is-playing" : ""}`}>
      <audio
        ref={audioRef}
        src={cleanUrl}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
          if (activePauseFn === pauseSelf) activePauseFn = null;
        }}
        onError={() => {
          setLoadErr(true);
          setPlaying(false);
        }}
      />
      <button
        type="button"
        className="ttdm-voice-play"
        onClick={togglePlay}
        aria-label={playing ? "Pause voice note" : "Play voice note"}
        title={playing ? "Pause" : "Play"}
      >
        <Icon name={playing ? "pause" : "play"} size={15} stroke={2.2} />
      </button>
      <div className="ttdm-voice-body">
        <div
          ref={waveRef}
          className="ttdm-voice-wave"
          role="slider"
          tabIndex={0}
          aria-label="Voice note playback progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDur)}
          aria-valuenow={Math.round(currentTime)}
          onClick={onWaveClick}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" && audioRef.current) {
              audioRef.current.currentTime = Math.min(totalDur, currentTime + 2);
            } else if (e.key === "ArrowLeft" && audioRef.current) {
              audioRef.current.currentTime = Math.max(0, currentTime - 2);
            }
          }}
        >
          {bars.map((h, i) => {
            const barPos = (i + 0.5) / bars.length;
            const filled = barPos <= progress;
            return (
              <span
                key={i}
                className={`ttdm-voice-bar ${filled ? "is-filled" : ""}`}
                style={{ height: `${Math.max(18, Math.min(100, h))}%` }}
              />
            );
          })}
        </div>
        <div className="ttdm-voice-foot">
          <span className="ttdm-voice-time">
            {loadErr ? "Audio unavailable" : playing || currentTime > 0 ? `${formatVoiceTime(currentTime)} / ${formatVoiceTime(totalDur)}` : formatVoiceTime(totalDur)}
          </span>
          <button type="button" className="ttdm-voice-speed" onClick={cycleSpeed} title="Playback speed">
            {SPEEDS[speedIdx]}×
          </button>
        </div>
      </div>
    </div>
  );
});

export function VoiceRecorderBar({ onCancel, onSend, onError }) {
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState(() => Array(18).fill(16));
  const [stopping, setStopping] = useState(false);

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const samplesRef = useRef([]);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(0);

  const stopTracks = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    try { audioCtxRef.current?.close?.().catch?.(() => {}); } catch {}
    audioCtxRef.current = null;
    streamRef.current?.getTracks?.().forEach((t) => { try { t.stop(); } catch {} });
    streamRef.current = null;
  }, []);

  const finishSend = useCallback(() => {
    if (stopping) return;
    setStopping(true);
    cancelledRef.current = false;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch { stopTracks(); onCancel(); }
    } else {
      stopTracks();
      onCancel();
    }
  }, [stopping, stopTracks, onCancel]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch {}
    }
    stopTracks();
    onCancel();
  }, [stopTracks, onCancel]);

  useEffect(() => {
    let alive = true;
    const onUnload = () => stopTracks();
    window.addEventListener("beforeunload", onUnload);
    if (typeof window === "undefined" || !navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onError?.("Voice notes aren't supported in this browser.");
      onCancel();
      return undefined;
    }

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        // Live level visualizer via Web Audio AnalyserNode
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.7;
            const src = ctx.createMediaStreamSource(stream);
            src.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            let lastEmit = 0;
            const tick = (ts) => {
              if (!alive) return;
              if (ts - lastEmit >= 75) {
                lastEmit = ts;
                analyser.getByteFrequencyData(data);
                let sum = 0;
                const bins = Math.min(data.length, 24);
                for (let i = 0; i < bins; i++) sum += data[i];
                const pct = Math.max(14, Math.min(100, Math.round((sum / (bins * 115)) * 100)));
                samplesRef.current.push(pct);
                setLevels((prev) => [...prev.slice(1), pct]);
              }
              rafRef.current = requestAnimationFrame(tick);
            };
            rafRef.current = requestAnimationFrame(tick);
          }
        } catch { /* visualizer optional */ }

        const mimeCandidates = [
          "audio/webm;codecs=opus",
          "audio/webm",
          "audio/mp4",
          "audio/ogg;codecs=opus",
        ];
        const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
        const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        recorderRef.current = rec;
        chunksRef.current = [];
        startedAtRef.current = Date.now();

        rec.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };
        rec.onstop = () => {
          stopTracks();
          if (cancelledRef.current || !alive) return;
          const durSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
          const type = rec.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunksRef.current, { type });
          if (!blob.size) {
            onError?.("Voice note was too short — try holding a moment longer.");
            onCancel();
            return;
          }
          // Downsample collected levels to BAR_COUNT waveform peaks
          const raw = samplesRef.current;
          const waveform = [];
          if (raw.length >= 4) {
            for (let i = 0; i < BAR_COUNT; i++) {
              const idx = Math.min(raw.length - 1, Math.floor((i / BAR_COUNT) * raw.length));
              waveform.push(raw[idx]);
            }
          }
          onSend({ blob, duration: durSec, waveform, mimeType: type });
        };

        rec.start(200);
      } catch (err) {
        if (!alive) return;
        const msg = err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError"
          ? "Microphone access was denied. Allow mic permission in your browser settings to send voice notes."
          : err?.name === "NotFoundError"
          ? "No microphone was found on this device."
          : "Could not start voice recording.";
        onError?.(msg);
        onCancel();
      }
    })();

    const timer = window.setInterval(() => {
      setElapsed((s) => {
        if (s + 1 >= MAX_RECORD_SECONDS) {
          finishSend();
          return MAX_RECORD_SECONDS;
        }
        return s + 1;
      });
    }, 1000);

    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("beforeunload", onUnload);
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try { recorderRef.current.stop(); } catch {}
      }
      stopTracks();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="ttdm-rec-bar" role="region" aria-label="Recording voice note">
      <button
        type="button"
        className="ttdm-rec-cancel"
        onClick={cancelRecording}
        aria-label="Cancel voice note"
        title="Cancel"
      >
        <Icon name="trash" size={17} />
      </button>
      <span className="ttdm-rec-dot" aria-hidden="true" />
      <span className="ttdm-rec-timer" aria-live="off">{formatVoiceTime(elapsed)}</span>
      <div className="ttdm-rec-bars" aria-hidden="true">
        {levels.map((lvl, i) => (
          <span key={i} className="ttdm-rec-bar-item" style={{ height: `${Math.max(18, lvl)}%` }} />
        ))}
      </div>
      <button
        type="button"
        className="ttdm-rec-send"
        disabled={stopping}
        onClick={finishSend}
        aria-label="Send voice note"
        title="Send voice note"
      >
        <Icon name="send" size={17} stroke={2.1} />
      </button>
    </div>
  );
}
