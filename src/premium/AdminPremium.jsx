// TC-46: Admin › Premium Codes tab, and the Premium block in Admin › Users.
import { useEffect, useMemo, useState } from "react";
import { UserName, VerifiedBadge, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { DURATION_PRESETS, createCodes, durationLabel, grantPremium, premiumStatus, revokeCode, revokePremium, watchCodes, millis } from "./premium.js";
import "./premium.css";

const denied = (e) => /permission|denied/i.test(String(e?.code || e?.message || ""));
const when = (v) => { const t = millis(v); return t ? new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"; };
const statusOf = (c) => (c.revoked ? "revoked" : c.redeemedBy ? "redeemed" : "unused");

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try { const ta = Object.assign(document.createElement("textarea"), { value: text }); document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); return ok; } catch { return false; }
  }
}
function CopyBtn({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="tt-admin-btn ttpm-copy" onClick={async () => { if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1400); } }}>{done ? "Copied ✓" : label}</button>;
}

function DurationPicker({ value, onChange, custom, onCustom, idPrefix }) {
  return (
    <div className="ttpm-durations">
      <div className="tt-admin-chips" role="radiogroup" aria-label="Duration">
        {DURATION_PRESETS.map(([d, label]) => <button key={d} type="button" role="radio" aria-checked={value === d} className={value === d ? "is-on" : ""} onClick={() => onChange(d)}>{label}</button>)}
        <button type="button" role="radio" aria-checked={value === "custom"} className={value === "custom" ? "is-on" : ""} onClick={() => onChange("custom")}>Custom</button>
      </div>
      {value === "custom" && (
        <label className="tt-admin-custom ttpm-custom" htmlFor={`${idPrefix}-days`}>
          <input id={`${idPrefix}-days`} type="number" min="1" max="3650" value={custom} onChange={(e) => onCustom(e.target.value)} aria-label="Custom days" /> <span>days</span>
        </label>
      )}
    </div>
  );
}
const resolveDays = (preset, custom) => (preset === "custom" ? Math.round(Number(custom)) : preset);

export function PremiumCodesTab({ actor }) {
  const me = useLiveProfile(actor.uid);
  const [preset, setPreset] = useState(30);
  const [custom, setCustom] = useState(14);
  const [note, setNote] = useState("");
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState("");
  const [fresh, setFresh] = useState([]);
  const [msg, setMsg] = useState({ text: "", error: false });
  const [codes, setCodes] = useState(null);
  const [filter, setFilter] = useState("all");
  const [confirm, setConfirm] = useState("");
  useEffect(() => watchCodes((rows, err) => { setCodes(rows); if (err) setMsg({ text: "Couldn't load codes (the rules may not be deployed yet).", error: true }); }), []);
  const days = resolveDays(preset, custom);
  const daysOk = days === 0 || (days >= 1 && days <= 3650);
  const counts = useMemo(() => {
    const c = { all: 0, unused: 0, redeemed: 0, revoked: 0 };
    for (const row of codes || []) { c.all += 1; c[statusOf(row)] += 1; }
    return c;
  }, [codes]);
  const list = (codes || []).filter((c) => filter === "all" || statusOf(c) === filter);
  async function generate() {
    if (busy || !daysOk) return;
    setBusy("gen"); setMsg({ text: "", error: false });
    try {
      const made = await createCodes({ uid: actor.uid, username: me.username }, { days, note, count });
      setFresh(made.map((code) => ({ code, label: days === 0 ? "Lifetime" : `${days} days` })));
      setMsg({ text: `Created ${made.length} code${made.length === 1 ? "" : "s"}.`, error: false });
    } catch (e) { setMsg({ text: denied(e) ? "Not allowed. The rules blocked this." : e?.message || "Couldn't create codes.", error: true }); }
    finally { setBusy(""); }
  }
  async function revoke(code) {
    if (confirm !== code) { setConfirm(code); setTimeout(() => setConfirm((c) => (c === code ? "" : c)), 3000); return; }
    setConfirm(""); setBusy(code);
    try { await revokeCode(actor.uid, code); setMsg({ text: `${code} revoked.`, error: false }); }
    catch (e) { setMsg({ text: denied(e) ? "Couldn't revoke: it may have just been redeemed." : "Couldn't revoke that code.", error: true }); }
    finally { setBusy(""); }
  }
  return (
    <section className="tt-admin-section ttpm-admin">
      <div className="tt-admin-panel">
        <div className="tt-admin-section-head"><h2><VerifiedBadge kind="premium" size={18} /> Generate Premium codes</h2></div>
        <div className="tt-admin-block">
          <h3>Duration</h3>
          <DurationPicker value={preset} onChange={setPreset} custom={custom} onCustom={setCustom} idPrefix="gen" />
          {!daysOk && <p className="tt-admin-error">Custom length must be 1 to 3650 days.</p>}
        </div>
        <div className="ttpm-admin-grid">
          <label className="tt-admin-field"><span>Label / note (optional)</span><input type="text" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Launch giveaway, For @username" /></label>
          <label className="tt-admin-field ttpm-count"><span>How many (1–10)</span><input type="number" min="1" max="10" value={count} onChange={(e) => setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} /></label>
        </div>
        <div className="tt-admin-actions">
          <button type="button" className="tt-admin-btn is-primary" disabled={busy !== "" || !daysOk} onClick={generate}>
            {busy === "gen" ? "Generating…" : `Generate ${count} ${days === 0 ? "lifetime" : `${days}-day`} code${count > 1 ? "s" : ""}`}
          </button>
        </div>
        {fresh.length > 0 && (
          <div className="ttpm-fresh">
            <div className="ttpm-fresh-head"><strong>New codes</strong>{fresh.length > 1 && <CopyBtn text={fresh.map((f) => f.code).join("\n")} label="Copy all" />}</div>
            <ul>{fresh.map((f) => <li key={f.code}><code>{f.code}</code><span className="tt-admin-muted small">{f.label}</span><CopyBtn text={f.code} /></li>)}</ul>
            <p className="tt-admin-muted small">Each code works once. Members redeem it on the Premium page or in Settings › Premium & Billing.</p>
          </div>
        )}
        {msg.text && <p className={msg.error ? "tt-admin-error" : "tt-admin-ok"} role="status">{msg.text}</p>}
      </div>

      <div className="tt-admin-panel">
        <div className="tt-admin-section-head"><h2>Codes</h2></div>
        <div className="tt-admin-filter">
          {[["all", "All"], ["unused", "Unused"], ["redeemed", "Redeemed"], ["revoked", "Revoked"]].map(([id, label]) => (
            <button key={id} type="button" className={filter === id ? "is-on" : ""} onClick={() => setFilter(id)}>{label} ({counts[id]})</button>
          ))}
        </div>
        {codes === null ? <p className="tt-admin-muted">Loading…</p> : list.length === 0 ? <p className="tt-admin-muted">No codes here yet.</p> : (
          <div className="ttpm-codes" role="table" aria-label="Premium codes">
            <div className="ttpm-codes-row is-head" role="row"><span>Code</span><span>Duration</span><span>Note</span><span>Created</span><span>Status</span><span /></div>
            {list.map((c) => {
              const s = statusOf(c);
              return (
                <div key={c.id} className={`ttpm-codes-row is-${s}`} role="row">
                  <span className="ttpm-code-cell"><code>{c.id}</code></span>
                  <span>{durationLabel(c)}</span>
                  <span className="ttpm-note-cell" title={c.note || ""}>{c.note || "—"}</span>
                  <span className="small">{c.createdByUsername ? `@${c.createdByUsername}` : <UserName uid={c.createdBy} />}<br /><span className="tt-admin-muted">{when(c.createdAt)}</span></span>
                  <span>
                    <span className={`ttpm-status is-${s}`}>{s === "unused" ? "Unused" : s === "redeemed" ? "Redeemed" : "Revoked"}</span>
                    {s === "redeemed" && <span className="small ttpm-by">{c.redeemedUsername ? `@${c.redeemedUsername}` : <UserName uid={c.redeemedBy} />} · {when(c.redeemedAt)}</span>}
                  </span>
                  <span className="ttpm-code-actions">
                    {s === "unused" && <CopyBtn text={c.id} />}
                    {s === "unused" && <button type="button" className={`tt-admin-btn is-danger ${confirm === c.id ? "is-confirm" : ""}`} disabled={busy === c.id} onClick={() => revoke(c.id)}>{confirm === c.id ? "Tap to revoke" : "Revoke"}</button>}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

/** Premium status + grant/revoke for one member (Admin › Users panel). */
export function UserPremiumBlock({ actor, uid, run, busy }) {
  const p = useLiveProfile(uid);
  const st = premiumStatus(p);
  const [preset, setPreset] = useState(30);
  const [custom, setCustom] = useState(14);
  const [confirm, setConfirm] = useState(false);
  const days = resolveDays(preset, custom);
  const daysOk = days === 0 || (days >= 1 && days <= 3650);
  return (
    <div className="tt-admin-block">
      <h3>Premium</h3>
      <p className={`tt-admin-status ${st.active ? "is-ok" : ""}`}>
        {st.active ? <><VerifiedBadge kind="premium" size={16} /> {st.lifetime ? "Lifetime Premium" : `Premium until ${new Date(st.until).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}</> : st.expired ? `Premium ended ${new Date(st.until).toLocaleDateString()}` : "Not Premium"}
        {st.active && <span>{st.source === "code" ? `Redeemed code ${st.code || ""}` : st.source === "admin" ? "Granted by an admin" : st.source}</span>}
      </p>
      <DurationPicker value={preset} onChange={setPreset} custom={custom} onCustom={setCustom} idPrefix={`u-${uid}`} />
      <div className="tt-admin-actions">
        <button type="button" className="tt-admin-btn is-primary" disabled={busy !== "" || !daysOk || st.lifetime}
          onClick={() => run("premium", () => grantPremium(actor.uid, uid, p, days), days === 0 ? "Lifetime Premium granted" : `${days} days of Premium granted`)}>
          {st.active && !st.lifetime && days ? `Add ${days} days` : days === 0 ? "Grant lifetime" : `Grant ${days} days`}
        </button>
        {st.active && (!confirm
          ? <button type="button" className="tt-admin-btn is-danger" disabled={busy !== ""} onClick={() => setConfirm(true)}>Revoke Premium</button>
          : <button type="button" className="tt-admin-btn is-danger is-confirm" disabled={busy !== ""} onClick={() => { setConfirm(false); run("premium", () => revokePremium(actor.uid, uid, p), "Premium revoked"); }}>Tap again to revoke</button>)}
      </div>
      {st.lifetime && <p className="tt-admin-muted small">Lifetime already. Revoke first to give a timed plan instead.</p>}
    </div>
  );
}
