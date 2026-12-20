// Reusable modal for signing an on-chain SOL/USDC transaction via Browser Bridge or Phone Camera -> Phantom QR.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { openExternal, copyText } from "../native/openExternal.js";
import { PublicKey } from "@solana/web3.js";
import { makeConnection, shortAddress } from "./solanaService.js";
import { USDC_MINT_ADDRESS, createTxSignSession, subscribeTxSignSession } from "./walletBridgeService.js";

export default function TxSignBridgeModal({
  uid,
  asset,
  amount,
  toAddress,
  feeBufferSol = 0,
  purpose = "chat_transfer",
  note = "",
  title = "Approve in Phantom",
  subtitle = "Sign this on-chain transfer in your browser or phone wallet.",
  onConfirmed,
  onClose,
}) {
  const [session, setSession] = useState(null);
  const [qrUrl, setQrUrl] = useState("");
  const [status, setStatus] = useState("creating"); // creating | waiting | confirmed | error
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    let unsub = () => {};
    (async () => {
      try {
        const created = await createTxSignSession({ uid, asset, amount, toAddress, feeBufferSol, purpose, note });
        if (!alive) return;
        setSession(created);
        setStatus("waiting");
        const qr = await QRCode.toDataURL(created.phantomQrUrl, { margin: 2, width: 210 });
        if (alive) setQrUrl(qr);
        unsub = subscribeTxSignSession(created.txId, (doc) => {
          if (!alive || !doc) return;
          if (doc.status === "confirmed" && doc.signature) {
            setStatus("confirmed");
            onConfirmed?.(doc.signature);
          } else if (doc.status === "rejected" || doc.status === "failed") {
            setError(doc.error || "Transaction was declined.");
            setStatus("error");
          }
        });
      } catch (e) {
        if (alive) { setError(e?.message || "Could not start signing session."); setStatus("error"); }
      }
    })();
    // Fallback on-chain poller: if Phantom's popup glitches or closes right after broadcasting,
    // detect the real on-chain arrival at the escrow address and finish automatically.
    let done = false;
    const origOnConfirmed = (sig) => {
      if (done || !alive) return;
      done = true;
      setStatus("confirmed");
      onConfirmed?.(sig);
    };
    const poll = purpose === "chat_transfer" && toAddress ? setInterval(async () => {
      if (done || !alive) return;
      try {
        const conn = makeConnection();
        const owner = new PublicKey(toAddress);
        if (asset === "SOL") {
          const lamports = await conn.getBalance(owner, "confirmed");
          if (lamports >= Math.floor(Number(amount) * 1e9 * 0.99) && lamports > 5000) {
            origOnConfirmed("onchain_detected");
          }
        } else if (asset === "USDC") {
          const tok = await conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(USDC_MINT_ADDRESS) }, "confirmed");
          const ui = (tok?.value || []).reduce((s, a) => s + Number(a.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0), 0);
          if (ui >= Number(amount) * 0.99) {
            origOnConfirmed("onchain_detected");
          }
        }
      } catch { /* ignore transient RPC errors */ }
    }, 4000) : null;
    return () => { alive = false; done = true; unsub(); if (poll) clearInterval(poll); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, asset, amount, toAddress]);

  const openBrowser = async () => {
    if (!session?.bridgeUrl) return;
    await openExternal(session.bridgeUrl);
  };

  const handleCopy = async () => {
    if (!session?.bridgeUrl) return;
    if (await copyText(session.bridgeUrl)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="tt-wallet-sheet-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <section className="tt-wallet-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <header className="tt-wallet-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="tt-wallet-icon-button" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="tt-wallet-sheet-body" style={{ display: "grid", gap: 14 }}>
          <p className="tt-wallet-muted" style={{ margin: 0 }}>{subtitle}</p>
          <div style={{ padding: "12px 14px", borderRadius: 14, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.09)", display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
              <span style={{ opacity: 0.7 }}>Sending</span>
              <strong>{amount} {asset}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
              <span style={{ opacity: 0.7 }}>Destination</span>
              <span className="tt-wallet-mono">{shortAddress(toAddress, 6)}</span>
            </div>
            {feeBufferSol > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, opacity: 0.75 }}>
                <span>Network claim buffer</span>
                <span>+{feeBufferSol} SOL</span>
              </div>
            )}
          </div>

          {error && <p className="tt-wallet-error" role="alert" style={{ margin: 0 }}>{error}</p>}

          {session && (
            <>
              <button type="button" className="tt-wallet-primary" onClick={openBrowser} style={{ width: "100%" }}>
                Approve in Browser (Phantom / Solflare) ↗
              </button>

              <div style={{ textAlign: "center", padding: "12px 10px", borderRadius: 14, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, opacity: 0.9 }}>
                  Or scan with your phone camera → opens Phantom
                </div>
                {qrUrl ? (
                  <img src={qrUrl} alt="Scan with phone camera to open Phantom" width={196} height={196} style={{ background: "#fff", borderRadius: 12, display: "block", margin: "0 auto" }} />
                ) : (
                  <div style={{ height: 196, display: "grid", placeItems: "center" }}><span className="tt-wallet-spinner" /></div>
                )}
                <p className="tt-wallet-muted" style={{ fontSize: 12, margin: "8px 0 0" }}>
                  {status === "confirmed" ? "Confirmed on-chain!" : "Waiting for approval… this updates automatically."}
                </p>
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="tt-wallet-secondary" onClick={handleCopy} style={{ flex: 1 }}>
                  {copied ? "Link copied ✓" : "Copy approval link"}
                </button>
                <button type="button" className="tt-wallet-secondary" onClick={onClose}>Cancel</button>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
