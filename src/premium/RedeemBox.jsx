// TC-46/47: "Redeem a code" (Premium page row + Settings › Premium & Billing).
import { useEffect, useRef, useState } from "react";
import { normalizeCode, redeemCode } from "./premium.js";
import "./premium.css";

const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** `collapsible`: renders as a single quiet row that expands into the form. */
export function RedeemBox({ user, profile, autoFocus = false, inputRef: externalRef, compact = false, collapsible = false, open: forceOpen = false }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!collapsible);
  const [result, setResult] = useState({ ok: "", error: "" });
  const localRef = useRef(null);
  const ref = externalRef || localRef;
  useEffect(() => { if (forceOpen) setOpen(true); }, [forceOpen]);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]); // eslint-disable-line react-hooks/exhaustive-deps
  const valid = Boolean(normalizeCode(value));
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!user?.uid) { setResult({ ok: "", error: "Log in to redeem a code." }); return; }
    setBusy(true); setResult({ ok: "", error: "" });
    try {
      const r = await redeemCode(user, profile, value);
      setValue("");
      setResult({ ok: r.lifetime ? "Lifetime Premium is on." : r.alreadyLifetime ? "Code redeemed. You already have Lifetime Premium." : `${r.days} days added. Premium runs until ${fmtDate(r.until)}.`, error: "" });
    } catch (err) { setResult({ ok: "", error: err?.message || "Couldn't redeem that code." }); }
    finally { setBusy(false); }
  }
  if (!open) {
    return (
      <button type="button" className="ttpm-redeem-toggle" id="tt-premium-redeem" onClick={() => { setOpen(true); setTimeout(() => ref.current?.focus(), 30); }}>
        <span>Have a code?</span><b>Redeem</b>
      </button>
    );
  }
  return (
    <form className={`ttpm-redeem ${compact ? "is-compact" : ""}`} onSubmit={submit} id="tt-premium-redeem">
      {!compact && <label className="ttpm-redeem-label" htmlFor="tt-redeem-input">Redeem a code <span>Time stacks on top of any Premium you already have.</span></label>}
      <div className="ttpm-redeem-row">
        <input id="tt-redeem-input" ref={ref} value={value} onChange={(e) => { setValue(e.target.value.toUpperCase().slice(0, 16)); if (result.error) setResult({ ok: "", error: "" }); }}
          placeholder="TT-XXXX-XXXX" aria-label="Premium code" autoComplete="off" autoCapitalize="characters" spellCheck="false" inputMode="text" />
        <button type="submit" className="ttpm-btn" disabled={busy || !valid}>{busy ? "Redeeming…" : "Redeem"}</button>
      </div>
      {result.error && <p className="ttpm-error" role="alert">{result.error}</p>}
      {result.ok && <p className="ttpm-ok" role="status">{result.ok}</p>}
    </form>
  );
}
