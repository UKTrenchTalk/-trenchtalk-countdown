// Real 1:1 WebRTC P2P Voice & Video Calling with Firestore signaling under socialCalls/{callId}.
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { db } from "../firebase.js";
import { friendlyMediaError } from "./socialCounts.js";

export const ICE_CONFIG = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    { urls: ["stun:stun2.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
  ],
  iceCandidatePoolSize: 4,
};

// Synthesized Web Audio tones (ringtone, connect chime, end chime) — zero external files, respects mute flag.
let ringTimer = 0;
let ringCtx = null;

function playSynthNotes(notes, volume = 0.055) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    let maxEnd = 0;
    notes.forEach(({ freq, delay = 0, dur = 0.34, type = "sine" }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const t0 = now + delay;
      const t1 = t0 + dur;
      maxEnd = Math.max(maxEnd, delay + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.03);
    });
    window.setTimeout(() => { try { ctx.close().catch(() => {}); } catch {} }, Math.ceil((maxEnd + 0.15) * 1000));
  } catch { /* autoplay blocked */ }
}

function playChimePair() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!ringCtx || ringCtx.state === "closed") ringCtx = new AudioCtx();
    if (ringCtx.state === "suspended") ringCtx.resume().catch(() => {});
    const now = ringCtx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((freq, i) => {
      const osc = ringCtx.createOscillator();
      const gain = ringCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.22 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.22 + 0.42);
      osc.connect(gain);
      gain.connect(ringCtx.destination);
      osc.start(now + i * 0.22);
      osc.stop(now + i * 0.22 + 0.45);
    });
  } catch { /* autoplay blocked */ }
}

export function playConnectChime(muted = false) {
  if (muted) return;
  playSynthNotes([
    { freq: 440, delay: 0, dur: 0.16 },
    { freq: 587.33, delay: 0.11, dur: 0.24 },
  ], 0.05);
}

export function playEndChime(muted = false) {
  if (muted) return;
  playSynthNotes([
    { freq: 440, delay: 0, dur: 0.16 },
    { freq: 329.63, delay: 0.12, dur: 0.26 },
  ], 0.045);
}

export function startRingtone(muted = false) {
  stopRingtone();
  if (muted) return;
  playChimePair();
  ringTimer = window.setInterval(playChimePair, 2600);
}

export function stopRingtone() {
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = 0;
  }
  try {
    if (ringCtx && ringCtx.state !== "closed") {
      ringCtx.close().catch(() => {});
    }
  } catch {}
  ringCtx = null;
}

export async function sampleConnectionStats(pc) {
  if (!pc || pc.connectionState === "closed") return null;
  try {
    const stats = await pc.getStats();
    let rttMs = null;
    stats.forEach((report) => {
      if (report.type === "candidate-pair" && (report.nominated || report.state === "succeeded")) {
        if (typeof report.currentRoundTripTime === "number" && Number.isFinite(report.currentRoundTripTime)) {
          rttMs = Math.max(1, Math.round(report.currentRoundTripTime * 1000));
        }
      }
    });
    if (rttMs === null) return null;
    const quality = rttMs < 80 ? "excellent" : rttMs < 180 ? "good" : rttMs < 320 ? "fair" : "poor";
    return { rttMs, quality };
  } catch {
    return null;
  }
}

export function stopStream(stream) {
  if (!stream) return;
  stream.getTracks().forEach((t) => {
    try { t.stop(); } catch {}
  });
}

export async function acquireCallMedia(mode) {
  const wantVideo = mode === "video";
  if (!navigator?.mediaDevices?.getUserMedia) {
    throw new Error(friendlyMediaError(null, wantVideo));
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: wantVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false,
    });
  } catch (err) {
    throw new Error(friendlyMediaError(err, wantVideo));
  }
}

export async function declineCall(callId, uid) {
  if (!callId) return;
  try {
    await updateDoc(doc(db, "socialCalls", callId), {
      status: "declined",
      endedBy: uid || "",
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {}
}

export async function endCallDoc(callId, uid, status = "ended") {
  if (!callId) return;
  try {
    await updateDoc(doc(db, "socialCalls", callId), {
      status,
      endedBy: uid || "",
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {}
}

export function createCallSession({
  callId,
  role, // "caller" | "callee"
  mode,
  localStream,
  onRemoteStream,
  onConnectionState,
  onCallUpdate,
}) {
  const pc = new RTCPeerConnection(ICE_CONFIG);
  const remoteStream = new MediaStream();
  const pendingIce = [];
  let remoteDescSet = false;
  let closed = false;
  const unsubs = [];

  if (localStream) {
    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  }

  pc.ontrack = (event) => {
    const tracks = event.streams?.[0]?.getTracks() || [event.track];
    tracks.forEach((t) => {
      if (!remoteStream.getTracks().some((x) => x.id === t.id)) {
        remoteStream.addTrack(t);
      }
    });
    onRemoteStream?.(remoteStream);
  };

  pc.onconnectionstatechange = () => {
    onConnectionState?.(pc.connectionState);
  };

  const callRef = doc(db, "socialCalls", callId);
  const localCandCol = collection(callRef, role === "caller" ? "offerCandidates" : "answerCandidates");
  const remoteCandCol = collection(callRef, role === "caller" ? "answerCandidates" : "offerCandidates");

  pc.onicecandidate = (event) => {
    if (!event.candidate || closed) return;
    addDoc(localCandCol, event.candidate.toJSON()).catch(() => {});
  };

  const flushIce = async () => {
    while (pendingIce.length && remoteDescSet && !closed) {
      const c = pendingIce.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {}
    }
  };

  const listenRemoteCandidates = () => {
    const unsub = onSnapshot(remoteCandCol, (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== "added" || closed) return;
        const data = change.doc.data();
        if (!data) return;
        if (remoteDescSet) {
          pc.addIceCandidate(new RTCIceCandidate(data)).catch(() => {});
        } else {
          pendingIce.push(data);
        }
      });
    }, () => {});
    unsubs.push(unsub);
  };

  const startCaller = async ({ caller, callee }) => {
    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: mode === "video",
    });
    await pc.setLocalDescription(offer);
    if (closed) return;

    await setDoc(callRef, {
      callerUid: caller.uid,
      callerName: caller.name || caller.username || "Member",
      callerUsername: caller.username || "",
      callerAvatarUrl: caller.avatarUrl || "",
      calleeUid: callee.uid,
      calleeName: callee.name || callee.username || "Member",
      calleeUsername: callee.username || "",
      calleeAvatarUrl: callee.avatarUrl || "",
      mode,
      status: "ringing",
      offer: { type: offer.type, sdp: offer.sdp },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (closed) return;
    listenRemoteCandidates();

    const unsubDoc = onSnapshot(callRef, async (snap) => {
      if (closed || !snap.exists()) return;
      const data = snap.data({ serverTimestamps: "estimate" });
      onCallUpdate?.(data);
      if (!pc.currentRemoteDescription && data.answer?.sdp) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          remoteDescSet = true;
          await flushIce();
        } catch {}
      }
    }, () => {});
    unsubs.push(unsubDoc);
  };

  const startCallee = async (initialDoc) => {
    if (!initialDoc?.offer?.sdp) throw new Error("Missing call offer.");
    await pc.setRemoteDescription(new RTCSessionDescription(initialDoc.offer));
    remoteDescSet = true;
    await flushIce();

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    await updateDoc(callRef, {
      answer: { type: answer.type, sdp: answer.sdp },
      status: "accepted",
      updatedAt: serverTimestamp(),
    });

    if (closed) return;
    listenRemoteCandidates();

    const unsubDoc = onSnapshot(callRef, (snap) => {
      if (closed || !snap.exists()) return;
      onCallUpdate?.(snap.data({ serverTimestamps: "estimate" }));
    }, () => {});
    unsubs.push(unsubDoc);
  };

  const replaceVideoTrack = async (newTrack) => {
    const sender = pc.getSenders().find((s) => s.track?.kind === "video");
    if (sender) {
      await sender.replaceTrack(newTrack || null);
      return true;
    }
    if (newTrack && localStream) {
      pc.addTrack(newTrack, localStream);
      return true;
    }
    return false;
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    unsubs.forEach((u) => { try { u(); } catch {} });
    unsubs.length = 0;
    try {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
    } catch {}
    stopStream(remoteStream);
  };

  return {
    pc,
    remoteStream,
    startCaller,
    startCallee,
    replaceVideoTrack,
    cleanup,
  };
}
