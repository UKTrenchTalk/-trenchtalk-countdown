// TC-49: 1-click account switcher sheet. Saved accounts switch instantly using the encrypted on-device vault
// (accountVault.js). Accounts saved before this update, or whose password changed, ask for the password once.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { signInWithEmailAndPassword, signInWithPopup } from "firebase/auth";
import { auth, googleProvider } from "../firebase.js";
import { forgetCredential, loadCredential, saveCredential, savedCredentialUids, onVaultChange } from "./accountVault.js";
import "./accounts.css";

const CREDENTIAL_ERRORS = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials", "auth/user-disabled"];
const MESSAGES = {
  "auth/invalid-credential": "That password didn't work.",
  "auth/invalid-login-credentials": "That password didn't work.",
  "auth/user-not-found": "No account was found with that email.",
  "auth/wrong-password": "That password didn't work.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/too-many-requests": "Too many attempts. Try again in a little while.",
  "auth/popup-closed-by-user": "Google sign-in was cancelled.",
  "auth/popup-blocked": "Your browser blocked the Google sign-in window.",
  "auth/network-request-failed": "Network error. Check your connection.",
  "auth/invalid-email": "Enter a valid email address."
};
const messageFor = (error) => MESSAGES[error?.code] || "Could not sign in to that account.";
const initial = (item) => (item?.displayName || item?.username || item?.email || "T")[0]?.toUpperCase();

/** Keeps a live Set of uids that have a saved (encrypted) sign-in on this device. */
function useVaultUids() {
  const [uids, setUids] = useState(() => new Set());
  useEffect(() => {
    let live = true;
    const load = () => savedCredentialUids().then((list) => { if (live) setUids(new Set(list)); });
    load();
    const off = onVaultChange(load);
    return () => { live = false; off(); };
  }, []);
  return uids;
}

function Avatar({ item, size = 44 }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="tt-acct-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      {item?.avatarUrl && !broken ? <img src={item.avatarUrl} alt="" draggable="false" onError={() => setBroken(true)} /> : <span>{initial(item)}</span>}
    </span>
  );
}

const Check = () => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" /><path d="m7 12.5 3.2 3.2L17 9" fill="none" stroke="var(--tt-accent-ink, #fff)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Spinner = () => <span className="tt-acct-spinner" aria-hidden="true" />;

/**
 * props: user (active Firebase user), accounts (saved account list), startView ("list" | "add"),
 * autoSwitchUid (switch to this saved account as soon as the sheet opens),
 * onClose(), onSwitched(newUser), onForget(uid), onRemember(firebaseUser)
 */
export default function AccountSwitcher({ user, accounts, startView = "list", autoSwitchUid = "", onClose, onSwitched, onForget, onRemember }) {
  const vault = useVaultUids();
  const [view, setView] = useState(startView); // list | password | add
  const [target, setTarget] = useState(null);  // account awaiting a password
  const [busyUid, setBusyUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmForget, setConfirmForget] = useState("");
  const passwordRef = useRef(null);
  const sheetRef = useRef(null);
  const working = busy || !!busyUid;

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape" && !working) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, working]);
  useEffect(() => { if (view === "password") passwordRef.current?.focus(); }, [view]);
  const autoRef = useRef(false);
  useEffect(() => {
    if (autoRef.current || !autoSwitchUid) return;
    autoRef.current = true;
    const item = accounts.find((entry) => entry.uid === autoSwitchUid);
    if (item) switchTo(item);
  }, [autoSwitchUid]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = accounts.filter((item) => item?.uid);
  const isGoogleOnly = (item) => Array.isArray(item?.providers) && item.providers.includes("google.com") && !item.providers.includes("password");

  const finish = (credentialUser) => {
    onRemember?.(credentialUser);
    setPassword(""); setError(""); setBusy(false); setBusyUid("");
    onSwitched?.(credentialUser);
  };

  const askPassword = (item, message = "") => {
    setTarget(item); setPassword(""); setError(message); setNotice(""); setView("password");
  };

  async function googleSwitch(item) {
    setError(""); setBusy(true);
    try {
      googleProvider.setCustomParameters(item?.email ? { prompt: "select_account", login_hint: item.email } : { prompt: "select_account" });
      const result = await signInWithPopup(auth, googleProvider);
      if (item?.uid && result.user.uid !== item.uid) setNotice("Signed in with a different Google account.");
      finish(result.user);
    } catch (err) {
      setError(messageFor(err)); setBusy(false);
    } finally {
      googleProvider.setCustomParameters({});
    }
  }

  async function switchTo(item) {
    if (!item || working || editing) return;
    if (item.uid === user?.uid) { onClose(); return; }
    setError(""); setNotice("");
    setBusyUid(item.uid);
    const saved = await loadCredential(item.uid);
    if (!saved) {
      setBusyUid("");
      if (isGoogleOnly(item)) googleSwitch(item);
      else askPassword(item, "");
      return;
    }
    try {
      const result = await signInWithEmailAndPassword(auth, saved.email, saved.password);
      finish(result.user);
    } catch (err) {
      setBusyUid("");
      if (CREDENTIAL_ERRORS.includes(err?.code)) {
        await forgetCredential(item.uid);
        askPassword(item, "The saved sign-in for this account no longer works. Enter its password once to keep 1-click switching.");
      } else {
        setError(messageFor(err));
      }
    }
  }

  async function submitPassword(event) {
    event.preventDefault();
    const accountEmail = (view === "password" ? target?.email : email.trim()) || "";
    if (!accountEmail || !password) { setError("Enter the email and password."); return; }
    setError(""); setBusy(true);
    try {
      const result = await signInWithEmailAndPassword(auth, accountEmail, password);
      await saveCredential(result.user.uid, result.user.email || accountEmail, password);
      finish(result.user);
    } catch (err) {
      setError(messageFor(err)); setBusy(false);
    }
  }

  async function forget(item) {
    if (confirmForget !== item.uid) { setConfirmForget(item.uid); return; }
    setConfirmForget("");
    await forgetCredential(item.uid);
    onForget?.(item.uid);
  }

  let body;
  if (view === "password" && target) {
    body = (
      <form className="tt-acct-form" onSubmit={submitPassword}>
        <div className="tt-acct-target">
          <Avatar item={target} size={56} />
          <strong>{target.displayName || target.email}</strong>
          <span>{target.username ? `@${target.username}` : target.email}</span>
        </div>
        <p className="tt-acct-hint">Enter the password once. It's encrypted on this device so next time it's a single tap.</p>
        <input type="email" autoComplete="username" value={target.email || ""} readOnly hidden />
        <label className="tt-acct-field"><span>Password</span>
          <input ref={passwordRef} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" required />
        </label>
        {error && <p className="tt-acct-error" role="alert">{error}</p>}
        <button className="tt-acct-primary" type="submit" disabled={busy}>{busy ? <><Spinner /> Switching…</> : "Switch account"}</button>
        <button className="tt-acct-ghost" type="button" disabled={busy} onClick={() => googleSwitch(target)}>Use Google instead</button>
      </form>
    );
  } else if (view === "add") {
    body = (
      <form className="tt-acct-form" onSubmit={submitPassword}>
        <p className="tt-acct-hint">Sign in to another TrenchTalk account. It'll be saved on this device for 1-tap switching.</p>
        <label className="tt-acct-field"><span>Email</span>
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required autoFocus />
        </label>
        <label className="tt-acct-field"><span>Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" required />
        </label>
        {error && <p className="tt-acct-error" role="alert">{error}</p>}
        <button className="tt-acct-primary" type="submit" disabled={busy}>{busy ? <><Spinner /> Signing in…</> : "Sign in"}</button>
        <div className="tt-acct-or"><span>or</span></div>
        <button className="tt-acct-ghost" type="button" disabled={busy} onClick={() => googleSwitch(null)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1 .7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.4a12 12 0 0 0 0 10.9l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z"/></svg>
          Continue with Google
        </button>
      </form>
    );
  } else {
    body = (
      <>
        <ul className="tt-acct-list" role="list">
          {list.map((item) => {
            const active = item.uid === user?.uid;
            const loading = busyUid === item.uid;
            const ready = active || vault.has(item.uid);
            return (
              <li key={item.uid} className={`tt-acct-row ${active ? "is-active" : ""} ${loading ? "is-loading" : ""}`}>
                <button type="button" className="tt-acct-item" disabled={working && !loading} aria-current={active ? "true" : undefined} onClick={() => switchTo(item)}>
                  <Avatar item={item} />
                  <span className="tt-acct-text">
                    <strong>{item.displayName || item.email}</strong>
                    <small>{item.username ? `@${item.username}` : item.email}{!ready && <em> · tap to sign in once</em>}</small>
                  </span>
                  <span className="tt-acct-state">{loading ? <Spinner /> : active ? <span className="tt-acct-check"><Check /></span> : null}</span>
                </button>
                {editing && !active && (
                  <button type="button" className={`tt-acct-forget ${confirmForget === item.uid ? "is-confirm" : ""}`} onClick={() => forget(item)}>
                    {confirmForget === item.uid ? "Remove" : "Forget"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {error && <p className="tt-acct-error" role="alert">{error}</p>}
        {notice && <p className="tt-acct-hint">{notice}</p>}
        <button type="button" className="tt-acct-add" disabled={working} onClick={() => { setError(""); setPassword(""); setEmail(""); setView("add"); }}>
          <span className="tt-acct-add-icon" aria-hidden="true">+</span> Add account
        </button>
      </>
    );
  }

  const title = view === "add" ? "Add account" : view === "password" ? "Confirm it's you" : "Switch account";
  return createPortal(
    <div className="tt-acct-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !working) onClose(); }}>
      <section ref={sheetRef} className="tt-acct-sheet" role="dialog" aria-modal="true" aria-labelledby="tt-acct-title">
        <span className="tt-acct-grabber" aria-hidden="true" />
        <header className="tt-acct-head">
          {view !== "list" && list.length > 0
            ? <button type="button" className="tt-acct-icon" aria-label="Back" disabled={working} onClick={() => { setView("list"); setError(""); setPassword(""); }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg></button>
            : <span className="tt-acct-icon is-spacer" />}
          <h2 id="tt-acct-title">{title}</h2>
          {view === "list" && list.some((item) => item.uid !== user?.uid)
            ? <button type="button" className="tt-acct-edit" disabled={working} onClick={() => { setEditing((v) => !v); setConfirmForget(""); }}>{editing ? "Done" : "Edit"}</button>
            : <button type="button" className="tt-acct-icon" aria-label="Close" disabled={working} onClick={onClose}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>}
        </header>
        <div className="tt-acct-body">{body}</div>
        {view === "list" && <p className="tt-acct-foot">Saved sign-ins are encrypted on this device only. Anyone using this unlocked device can switch into them, so forget accounts on shared devices.</p>}
      </section>
    </div>,
    document.body
  );
}
