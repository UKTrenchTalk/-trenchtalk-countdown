import { useEffect, useState } from "react";
import { sendEmailVerification } from "firebase/auth";
import { auth } from "../firebase.js";

// Non-blocking bar for email/password accounts that have not verified their address yet.
export default function EmailVerifyBanner({ user }) {
  const [verified, setVerified] = useState(Boolean(user?.emailVerified));
  const [note, setNote] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  const needs = user?.providerData?.some(p => p.providerId === "password") && !user.emailVerified && !verified;
  if (!needs) return null;
  async function resend() {
    if (cooldown > 0 || !auth.currentUser) return;
    try { await sendEmailVerification(auth.currentUser); setNote("Verification email sent. Check your inbox and spam."); setCooldown(60); }
    catch (e) { setNote(e?.code === "auth/too-many-requests" ? "Too many requests. Try again in a few minutes." : "Could not send the email. Try again soon."); setCooldown(15); }
  }
  async function check() {
    if (!auth.currentUser || busy) return;
    setBusy(true);
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) setVerified(true); else setNote("Not verified yet. Open the link in your email first.");
    } catch { setNote("Could not check right now. Try again."); }
    setBusy(false);
  }
  return <div className="tt-verify-bar" role="status">
    <span>Please verify your email ({user.email})</span>
    {note && <em>{note}</em>}
    <button type="button" onClick={resend} disabled={cooldown > 0}>{cooldown > 0 ? "Resend in " + cooldown + "s" : "Resend email"}</button>
    <button type="button" onClick={check} disabled={busy}>I've verified</button>
  </div>;
}
