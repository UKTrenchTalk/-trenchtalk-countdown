// WebRTC Live Streams (broadcaster -> viewers) backed by Firestore (liveStreams).
// Supports 5 distinct livestream types: trading, irl, alpha, audio, screen.
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../firebase.js";
import { ICE_CONFIG, stopStream } from "./webrtcCalls.js";
import { friendlyMediaError } from "./socialCounts.js";

export const STREAM_TYPES = [
  {
    id: "trading",
    label: "Trading / Chart Desk",
    short: "Trading",
    icon: "trending",
    desc: "Screen share + optional cam PiP + pinned coin ticker & CA pill",
    needsScreen: true,
    allowCam: true,
    allowCoin: true,
    allowCallout: false,
  },
  {
    id: "irl",
    label: "IRL / Facecam",
    short: "IRL",
    icon: "video",
    desc: "Direct camera + mic broadcast",
    needsScreen: false,
    allowCam: true,
    allowCoin: false,
    allowCallout: false,
  },
  {
    id: "alpha",
    label: "Alpha / Raid Call",
    short: "Alpha",
    icon: "sparkle",
    desc: "Screen/cam + pinned callout banner & copyable contract address",
    needsScreen: true,
    allowCam: true,
    allowCoin: true,
    allowCallout: true,
  },
  {
    id: "audio",
    label: "Audio Space / Podcast",
    short: "Audio",
    icon: "mic",
    desc: "Mic-only stage with live Web Audio waveform",
    needsScreen: false,
    allowCam: false,
    allowCoin: true,
    allowCallout: true,
  },
  {
    id: "screen",
    label: "Watch Party / Screen",
    short: "Screen",
    icon: "screenShare",
    desc: "Full-bleed screen share + mic commentary",
    needsScreen: true,
    allowCam: false,
    allowCoin: false,
    allowCallout: false,
  },
];

export const STREAM_TYPE_MAP = Object.fromEntries(STREAM_TYPES.map((t) => [t.id, t]));
export const STREAM_REACTIONS = ["🔥", "🚀", "💚", "😂", "💎"];

export function watchActiveStreams(onChange) {
  const q = query(collection(db, "liveStreams"), where("status", "==", "live"));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      onChange(rows);
    },
    (err) => {
      console.warn("Could not watch liveStreams:", err);
      onChange([]);
    }
  );
}

export async function acquireBroadcastMedia(type) {
  const meta = STREAM_TYPE_MAP[type] || STREAM_TYPE_MAP.irl;
  let mainStream = null;
  let pipStream = null;
  let warning = "";

  try {
    if (meta.id === "audio") {
      mainStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      return { mainStream, pipStream: null, warning };
    }

    if (meta.id === "irl") {
      mainStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
      });
      return { mainStream, pipStream: null, warning };
    }

    // Screen-first types: trading, alpha, screen
    let micTrack = null;
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      micTrack = mic.getAudioTracks()[0] || null;
    } catch {
      warning = "Mic unavailable — streaming without microphone audio.";
    }

    if (navigator?.mediaDevices?.getDisplayMedia) {
      try {
        const display = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: meta.id === "screen",
        });
        mainStream = new MediaStream();
        display.getVideoTracks().forEach((t) => mainStream.addTrack(t));
        const sysAudio = display.getAudioTracks()[0];
        if (micTrack) mainStream.addTrack(micTrack);
        else if (sysAudio) mainStream.addTrack(sysAudio);
        return { mainStream, pipStream: null, warning };
      } catch {
        warning = "Screen share was skipped — falling back to camera/mic.";
      }
    }

    // Fallback to camera + mic (or mic only)
    try {
      mainStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: meta.allowCam ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
    } catch {
      if (micTrack) {
        mainStream = new MediaStream([micTrack]);
      } else {
        throw new Error(friendlyMediaError(null, meta.allowCam));
      }
    }
    return { mainStream, pipStream, warning };
  } catch (err) {
    throw new Error(friendlyMediaError(err, meta.id !== "audio"));
  }
}

export async function createLiveStreamDoc({
  host,
  title,
  type,
  description = "",
  coinTicker = "",
  contractAddress = "",
  calloutText = "",
}) {
  const cleanTicker = String(coinTicker || "").trim().replace(/^\$+/, "").toUpperCase().slice(0, 12);
  const cleanCa = String(contractAddress || "").trim().slice(0, 80);
  const ref = await addDoc(collection(db, "liveStreams"), {
    title: String(title || "Live on TrenchTalk").trim().slice(0, 90),
    type: STREAM_TYPE_MAP[type] ? type : "irl",
    description: String(description || "").trim().slice(0, 240),
    coinTicker: cleanTicker,
    contractAddress: cleanCa,
    calloutText: String(calloutText || "").trim().slice(0, 140),
    hostUid: host.uid,
    hostName: host.name || host.username || "Member",
    hostUsername: host.username || "",
    hostAvatarUrl: host.avatarUrl || "",
    status: "live",
    viewerCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateLiveStreamMeta(streamId, patch = {}) {
  if (!streamId) return;
  const clean = {};
  if (typeof patch.calloutText === "string") clean.calloutText = patch.calloutText.trim().slice(0, 140);
  if (typeof patch.coinTicker === "string") clean.coinTicker = patch.coinTicker.trim().replace(/^\$+/, "").toUpperCase().slice(0, 12);
  if (typeof patch.contractAddress === "string") clean.contractAddress = patch.contractAddress.trim().slice(0, 80);
  if (typeof patch.title === "string" && patch.title.trim()) clean.title = patch.title.trim().slice(0, 90);
  if (patch.activePoll === null || (patch.activePoll && typeof patch.activePoll === "object")) {
    clean.activePoll = patch.activePoll;
  }
  if (patch.pinnedMessage === null || (patch.pinnedMessage && typeof patch.pinnedMessage === "object")) {
    clean.pinnedMessage = patch.pinnedMessage;
  }
  if (typeof patch.slowModeSec === "number" && [0, 5, 15].includes(patch.slowModeSec)) {
    clean.slowModeSec = patch.slowModeSec;
  }
  if (patch.mutedUids && typeof patch.mutedUids === "object") {
    clean.mutedUids = patch.mutedUids;
  }
  try {
    await updateDoc(doc(db, "liveStreams", streamId), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
  } catch {}
}

export async function deleteStreamMessage(streamId, msgId) {
  if (!streamId || !msgId) return;
  try {
    await deleteDoc(doc(db, "liveStreams", streamId, "messages", msgId));
  } catch {}
}

export function watchStreamViewers(streamId, onChange) {
  if (!streamId) return () => {};
  return onSnapshot(
    collection(db, "liveStreams", streamId, "viewers"),
    (snap) => {
      const list = snap.docs.map((d) => ({
        uid: d.id,
        ...d.data({ serverTimestamps: "estimate" }),
      }));
      onChange(list);
    },
    () => onChange([])
  );
}

export function watchStreamPollVotes(streamId, onChange) {
  if (!streamId) return () => {};
  return onSnapshot(
    collection(db, "liveStreams", streamId, "pollVotes"),
    (snap) => {
      const list = snap.docs.map((d) => ({
        uid: d.id,
        ...d.data({ serverTimestamps: "estimate" }),
      }));
      onChange(list);
    },
    () => onChange([])
  );
}

export async function voteStreamPoll(streamId, user, pollId, optionIndex) {
  if (!streamId || !user?.uid || !pollId || typeof optionIndex !== "number") return;
  await setDoc(doc(db, "liveStreams", streamId, "pollVotes", user.uid), {
    uid: user.uid,
    pollId: String(pollId),
    optionIndex,
    createdAt: serverTimestamp(),
  });
}

export async function endLiveStreamDoc(streamId) {
  if (!streamId) return;
  try {
    await updateDoc(doc(db, "liveStreams", streamId), {
      status: "ended",
      viewerCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {}
}

export async function sendStreamMessage(streamId, user, text) {
  const body = String(text || "").trim().slice(0, 360);
  if (!streamId || !user?.uid || !body) return;
  await addDoc(collection(db, "liveStreams", streamId, "messages"), {
    uid: user.uid,
    name: user.name || user.username || "Member",
    username: user.username || "",
    avatarUrl: user.avatarUrl || "",
    text: body,
    createdAt: serverTimestamp(),
  });
}

export function watchStreamMessages(streamId, onChange) {
  if (!streamId) return () => {};
  const q = query(collection(db, "liveStreams", streamId, "messages"), orderBy("createdAt", "asc"));
  return onSnapshot(
    q,
    (snap) => {
      onChange(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).slice(-150));
    },
    () => onChange([])
  );
}

export async function sendStreamReaction(streamId, user, emoji) {
  if (!streamId || !user?.uid || !STREAM_REACTIONS.includes(emoji)) return;
  await addDoc(collection(db, "liveStreams", streamId, "reactions"), {
    uid: user.uid,
    emoji,
    createdAt: serverTimestamp(),
  });
}

export function watchStreamReactions(streamId, onReaction) {
  if (!streamId) return () => {};
  const q = query(collection(db, "liveStreams", streamId, "reactions"), orderBy("createdAt", "desc"));
  const startedAt = Date.now() - 2500;
  const seen = new Set();
  return onSnapshot(
    q,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== "added" || seen.has(change.doc.id)) return;
        seen.add(change.doc.id);
        const data = change.doc.data({ serverTimestamps: "estimate" });
        const ts = data.createdAt?.toMillis?.() || Date.now();
        if (ts >= startedAt) onReaction({ id: change.doc.id, emoji: data.emoji });
      });
    },
    () => {}
  );
}

export function createBroadcasterSession({ streamId, hostUid, mainStream, onViewerCount }) {
  const streamRef = doc(db, "liveStreams", streamId);
  const viewersRef = collection(streamRef, "viewers");
  const signalsRef = collection(streamRef, "signals");
  const peerMap = new Map(); // viewerUid -> { pc, pendingIce, remoteDescSet }
  const seenSignals = new Set();
  let closed = false;
  const unsubs = [];

  const sendSignal = (toUid, kind, payload) => {
    if (closed) return;
    addDoc(signalsRef, {
      fromUid: hostUid,
      toUid,
      kind,
      payload: JSON.stringify(payload),
      createdAt: serverTimestamp(),
    }).catch(() => {});
  };

  const dropViewer = (viewerUid) => {
    const entry = peerMap.get(viewerUid);
    if (entry) {
      try {
        entry.pc.ontrack = null;
        entry.pc.onicecandidate = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.close();
      } catch {}
      peerMap.delete(viewerUid);
    }
  };

  const offerViewer = async (viewerUid) => {
    if (closed || viewerUid === hostUid) return;
    dropViewer(viewerUid);
    const pc = new RTCPeerConnection(ICE_CONFIG);
    const entry = { pc, pendingIce: [], remoteDescSet: false };
    peerMap.set(viewerUid, entry);

    if (mainStream) {
      mainStream.getTracks().forEach((t) => pc.addTrack(t, mainStream));
    }

    pc.onicecandidate = (event) => {
      if (!event.candidate || closed) return;
      sendSignal(viewerUid, "ice", event.candidate.toJSON());
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        dropViewer(viewerUid);
      }
    };

    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
      await pc.setLocalDescription(offer);
      if (closed) return;
      sendSignal(viewerUid, "offer", { type: offer.type, sdp: offer.sdp });
    } catch {}
  };

  const start = () => {
    unsubs.push(
      onSnapshot(viewersRef, (snap) => {
        if (closed) return;
        const count = snap.size;
        onViewerCount?.(count);
        updateDoc(streamRef, { viewerCount: count, updatedAt: serverTimestamp() }).catch(() => {});
        const activeIds = new Set(snap.docs.map((d) => d.id));
        for (const vid of Array.from(peerMap.keys())) {
          if (!activeIds.has(vid)) dropViewer(vid);
        }
      }, () => {})
    );

    unsubs.push(
      onSnapshot(query(signalsRef, where("toUid", "==", hostUid)), (snap) => {
        snap.docChanges().forEach(async (change) => {
          if (change.type !== "added" || closed || seenSignals.has(change.doc.id)) return;
          seenSignals.add(change.doc.id);
          const data = change.doc.data();
          const fromUid = data.fromUid;
          if (!fromUid || fromUid === hostUid) return;

          if (data.kind === "join") {
            offerViewer(fromUid);
          } else {
            const entry = peerMap.get(fromUid);
            if (!entry) return;
            let payload = null;
            try { payload = JSON.parse(data.payload || "null"); } catch { return; }
            if (data.kind === "answer" && payload && !entry.pc.currentRemoteDescription) {
              await entry.pc.setRemoteDescription(new RTCSessionDescription(payload)).catch(() => {});
              entry.remoteDescSet = true;
              while (entry.pendingIce.length) {
                await entry.pc.addIceCandidate(new RTCIceCandidate(entry.pendingIce.shift())).catch(() => {});
              }
            } else if (data.kind === "ice" && payload) {
              if (entry.remoteDescSet) {
                await entry.pc.addIceCandidate(new RTCIceCandidate(payload)).catch(() => {});
              } else {
                entry.pendingIce.push(payload);
              }
            }
          }
          deleteDoc(doc(signalsRef, change.doc.id)).catch(() => {});
        });
      }, () => {})
    );
  };

  const replaceVideoTrack = async (newTrack) => {
    for (const entry of peerMap.values()) {
      const sender = entry.pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) {
        await sender.replaceTrack(newTrack || null).catch(() => {});
      }
    }
  };

  const stop = async () => {
    if (closed) return;
    closed = true;
    unsubs.forEach((u) => { try { u(); } catch {} });
    unsubs.length = 0;
    for (const vid of Array.from(peerMap.keys())) dropViewer(vid);
    await endLiveStreamDoc(streamId);
  };

  return { start, replaceVideoTrack, stop };
}

export function createViewerSession({
  streamId,
  viewer,
  hostUid,
  onRemoteStream,
  onStreamEnded,
  onViewerCount,
}) {
  const streamRef = doc(db, "liveStreams", streamId);
  const viewerDoc = doc(streamRef, "viewers", viewer.uid);
  const signalsRef = collection(streamRef, "signals");
  const pc = new RTCPeerConnection(ICE_CONFIG);
  const remoteStream = new MediaStream();
  const pendingIce = [];
  const seenSignals = new Set();
  let remoteDescSet = false;
  let closed = false;
  const unsubs = [];

  pc.ontrack = (event) => {
    const tracks = event.streams?.[0]?.getTracks() || [event.track];
    tracks.forEach((t) => {
      if (!remoteStream.getTracks().some((x) => x.id === t.id)) remoteStream.addTrack(t);
    });
    onRemoteStream?.(remoteStream);
  };

  pc.onicecandidate = (event) => {
    if (!event.candidate || closed) return;
    addDoc(signalsRef, {
      fromUid: viewer.uid,
      toUid: hostUid,
      kind: "ice",
      payload: JSON.stringify(event.candidate.toJSON()),
      createdAt: serverTimestamp(),
    }).catch(() => {});
  };

  const join = async () => {
    await setDoc(viewerDoc, {
      uid: viewer.uid,
      name: viewer.name || viewer.username || "Viewer",
      joinedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    if (closed) {
      deleteDoc(viewerDoc).catch(() => {});
      return;
    }

    unsubs.push(
      onSnapshot(streamRef, (snap) => {
        if (closed) return;
        if (!snap.exists() || snap.data()?.status === "ended") {
          onStreamEnded?.();
        } else {
          onViewerCount?.(Number(snap.data()?.viewerCount) || 0);
        }
      }, () => {})
    );

    unsubs.push(
      onSnapshot(query(signalsRef, where("toUid", "==", viewer.uid)), (snap) => {
        snap.docChanges().forEach(async (change) => {
          if (change.type !== "added" || closed || seenSignals.has(change.doc.id)) return;
          seenSignals.add(change.doc.id);
          const data = change.doc.data();
          if (data.fromUid !== hostUid) return;
          let payload = null;
          try { payload = JSON.parse(data.payload || "null"); } catch { return; }

          try {
            if (data.kind === "offer" && payload) {
              await pc.setRemoteDescription(new RTCSessionDescription(payload));
              remoteDescSet = true;
              while (pendingIce.length) {
                await pc.addIceCandidate(new RTCIceCandidate(pendingIce.shift())).catch(() => {});
              }
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await addDoc(signalsRef, {
                fromUid: viewer.uid,
                toUid: hostUid,
                kind: "answer",
                payload: JSON.stringify({ type: answer.type, sdp: answer.sdp }),
                createdAt: serverTimestamp(),
              });
            } else if (data.kind === "ice" && payload) {
              if (remoteDescSet) {
                await pc.addIceCandidate(new RTCIceCandidate(payload)).catch(() => {});
              } else {
                pendingIce.push(payload);
              }
            }
          } catch {}
          deleteDoc(doc(signalsRef, change.doc.id)).catch(() => {});
        });
      }, () => {})
    );

    await addDoc(signalsRef, {
      fromUid: viewer.uid,
      toUid: hostUid,
      kind: "join",
      payload: "{}",
      createdAt: serverTimestamp(),
    });
  };

  const leave = async () => {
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
    try { await deleteDoc(viewerDoc); } catch {}
  };

  return { join, leave };
}
