// out13: the modal that shows a Cloudflare Turnstile widget when asked (see security/turnstile.js).
import { useEffect, useRef, useState } from "react";
import { loadTurnstile, subscribeHumanCheck, turnstileSiteKey, verifyTurnstileToken } from "../security/turnstile.js";
import "./HumanCheck.css";

export function TurnstileWidget({ action = "app", onToken, onError }) {
  const box = useRef(null);
  useEffect(() => {
    let id = null; let live = true;
    loadTurnstile().then(turnstile => {
      if (!live || !box.current) return;
      id = turnstile.render(box.current, {
        sitekey: turnstileSiteKey(), action, theme: "dark", appearance: "always",
        callback: token => onToken?.(token),
        "error-callback": () => onError?.("The check couldn't load. Try again."),
        "expired-callback": () => onError?.("The check expired. Try again.")
      });
    }).catch(() => onError?.("The check couldn't load. Check your connection or ad blocker."));
    return () => { live = false; try { if (id != null) window.turnstile?.remove(id); } catch { /* ignore */ } };
  }, [action]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="tt-human-widget" ref={box} />;
}

export default function HumanCheckHost() {
  const [request, setRequest] = useState(null);
  const [status, setStatus] = useState("");
  useEffect(() => subscribeHumanCheck(next => { setRequest(next); setStatus(""); }), []);
  if (!request) return null;
  async function onToken(token) {
    setStatus("Checking…");
    const ok = await verifyTurnstileToken(token, request.action);
    if (ok) request.finish(true); else setStatus("That didn't work. Try the check again.");
  }
  return (
    <div className="tt-human" role="dialog" aria-modal="true" aria-labelledby="tt-human-title">
      <div className="tt-human-card">
        <span className="tt-human-icon" aria-hidden="true">🤖</span>
        <h2 id="tt-human-title">Quick check — are you human?</h2>
        <p>{request.reason || "We spotted some unusual activity."} Tick the box below to carry on. This keeps spam bots out of the trenches.</p>
        <TurnstileWidget action={request.action} onToken={onToken} onError={setStatus} />
        {status && <p className="tt-human-status" role="status">{status}</p>}
        <button type="button" className="tt-human-cancel" onClick={() => request.finish(false)}>Cancel</button>
      </div>
    </div>
  );
}
