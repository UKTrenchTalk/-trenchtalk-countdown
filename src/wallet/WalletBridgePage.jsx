// Standalone /wallet-bridge page: links a real Solana wallet (Phantom/Solflare/Backpack)
// or signs an on-chain transaction on behalf of the TrenchTalk Windows PC app or another device.
import "./polyfills.js";
import { useEffect, useState } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { auth } from "../firebase.js";
import { shortAddress, solscanTx } from "./solanaService.js";
import {
  completeWalletLinkSession,
  completeTxSignSession,
  detectInjectedWallets,
  getTxSignSession,
  phantomBrowseUrl,
  sendWithInjectedWallet,
} from "./walletBridgeService.js";

export default function WalletBridgePage() {
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const sessionId = params.get("session") || "";
  const signId = params.get("sign") || "";

  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authErr, setAuthErr] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [wallets, setWallets] = useState([]);
  const [txDoc, setTxDoc] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { kind, address?, provider?, signature? }
  const [err, setErr] = useState("");

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u || null)), []);

  useEffect(() => {
    const refresh = () => setWallets(detectInjectedWallets());
    refresh();
    const t = setTimeout(refresh, 400);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!user || !signId) return;
    getTxSignSession(signId)
      .then((d) => {
        if (!d) setErr("Signing request not found or expired.");
        else setTxDoc(d);
      })
      .catch((e) => setErr(e?.message || "Could not load signing request."));
  }, [user, signId]);

  async function handleEmailSignIn(e) {
    e.preventDefault();
    setAuthBusy(true); setAuthErr("");
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e2) {
      setAuthErr(e2?.message || "Sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setAuthBusy(true); setAuthErr("");
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e2) {
      setAuthErr(e2?.message || "Google sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleConnectWallet(item) {
    if (!user || !sessionId || busy) return;
    setBusy(true); setErr("");
    try {
      const res = await item.provider.connect();
      const pub = res?.publicKey || item.provider.publicKey;
      const address = pub?.toBase58?.();
      if (!address) throw new Error("Wallet did not return an address.");
      await completeWalletLinkSession(sessionId, { uid: user.uid, address, provider: item.name });
      setDone({ kind: "connect", address, provider: item.name });
    } catch (e) {
      setErr(e?.message || "Connection was cancelled.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveTx(item) {
    if (!user || !signId || !txDoc || busy) return;
    setBusy(true); setErr("");
    try {
      const { signature } = await sendWithInjectedWallet({
        provider: item.provider,
        asset: txDoc.asset,
        amount: txDoc.amount,
        toAddress: txDoc.toAddress,
        feeBufferSol: txDoc.feeBufferSol || 0,
      });
      await completeTxSignSession(signId, { signature, status: "confirmed" });
      setDone({ kind: "sign", signature });
    } catch (e) {
      const msg = e?.message || "Transaction cancelled.";
      setErr(msg);
      if (/reject|cancel|declin/i.test(msg)) {
        await completeTxSignSession(signId, { status: "rejected", error: msg }).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  const currentUrl = typeof window !== "undefined" ? window.location.href : "https://www.trenchtalk.live/wallet-bridge";
  const isMobile = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  return (
    <main style={{
      minHeight: "100dvh", display: "grid", placeItems: "center", padding: 20,
      background: "radial-gradient(circle at top, #153820 0%, #09150d 72%)", color: "#f3f9f4",
      fontFamily: "Inter, system-ui, -apple-system, sans-serif",
    }}>
      <section style={{
        width: "100%", maxWidth: 430, borderRadius: 22, padding: 24,
        background: "rgba(12, 28, 17, 0.94)", border: "1px solid rgba(200, 255, 46, 0.22)",
        boxShadow: "0 24px 60px rgba(0,0,0,0.48)", display: "grid", gap: 16,
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", color: "#c8ff2e" }}>TRENCHTALK WALLET BRIDGE</span>
          <a href="/?page=wallet" style={{ fontSize: 12, color: "rgba(243,249,244,0.68)", textDecoration: "none" }}>Back to app →</a>
        </div>

        {!sessionId && !signId && (
          <p style={{ margin: 0, opacity: 0.8 }}>Open this link from TrenchTalk Wallet to link your wallet or approve a transfer.</p>
        )}

        {user === undefined && <p style={{ margin: 0, opacity: 0.75 }}>Loading your TrenchTalk session…</p>}

        {user === null && (sessionId || signId) && (
          <form onSubmit={handleEmailSignIn} style={{ display: "grid", gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Sign in to TrenchTalk</h1>
            <p style={{ margin: 0, fontSize: 13, opacity: 0.75 }}>Sign in once here so we can securely link your wallet to your account.</p>
            <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)}
              style={{ padding: "11px 13px", borderRadius: 11, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(0,0,0,0.28)", color: "#fff", fontSize: 14 }} />
            <input type="password" required placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)}
              style={{ padding: "11px 13px", borderRadius: 11, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(0,0,0,0.28)", color: "#fff", fontSize: 14 }} />
            {authErr && <div style={{ color: "#ff7a7a", fontSize: 13 }}>{authErr}</div>}
            <button type="submit" disabled={authBusy} style={{
              padding: "12px 16px", borderRadius: 12, border: 0, background: "#c8ff2e", color: "#0b1a0f",
              fontWeight: 800, fontSize: 14, cursor: "pointer",
            }}>{authBusy ? "Signing in…" : "Sign in"}</button>
            <button type="button" disabled={authBusy} onClick={handleGoogleSignIn} style={{
              padding: "11px 16px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)",
              background: "rgba(255,255,255,0.06)", color: "#fff", fontWeight: 700, fontSize: 14, cursor: "pointer",
            }}>Continue with Google</button>
          </form>
        )}

        {user && done && (
          <div style={{ display: "grid", gap: 12, textAlign: "center", padding: "8px 0" }}>
            <div style={{ width: 52, height: 52, borderRadius: "50%", margin: "0 auto", display: "grid", placeItems: "center", background: "rgba(200,255,46,0.16)", color: "#c8ff2e", fontSize: 24, fontWeight: 800 }}>✓</div>
            <h1 style={{ margin: 0, fontSize: 20 }}>
              {done.kind === "connect" ? "Wallet Connected!" : "Transfer Confirmed!"}
            </h1>
            <p style={{ margin: 0, fontSize: 14, opacity: 0.8 }}>
              {done.kind === "connect"
                ? `${done.provider} (${shortAddress(done.address, 5)}) is now synced to your TrenchTalk account across all devices. You can return to the TrenchTalk app now.`
                : "Your on-chain transfer was broadcast and synced back to TrenchTalk. You can return to the app now."}
            </p>
            {done.signature && (
              <a href={solscanTx(done.signature)} target="_blank" rel="noopener noreferrer" style={{ color: "#c8ff2e", fontWeight: 700, fontSize: 14 }}>
                View on Solscan ↗
              </a>
            )}
          </div>
        )}

        {user && !done && sessionId && (
          <div style={{ display: "grid", gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Connect Solana Wallet</h1>
            <p style={{ margin: 0, fontSize: 13.5, opacity: 0.8 }}>
              Approve below to link your Solana wallet to <strong>{user.email}</strong>. Your PC app will update automatically.
            </p>
            {err && <div style={{ color: "#ff7a7a", fontSize: 13 }}>{err}</div>}
            {wallets.length > 0 ? (
              wallets.map((w) => (
                <button key={w.name} type="button" disabled={busy} onClick={() => handleConnectWallet(w)} style={{
                  padding: "13px 16px", borderRadius: 13, border: 0, background: "#c8ff2e", color: "#0b1a0f",
                  fontWeight: 800, fontSize: 15, cursor: "pointer",
                }}>
                  {busy ? "Connecting…" : `Connect ${w.name}`}
                </button>
              ))
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>
                  No Solana wallet extension detected in this browser.
                </p>
                {isMobile ? (
                  <a href={phantomBrowseUrl(currentUrl)} style={{
                    display: "block", textAlign: "center", padding: "13px 16px", borderRadius: 13,
                    background: "#ab9ff2", color: "#0f0b1f", fontWeight: 800, fontSize: 15, textDecoration: "none",
                  }}>Open in Phantom App ↗</a>
                ) : (
                  <a href="https://phantom.com/download" target="_blank" rel="noopener noreferrer" style={{
                    display: "block", textAlign: "center", padding: "12px 16px", borderRadius: 13,
                    background: "#ab9ff2", color: "#0f0b1f", fontWeight: 800, fontSize: 14, textDecoration: "none",
                  }}>Install Phantom Extension ↗</a>
                )}
              </div>
            )}
          </div>
        )}

        {user && !done && signId && (
          <div style={{ display: "grid", gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Approve On-Chain Transfer</h1>
            {txDoc ? (
              <div style={{ padding: 14, borderRadius: 14, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", display: "grid", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ opacity: 0.7 }}>Amount</span>
                  <strong>{txDoc.amount} {txDoc.asset}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ opacity: 0.7 }}>To</span>
                  <span style={{ fontFamily: "monospace" }}>{shortAddress(txDoc.toAddress, 6)}</span>
                </div>
                {txDoc.feeBufferSol > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, opacity: 0.75 }}>
                    <span>Claim fee buffer</span>
                    <span>+{txDoc.feeBufferSol} SOL</span>
                  </div>
                )}
              </div>
            ) : !err ? (
              <p style={{ margin: 0, opacity: 0.75 }}>Loading transfer details…</p>
            ) : null}

            {err && <div style={{ color: "#ff7a7a", fontSize: 13 }}>{err}</div>}

            {txDoc && (wallets.length > 0 ? (
              wallets.map((w) => (
                <button key={w.name} type="button" disabled={busy} onClick={() => handleApproveTx(w)} style={{
                  padding: "13px 16px", borderRadius: 13, border: 0, background: "#c8ff2e", color: "#0b1a0f",
                  fontWeight: 800, fontSize: 15, cursor: "pointer",
                }}>
                  {busy ? "Waiting for Phantom…" : `Approve & Send with ${w.name}`}
                </button>
              ))
            ) : isMobile ? (
              <a href={phantomBrowseUrl(currentUrl)} style={{
                display: "block", textAlign: "center", padding: "13px 16px", borderRadius: 13,
                background: "#ab9ff2", color: "#0f0b1f", fontWeight: 800, fontSize: 15, textDecoration: "none",
              }}>Open in Phantom App ↗</a>
            ) : (
              <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>Open this link in a browser with Phantom, Solflare, or Backpack installed.</p>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
