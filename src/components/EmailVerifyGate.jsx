import { useCallback, useEffect, useRef, useState } from "react";
import { sendEmailVerification, signOut } from "firebase/auth";
import { auth } from "../firebase.js";
import { TTIcon } from "./TTLogo.jsx";
import "./EmailVerifyGate.css";

// TC-90: full-screen gate shown INSTEAD of the app to email/password accounts that have not verified
// their address yet. Replaces the old fixed top "verify your email" bar, which covered back buttons.
const OWNER_UID = "lnnNJFyoPZb6ON7oZ8VHFGsHEHf1"; // same owner as src/admin/adminService.js

// TC-90b: remember whether the signup verification email was actually accepted by Firebase, so the gate
// can show a real error instead of claiming "we sent a link" when the send failed.
const SEND_KEY = (uid) => "tt-verify-send-" + uid;
export function describeVerifySendError(e) {
  const code = e?.code || "";
  if (code === "auth/too-many-requests") return "Too many verification emails were requested for this account. Wait a few minutes, then tap Resend.";
  if (code === "auth/network-request-failed") return "Network error while sending the verification email. Check your connection, then tap Resend.";
  if (code === "auth/unauthorized-continue-uri" || code === "auth/invalid-continue-uri") return "The verification email could not be sent because the site address is not authorised in Firebase (" + code + ").";
  return "The verification email could not be sent" + (code ? " (" + code + ")" : "") + ". Tap Resend to try again.";
}
export function rememberVerifySend(uid, error) {
  if (!uid) return;
  try {
    sessionStorage.setItem(SEND_KEY(uid), JSON.stringify(error ? { ok: false, message: describeVerifySendError(error), at: Date.now() } : { ok: true, at: Date.now() }));
  } catch { /* ignore */ }
}
function readVerifySend(uid) {
  try { return JSON.parse(sessionStorage.getItem(SEND_KEY(uid)) || "null"); } catch { return null; }
}

export function needsEmailVerification(user, profile) {
  if (!user || user.emailVerified) return false;
  const usesPassword = user.providerData?.some((p) => p.providerId === "password");
  if (!usesPassword) return false; // Google (and other federated) sign-ins are verified by the provider
  if (user.uid === OWNER_UID) return false;
  if (profile?.emailVerifiedByCode === true) return false; // verified with the 6-digit signup code
  return true;
}

export default function EmailVerifyGate({ user, onVerified }) {
  const [note, setNote] = useState("");
  const [noteKind, setNoteKind] = useState("info");
  const [cooldown, setCooldown] = useState(0);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const busyRef = useRef(false);
  const [sentOk, setSentOk] = useState(() => readVerifySend(user?.uid)?.ok !== false);
  useEffect(() => {
    const rec = readVerifySend(user?.uid);
    if (rec && rec.ok === false) { setSentOk(false); setNoteKind("warn"); setNote(rec.message); }
  }, [user?.uid]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Reload the Firebase user; once the email is verified, force a re-render of the app with the fresh flag.
  const recheck = useCallback(async (manual) => {
    const current = auth.currentUser;
    if (!current || busyRef.current) return;
    busyRef.current = true;
    if (manual) setChecking(true);
    try {
      await current.reload();
      if (auth.currentUser?.emailVerified) {
        try { await auth.currentUser.getIdToken(true); } catch { /* ignore */ }
        // Firebase mutates the same User instance, so ask App to re-render and re-check the flag.
        onVerified?.();
        return;
      }
      if (manual) { setNoteKind("warn"); setNote("Not verified yet. Open the link in your email, then tap this button again."); }
    } catch {
      if (manual) { setNoteKind("warn"); setNote("Could not check right now. Check your connection and try again."); }
    } finally {
      busyRef.current = false;
      if (manual) setChecking(false);
    }
  }, []);

  // Auto-recheck when the tab/app comes back into view, and every 5 seconds while on this screen.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState !== "hidden") recheck(false); };
    const onVisible = () => { if (document.visibilityState === "visible") recheck(false); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") recheck(false); }, 5000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [recheck]);

  async function resend() {
    if (cooldown > 0 || sending || !auth.currentUser) return;
    setSending(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setNoteKind("ok");
      setNote("Verification email sent. Check your inbox and spam folder.");
      setSentOk(true);
      rememberVerifySend(auth.currentUser.uid, null);
      setCooldown(60);
    } catch (e) {
      console.warn("Verification email not sent:", e?.code || e);
      setNoteKind("warn");
      setNote(describeVerifySendError(e));
      setSentOk(false);
      rememberVerifySend(auth.currentUser?.uid, e);
      setCooldown(15);
    }
    setSending(false);
  }

  async function leave() {
    try { await signOut(auth); } catch { /* ignore */ }
  }

  return (
    <main className="tt-vgate" role="main" aria-labelledby="tt-vgate-title">
      <div className="tt-vgate-card">
        <div className="tt-vgate-logo"><TTIcon size={52} /></div>
        <div className="tt-vgate-mail" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m3.5 6.5 8.5 6.5 8.5-6.5" /></svg>
        </div>
        <h1 id="tt-vgate-title">Verify your email</h1>
        <p className="tt-vgate-text">{sentOk ? "We sent a verification link to" : "We couldn't send the verification link to"}</p>
        <p className="tt-vgate-email">{user?.email || "your email address"}</p>
        <p className="tt-vgate-text">Open the link in that email to finish creating your account. Don't forget to check your spam or junk folder.</p>
        <p className="tt-vgate-auto">This page checks automatically, so you'll be let in as soon as you verify.</p>
        {note && <p className={"tt-vgate-note is-" + noteKind} role="status">{note}</p>}
        <button type="button" className="tt-vgate-btn is-primary" onClick={() => recheck(true)} disabled={checking}>
          {checking ? "Checking…" : "I've verified my email"}
        </button>
        <button type="button" className="tt-vgate-btn" onClick={resend} disabled={cooldown > 0 || sending}>
          {cooldown > 0 ? "Resend in " + cooldown + "s" : sending ? "Sending…" : "Resend verification email"}
        </button>
        <button type="button" className="tt-vgate-link" onClick={leave}>Sign out / Use a different email</button>
      </div>
    </main>
  );
}
