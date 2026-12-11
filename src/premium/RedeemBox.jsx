// TC-46: "Redeem a Premium code" box (Premium page + Settings › Premium & Billing).
import { useEffect, useRef, useState } from "react";
import { normalizeCode, redeemCode } from "./premium.js";
import "./premium.css";

const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

export function RedeemBox({ user, profile, autoFocus = false, inputRef: externalRef, compact = false }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ ok: "", error: "" });
  const localRef = useRef(null);
  const ref = externalRef || localRef;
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
      setResult({ ok: r.lifetime ? "Lifetime Premium unlocked. Welcome to the club 👑" : r.alreadyLifetime ? `Code redeemed. You already have Lifetime Premium.` : `${r.days} days of Premium added. Active until ${fmtDate(r.until)} 👑`, error: "" });
    } catch (err) { setResult({ ok: "", error: err?.message || "Couldn't redeem that code." }); }
    finally { setBusy(false); }
  }
  return (
    <form className={`ttpm-redeem ${compact ? "is-compact" : ""}`} onSubmit={submit} id="tt-premium-redeem">
      {!compact && <div className="ttpm-redeem-head"><h3>Have a Premium code?</h3><p>Codes look like <code>TT-7K4M-9P2X</code>. If you already have Premium, the time is added on top.</p></div>}
      <div className="ttpm-redeem-row">
        <input ref={ref} value={value} onChange={(e) => { setValue(e.target.value.toUpperCase().slice(0, 16)); if (result.error) setResult({ ok: "", error: "" }); }}
          placeholder="TT-XXXX-XXXX" aria-label="Premium code" autoComplete="off" autoCapitalize="characters" spellCheck="false" inputMode="text" />
        <button type="submit" className="ttpm-cta" disabled={busy || !valid}>{busy ? "Redeeming…" : "Redeem"}</button>
      </div>
      {result.error && <p className="ttpm-error" role="alert">{result.error}</p>}
      {result.ok && <p className="ttpm-ok" role="status">{result.ok}</p>}
    </form>
  );
}

