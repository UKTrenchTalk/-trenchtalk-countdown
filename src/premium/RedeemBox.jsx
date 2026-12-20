// TC-46/47 + Stripe Auto-Renewing Promo Codes: "Redeem a code" (Premium page row + Settings › Premium & Billing).
import { useEffect, useRef, useState } from "react";
import { PLANS, normalizeCode, startPromoCheckout } from "./premium.js";
import "./premium.css";

/** `collapsible`: renders as a single quiet row that expands into the form. */
export function RedeemBox({ user, profile, autoFocus = false, inputRef: externalRef, compact = false, collapsible = false, open: forceOpen = false }) {
  const [value, setValue] = useState("");
  const [agreed, setAgreed] = useState(false);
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
    if (!agreed) { setResult({ ok: "", error: "Please tick the auto-renewal agreement box before claiming your free Premium period." }); return; }
    setBusy(true);
    setResult({ ok: "", error: "" });
    try {
      const r = await startPromoCheckout(user, value, true);
      if (r.unconfigured) {
        setResult({ ok: "", error: r.error || "Stripe checkout isn't configured yet on this server." });
        return;
      }
      if (r.lifetime) {
        setValue("");
        setAgreed(false);
        setResult({ ok: "Lifetime Premium is now active on your account.", error: "" });
        return;
      }
      if (r.url) {
        setResult({ ok: "Redirecting to secure Stripe checkout (£0.00 due today)…", error: "" });
        window.location.assign(r.url);
        return;
      }
      throw new Error("Unexpected response from billing server.");
    } catch (err) {
      setResult({ ok: "", error: err?.message || "Couldn't redeem that code." });
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="ttpm-redeem-toggle" id="tt-premium-redeem" onClick={() => { setOpen(true); setTimeout(() => ref.current?.focus(), 30); }}>
        <span>Have a free Premium code?</span><b>Redeem</b>
      </button>
    );
  }
  return (
    <form className={`ttpm-redeem ${compact ? "is-compact" : ""}`} onSubmit={submit} id="tt-premium-redeem">
      {!compact && (
        <label className="ttpm-redeem-label" htmlFor="tt-redeem-input">
          Redeem a free Premium code <span>£0.00 today · card on file for automatic renewal after your free period.</span>
        </label>
      )}
      <div className="ttpm-redeem-row">
        <input
          id="tt-redeem-input"
          ref={ref}
          value={value}
          onChange={(e) => { setValue(e.target.value.toUpperCase().slice(0, 16)); if (result.error) setResult({ ok: "", error: "" }); }}
          placeholder="TT-XXXX-XXXX"
          aria-label="Premium code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck="false"
          inputMode="text"
        />
        <button type="submit" className="ttpm-btn" disabled={busy || !valid || !agreed}>
          {busy ? "Starting…" : "Claim"}
        </button>
      </div>
      <label className="ttpm-renew-agree">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => { setAgreed(e.target.checked); if (result.error) setResult({ ok: "", error: "" }); }}
        />
        <span>
          I agree that after my free 1-month Premium period ends, my subscription will automatically renew monthly at the standard rate ({PLANS.monthly.gbp}/mo) unless I cancel beforehand.
        </span>
      </label>
      {result.error && <p className="ttpm-error" role="alert">{result.error}</p>}
      {result.ok && <p className="ttpm-ok" role="status">{result.ok}</p>}
    </form>
  );
}
