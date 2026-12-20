// Native TrenchTalk Group Chat Controls, Custom SVG Icons, and Real On-Chain SOL/USDC Send & Claim UI
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase.js";
import { getCachedProfile, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { openExternal } from "../native/openExternal.js";
import {
  SUPPORTED_ASSETS,
  assetMeta,
  cancelChatTransfer,
  claimChatTransfer,
  confirmOnChainChatTransfer,
  createOnChainChatTransfer,
  formatAssetAmount,
  subscribeChatTransfer,
} from "../wallet/chatTransferService.js";
import {
  USDC_MINT_ADDRESS,
  createWalletLinkSession,
  detectInjectedWallets,
  saveLinkedWallet,
  sendWithInjectedWallet,
  subscribeLinkedWallet,
  subscribeWalletLinkSession,
} from "../wallet/walletBridgeService.js";
import { loadPortfolio, makeConnection, parseAddress, shortAddress, solscanTx } from "../wallet/solanaService.js";
import TxSignBridgeModal from "../wallet/TxSignBridgeModal.jsx";

/* ======================== Custom TrenchTalk SVG Icons ======================== */
export function GroupSvg({ size = 20 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 19v-1.2a3.8 3.8 0 0 0-3.8-3.8H6.8A3.8 3.8 0 0 0 3 17.8V19" />
      <circle cx="9.5" cy="8.2" r="3.2" />
      <path d="M21 19v-1a3.2 3.2 0 0 0-2.4-3.1" />
      <path d="M15.4 5.3a3 3 0 0 1 0 5.8" />
    </svg>
  );
}

export function CrownSvg({ size = 14 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d="M3 18.5h18v2H3v-2Zm1.2-2.5L2.5 7.2l5.2 3.9L12 5l4.3 6.1 5.2-3.9L19.8 16H4.2Z" />
    </svg>
  );
}

export function KickSvg({ size = 15 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19" />
      <circle cx="9" cy="7.5" r="3.2" />
      <path d="M16.5 9.5l4.5 4.5M21 9.5l-4.5 4.5" />
    </svg>
  );
}

export function LeaveSvg({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  );
}

export function UserPlusSvg({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19" />
      <circle cx="9" cy="7.5" r="3.2" />
      <path d="M19 8v6M16 11h6" />
    </svg>
  );
}

export function SettingsSvg({ size = 17 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function MoneySvg({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" />
      <path d="M14.8 9.2c0-1.3-1.2-2.2-2.8-2.2s-2.8.9-2.8 2.2c0 1.4 1.1 1.9 2.8 2.3 1.7.4 2.9 1 2.9 2.4 0 1.4-1.3 2.3-2.9 2.3s-2.9-.9-2.9-2.3" />
      <path d="M12 5.4v1.5M12 17.1v1.5" />
    </svg>
  );
}

export function CheckCircleSvg({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8.5 12.2l2.3 2.3 4.8-5" />
    </svg>
  );
}

export function TrashSvg({ size = 15 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

/* ======================== Native TrenchTalk Group Badge ======================== */
export function NativeGroupBadge({ size = "md", name = "" }) {
  const initials = String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
  return (
    <span className={`ttdm-group-badge is-native${size === "large" ? " large" : ""}`} aria-hidden="true">
      {initials ? <span className="ttdm-group-initials">{initials}</span> : <GroupSvg size={size === "large" ? 30 : 20} />}
      <i className="ttdm-group-corner"><GroupSvg size={size === "large" ? 13 : 10} /></i>
    </span>
  );
}

/* ======================== Member Row Helper ======================== */
function MemberItem({ uid, isOwner, isMe, canKick, onKick, onOpenProfile }) {
  const live = useLiveProfile(uid, getCachedProfile(uid) || {});
  const name = live?.displayName || live?.username || "Member";
  const handle = live?.username ? `@${live.username}` : "";
  return (
    <div className="ttdm-member-row">
      <button type="button" className="ttdm-member-main" onClick={() => onOpenProfile?.(uid)}>
        <span className="ttdm-member-av">
          {live?.avatarUrl ? <img src={live.avatarUrl} alt="" /> : <span>{name[0]?.toUpperCase() || "M"}</span>}
        </span>
        <span className="ttdm-member-meta">
          <strong>
            {name}
            {isMe && <em className="ttdm-tag-you">You</em>}
            {isOwner && (
              <span className="ttdm-tag-owner" title="Group creator">
                <CrownSvg size={11} /> Owner
              </span>
            )}
          </strong>
          {handle && <small>{handle}</small>}
        </span>
      </button>
      {canKick && !isMe && (
        <button type="button" className="ttdm-member-kick" title={`Kick ${name}`} onClick={() => onKick(uid, name)}>
          <KickSvg size={14} />
          <span>Kick</span>
        </button>
      )}
    </div>
  );
}

/* ======================== Native Group Info & Management Modal ======================== */
export function GroupInfoModal({
  groupId,
  groupName,
  createdBy,
  members = [],
  me,
  myName,
  friends = [],
  onClose,
  onOpenProfile,
  onLeftOrDeleted,
}) {
  const isOwner = Boolean(createdBy && me?.uid === createdBy);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(groupName || "");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmState, setConfirmState] = useState(null); // { kind: 'kick'|'leave'|'delete', uid?, name? }

  useEffect(() => { setNameInput(groupName || ""); }, [groupName]);

  const addableFriends = useMemo(() => {
    const inGroup = new Set(members);
    const q = search.trim().toLowerCase();
    return friends
      .filter((f) => !f.isGroup && !inGroup.has(f.uid))
      .filter((f) => !q || `${f.displayName || ""} ${f.username || ""}`.toLowerCase().includes(q))
      .slice(0, 25);
  }, [friends, members, search]);

  async function postSystemNotice(text) {
    try {
      await addDoc(collection(db, "conversations", groupId, "messages"), {
        senderUid: me.uid,
        senderName: myName || "Member",
        senderAvatarUrl: "",
        text,
        type: "system",
        createdAt: serverTimestamp(),
        readBy: [me.uid],
      });
    } catch { /* non-fatal */ }
  }

  async function handleRename(e) {
    e.preventDefault();
    const next = nameInput.trim().slice(0, 60);
    if (!next || next === groupName || busy) { setEditingName(false); return; }
    setBusy(true); setErr("");
    try {
      await updateDoc(doc(db, "conversations", groupId), {
        name: next,
        lastMessage: `${myName} renamed the group to "${next}"`,
        updatedAt: serverTimestamp(),
      });
      const batch = writeBatch(db);
      members.forEach((uid) => {
        batch.set(doc(db, "users", uid, "conversations", groupId), {
          uid: groupId,
          displayName: next,
          conversationId: groupId,
          isGroup: true,
          memberCount: members.length,
          lastMessage: `${myName} renamed the group to "${next}"`,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      });
      await batch.commit();
      await postSystemNotice(`${myName} renamed the group to "${next}"`);
      setEditingName(false);
    } catch (e2) {
      setErr(e2?.message || "Could not rename group.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(friend) {
    if (busy || members.length >= 50) return;
    setBusy(true); setErr("");
    try {
      const nextMembers = [...new Set([...members, friend.uid])];
      const note = `${myName} added ${friend.displayName || friend.username || "a member"} to the group`;
      await updateDoc(doc(db, "conversations", groupId), {
        participants: nextMembers,
        lastMessage: note,
        updatedAt: serverTimestamp(),
      });
      const batch = writeBatch(db);
      nextMembers.forEach((uid) => {
        batch.set(doc(db, "users", uid, "conversations", groupId), {
          uid: groupId,
          displayName: groupName || "Group",
          username: "",
          avatarUrl: "",
          conversationId: groupId,
          isGroup: true,
          memberCount: nextMembers.length,
          lastMessage: note,
          updatedAt: serverTimestamp(),
          ...(uid === friend.uid ? { createdAt: serverTimestamp(), unreadCount: 1 } : {}),
        }, { merge: true });
      });
      await batch.commit();
      await postSystemNotice(note);
    } catch (e2) {
      setErr(e2?.message || "Could not add member.");
    } finally {
      setBusy(false);
    }
  }

  async function executeKick(targetUid, targetName) {
    setBusy(true); setErr("");
    try {
      const nextMembers = members.filter((u) => u !== targetUid);
      const note = `${myName} removed ${targetName} from the group`;
      await postSystemNotice(note);
      await updateDoc(doc(db, "conversations", groupId), {
        participants: nextMembers,
        lastMessage: note,
        updatedAt: serverTimestamp(),
      });
      const batch = writeBatch(db);
      batch.delete(doc(db, "users", targetUid, "conversations", groupId));
      nextMembers.forEach((uid) => {
        batch.set(doc(db, "users", uid, "conversations", groupId), {
          uid: groupId,
          conversationId: groupId,
          isGroup: true,
          memberCount: nextMembers.length,
          lastMessage: note,
          updatedAt: serverTimestamp(),
        }, { merge: true });
      });
      await batch.commit();
      setConfirmState(null);
    } catch (e2) {
      setErr(e2?.message || "Could not kick member.");
    } finally {
      setBusy(false);
    }
  }

  async function executeLeave() {
    setBusy(true); setErr("");
    try {
      const remaining = members.filter((u) => u !== me.uid);
      const note = `${myName} left the group`;
      if (remaining.length === 0) {
        await deleteDoc(doc(db, "users", me.uid, "conversations", groupId)).catch(() => {});
        if (isOwner) await deleteDoc(doc(db, "conversations", groupId)).catch(() => {});
      } else {
        await postSystemNotice(note);
        const updatePayload = {
          participants: remaining,
          lastMessage: note,
          updatedAt: serverTimestamp(),
        };
        if (isOwner) updatePayload.createdBy = remaining[0];
        await updateDoc(doc(db, "conversations", groupId), updatePayload);
        await deleteDoc(doc(db, "users", me.uid, "conversations", groupId));
        const batch = writeBatch(db);
        remaining.forEach((uid) => {
          batch.set(doc(db, "users", uid, "conversations", groupId), {
            uid: groupId,
            conversationId: groupId,
            isGroup: true,
            memberCount: remaining.length,
            lastMessage: note,
            updatedAt: serverTimestamp(),
          }, { merge: true });
        });
        await batch.commit().catch(() => {});
      }
      setConfirmState(null);
      onLeftOrDeleted?.();
      onClose();
    } catch (e2) {
      setErr(e2?.message || "Could not leave group.");
    } finally {
      setBusy(false);
    }
  }

  async function executeDeleteGroup() {
    if (!isOwner) return;
    setBusy(true); setErr("");
    try {
      const batch = writeBatch(db);
      members.forEach((uid) => batch.delete(doc(db, "users", uid, "conversations", groupId)));
      await batch.commit();
      await deleteDoc(doc(db, "conversations", groupId));
      setConfirmState(null);
      onLeftOrDeleted?.();
      onClose();
    } catch (e2) {
      setErr(e2?.message || "Could not delete group.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ttdm-gm-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="ttdm-gm ttdm-ginfo" role="dialog" aria-modal="true" aria-label="Group info">
        <div className="ttdm-gm-head">
          <div className="ttdm-gm-title">
            <span className="ttdm-gm-icon"><GroupSvg size={18} /></span>
            <div>
              <strong>Group Settings</strong>
              <small>{members.length} {members.length === 1 ? "member" : "members"}</small>
            </div>
          </div>
          <button type="button" className="ttdm-gm-x" aria-label="Close" onClick={onClose}>×</button>
        </div>

        <div className="ttdm-ginfo-hero">
          <NativeGroupBadge size="large" name={groupName} />
          {editingName ? (
            <form className="ttdm-ginfo-rename" onSubmit={handleRename}>
              <input value={nameInput} maxLength={60} onChange={(e) => setNameInput(e.target.value)} autoFocus />
              <button type="submit" disabled={busy || !nameInput.trim()}>Save</button>
              <button type="button" className="is-ghost" onClick={() => { setEditingName(false); setNameInput(groupName || ""); }}>Cancel</button>
            </form>
          ) : (
            <div className="ttdm-ginfo-name-row">
              <h3>{groupName || "Group chat"}</h3>
              {isOwner && (
                <button type="button" className="ttdm-ginfo-edit-btn" onClick={() => setEditingName(true)}>
                  Rename
                </button>
              )}
            </div>
          )}
          <span className="ttdm-ginfo-sub">
            {isOwner ? <><CrownSvg size={12} /> You created this group</> : "TrenchTalk Group Chat"}
          </span>
        </div>

        {err && <div className="ttdm-gm-err" role="alert">{err}</div>}

        {confirmState ? (
          <div className="ttdm-confirm-box">
            <h4>
              {confirmState.kind === "kick"
                ? `Remove ${confirmState.name}?`
                : confirmState.kind === "delete"
                ? "Delete this group?"
                : "Leave this group?"}
            </h4>
            <p>
              {confirmState.kind === "kick"
                ? "They will be removed from this group and will no longer see new messages."
                : confirmState.kind === "delete"
                ? "This removes the group for all members permanently."
                : isOwner && members.length > 1
                ? "Ownership will automatically transfer to the next member in the group."
                : "You will no longer receive messages from this group."}
            </p>
            <div className="ttdm-confirm-actions">
              <button type="button" className="ttdm-btn-ghost" disabled={busy} onClick={() => setConfirmState(null)}>Cancel</button>
              <button
                type="button"
                className="ttdm-btn-danger"
                disabled={busy}
                onClick={() => {
                  if (confirmState.kind === "kick") executeKick(confirmState.uid, confirmState.name);
                  else if (confirmState.kind === "delete") executeDeleteGroup();
                  else executeLeave();
                }}
              >
                {busy ? "Working…" : confirmState.kind === "kick" ? "Kick member" : confirmState.kind === "delete" ? "Delete group" : "Leave group"}
              </button>
            </div>
          </div>
        ) : (
          <>
            {isOwner && (
              <div className="ttdm-ginfo-section">
                <button type="button" className="ttdm-ginfo-add-toggle" onClick={() => setAdding((v) => !v)}>
                  <UserPlusSvg size={16} />
                  <span>{adding ? "Hide add members" : "Add members"}</span>
                </button>
                {adding && (
                  <div className="ttdm-ginfo-add-box">
                    <input
                      className="ttdm-gm-input"
                      placeholder="Search friends to add…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <div className="ttdm-gm-list ttdm-ginfo-add-list">
                      {addableFriends.map((f) => (
                        <button type="button" key={f.uid} className="ttdm-gm-row" disabled={busy} onClick={() => handleAddMember(f)}>
                          <span className="ttdm-member-av">{f.avatarUrl ? <img src={f.avatarUrl} alt="" /> : <span>{(f.displayName || "M")[0].toUpperCase()}</span>}</span>
                          <span><b>{f.displayName || "Member"}</b>{f.username && <small> @{f.username}</small>}</span>
                          <span className="ttdm-add-pill">+ Add</span>
                        </button>
                      ))}
                      {addableFriends.length === 0 && <p className="ttdm-gm-empty">No more friends available to add.</p>}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="ttdm-ginfo-members">
              <div className="ttdm-ginfo-label">MEMBERS · {members.length}</div>
              <div className="ttdm-ginfo-list">
                {members.map((uid) => (
                  <MemberItem
                    key={uid}
                    uid={uid}
                    isOwner={uid === createdBy}
                    isMe={uid === me?.uid}
                    canKick={isOwner}
                    onKick={(targetUid, targetName) => setConfirmState({ kind: "kick", uid: targetUid, name: targetName })}
                    onOpenProfile={(u) => { onClose(); onOpenProfile?.(u); }}
                  />
                ))}
              </div>
            </div>

            <div className="ttdm-ginfo-footer">
              <button type="button" className="ttdm-btn-leave" disabled={busy} onClick={() => setConfirmState({ kind: "leave" })}>
                <LeaveSvg size={15} />
                <span>Leave group</span>
              </button>
              {isOwner && (
                <button type="button" className="ttdm-btn-delete-group" disabled={busy} onClick={() => setConfirmState({ kind: "delete" })}>
                  <TrashSvg size={15} />
                  <span>Delete group</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ======================== Inline Quick Wallet Link (Browser Bridge + Phone QR) ======================== */
function QuickWalletLinkBox({ uid, onConnected, heading = "Connect your Solana wallet" }) {
  const [injected] = useState(() => detectInjectedWallets());
  const [session, setSession] = useState(null);
  const [qrUrl, setQrUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!uid || injected.length > 0) return undefined;
    let alive = true;
    let unsub = () => {};
    (async () => {
      try {
        const s = await createWalletLinkSession(uid);
        if (!alive) return;
        setSession(s);
        const qr = await QRCode.toDataURL(s.phantomQrUrl, { margin: 2, width: 176 });
        if (alive) setQrUrl(qr);
        unsub = subscribeWalletLinkSession(s.sessionId, (d) => {
          if (alive && d?.status === "connected" && d.address) {
            onConnected?.({ address: d.address, provider: d.provider || "Phantom" });
          }
        });
      } catch (e) {
        if (alive) setErr(e?.message || "Could not start wallet link.");
      }
    })();
    return () => { alive = false; unsub(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  async function connectExtension(item) {
    setBusy(true); setErr("");
    try {
      const res = await item.provider.connect();
      const pub = res?.publicKey || item.provider.publicKey;
      const address = pub?.toBase58?.();
      if (!address) throw new Error("Wallet did not return an address.");
      await saveLinkedWallet(uid, { address, provider: item.name });
      onConnected?.({ address, provider: item.name });
    } catch (e) {
      setErr(e?.message || "Connection cancelled.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ttdm-pay-link-box">
      <strong>{heading}</strong>
      {injected.length > 0 ? (
        <div className="ttdm-pay-link-btns">
          {injected.map((w) => (
            <button key={w.name} type="button" className="ttdm-gm-go" disabled={busy} onClick={() => connectExtension(w)}>
              {busy ? "Connecting…" : `Connect ${w.name}`}
            </button>
          ))}
        </div>
      ) : (
        <>
          <p className="ttdm-pay-link-sub">Approve in your browser where Phantom is installed, or scan with your phone camera.</p>
          {session && (
            <button type="button" className="ttdm-gm-go" onClick={() => openExternal(session.bridgeUrl)}>
              Open in Browser (Phantom / Solflare) ↗
            </button>
          )}
          {qrUrl && (
            <div className="ttdm-pay-link-qr">
              <img src={qrUrl} alt="Scan with phone camera to open Phantom" width={160} height={160} />
              <small>Scan with normal phone camera → Phantom</small>
            </div>
          )}
        </>
      )}
      {err && <div className="ttdm-gm-err">{err}</div>}
    </div>
  );
}

/* ======================== Send Money via Chat Modal (Real On-Chain SOL & USDC) ======================== */
export function SendMoneyModal({
  me,
  myName,
  myAvatar,
  conversationId,
  isGroup,
  peerUid,
  peerName,
  groupMembers = [],
  onClose,
  onSent,
}) {
  const [linked, setLinked] = useState({ address: "", provider: "" });
  const [balances, setBalances] = useState({ SOL: null, USDC: null });
  const [asset, setAsset] = useState("SOL");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [targetUid, setTargetUid] = useState(isGroup ? "" : peerUid);
  const [busy, setBusy] = useState(false);
  const [stepMsg, setStepMsg] = useState("");
  const [err, setErr] = useState("");
  const [pendingBridge, setPendingBridge] = useState(null); // { transferId, escrowAddress, feeBufferSol, asset, amount, note, recipientUid, recipientName }

  useEffect(() => subscribeLinkedWallet(me?.uid, setLinked), [me?.uid]);

  // Also detect active injected wallet address if not yet saved
  const injectedWallets = useMemo(() => detectInjectedWallets(), []);
  const activeAddress = linked.address || injectedWallets[0]?.provider?.publicKey?.toBase58?.() || "";

  useEffect(() => {
    let alive = true;
    if (!activeAddress) { setBalances({ SOL: null, USDC: null }); return () => { alive = false; }; }
    const pub = parseAddress(activeAddress);
    if (!pub) return () => { alive = false; };
    loadPortfolio(makeConnection(), pub)
      .then((p) => {
        if (!alive) return;
        const usdc = p.tokens.find((t) => t.mint === USDC_MINT_ADDRESS);
        setBalances({ SOL: p.sol?.uiAmount || 0, USDC: usdc?.uiAmount || 0 });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [activeAddress]);

  const balance = balances[asset];
  const presets = asset === "SOL" ? [0.05, 0.1, 0.5, 1] : [5, 10, 25, 50];
  const otherMembers = useMemo(
    () => groupMembers.filter((u) => u !== me?.uid).map((u) => ({ uid: u, ...(getCachedProfile(u) || {}) })),
    [groupMembers, me?.uid]
  );

  const recipientName = useMemo(() => {
    if (!isGroup) return peerName || "Member";
    if (!targetUid) return "Anyone in group";
    const found = otherMembers.find((m) => m.uid === targetUid);
    return found?.displayName || found?.username || "Member";
  }, [isGroup, peerName, targetUid, otherMembers]);

  async function finalizeAfterFunding(meta, fundingSignature) {
    setStepMsg("Confirming on Solana…");
    const res = await confirmOnChainChatTransfer({
      transferId: meta.transferId,
      fundingSignature,
      senderUid: me.uid,
      senderName: myName,
      senderAvatarUrl: myAvatar,
      recipientUid: meta.recipientUid,
      recipientName: meta.recipientName,
      conversationId,
      asset: meta.asset,
      amount: meta.amount,
      note: meta.note,
    });
    onSent?.(res);
    onClose();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) { setErr("Enter a valid amount."); return; }
    if (balance != null && num > balance + 1e-9) { setErr(`Insufficient ${asset} balance in your wallet.`); return; }
    setBusy(true); setErr(""); setStepMsg("Creating secure escrow…");
    try {
      const recUid = isGroup ? (targetUid || null) : peerUid;
      const created = await createOnChainChatTransfer({
        senderName: myName,
        senderAvatarUrl: myAvatar,
        senderWallet: activeAddress,
        recipientUid: recUid,
        recipientName,
        conversationId,
        isGroup,
        asset,
        amount: num,
        note,
      });

      const meta = {
        transferId: created.transferId,
        escrowAddress: created.escrowAddress,
        feeBufferSol: created.feeBufferSol,
        asset,
        amount: num,
        note,
        recipientUid: recUid,
        recipientName,
      };

      const injected = detectInjectedWallets()[0];
      if (injected) {
        setStepMsg(`Approve in ${injected.name}…`);
        const { signature, address } = await sendWithInjectedWallet({
          provider: injected.provider,
          asset,
          amount: num,
          toAddress: created.escrowAddress,
          feeBufferSol: created.feeBufferSol,
        });
        if (!linked.address && address) {
          saveLinkedWallet(me.uid, { address, provider: injected.name }).catch(() => {});
        }
        await finalizeAfterFunding(meta, signature);
      } else {
        // PC app or browser without extension -> open Wallet Bridge signing modal
        setPendingBridge(meta);
        setBusy(false);
        setStepMsg("");
      }
    } catch (e2) {
      setErr(e2?.message || "Could not send transfer.");
      setBusy(false);
      setStepMsg("");
    }
  }

  if (pendingBridge) {
    return (
      <TxSignBridgeModal
        uid={me?.uid}
        asset={pendingBridge.asset}
        amount={pendingBridge.amount}
        toAddress={pendingBridge.escrowAddress}
        feeBufferSol={pendingBridge.feeBufferSol}
        purpose="chat_transfer"
        note={pendingBridge.note}
        title={`Send ${pendingBridge.amount} ${pendingBridge.asset}`}
        subtitle="Approve this on-chain transfer in Phantom to drop it in chat."
        onConfirmed={async (sig) => {
          setPendingBridge(null);
          setBusy(true);
          try {
            await finalizeAfterFunding(pendingBridge, sig);
          } catch (e2) {
            setErr(e2?.message || "Funding sent, but confirmation timed out. Try again.");
            setBusy(false);
          }
        }}
        onClose={() => setPendingBridge(null)}
      />
    );
  }

  return (
    <div className="ttdm-gm-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="ttdm-gm ttdm-pay-modal" role="dialog" aria-modal="true" aria-label="Send money" onSubmit={handleSubmit}>
        <div className="ttdm-gm-head">
          <div className="ttdm-gm-title">
            <span className="ttdm-gm-icon is-lime"><MoneySvg size={18} /></span>
            <div>
              <strong>Send Crypto</strong>
              <small>Real on-chain SOL or USDC from your wallet</small>
            </div>
          </div>
          <button type="button" className="ttdm-gm-x" aria-label="Close" onClick={onClose}>×</button>
        </div>

        {activeAddress ? (
          <div className="ttdm-pay-wallet-pill">
            <span className="ttdm-pay-wallet-dot" />
            <span>{linked.provider || injectedWallets[0]?.name || "Solana"} · {shortAddress(activeAddress, 5)}</span>
          </div>
        ) : (
          <QuickWalletLinkBox
            uid={me?.uid}
            heading="Link your Solana wallet to send"
            onConnected={(w) => setLinked(w)}
          />
        )}

        <div className="ttdm-pay-assets" role="radiogroup" aria-label="Select asset">
          {SUPPORTED_ASSETS.map((a) => {
            const bal = balances[a.id];
            return (
              <button
                type="button"
                key={a.id}
                className={`ttdm-pay-asset ${asset === a.id ? "is-active" : ""}`}
                onClick={() => { setAsset(a.id); setErr(""); }}
              >
                <span className="ttdm-pay-asset-sym">{a.symbol}</span>
                <small>{bal == null ? "—" : `${formatAssetAmount(bal, a.id)} ${a.symbol}`}</small>
              </button>
            );
          })}
        </div>

        {isGroup && (
          <label className="ttdm-pay-field">
            <span>Recipient</span>
            <select value={targetUid} onChange={(e) => setTargetUid(e.target.value)}>
              <option value="">Anyone in group (first to claim)</option>
              {otherMembers.map((m) => (
                <option key={m.uid} value={m.uid}>{m.displayName || m.username || m.uid.slice(0, 8)}</option>
              ))}
            </select>
          </label>
        )}

        <label className="ttdm-pay-field">
          <span>
            Amount ({asset})
            <em>{balance != null ? `Wallet: ${formatAssetAmount(balance, asset)} ${asset}` : "On-chain"}</em>
          </span>
          <div className="ttdm-pay-amount-wrap">
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="0.00"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setErr(""); }}
              autoFocus
            />
            {balance != null && balance > 0 && (
              <button
                type="button"
                className="ttdm-pay-max"
                onClick={() => setAmount(String(asset === "SOL" ? Math.max(0, +(balance - 0.002).toFixed(4)) : +balance.toFixed(2)))}
              >
                MAX
              </button>
            )}
          </div>
        </label>

        <div className="ttdm-pay-presets">
          {presets.map((p) => (
            <button type="button" key={p} onClick={() => { setAmount(String(p)); setErr(""); }}>
              {asset === "USDC" ? `$${p}` : `${p} SOL`}
            </button>
          ))}
        </div>

        <label className="ttdm-pay-field">
          <span>Note (optional)</span>
          <input
            type="text"
            maxLength={120}
            placeholder="Coffee, alpha tip, split bill…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>

        {err && <div className="ttdm-gm-err" role="alert">{err}</div>}

        <div className="ttdm-gm-foot">
          <button type="button" className="ttdm-btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="ttdm-gm-go" disabled={busy || !amount || Number(amount) <= 0}>
            {busy ? (stepMsg || "Sending…") : `Send ${amount ? formatAssetAmount(amount, asset) : ""} ${asset}`}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ======================== In-Chat Real On-Chain Money Transfer Card ======================== */
export function TransferCard({ message, mine, meUid, myName, onToast }) {
  const [transfer, setTransfer] = useState(null);
  const [linked, setLinked] = useState({ address: "", provider: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [needWalletMode, setNeedWalletMode] = useState(null); // "claim" | "cancel" | null

  useEffect(() => {
    if (!message?.transferId) return undefined;
    return subscribeChatTransfer(message.transferId, setTransfer);
  }, [message?.transferId]);

  useEffect(() => subscribeLinkedWallet(meUid, setLinked), [meUid]);

  const asset = transfer?.asset || message.transferAsset || "SOL";
  const amount = transfer?.amount ?? message.transferAmount ?? 0;
  const note = transfer?.note ?? message.transferNote ?? "";
  const status = transfer?.status || "pending";
  const meta = assetMeta(asset);
  const txSig = transfer?.claimSignature || transfer?.refundSignature || transfer?.fundingSignature || "";

  const canClaim =
    status === "pending" &&
    !mine &&
    (!transfer?.recipientUid || transfer.recipientUid === meUid);

  const canCancel = status === "pending" && mine;

  async function runClaim(destAddress) {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const res = await claimChatTransfer({
        transferId: message.transferId,
        claimerName: myName,
        destinationAddress: destAddress,
      });
      onToast?.(`Claimed +${formatAssetAmount(res.amount, res.asset)} ${res.asset} straight to your Solana wallet!`);
    } catch (e) {
      setErr(e?.message || "Could not claim transfer.");
    } finally {
      setBusy(false);
    }
  }

  async function runCancel(refundAddress) {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const res = await cancelChatTransfer({
        transferId: message.transferId,
        refundAddress,
      });
      onToast?.(`Refunded ${formatAssetAmount(res.amount, res.asset)} ${res.asset} on-chain to your wallet.`);
    } catch (e) {
      setErr(e?.message || "Could not refund transfer.");
    } finally {
      setBusy(false);
    }
  }

  function onClaimClick() {
    const addr = linked.address || detectInjectedWallets()[0]?.provider?.publicKey?.toBase58?.() || "";
    if (!addr) { setNeedWalletMode("claim"); return; }
    runClaim(addr);
  }

  function onCancelClick() {
    const addr = linked.address || transfer?.senderWallet || detectInjectedWallets()[0]?.provider?.publicKey?.toBase58?.() || "";
    if (!addr) { setNeedWalletMode("cancel"); return; }
    runCancel(addr);
  }

  return (
    <div className={`ttdm-transfer-card is-${status} ${mine ? "is-mine" : ""}`}>
      <div className="ttdm-transfer-top">
        <span className="ttdm-transfer-badge">
          <MoneySvg size={14} />
          <span>ON-CHAIN SOLANA</span>
        </span>
        <span className={`ttdm-transfer-status is-${status}`}>
          {status === "claimed" ? <><CheckCircleSvg size={12} /> Claimed</> : status === "cancelled" ? "Refunded" : status === "claiming" ? "Claiming…" : "Ready to claim"}
        </span>
      </div>

      <div className="ttdm-transfer-amt">
        <strong>{formatAssetAmount(amount, asset)}</strong>
        <span>{meta.symbol}</span>
      </div>

      {note && <p className="ttdm-transfer-note">“{note}”</p>}

      <div className="ttdm-transfer-meta">
        {status === "claimed"
          ? `Claimed by ${transfer?.claimedBy === meUid ? "you" : (transfer?.claimedByName || "recipient")} · Sent on-chain`
          : status === "cancelled"
          ? "Refunded on-chain to sender's wallet"
          : transfer?.recipientUid
          ? `For ${transfer.recipientUid === meUid ? "you" : (transfer.recipientName || "recipient")}`
          : "Open drop · First member to claim receives funds"}
      </div>

      {txSig && (
        <a className="ttdm-transfer-solscan" href={solscanTx(txSig)} target="_blank" rel="noopener noreferrer">
          View on Solscan ↗
        </a>
      )}

      {err && <div className="ttdm-transfer-err">{err}</div>}

      {needWalletMode && (
        <div style={{ marginTop: 6 }}>
          <QuickWalletLinkBox
            uid={meUid}
            heading={needWalletMode === "claim" ? "Connect wallet to claim" : "Connect wallet for refund"}
            onConnected={(w) => {
              setLinked(w);
              const mode = needWalletMode;
              setNeedWalletMode(null);
              if (mode === "claim") runClaim(w.address);
              else runCancel(w.address);
            }}
          />
        </div>
      )}

      {canClaim && !needWalletMode && (
        <button type="button" className="ttdm-transfer-claim" disabled={busy} onClick={onClaimClick}>
          {busy ? "Sweeping to wallet…" : `Claim ${formatAssetAmount(amount, asset)} ${meta.symbol} to Wallet`}
        </button>
      )}

      {canCancel && !needWalletMode && (
        <button type="button" className="ttdm-transfer-cancel" disabled={busy} onClick={onCancelClick}>
          {busy ? "Refunding on-chain…" : "Cancel & Refund"}
        </button>
      )}
    </div>
  );
}
