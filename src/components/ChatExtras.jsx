// Native TrenchTalk Group Chat Controls, Custom SVG Icons, and Send & Claim Money via Chat UI
import { useEffect, useMemo, useState } from "react";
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
import {
  SUPPORTED_ASSETS,
  assetMeta,
  cancelChatTransfer,
  claimChatTransfer,
  formatAssetAmount,
  sendChatTransfer,
  subscribeChatTransfer,
  subscribeWalletBalance,
} from "../wallet/chatTransferService.js";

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

/* ======================== Send Money via Chat Modal ======================== */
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
  const [wallet, setWallet] = useState({ balances: { SOL: 0, USDC: 0, TRENCH: 100 }, ready: false });
  const [asset, setAsset] = useState("TRENCH");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [targetUid, setTargetUid] = useState(isGroup ? "" : peerUid);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => subscribeWalletBalance(me?.uid, setWallet), [me?.uid]);

  const balance = Number(wallet.balances?.[asset] || 0);
  const presets = asset === "SOL" ? [0.05, 0.1, 0.5, 1] : asset === "USDC" ? [5, 10, 25, 50] : [5, 10, 25, 50];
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

  async function handleSubmit(e) {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) { setErr("Enter a valid amount."); return; }
    if (num > balance + 1e-9) { setErr(`Insufficient ${asset} balance.`); return; }
    setBusy(true); setErr("");
    try {
      const res = await sendChatTransfer({
        senderUid: me.uid,
        senderName: myName,
        senderAvatarUrl: myAvatar,
        recipientUid: isGroup ? (targetUid || null) : peerUid,
        recipientName,
        conversationId,
        isGroup,
        asset,
        amount: num,
        note,
      });
      onSent?.(res);
      onClose();
    } catch (e2) {
      setErr(e2?.message || "Could not send transfer.");
      setBusy(false);
    }
  }

  return (
    <div className="ttdm-gm-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="ttdm-gm ttdm-pay-modal" role="dialog" aria-modal="true" aria-label="Send money" onSubmit={handleSubmit}>
        <div className="ttdm-gm-head">
          <div className="ttdm-gm-title">
            <span className="ttdm-gm-icon is-lime"><MoneySvg size={18} /></span>
            <div>
              <strong>Send Money</strong>
              <small>Instant claim into TrenchTalk Wallet</small>
            </div>
          </div>
          <button type="button" className="ttdm-gm-x" aria-label="Close" onClick={onClose}>×</button>
        </div>

        <div className="ttdm-pay-assets" role="radiogroup" aria-label="Select asset">
          {SUPPORTED_ASSETS.map((a) => {
            const bal = Number(wallet.balances?.[a.id] || 0);
            return (
              <button
                type="button"
                key={a.id}
                className={`ttdm-pay-asset ${asset === a.id ? "is-active" : ""}`}
                onClick={() => { setAsset(a.id); setErr(""); }}
              >
                <span className="ttdm-pay-asset-sym">{a.symbol}</span>
                <small>{formatAssetAmount(bal, a.id)}</small>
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
            <em>Available: {formatAssetAmount(balance, asset)} {asset}</em>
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
            <button type="button" className="ttdm-pay-max" onClick={() => setAmount(String(balance))}>MAX</button>
          </div>
        </label>

        <div className="ttdm-pay-presets">
          {presets.map((p) => (
            <button type="button" key={p} onClick={() => { setAmount(String(p)); setErr(""); }}>
              {p} {asset}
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
            {busy ? "Sending…" : `Send ${amount ? formatAssetAmount(amount, asset) : ""} ${asset}`}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ======================== In-Chat Money Transfer Card ======================== */
export function TransferCard({ message, mine, meUid, myName, onToast }) {
  const [transfer, setTransfer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!message?.transferId) return undefined;
    return subscribeChatTransfer(message.transferId, setTransfer);
  }, [message?.transferId]);

  const asset = transfer?.asset || message.transferAsset || "TRENCH";
  const amount = transfer?.amount ?? message.transferAmount ?? 0;
  const note = transfer?.note ?? message.transferNote ?? "";
  const status = transfer?.status || "pending";
  const meta = assetMeta(asset);

  const canClaim =
    status === "pending" &&
    !mine &&
    (!transfer?.recipientUid || transfer.recipientUid === meUid);

  const canCancel = status === "pending" && mine;

  async function onClaim() {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const res = await claimChatTransfer({ transferId: message.transferId, claimerUid: meUid, claimerName: myName });
      onToast?.(`Claimed +${formatAssetAmount(res.amount, res.asset)} ${res.asset} into your TrenchTalk Wallet!`);
    } catch (e) {
      setErr(e?.message || "Could not claim transfer.");
    } finally {
      setBusy(false);
    }
  }

  async function onCancel() {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const res = await cancelChatTransfer({ transferId: message.transferId, senderUid: meUid });
      onToast?.(`Refunded ${formatAssetAmount(res.amount, res.asset)} ${res.asset} back to your wallet.`);
    } catch (e) {
      setErr(e?.message || "Could not cancel transfer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`ttdm-transfer-card is-${status} ${mine ? "is-mine" : ""}`}>
      <div className="ttdm-transfer-top">
        <span className="ttdm-transfer-badge">
          <MoneySvg size={14} />
          <span>TRENCHTALK PAY</span>
        </span>
        <span className={`ttdm-transfer-status is-${status}`}>
          {status === "claimed" ? <><CheckCircleSvg size={12} /> Claimed</> : status === "cancelled" ? "Cancelled" : "Pending"}
        </span>
      </div>

      <div className="ttdm-transfer-amt">
        <strong>{formatAssetAmount(amount, asset)}</strong>
        <span>{meta.symbol}</span>
      </div>

      {note && <p className="ttdm-transfer-note">“{note}”</p>}

      <div className="ttdm-transfer-meta">
        {status === "claimed"
          ? `Claimed by ${transfer?.claimedBy === meUid ? "you" : (transfer?.claimedByName || "recipient")} · Added to wallet`
          : status === "cancelled"
          ? "Refunded to sender's wallet"
          : transfer?.recipientUid
          ? `For ${transfer.recipientUid === meUid ? "you" : (transfer.recipientName || "recipient")}`
          : "Open drop · First member to claim receives funds"}
      </div>

      {err && <div className="ttdm-transfer-err">{err}</div>}

      {canClaim && (
        <button type="button" className="ttdm-transfer-claim" disabled={busy} onClick={onClaim}>
          {busy ? "Claiming…" : `Claim ${formatAssetAmount(amount, asset)} ${meta.symbol} into Wallet`}
        </button>
      )}

      {canCancel && (
        <button type="button" className="ttdm-transfer-cancel" disabled={busy} onClick={onCancel}>
          {busy ? "Refunding…" : "Cancel & Refund"}
        </button>
      )}
    </div>
  );
}
