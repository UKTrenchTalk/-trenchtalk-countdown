// "Scan QR Code" view: shows the WalletConnect QR for a phone wallet. Shared by the wallet page and the launch modal.
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { wcConfigured, wcConnect, WC_MISSING_NOTE } from "./walletConnect.js";

export default function WalletConnectQr({ onConnected, onBack }) {
  const [qr, setQr] = useState("");
  const [uri, setUri] = useState("");
  const [error, setError] = useState(wcConfigured() ? "" : WC_MISSING_NOTE);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    if (!wcConfigured()) return () => { alive.current = false; };
    setQr(""); setUri(""); setError("");
    wcConnect(async (next) => {
      try { const url = await QRCode.toDataURL(next, { margin: 2, width: 240 }); if (alive.current) { setUri(next); setQr(url); } }
      catch { if (alive.current) setError("Couldn't draw the QR code. Try again."); }
    }).then(session => { if (alive.current) onConnected?.(session); })
      .catch(err => { if (alive.current) setError(/reject|denied|cancel|declin/i.test(err?.message || "") ? "Connection was declined in your wallet." : (err?.message || "Couldn't connect. Try again.")); });
    return () => { alive.current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  const copy = async () => { try { await navigator.clipboard.writeText(uri); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } };
  return (
    <div className="tt-wallet-qr">
      {error ? <p className="tt-wallet-error" role="alert">{error}</p>
        : qr ? <img src={qr} alt="WalletConnect QR code" width={240} height={240} style={{ background: "#fff", borderRadius: 12, display: "block", margin: "6px auto" }} />
        : <div style={{ display: "grid", placeItems: "center", height: 240 }}><span className="tt-wallet-spinner" /></div>}
      {!error && <p className="tt-wallet-muted" style={{ textAlign: "center" }} role="status">{qr ? "Scan inside MetaMask, Trust Wallet, or Solflare app — not your phone camera" : "Generating QR code…"}</p>}
      <div className="tt-wallet-actions" style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="button" className="tt-wallet-secondary" onClick={onBack}>Back</button>
        {error && wcConfigured() && <button type="button" className="tt-wallet-secondary" onClick={() => setAttempt(n => n + 1)}>Try again</button>}
        {uri && !error && <button type="button" className="tt-wallet-secondary" onClick={copy}>{copied ? "Copied" : "Copy URI"}</button>}
      </div>
    </div>
  );
}

export function QrIcon({ size = 22 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z" /></svg>;
}
