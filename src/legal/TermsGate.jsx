import { useEffect, useRef, useState } from "react";
import { LEGAL_VERSION, legalPath } from "./legalContent.js";
import "./legal.css";

// One-time prompt for existing users to accept the current Terms version.
export default function TermsGate({ onAccept, onLogout, updated = false }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef(null);
  useEffect(() => { boxRef.current?.focus(); }, []);

  async function accept() {
    if (!agreed || busy) return;
    setBusy(true);
    try { await onAccept?.(); } finally { setBusy(false); }
  }

  const link = (id, label) => <a href={legalPath(id)} target="_blank" rel="noopener noreferrer">{label}</a>;

  return (
    <div className="tt-terms-backdrop" role="presentation">
      <section className="tt-terms-modal" role="dialog" aria-modal="true" aria-labelledby="tt-terms-title" tabIndex={-1} ref={boxRef}>
        <span className="tt-terms-eyebrow">{updated ? "UPDATED TERMS" : "BEFORE YOU CONTINUE"}</span>
        <h2 id="tt-terms-title">{updated ? "We’ve updated our Terms" : "A quick but important one"}</h2>
        <p className="tt-terms-lead">Please read and accept our Terms to keep using TrenchTalk. The key points:</p>
        <ul className="tt-terms-points">
          <li><b>Nothing here is financial advice.</b> Posts, coin data and trending lists are opinions and information only.</li>
          <li><b>Your trades are your responsibility.</b> You alone are responsible for your decisions and any losses.</li>
          <li><b>We never hold your funds or keys.</b> TrenchTalk is non-custodial and will never ask for your seed phrase.</li>
          <li><b>No liability for scams or third parties.</b> We aren’t responsible for rug pulls, scams or third-party tokens, links or wallets.</li>
          <li><b>18+ only.</b> We can remove content or accounts that break the rules.</li>
        </ul>
        <label className="tt-terms-check">
          <input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} />
          <span>I agree to the {link("terms", "Terms of Service")} and {link("privacy", "Privacy Policy")}, I have read the {link("risk", "Risk Disclaimer")}, and I understand the risks.</span>
        </label>
        <button type="button" className="tt-terms-accept" disabled={!agreed || busy} onClick={accept}>{busy ? "Saving…" : "Accept and continue"}</button>
        {onLogout && <button type="button" className="tt-terms-decline" onClick={onLogout}>Log out instead</button>}
        <small className="tt-terms-version">Terms version {LEGAL_VERSION}</small>
      </section>
    </div>
  );
}
