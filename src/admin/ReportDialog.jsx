// out29: "Report" sheet. Anything can open it with openReport({ targetType, targetId, ... });
// <ReportHost> (mounted once in App) shows the dialog and files the report.
import { useEffect, useState } from "react";
import { REPORT_REASONS, fileReport } from "./adminService.js";
import "./admin.css";

const EVENT = "tt-open-report";
const TITLES = { post: "Report post", cpost: "Report post", user: "Report account", community: "Report community" };

/** target: { targetType: "post"|"cpost"|"user"|"community", targetId, targetUid?, communityId?, preview?, label? } */
export function openReport(target) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: target }));
}

export function ReportHost({ user }) {
  const [target, setTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [state, setState] = useState({ busy: false, done: false, error: "" });
  useEffect(() => {
    const onOpen = (event) => { setTarget(event.detail || null); setReason(""); setDetails(""); setState({ busy: false, done: false, error: "" }); };
    window.addEventListener(EVENT, onOpen);
    return () => window.removeEventListener(EVENT, onOpen);
  }, []);
  useEffect(() => {
    if (!target) return undefined;
    const onKey = (event) => { if (event.key === "Escape") setTarget(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);
  if (!target || !user?.uid) return null;
  async function submit(event) {
    event.preventDefault();
    if (!reason || state.busy) return;
    setState({ busy: true, done: false, error: "" });
    try {
      await fileReport(user.uid, { ...target, reason, details });
      setState({ busy: false, done: true, error: "" });
    } catch (error) {
      const denied = /permission|denied/i.test(String(error?.code || error?.message || ""));
      setState({ busy: false, done: false, error: denied ? "You've already reported this, or you're reporting too quickly. Try again in a few seconds." : "Couldn't send the report. Check your connection and try again." });
    }
  }
  return (
    <div className="tt-report-backdrop" onClick={() => setTarget(null)}>
      <form className="tt-report-dialog" role="dialog" aria-modal="true" aria-labelledby="tt-report-title" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        {state.done ? (
          <div className="tt-report-done">
            <span className="tt-report-done-mark" aria-hidden="true">✓</span>
            <h2 id="tt-report-title">Thanks for letting us know</h2>
            <p>The TrenchTalk team will review this report. We'll take action if it breaks the rules.</p>
            <button type="button" className="tt-admin-btn is-primary" onClick={() => setTarget(null)}>Done</button>
          </div>
        ) : (
          <>
            <header><h2 id="tt-report-title">{TITLES[target.targetType] || "Report"}</h2>
              <button type="button" className="tt-report-x" aria-label="Close" onClick={() => setTarget(null)}>×</button></header>
            {target.label && <p className="tt-report-target">{target.label}</p>}
            <fieldset className="tt-report-reasons">
              <legend>Why are you reporting this?</legend>
              {REPORT_REASONS.map(([key, label]) => (
                <label key={key} className={reason === key ? "is-on" : ""}>
                  <input type="radio" name="tt-report-reason" value={key} checked={reason === key} onChange={() => setReason(key)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="tt-report-details">
              <span>Anything else we should know? (optional)</span>
              <textarea value={details} maxLength={500} rows={3} onChange={(e) => setDetails(e.target.value)} placeholder="Add details, links or context" />
            </label>
            {state.error && <p className="tt-report-error" role="alert">{state.error}</p>}
            <footer>
              <button type="button" className="tt-admin-btn" onClick={() => setTarget(null)}>Cancel</button>
              <button type="submit" className="tt-admin-btn is-danger" disabled={!reason || state.busy}>{state.busy ? "Sending…" : "Send report"}</button>
            </footer>
          </>
        )}
      </form>
    </div>
  );
}
