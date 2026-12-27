// Lightweight Social Hub watchers (kept tiny so initial App.jsx boot stays lean).
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase.js";

export const SOCIAL_HUB_PAGES = ["messages", "communities", "live", "rooms"];

export const SOCIAL_HUB_ITEMS = [
  { id: "messages", icon: "mail", label: "Messages", shortLabel: "Messages" },
  { id: "communities", icon: "users", label: "Communities", shortLabel: "Communities" },
  { id: "live", icon: "live", label: "Live Streams", shortLabel: "Live" },
  { id: "rooms", icon: "headphones", label: "Voice Rooms", shortLabel: "Rooms" },
];

export const CALL_FRESH_MS = 90_000;

export function toMs(val) {
  if (!val) return 0;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (typeof val.seconds === "number") return val.seconds * 1000;
  const d = new Date(val).getTime();
  return Number.isNaN(d) ? 0 : d;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function watchLiveCounts(onChange) {
  let liveCount = 0;
  let roomCount = 0;
  let prevLive = -1;
  let prevRoom = -1;
  const emit = () => {
    if (liveCount === prevLive && roomCount === prevRoom) return;
    prevLive = liveCount;
    prevRoom = roomCount;
    onChange({ liveCount, roomCount });
  };

  const unsubLive = onSnapshot(
    query(collection(db, "liveStreams"), where("status", "==", "live")),
    (snap) => {
      liveCount = snap.size;
      emit();
    },
    () => {
      liveCount = 0;
      emit();
    }
  );

  const unsubRooms = onSnapshot(
    query(collection(db, "socialRooms"), where("status", "==", "open")),
    (snap) => {
      roomCount = snap.size;
      emit();
    },
    () => {
      roomCount = 0;
      emit();
    }
  );

  return () => {
    unsubLive();
    unsubRooms();
  };
}

export function watchIncomingCalls(uid, onCall) {
  if (!uid) {
    onCall(null);
    return () => {};
  }
  const q = query(
    collection(db, "socialCalls"),
    where("calleeUid", "==", uid),
    where("status", "==", "ringing")
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const fresh = snap.docs
        .map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
        .filter((c) => {
          const ts = toMs(c.createdAt);
          return !ts || now - ts < CALL_FRESH_MS;
        })
        .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
      onCall(fresh[0] || null);
    },
    () => onCall(null)
  );
}

// Shared Web Audio API speaking-level analyser (used by Calls, Voice Rooms, and Audio Space streams).
export function createAudioLevelMonitor(stream, onLevel) {
  if (!stream || !stream.getAudioTracks().length) return () => {};
  let raf = 0;
  let ctx = null;
  let source = null;
  let stopped = false;

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return () => {};
    ctx = new AudioCtx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let lastEmit = 0;

    const tick = (ts) => {
      if (stopped) return;
      if (ts - lastEmit >= 75) {
        lastEmit = ts;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        const bins = Math.min(data.length, 32);
        for (let i = 0; i < bins; i++) sum += data[i];
        const level = Math.min(1, sum / (bins * 140));
        onLevel(level);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  } catch {
    try { source?.disconnect(); } catch {}
    try { ctx?.close?.().catch?.(() => {}); } catch {}
    return () => {};
  }

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    try { source?.disconnect(); } catch {}
    try { ctx?.close?.().catch?.(() => {}); } catch {}
  };
}

export function friendlyMediaError(err, wantVideo = false) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return wantVideo
      ? "Camera or microphone permission was denied. Allow access in your browser/app settings and try again."
      : "Microphone permission was denied. Allow microphone access in your browser/app settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return wantVideo
      ? "No camera or microphone was found on this device."
      : "No microphone was found on this device.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your microphone or camera is busy in another app.";
  }
  if (name === "AbortError") {
    return "Capture was cancelled.";
  }
  if (!navigator?.mediaDevices?.getUserMedia) {
    return "Calling requires a secure (HTTPS or localhost) browser context.";
  }
  return err?.message || "Could not access audio/video device.";
}
