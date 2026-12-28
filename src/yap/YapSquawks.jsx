// TC-121: Admin "Yap Squawks" — repeat Auto-Mod offences reported by Yap.
import { useEffect, useState } from "react";
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase.js";
import { UserName } from "../profiles/liveProfiles.jsx";
import { YapAvatar } from "./YapChat.jsx";

const ms = (v) => (v?.toMillis ? v.toMillis() : 0);
const when = (v) => { const t = ms(v); return t ? new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "just now"; };

const SURFACE_LABEL = {
  post: "Feed post", post_reply: "Post reply", post_edit: "Post edit",
  coin_chat: "Coin Global Chat", community: "Community post / chat", community_reply: "Community reply",
  community_feed: "Community feed", community_comment: "Community comment",
  dm: "Direct message", group_dm: "Group message", dm_edit: "Message edit",
};

export function watchYapReports(status, cb) {
  const q = query(collection(db, "yapReports"), where("status", "==", status), limit(200));
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt))), () => cb([]));
}

export default function YapSquawks({ actor, onPickUser }) {
  const [status, setStatus] = useState("open");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { setRows(null); return watchYapReports(status, setRows); }, [status]);

  const setReport = async (id, next) => {
    setBusy(id); setNote("");
    try {
      await updateDoc(doc(db, "yapReports", id), { status: next, resolvedBy: actor?.uid || "", resolvedAt: serverTimestamp() });
    } catch { setNote("Couldn't update that squawk. Try again."); }
    finally { setBusy(""); }
  };

  return (
    <section className="tt-admin-section">
      <div className="tt-admin-section-head">
        <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="yap-squawk-avatar" aria-hidden="true"><YapAvatar /></span> Yap Squawks</h2>
      </div>
      <p className="tt-admin-muted">Messages Yap Auto-Mod blocked after the member had already been warned once. The blocked text was never posted.</p>
      <div className="tt-admin-filter">
        {[["open", "Open"], ["resolved", "Resolved"], ["dismissed", "Dismissed"]].map(([k, l]) => (
          <button key={k} type="button" className={status === k ? "is-on" : ""} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {note && <p className="tt-admin-error">{note}</p>}
      {rows === null ? <p className="tt-admin-muted">Loading squawks…</p> : rows.length === 0 ? <p className="tt-admin-muted">No {status} squawks.</p> : (
        <ul className="tt-admin-reports">
          {rows.map((r) => (
            <li key={r.id} className="tt-admin-report">
              <div className="tt-admin-report-top">
                <span className="tt-admin-pill">{SURFACE_LABEL[r.surface] || r.surface || "Unknown"}</span>
                <strong>Warning #{r.warningCount || 2}</strong>
                <time>{when(r.createdAt)}</time>
              </div>
              <div className="tt-admin-report-who">
                <span>Member: {r.uid ? <UserName uid={r.uid} handle onClick={() => onPickUser?.(r.uid)} /> : "unknown"}{r.username ? ` (@${r.username})` : ""}</span>
              </div>
              {r.blockedText && <blockquote>{r.blockedText}</blockquote>}
              <div className="tt-admin-actions">
                {r.uid && <button type="button" className="tt-admin-btn" onClick={() => onPickUser?.(r.uid)}>Lock / ban…</button>}
                {r.status === "open" ? (
                  <>
                    <button type="button" className="tt-admin-btn is-primary" disabled={busy !== ""} onClick={() => setReport(r.id, "resolved")}>Mark resolved</button>
                    <button type="button" className="tt-admin-btn" disabled={busy !== ""} onClick={() => setReport(r.id, "dismissed")}>Dismiss</button>
                  </>
                ) : <button type="button" className="tt-admin-btn" disabled={busy !== ""} onClick={() => setReport(r.id, "open")}>Reopen</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
