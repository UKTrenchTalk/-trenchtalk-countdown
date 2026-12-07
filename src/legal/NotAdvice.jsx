import { NOT_ADVICE_SHORT, legalPath } from "./legalContent.js";
import "./legal.css";

// Short "Not financial advice" notice for coin cards, lists and coin pages.
// variant: "inline" (one line, for cards), "banner" (full notice), "rail" (small text).
export default function NotAdvice({ variant = "inline", onOpenRisk }) {
  const riskLink = onOpenRisk
    ? <button type="button" className="tt-nfa-link" onClick={onOpenRisk}>Risks</button>
    : <a className="tt-nfa-link" href={legalPath("risk")} target="_blank" rel="noopener noreferrer">Risks</a>;
  if (variant === "banner") {
    return (
      <div className="tt-nfa tt-nfa-banner" role="note">
        <span className="tt-nfa-badge">NFA</span>
        <p>{NOT_ADVICE_SHORT} {riskLink}</p>
      </div>
    );
  }
  if (variant === "rail") return <p className="tt-nfa tt-nfa-rail" role="note">Not financial advice · Third-party data, may be wrong · {riskLink}</p>;
  return <p className="tt-nfa tt-nfa-inline" role="note"><span className="tt-nfa-badge">NFA</span>Not financial advice · DYOR</p>;
}
