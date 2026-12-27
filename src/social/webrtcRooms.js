// Multi-peer WebRTC Public Voice & Video Rooms backed by Firestore (socialRooms).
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

export const ROOM_TAGS = ["Trading", "Alpha", "Chill", "Dev", "Community"];
export const ROOM_FILTERS = ["All", "Trading", "Alpha", "Chill", "Video", "Community"];
export const ROOM_REACTIONS = ["🔥", "👏", "❤️", "😂", "🚀"];

export const SOUNDBOARD_SFX = [
  { id: "applause", label: "Applause", emoji: "👏" },
  { id: "ding", label: "Ding", emoji: "🔔" },
  { id: "bullish", label: "Bullish", emoji: "📈" },
  { id: "airhorn", label: "Airhorn", emoji: "📯" },
];

let sharedSfxCtx = null;
function getSfxCtx() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedSfxCtx || sharedSfxCtx.state === "closed") {
    sharedSfxCtx = new Ctx();
  }
  if (sharedSfxCtx.state === "suspended") {
    sharedSfxCtx.resume().catch(() => {});
  }
  return sharedSfxCtx;
}

// Synthesized Web Audio soundboard effects — zero external files, subtle room volume
export function playSoundboardSfx(sfxId) {
  try {
    const ctx = getSfxCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (sfxId === "ding") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1046.5, now);
      osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.08);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.58);
      return;
    }

    if (sfxId === "bullish") {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.07;
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.12, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      });
      return;
    }

    if (sfxId === "airhorn") {
      [0, 0.14, 0.28].forEach((offset, idx) => {
        const dur = idx === 2 ? 0.34 : 0.1;
        const start = now + offset;
        [440, 554.37, 659.25].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.001, start);
          gain.gain.linearRampToValueAtTime(0.045, start + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
          osc.connect(gain).connect(ctx.destination);
          osc.start(start);
          osc.stop(start + dur + 0.02);
        });
      });
      return;
    }

    if (sfxId === "applause") {
      for (let i = 0; i < 8; i++) {
        const start = now + i * 0.065 + (Math.random() * 0.02);
        const bufSize = Math.floor(ctx.sampleRate * 0.055);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let s = 0; s < bufSize; s++) {
          data[s] = (Math.random() * 2 - 1) * Math.exp(-s / (bufSize * 0.35));
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 1100 + Math.random() * 700;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.09, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06);
        src.connect(filter).connect(gain).connect(ctx.destination);
        src.start(start);
      }
    }
  } catch {}
}

export function watchOpenRooms(onChange) {
  const q = query(collection(db, "socialRooms"), where("status", "==", "open"));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
        .sort((a, b) => {
          const at = a.createdAt?.toMillis?.() || 0;
          const bt = b.createdAt?.toMillis?.() || 0;
          return bt - at;
        });
      onChange(rows);
    },
    (err) => {
      console.warn("Could not watch socialRooms:", err);
      onChange([]);
    }
  );
}

export async function createSocialRoom({
  host,
  title,
  type = "voice",
  tag = "Chill",
  coinTicker = "",
  topic = "",
  pinnedCa = "",
  stageLocked = false,
}) {
  const cleanTicker = String(coinTicker || "").trim().replace(/^\$+/, "").toUpperCase().slice(0, 12);
  const cleanTopic = String(topic || "").trim().slice(0, 140);
  const cleanCa = String(pinnedCa || "").trim().slice(0, 64);
  const ref = await addDoc(collection(db, "socialRooms"), {
    title: String(title || "Untitled room").trim().slice(0, 80),
    type: type === "video" ? "video" : "voice",
    tag: ROOM_TAGS.includes(tag) ? tag : "Chill",
    coinTicker: cleanTicker,
    topic: cleanTopic,
    pinnedCa: cleanCa,
    stageLocked: Boolean(stageLocked),
    coHostUids: [],
    activePoll: null,
    hostUid: host.uid,
    hostName: host.name || host.username || "Member",
    hostUsername: host.username || "",
    hostAvatarUrl: host.avatarUrl || "",
    status: "open",
    participantCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateRoomMeta(roomId, patch) {
  if (!roomId || !patch) return;
  await updateDoc(doc(db, "socialRooms", roomId), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function promoteCoHost(roomId, currentCoHosts = [], targetUid) {
  if (!roomId || !targetUid) return;
  const next = Array.from(new Set([...(Array.isArray(currentCoHosts) ? currentCoHosts : []), targetUid]));
  await updateDoc(doc(db, "socialRooms", roomId), {
    coHostUids: next,
    updatedAt: serverTimestamp(),
  });
  await updateDoc(doc(db, "socialRooms", roomId, "participants", targetUid), {
    role: "speaker",
    handRaised: false,
    lastSeenAt: serverTimestamp(),
  }).catch(() => {});
}

export async function demoteCoHost(roomId, currentCoHosts = [], targetUid) {
  if (!roomId || !targetUid) return;
  const next = (Array.isArray(currentCoHosts) ? currentCoHosts : []).filter((u) => u !== targetUid);
  await updateDoc(doc(db, "socialRooms", roomId), {
    coHostUids: next,
    updatedAt: serverTimestamp(),
  });
}

export async function muteParticipant(roomId, targetUid, muted = true) {
  if (!roomId || !targetUid) return;
  await updateDoc(doc(db, "socialRooms", roomId, "participants", targetUid), {
    muted: Boolean(muted),
    forceMutedAt: muted ? Date.now() : 0,
    lastSeenAt: serverTimestamp(),
  }).catch(() => {});
}

export async function muteAllSpeakers(roomId, participants = [], hostUid = "") {
  if (!roomId) return;
  const targets = participants.filter((p) => p.uid && p.uid !== hostUid && p.role !== "listener" && !p.muted);
  await Promise.all(
    targets.map((p) =>
      updateDoc(doc(db, "socialRooms", roomId, "participants", p.uid), {
        muted: true,
        forceMutedAt: Date.now(),
        lastSeenAt: serverTimestamp(),
      }).catch(() => {})
    )
  );
}

export async function createRoomPoll(roomId, { question, options, createdBy }) {
  const cleanQ = String(question || "").trim().slice(0, 120);
  const cleanOpts = (Array.isArray(options) ? options : [])
    .map((o) => String(o || "").trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 4);
  if (!roomId || !cleanQ || cleanOpts.length < 2) return null;
  const poll = {
    id: `poll_${Date.now()}`,
    question: cleanQ,
    options: cleanOpts,
    createdBy: createdBy || "Host",
    createdAt: Date.now(),
  };
  await updateDoc(doc(db, "socialRooms", roomId), {
    activePoll: poll,
    updatedAt: serverTimestamp(),
  });
  return poll;
}

export async function endRoomPoll(roomId) {
  if (!roomId) return;
  await updateDoc(doc(db, "socialRooms", roomId), {
    activePoll: null,
    updatedAt: serverTimestamp(),
  });
}

export async function voteRoomPoll(roomId, pollId, uid, optionIndex) {
  if (!roomId || !pollId || !uid || optionIndex < 0 || optionIndex > 3) return;
  await setDoc(doc(db, "socialRooms", roomId, "pollVotes", uid), {
    pollId,
    uid,
    optionIndex,
    votedAt: serverTimestamp(),
  });
}

export function watchRoomPollVotes(roomId, onChange) {
  if (!roomId) return () => {};
  return onSnapshot(
    collection(db, "socialRooms", roomId, "pollVotes"),
    (snap) => {
      onChange(snap.docs.map((d) => ({ uid: d.id, ...d.data() })));
    },
    () => onChange([])
  );
}

export async function sendRoomSfx(roomId, sfxId, byName) {
  if (!roomId || !sfxId) return;
  try {
    await updateDoc(doc(db, "socialRooms", roomId), {
      lastSfx: { id: sfxId, by: byName || "Member", at: Date.now() },
      updatedAt: serverTimestamp(),
    });
  } catch {}
}

export async function endSocialRoom(roomId) {
  if (!roomId) return;
  try {
    await updateDoc(doc(db, "socialRooms", roomId), {
      status: "ended",
      participantCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {}
}

export async function sendRoomMessage(roomId, user, text) {
  const body = String(text || "").trim().slice(0, 400);
  if (!roomId || !user?.uid || !body) return;
  await addDoc(collection(db, "socialRooms", roomId, "messages"), {
    uid: user.uid,
    name: user.name || user.username || "Member",
    username: user.username || "",
    avatarUrl: user.avatarUrl || "",
    text: body,
    createdAt: serverTimestamp(),
  });
}

export function watchRoomMessages(roomId, onChange) {
  if (!roomId) return () => {};
  const q = query(collection(db, "socialRooms", roomId, "messages"), orderBy("createdAt", "asc"));
  return onSnapshot(
    q,
    (snap) => {
      onChange(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).slice(-150));
    },
    () => onChange([])
  );
}

export async function acquireRoomMedia(type = "voice") {
  const wantVideo = type === "video";
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: wantVideo ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" } : false,
    });
  } catch (err) {
    if (wantVideo) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch (audioErr) {
        throw new Error(friendlyMediaError(audioErr, false));
      }
    }
    throw new Error(friendlyMediaError(err, false));
  }
}

export function createRoomSession({
  roomId,
  user,
  roomType = "voice",
  isHost = false,
  initialRole = null,
  initialMuted = false,
  localStream,
  onParticipants,
  onRemoteStreams,
  onRoomUpdate,
  onRoomEnded,
}) {
  const roomRef = doc(db, "socialRooms", roomId);
  const partsRef = collection(db, "socialRooms", roomId, "participants");
  const myPartRef = doc(partsRef, user.uid);
  const signalsRef = collection(db, "socialRooms", roomId, "signals");

  const peers = new Map();
  const remoteStreams = new Map();
  const seenSignals = new Set();
  let unsubs = [];
  let closed = false;

  const emitStreams = () => {
    onRemoteStreams?.(new Map(remoteStreams));
  };

  const sendSignal = (toUid, kind, payload) => {
    if (closed) return;
    addDoc(signalsRef, {
      fromUid: user.uid,
      toUid,
      kind,
      payload,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  };

  const destroyPeer = (peerUid) => {
    const entry = peers.get(peerUid);
    if (entry) {
      try {
        entry.pc.ontrack = null;
        entry.pc.onicecandidate = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.close();
      } catch {}
      stopStream(entry.stream);
      peers.delete(peerUid);
    }
    if (remoteStreams.has(peerUid)) {
      remoteStreams.delete(peerUid);
      emitStreams();
    }
  };

  const ensurePeer = (peerUid) => {
    const existing = peers.get(peerUid);
    if (existing) return existing;

    const pc = new RTCPeerConnection(ICE_CONFIG);
    const stream = new MediaStream();
    const entry = { pc, stream, pendingIce: [], remoteDescSet: false };
    peers.set(peerUid, entry);

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    pc.ontrack = (event) => {
      const tracks = event.streams?.[0]?.getTracks() || [event.track];
      tracks.forEach((t) => {
        if (!stream.getTracks().some((x) => x.id === t.id)) stream.addTrack(t);
      });
      remoteStreams.set(peerUid, stream);
      emitStreams();
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || closed) return;
      sendSignal(peerUid, "ice", event.candidate.toJSON());
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        destroyPeer(peerUid);
      }
    };

    return entry;
  };

  const initiateOffer = async (peerUid) => {
    const entry = ensurePeer(peerUid);
    if (entry.pc.signalingState !== "stable" || entry.pc.localDescription) return;
    try {
      const offer = await entry.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await entry.pc.setLocalDescription(offer);
      if (closed) return;
      sendSignal(peerUid, "offer", { type: offer.type, sdp: offer.sdp });
    } catch {}
  };

  const handleSignal = async (id, data) => {
    if (closed || seenSignals.has(id) || data.toUid !== user.uid || data.fromUid === user.uid) return;
    seenSignals.add(id);
    const peerUid = data.fromUid;
    const entry = ensurePeer(peerUid);

    try {
      if (data.kind === "offer") {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(data.payload));
        entry.remoteDescSet = true;
        for (const cand of entry.pendingIce.splice(0)) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        sendSignal(peerUid, "answer", { type: answer.type, sdp: answer.sdp });
      } else if (data.kind === "answer") {
        if (!entry.pc.currentRemoteDescription) {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(data.payload));
          entry.remoteDescSet = true;
          for (const cand of entry.pendingIce.splice(0)) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
        }
      } else if (data.kind === "ice") {
        if (entry.remoteDescSet) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(data.payload)).catch(() => {});
        } else {
          entry.pendingIce.push(data.payload);
        }
      }
    } catch {}

    deleteDoc(doc(signalsRef, id)).catch(() => {});
  };

  const join = async () => {
    const resolvedRole = initialRole || (isHost ? "host" : "speaker");
    await setDoc(myPartRef, {
      uid: user.uid,
      name: user.name || user.username || "Member",
      username: user.username || "",
      avatarUrl: user.avatarUrl || "",
      role: resolvedRole,
      muted: Boolean(initialMuted),
      cameraOn: roomType === "video" && Boolean(localStream?.getVideoTracks().some((t) => t.enabled)),
      screenSharing: false,
      handRaised: false,
      joinedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    if (closed) {
      deleteDoc(myPartRef).catch(() => {});
      return;
    }

    unsubs.push(
      onSnapshot(roomRef, (snap) => {
        if (!snap.exists() || snap.data()?.status === "ended") {
          onRoomEnded?.();
        } else {
          onRoomUpdate?.({ id: snap.id, ...snap.data({ serverTimestamps: "estimate" }) });
        }
      }, () => {})
    );

    unsubs.push(
      onSnapshot(partsRef, (snap) => {
        const list = snap.docs
          .map((d) => ({ uid: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
          .sort((a, b) => {
            if (a.role === "host") return -1;
            if (b.role === "host") return 1;
            return (a.joinedAt?.toMillis?.() || 0) - (b.joinedAt?.toMillis?.() || 0);
          });
        onParticipants?.(list);

        if (isHost && !closed) {
          updateDoc(roomRef, { participantCount: list.length, updatedAt: serverTimestamp() }).catch(() => {});
        }

        const activeUids = new Set(list.map((p) => p.uid));
        for (const peerUid of Array.from(peers.keys())) {
          if (!activeUids.has(peerUid)) destroyPeer(peerUid);
        }

        for (const p of list) {
          if (p.uid === user.uid) continue;
          if (user.uid < p.uid && !peers.has(p.uid)) {
            initiateOffer(p.uid);
          }
        }
      }, () => {})
    );

    const sigQ = query(signalsRef, where("toUid", "==", user.uid));
    unsubs.push(
      onSnapshot(sigQ, (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === "added") {
            handleSignal(change.doc.id, change.doc.data());
          }
        });
      }, () => {})
    );
  };

  const updateSelf = (patch) => {
    if (closed) return Promise.resolve();
    return updateDoc(myPartRef, { ...patch, lastSeenAt: serverTimestamp() }).catch(() => {});
  };

  const updateParticipantRole = (targetUid, role, canModerate = isHost) => {
    if (closed || !canModerate || !targetUid) return Promise.resolve();
    const nextRole = role === "speaker" ? "speaker" : "listener";
    return updateDoc(doc(partsRef, targetUid), {
      role: nextRole,
      handRaised: false,
      ...(nextRole === "listener" ? { muted: true, cameraOn: false, screenSharing: false } : {}),
      lastSeenAt: serverTimestamp(),
    }).catch(() => {});
  };

  const replaceVideoTrack = async (newTrack) => {
    for (const entry of peers.values()) {
      const sender = entry.pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) {
        await sender.replaceTrack(newTrack || null).catch(() => {});
      } else if (newTrack && localStream) {
        try {
          entry.pc.addTrack(newTrack, localStream);
          if (entry.pc.signalingState === "stable") {
            const offer = await entry.pc.createOffer();
            await entry.pc.setLocalDescription(offer);
            for (const [uid, e] of peers.entries()) {
              if (e === entry) sendSignal(uid, "offer", { type: offer.type, sdp: offer.sdp });
            }
          }
        } catch {}
      }
    }
  };

  const leave = async ({ endForAll = false } = {}) => {
    if (closed) return;
    closed = true;
    unsubs.forEach((u) => { try { u(); } catch {} });
    unsubs = [];
    for (const uid of Array.from(peers.keys())) destroyPeer(uid);
    try { await deleteDoc(myPartRef); } catch {}
    if (endForAll && isHost) {
      await endSocialRoom(roomId);
    }
  };

  return { join, updateSelf, updateParticipantRole, replaceVideoTrack, leave };
}
