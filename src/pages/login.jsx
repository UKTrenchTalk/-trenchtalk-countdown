import React, { Fragment, useEffect, useRef, useState } from "react";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  deleteUser,
  signOut
} from "firebase/auth";

import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp
} from "firebase/firestore";

import { auth, db, googleProvider } from "../firebase";
import { LEGAL_VERSION, legalPath } from "../legal/legalContent.js";
import { isNativeApp } from "../native/nativeBridge.js";
import { formatWait, loginStatus, recordLoginFailure, recordLoginSuccess, resetAllowed } from "../security/loginGuard.js";
import { TTIcon } from "../components/TTLogo.jsx";
import { splashPhase } from "../components/Splash.jsx";
import { humanCheckAvailable, recentlyVerified, requestHumanCheck } from "../security/turnstile.js";
import { saveCredential } from "../accounts/accountVault.js";

// USERNAMES THAT CANNOT BE REGISTERED
const RESERVED_USERNAMES = [
  "admin", "administrator", "moderator", "support", "staff",
  "help", "security", "official", "system",
  "root", "null", "undefined", "elonmusk", "mrbeast",
  "youtube", "discord", "instagram", "tiktok", "twitter",
  "google", "facebook", "microsoft", "apple", "trenchtalk"
];

function validateUsername(value) {
  const username = value.trim().toLowerCase();

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return {
      valid: false,
      message: "Usernames must be 3–20 characters and use only letters, numbers and underscores."
    };
  }

  if (RESERVED_USERNAMES.includes(username)) {
    return {
      valid: false,
      message: "This username is reserved and cannot be registered."
    };
  }

  return { valid: true, username };
}

function getErrorMessage(error) {
  const errors = {
    "auth/email-already-in-use": "We couldn't create an account with that email. If it's yours, sign in or reset your password.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Your password must be at least 6 characters.",
    // Same message for all three so the form never reveals whether an account exists.
    "auth/user-not-found": "Your email or password is incorrect.",
    "auth/wrong-password": "Your email or password is incorrect.",
    "auth/invalid-credential": "Your email or password is incorrect.",
    "auth/popup-closed-by-user": "Google sign-in was cancelled.",
    "auth/popup-blocked": "Your browser blocked the Google sign-in window.",
    "auth/network-request-failed": "Network error. Check your internet connection.",
    "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
    "auth/user-disabled": "Your email or password is incorrect.",
    "auth/unauthorized-domain": "This domain isn't authorised in Firebase."
  };

  return errors[error.code] || "Something went wrong. Please try again.";
}

// Firebase errors carry a raw "Firebase: Error (auth/...)" message: always show the friendly one.
function messageFor(error) {
  if (error?.code && String(error.code).startsWith("auth/")) return getErrorMessage(error);
  return error?.message || getErrorMessage(error || {});
}
// TC-67: unified launch + login page. Public sign-in stays locked until launch.
const LAUNCH_AT_MS = Date.parse("2026-12-20T12:00:00Z"); // Sun 20 Dec 2026, 12:00 GMT
const ADMIN_PASSCODE = "LOWKAXBI";
const BETA_PASSCODE = "YEPIMALLOWEDTOBETATEST";
const BETA_UNLOCK_KEY = "tt-beta-unlocked-v2";
function readLaunchUnlock() {
  try {
    return sessionStorage.getItem(BETA_UNLOCK_KEY) === "true" || sessionStorage.getItem("tt-admin-unlocked") === "true";
  } catch { return false; }
}
function launchLockedNow() {
  return Date.now() < LAUNCH_AT_MS && !readLaunchUnlock();
}

const CREDENTIAL_ERRORS = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email", "auth/user-disabled", "auth/invalid-login-credentials"];


// Decorative featured community on the login hero. Change this object to spotlight a different one.
// Member counts are omitted: community docs aren't readable while signed out, and we never invent numbers.
const FEATURED_COMMUNITY = {
  name: "TrenchTalk",
  handle: "c/trenchtalkhq",
  line: "Official updates and news"
};

function FeaturedCard({ compact = false, className = "" }) {
  const { name, handle, line } = FEATURED_COMMUNITY;
  const focusForm = () => { try { document.getElementById("email")?.focus(); } catch { /* ignore */ } };
  return (
    <button type="button" className={`tt-lg-feat ${compact ? "is-compact" : ""} ${className}`} onClick={focusForm} aria-label={`Featured community: ${name}`}>
      <em>Featured community</em>
      <div className="tt-lg-feat-row">
        <span className="tt-lg-feat-av" aria-hidden="true"><TTIcon size={compact ? 22 : 36} /></span>
        <span className="tt-lg-feat-meta">
          <strong>{name}</strong>
          <span>{handle}</span>
        </span>
      </div>
      {!compact && <p>{line}</p>}
    </button>
  );
}

export default function Login() {
  const [mode, setMode] = useState("login");
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleUser, setGoogleUser] = useState(null);
  // out13: login lockout countdown (client-side; Firebase also throttles on its side).
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lockedUntil <= Date.now()) return undefined;
    const timer = setInterval(() => { setNow(Date.now()); if (Date.now() >= lockedUntil) setNotice(""); }, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);
  const lockWait = Math.max(0, lockedUntil - now);

  // TC-67: launch countdown; unlocks live on the tick at 12:00 GMT.
  const [launchNow, setLaunchNow] = useState(() => Date.now());
  const [betaUnlocked, setBetaUnlocked] = useState(readLaunchUnlock);
  const [betaOpen, setBetaOpen] = useState(false);
  const [betaCode, setBetaCode] = useState("");
  const [betaError, setBetaError] = useState("");
  const prelaunch = launchNow < LAUNCH_AT_MS;
  const locked = prelaunch && !betaUnlocked;
  useEffect(() => {
    if (Date.now() >= LAUNCH_AT_MS) return undefined;
    const id = setInterval(() => {
      const t = Date.now();
      setLaunchNow(t);
      if (t >= LAUNCH_AT_MS) { setBetaOpen(false); clearInterval(id); }
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const launchDiff = Math.max(0, LAUNCH_AT_MS - launchNow);
  const launchUnits = [
    ["Days", Math.floor(launchDiff / 86400000)],
    ["Hours", Math.floor(launchDiff / 3600000) % 24],
    ["Minutes", Math.floor(launchDiff / 60000) % 60],
    ["Seconds", Math.floor(launchDiff / 1000) % 60],
  ];
  function submitBetaCode(event) {
    event.preventDefault();
    // Same checks as the old countdown page: beta code is case-insensitive, admin code is exact.
    if (betaCode.trim().toUpperCase() === BETA_PASSCODE) {
      try { sessionStorage.setItem(BETA_UNLOCK_KEY, "true"); } catch { /* ignore */ }
      setBetaUnlocked(true); setBetaOpen(false); setBetaError("");
    } else if (betaCode === ADMIN_PASSCODE) {
      try { sessionStorage.setItem("tt-admin-unlocked", "true"); } catch { /* ignore */ }
      setBetaUnlocked(true); setBetaOpen(false); setBetaError("");
    } else {
      setBetaError("Incorrect passcode. Please try again.");
    }
    setBetaCode("");
  }

  const isRegister = mode === "register";
  const isGoogleRegistration = Boolean(googleUser);

  // out13b: entrance animation waits for the splash hand-off; on phones keep the focused field above the keyboard.
  const rootRef = useRef(null);
  const [entered, setEntered] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);
  useEffect(() => {
    if (splashPhase() !== "show") {
      const id = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(id);
    }
    const go = () => setEntered(true);
    window.addEventListener("tt-splash-leave", go, { once: true });
    const fallback = setTimeout(go, 6000);
    return () => { window.removeEventListener("tt-splash-leave", go); clearTimeout(fallback); };
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    const onResize = () => {
      if (!vv) return;
      const open = window.matchMedia("(max-width: 899px)").matches && vv.height < window.innerHeight - 140;
      setKbOpen(open);
    };
    const onFocus = (event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement) || !/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.type === "checkbox") return;
      if (!window.matchMedia("(max-width: 899px)").matches) return;
      setTimeout(() => { try { el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* old browser */ } }, 320);
    };
    vv?.addEventListener("resize", onResize);
    document.addEventListener("focusin", onFocus);
    return () => { vv?.removeEventListener("resize", onResize); document.removeEventListener("focusin", onFocus); };
  }, []);
  // Gentle pointer parallax for the floating scene (desktop only, skipped for reduced motion).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce), (hover: none)").matches) return undefined;
    const onMove = (event) => {
      el.style.setProperty("--px", ((event.clientX / window.innerWidth) * 2 - 1).toFixed(3));
      el.style.setProperty("--py", ((event.clientY / window.innerHeight) * 2 - 1).toFixed(3));
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  // CHECK AND RESERVE A USERNAME
  async function reserveUsername(user, rawUsername) {
    const validation = validateUsername(rawUsername);

    if (!validation.valid) {
      throw new Error(validation.message);
    }

    const username = validation.username;
    const usernameRef = doc(db, "usernames", username);
    const userRef = doc(db, "users", user.uid);
    const publicProfileRef = doc(db, "publicProfiles", user.uid);

    await runTransaction(db, async (transaction) => {
      const usernameSnapshot = await transaction.get(usernameRef);
      const userSnapshot = await transaction.get(userRef);

      if (usernameSnapshot.exists()) {
        throw new Error("That username has already been taken. Please choose another.");
      }

      if (userSnapshot.exists()) {
        throw new Error("This account already has a profile.");
      }

      transaction.set(usernameRef, {
        uid: user.uid,
        username,
        createdAt: serverTimestamp()
      });

      transaction.set(userRef, {
        username,
        usernameLower: username,
        email: user.email,
        photoURL: user.photoURL || null,
        bio: "",
        role: "user",
        acceptedTermsVersion: LEGAL_VERSION,
        acceptedAt: serverTimestamp(),
        createdAt: serverTimestamp()
      });

      // Publish a minimal, whitelisted profile immediately at registration.
      transaction.set(publicProfileRef, {
        uid: user.uid,
        username,
        displayName: username,
        bio: "",
        avatarUrl: user.photoURL || "",
        bannerUrl: "",
        updatedAt: serverTimestamp()
      });
    });

    await updateProfile(user, {
      displayName: username
    });

    return username;
  }

  // EMAIL REGISTRATION AND LOGIN
  async function handleSubmit(event) {
    event.preventDefault();
    if (launchLockedNow()) {
      setNotice("TrenchTalk launches Sunday 20 December at 12:00 GMT. Sign-in opens then.");
      return;
    }

    setNotice("");
    setLoading(true);

    let createdUser = null;

    try {
      const form = event.currentTarget;
      const email = form.email.value.trim();
      const password = form.password.value;

      if (isRegister) {
        if (!form.acceptTerms?.checked) {
          throw new Error("Please agree to the Terms and Privacy Policy and confirm you understand the risks.");
        }

        const validation = validateUsername(form.username.value);

        if (!validation.valid) {
          throw new Error(validation.message);
        }

        const usernameRef = doc(db, "usernames", validation.username);
        const existingUsername = await getDoc(usernameRef);

        if (existingUsername.exists()) {
          throw new Error("That username has already been taken. Please choose another.");
        }

        const result = await createUserWithEmailAndPassword(
          auth,
          email,
          password
        );

        createdUser = result.user;

        await reserveUsername(createdUser, validation.username);
        try { await sendEmailVerification(createdUser); } catch (mailError) { console.warn('Verification email not sent:', mailError); } // never blocks sign-up
        saveCredential(createdUser.uid, createdUser.email || email, password); // TC-49: 1-click account switching

        setNotice(
          `Account created successfully. Welcome to TrenchTalk, ${validation.username}.`
        );
      } else {
        // out13: escalating lockout per email + per device, and a human check after the first lockout.
        const status = loginStatus(email);
        if (status.locked) {
          setLockedUntil(Date.now() + status.waitMs); setNow(Date.now());
          throw new Error(`Too many attempts. Try again in ${formatWait(status.waitMs)}.`);
        }
        if (status.needsHuman && humanCheckAvailable() && !recentlyVerified()) {
          const human = await requestHumanCheck("A few sign-in attempts didn't work.", "login");
          if (!human) throw new Error("Please complete the quick human check to sign in.");
        }

        let result;
        try {
          result = await signInWithEmailAndPassword(
            auth,
            email,
            password
          );
        } catch (signInError) {
          if (CREDENTIAL_ERRORS.includes(signInError?.code) || signInError?.code === "auth/too-many-requests") {
            const after = recordLoginFailure(email);
            if (after.locked) { setLockedUntil(Date.now() + after.waitMs); setNow(Date.now()); }
            const base = getErrorMessage(signInError);
            throw new Error(after.locked ? `${base} Too many attempts — try again in ${formatWait(after.waitMs)}.` : base);
          }
          throw signInError;
        }
        recordLoginSuccess(email);
        saveCredential(result.user.uid, result.user.email || email, password); // TC-49: 1-click account switching

        const profileRef = doc(db, "users", result.user.uid);
        const profile = await getDoc(profileRef);

        if (!profile.exists()) {
          setNotice("Your account needs a username before you can continue. Please contact support.");
        } else {
          setNotice("Successfully signed in. Welcome back.");
        }
      }
    } catch (error) {
      if (createdUser && auth.currentUser?.uid === createdUser.uid) {
        try {
          await deleteUser(createdUser);
        } catch (cleanupError) {
          console.error("Account cleanup failed:", cleanupError);
        }
      }

      setNotice(messageFor(error));
    } finally {
      setLoading(false);
    }
  }

  // GOOGLE SIGN-IN
  async function handleGoogleSignIn() {
    if (launchLockedNow()) {
      setNotice("TrenchTalk launches Sunday 20 December at 12:00 GMT. Sign-in opens then.");
      return;
    }
    setNotice("");
    setLoading(true);

    try {
      const result = await signInWithPopup(auth, googleProvider);

      const profileRef = doc(db, "users", result.user.uid);
      const profile = await getDoc(profileRef);

      if (profile.exists()) {
        setNotice("Successfully signed in with Google. Welcome back.");
      } else {
        setGoogleUser(result.user);
        setMode("register");
        setNotice("Choose a username to finish creating your TrenchTalk account.");
      }
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  // COMPLETE GOOGLE REGISTRATION
  async function handleGoogleRegistration(event) {
    event.preventDefault();
    if (launchLockedNow()) {
      setNotice("TrenchTalk launches Sunday 20 December at 12:00 GMT. Sign-in opens then.");
      return;
    }

    setNotice("");
    setLoading(true);

    try {
      if (!event.currentTarget.acceptTerms?.checked) {
        throw new Error("Please agree to the Terms and Privacy Policy and confirm you understand the risks.");
      }

      const username = event.currentTarget.username.value;

      await reserveUsername(googleUser, username);

      setNotice("Your TrenchTalk account has been created successfully.");
      setGoogleUser(null);
    } catch (error) {
      setNotice(messageFor(error));
    } finally {
      setLoading(false);
    }
  }

  // CANCEL GOOGLE REGISTRATION
  async function cancelGoogleRegistration() {
    setLoading(true);

    try {
      await signOut(auth);
      setGoogleUser(null);
      setMode("login");
      setNotice("");
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  // PASSWORD RESET
  async function handlePasswordReset() {
    if (launchLockedNow()) {
      setNotice("TrenchTalk launches Sunday 20 December at 12:00 GMT. Sign-in opens then.");
      return;
    }
    const email = document.getElementById("email")?.value.trim();

    if (!email) {
      setNotice("Enter your email address first, then select Forgot password.");
      return;
    }

    if (!resetAllowed()) {
      setNotice("You've asked for a few reset emails already. Check your inbox (and spam), or try again in 15 minutes.");
      return;
    }

    setNotice("");
    setLoading(true);

    // Same reply whether or not the account exists (no account enumeration).
    const generic = "If an account exists for that email, we've sent a password reset link. Check your inbox and spam.";
    try {
      await sendPasswordResetEmail(auth, email);
      setNotice(generic);
    } catch (error) {
      setNotice(["auth/user-not-found", "auth/invalid-email"].includes(error?.code) ? generic : getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  const lockIcon = (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="3" /><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" /></svg>
  );
  const stripItems = [
    ["M", "moonboi_7", "wait what 👀", "#b9e24a"], ["", "", "$APE  +312%", "hot"], ["D", "degen88", "this one is moving 🔥", "#8fd3ff"],
    ["A", "ape_anon", "dev?", "#ffc46b"], ["", "", "CA 7xKp…9fQz", "hot"], ["G", "gm_trench", "gm trenches ☀️", "#e4a2ff"]
  ];
  const tabTo = (next) => { setMode(next); setNotice(""); setShowPassword(false); };
  const agree = (
    <label className="tt-lg-check tt-lg-agree">
      <input type="checkbox" name="acceptTerms" required />
      <span>
        I'm 18 or over and I agree to the{" "}
        <a href={legalPath("terms")} target="_blank" rel="noopener noreferrer">Terms</a> and{" "}
        <a href={legalPath("privacy")} target="_blank" rel="noopener noreferrer">Privacy Policy</a>, and I understand the{" "}
        <a href={legalPath("risk")} target="_blank" rel="noopener noreferrer">risks</a>. Nothing on TrenchTalk is financial advice.
      </span>
    </label>
  );

  return (
    <div ref={rootRef} className={`tt-lg tt-u3d ${locked ? "is-locked" : ""} ${prelaunch ? "is-prelaunch" : "is-launched"} ${entered ? "is-in" : ""} ${kbOpen ? "is-kb" : ""} ${isRegister ? "is-register" : ""}`}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap');

        /* out13b: motion-graphics login. Split hero + borderless form. No grid, no boxed cards. */
        * { box-sizing: border-box; }
        html, body, #root { margin: 0; width: 100%; min-height: 100%; }
        body { background: #050806; }

        .tt-lg {
          --lime: #D4FB0C;
          --ink: #f1f6ea;
          --muted: rgba(241, 246, 234, .6);
          --faint: rgba(241, 246, 234, .38);
          --hero: #050806;
          --panel: #0d130e;
          --field: rgba(255, 255, 255, .06);
          --out: cubic-bezier(.16, 1, .3, 1);
          --io: cubic-bezier(.65, 0, .35, 1);
          --soft: cubic-bezier(.45, 0, .2, 1);
          --px: 0; --py: 0;
          position: relative; display: grid; grid-template-columns: 55fr 45fr; min-height: 100vh; min-height: 100dvh;
          background: var(--hero); color: var(--ink); overflow-x: clip;
          font-family: 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; -webkit-font-smoothing: antialiased;
        }

        /* ---------- entrance (starts when the splash hands off) ---------- */
        .tt-lg-rise { opacity: 0; animation: tt-lg-rise 1s var(--d, 0s) var(--out) both; animation-play-state: paused; }
        .tt-lg.is-in .tt-lg-rise, .tt-lg.is-in .tt-lg-in, .tt-lg.is-in .tt-lg-word, .tt-lg.is-in .tt-lg-panel { animation-play-state: running; }
        @keyframes tt-lg-rise { from { opacity: 0; transform: translateY(22px); filter: blur(8px); } to { opacity: 1; transform: none; filter: blur(0); } }

        /* ---------- hero ---------- */
        .tt-lg-hero { position: sticky; top: 0; height: 100vh; height: 100dvh; align-self: start; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; padding: clamp(28px, 4.6vh, 52px) clamp(32px, 4.4vw, 72px) clamp(36px, 7vh, 80px); isolation: isolate; }
        .tt-lg-bg { position: absolute; inset: 0; z-index: -3; background: radial-gradient(90% 70% at 22% 38%, #0e1c0a 0%, #070d06 52%, #050806 80%); }
        .tt-lg-orb { position: absolute; z-index: -2; left: -8%; top: 4%; width: 78%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(closest-side, rgba(212, 251, 12, .30), rgba(212, 251, 12, .09) 52%, transparent 76%); filter: blur(10px); opacity: 0; animation: tt-lg-orb-in 1.8s .1s var(--out) forwards paused, tt-lg-orb-drift 16s 1.5s var(--soft) infinite alternate; }
        .tt-lg.is-in .tt-lg-orb { animation-play-state: running; }
        .tt-lg-orb.is-b { left: auto; right: -14%; top: auto; bottom: -26%; width: 56%; opacity: 0; background: radial-gradient(closest-side, rgba(212, 251, 12, .15), transparent 72%); animation: tt-lg-orb-in 2.2s .4s var(--out) forwards paused, tt-lg-orb-drift 20s 2s var(--soft) infinite alternate-reverse; }
        @keyframes tt-lg-orb-in { to { opacity: 1; } }
        @keyframes tt-lg-orb-drift { from { transform: translate3d(0, 0, 0) scale(1); } to { transform: translate3d(5%, 7%, 0) scale(1.1); } }
        .tt-lg-sweep { position: absolute; z-index: -1; inset: -20% 0; pointer-events: none; background: linear-gradient(100deg, transparent 38%, rgba(236, 255, 150, .07) 50%, transparent 62%) no-repeat; background-size: 240% 100%; background-position: 140% 0; animation: tt-lg-sweep 11s 2.4s var(--io) infinite; }
        @keyframes tt-lg-sweep { 0% { background-position: 140% 0; } 30%, 100% { background-position: -40% 0; } }
        .tt-lg-vig { position: absolute; inset: 0; z-index: -1; pointer-events: none; background: linear-gradient(0deg, rgba(5, 8, 6, .85), transparent 38%), radial-gradient(120% 100% at 40% 40%, transparent 60%, rgba(0, 0, 0, .5)); }

        .tt-lg-top { display: flex; align-items: center; gap: 14px; }
        .tt-lg-lock { display: inline-flex; align-items: center; gap: .36em; font-size: clamp(26px, 2.6vw, 36px); font-weight: 800; letter-spacing: -.01em; line-height: 1; }
        .tt-lg-lock .tt-mark { width: 1.6em; height: 1.6em; filter: drop-shadow(0 0 .22em rgba(212, 251, 12, .4)); }
        .tt-lg-lock b { font-weight: 800; } .tt-lg-lock b i { font-style: normal; color: var(--lime); }
        .tt-lg-beta { margin-left: 4px; padding: 4px 9px; border-radius: 99px; background: rgba(212, 251, 12, .12); color: var(--lime); font-size: 10.5px; font-weight: 800; letter-spacing: .16em; line-height: 1; }

        /* floating scene */
        .tt-lg-scene { position: absolute; inset: 0; z-index: -1; pointer-events: none; }
        .tt-lg-layer { position: absolute; inset: 0; transition: transform .9s var(--out); }
        .tt-lg-layer.l1 { transform: translate3d(calc(var(--px) * -16px), calc(var(--py) * -12px), 0); }
        .tt-lg-layer.l2 { transform: translate3d(calc(var(--px) * -8px), calc(var(--py) * -6px), 0); }
        .tt-lg-layer.l3 { transform: translate3d(calc(var(--px) * -3px), calc(var(--py) * -2px), 0); }
        .tt-lg-in { position: absolute; opacity: 0; animation: tt-lg-pop 1.3s var(--d, .5s) var(--out) both paused; }
        @keyframes tt-lg-pop { from { opacity: 0; transform: translateY(40px) scale(.9); filter: blur(12px); } to { opacity: var(--o, 1); transform: none; filter: blur(var(--b, 0px)); } }
        .tt-lg-float { animation: tt-lg-drift var(--dur, 9s) var(--dl, 0s) var(--soft) infinite alternate; will-change: transform; }
        @keyframes tt-lg-drift { from { transform: translate3d(0, 0, 0) rotate(var(--r0, -1deg)); } to { transform: translate3d(var(--dx, 0px), var(--dy, -16px), 0) rotate(var(--r1, 1deg)); } }

        .tt-lg-bub { display: flex; align-items: center; gap: 12px; padding: 12px 18px 12px 12px; border-radius: 22px 22px 22px 8px; background: linear-gradient(160deg, rgba(38, 46, 34, .92), rgba(22, 28, 20, .92)); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .7), inset 0 1px 0 rgba(255, 255, 255, .06); white-space: nowrap; }
        .tt-lg-bub.me { border-radius: 22px 22px 8px 22px; background: linear-gradient(160deg, rgba(212, 251, 12, .94), rgba(176, 222, 8, .94)); color: #0a1200; }
        .tt-lg-av { flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-size: 15px; font-weight: 800; color: #0a1200; background: var(--c, #b9e24a); }
        .tt-lg-bub small { display: block; margin-bottom: 2px; font-size: 12px; font-weight: 700; color: #bcd9a6; letter-spacing: .01em; }
        .tt-lg-bub span { font-size: 16px; font-weight: 600; color: #eef6e8; }
        .tt-lg-bub.me span { color: #0a1200; font-weight: 700; }
        .tt-lg-react { display: inline-flex; gap: 8px; padding: 8px 14px; border-radius: 99px; background: rgba(38, 46, 34, .9); box-shadow: 0 16px 40px -10px rgba(0, 0, 0, .7); font-size: 14px; font-weight: 700; color: #e8f3e2; }
        .tt-lg-coin { width: 250px; padding: 18px 20px 16px; border-radius: 26px; background: linear-gradient(160deg, rgba(34, 42, 30, .95), rgba(18, 24, 17, .95)); box-shadow: 0 30px 80px -14px rgba(0, 0, 0, .75), 0 0 60px -10px rgba(212, 251, 12, .22), inset 0 1px 0 rgba(255, 255, 255, .07); }
        .tt-lg-coin header { display: flex; align-items: center; gap: 10px; font-size: 15px; font-weight: 800; color: #fff; }
        .tt-lg-coin header em { font-style: normal; margin-left: auto; font-size: 11px; color: var(--faint); font-weight: 700; letter-spacing: .06em; }
        .tt-lg-coin .pct { margin: 10px 0 2px; font-size: 44px; font-weight: 800; letter-spacing: -.03em; color: var(--lime); line-height: 1; text-shadow: 0 0 24px rgba(212, 251, 12, .4); }
        .tt-lg-coin svg { display: block; width: 100%; height: 54px; overflow: visible; }
        .tt-lg-coin svg path { fill: none; stroke: #3ddc84; stroke-width: 3.2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 1; animation: tt-lg-line 2.2s 1.2s var(--io) forwards paused; }
        .tt-lg.is-in .tt-lg-coin svg path { animation-play-state: running; }
        @keyframes tt-lg-line { to { stroke-dashoffset: 0; } }
        .tt-lg-coin footer { display: flex; align-items: center; gap: 8px; white-space: nowrap; margin-top: 10px; font-size: 12px; font-weight: 700; color: var(--muted); }
        .tt-lg-coin footer i { font-style: normal; padding: 4px 9px; border-radius: 99px; background: rgba(255, 255, 255, .07); font-size: 11.5px; }


        .tt-lg-feat { display: block; width: 252px; padding: 14px 16px 15px; border: 0; text-align: left; cursor: default; pointer-events: auto; border-radius: 24px; background: linear-gradient(160deg, rgba(38, 46, 34, .94), rgba(22, 28, 20, .94)); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .7), inset 0 1px 0 rgba(255, 255, 255, .06); color: inherit; font: inherit; }
        .tt-lg-feat em { display: block; margin: 0 0 10px; font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--lime); }
        .tt-lg-feat-row { display: flex; align-items: center; gap: 11px; }
        .tt-lg-feat-av { flex: none; width: 40px; height: 40px; border-radius: 13px; display: grid; place-items: center; background: #0a1200; box-shadow: inset 0 0 0 1px rgba(212, 251, 12, .35); }
        .tt-lg-feat-av .tt-mark { width: 28px; height: 28px; }
        .tt-lg-feat-meta { min-width: 0; }
        .tt-lg-feat strong { display: block; font-size: 16px; font-weight: 800; color: #fff; letter-spacing: -.01em; }
        .tt-lg-feat-meta > span { display: block; margin-top: 1px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
        .tt-lg-feat p { margin: 10px 0 0; font-size: 13.5px; font-weight: 500; line-height: 1.4; color: var(--faint); }
        .tt-lg-feat-phone { display: none; }

        /* copy */
        .tt-lg-copy { position: relative; max-width: 640px; }
        .tt-lg-h1 { margin: 0; text-wrap: balance; font-size: clamp(46px, 5.7vw, 92px); font-weight: 800; line-height: .98; letter-spacing: -.045em; }
        .tt-lg-word { display: inline-block; opacity: 0; animation: tt-lg-wordin 1s var(--d, 0s) var(--out) both paused; }
        .tt-lg-word.lime { color: var(--lime); text-shadow: 0 0 40px rgba(212, 251, 12, .3); }
        @keyframes tt-lg-wordin { from { opacity: 0; transform: translateY(.3em) scale(1.12); filter: blur(14px); } to { opacity: 1; transform: none; filter: blur(0); } }
        .tt-lg-sub { margin: clamp(14px, 2.4vh, 24px) 0 0; max-width: 430px; text-wrap: balance; font-size: clamp(16px, 1.35vw, 19px); line-height: 1.5; font-weight: 500; color: var(--muted); }
        .tt-lg-trust { margin: 22px 0 0; display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13px; font-weight: 600; color: var(--faint); }
        .tt-lg-trust span::before { content: ""; display: inline-block; width: 5px; height: 5px; margin-right: 8px; vertical-align: middle; border-radius: 50%; background: var(--lime); box-shadow: 0 0 8px var(--lime); }

        /* ---------- form panel ---------- */
        .tt-lg-panel { position: relative; display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; padding: clamp(24px, 4vh, 48px) clamp(28px, 4.4vw, 72px) 18px; background: var(--panel); box-shadow: -40px 0 90px -20px rgba(0, 0, 0, .8); opacity: 0; animation: tt-lg-panel 1.1s .05s var(--out) both paused; z-index: 2; }
        @keyframes tt-lg-panel { from { opacity: 0; transform: translateX(46px); } to { opacity: 1; transform: none; } }
        .tt-lg-panel::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 140px; pointer-events: none; background: linear-gradient(90deg, rgba(212, 251, 12, .035), transparent); }
        .tt-lg-formwrap { position: relative; width: 100%; max-width: 410px; margin: auto; padding: 12px 0; }

        .tt-lg-tabs { position: relative; display: grid; grid-template-columns: 1fr 1fr; padding: 5px; border-radius: 99px; background: var(--field); }
        .tt-lg-tabs i { position: absolute; top: 5px; bottom: 5px; left: 5px; width: calc(50% - 5px); border-radius: 99px; background: rgba(255, 255, 255, .11); box-shadow: 0 6px 20px -6px rgba(0, 0, 0, .6); transition: transform .5s var(--out); }
        .tt-lg.is-register .tt-lg-tabs i { transform: translateX(100%); }
        .tt-lg-tabs button { position: relative; z-index: 1; height: 42px; border: 0; background: none; color: var(--muted); font: 700 14.5px/1 inherit; font-family: inherit; border-radius: 99px; cursor: pointer; transition: color .3s; }
        .tt-lg-tabs button[aria-selected="true"] { color: #fff; }
        .tt-lg-tabs button:hover { color: #fff; }

        .tt-lg-title { margin: 22px 0 0; font-size: clamp(32px, 2.9vw, 42px); font-weight: 800; line-height: 1.05; letter-spacing: -.035em; }
        .tt-lg-lead { margin: 10px 0 0; font-size: 15.5px; line-height: 1.5; color: var(--muted); }
        .tt-lg-form { display: flex; flex-direction: column; gap: 12px; margin-top: 18px; }
        .tt-lg-field label { display: block; margin: 0 0 7px 4px; font-size: 13px; font-weight: 700; color: var(--muted); letter-spacing: .01em; }
        .tt-lg-field input[type="text"], .tt-lg-field input[type="email"], .tt-lg-field input[type="password"] {
          width: 100%; height: 52px; padding: 0 18px; border: 0; border-radius: 16px; outline: 0; background: var(--field); color: #fff; font: 500 16px/1 'DM Sans', system-ui, sans-serif;
          transition: background .25s, box-shadow .3s var(--out);
        }
        .tt-lg-field input::placeholder { color: rgba(241, 246, 234, .28); }
        .tt-lg-field input:hover { background: rgba(255, 255, 255, .08); }
        .tt-lg-field input:focus { background: rgba(255, 255, 255, .09); box-shadow: 0 0 0 2px var(--lime), 0 0 0 7px rgba(212, 251, 12, .12), 0 10px 40px -10px rgba(212, 251, 12, .35); }
        .tt-lg-field input:-webkit-autofill { -webkit-text-fill-color: #fff; box-shadow: 0 0 0 100px #1a2118 inset; caret-color: #fff; }
        .tt-lg-pw { position: relative; }
        .tt-lg-pw input { padding-right: 76px !important; }
        .tt-lg-pw button { position: absolute; right: 7px; top: 6px; height: 40px; padding: 0 12px; border: 0; border-radius: 12px; background: none; color: var(--muted); font: 800 11.5px/1 inherit; font-family: inherit; letter-spacing: .1em; cursor: pointer; transition: color .2s, background .2s; }
        .tt-lg-pw button:hover { color: var(--lime); background: rgba(255, 255, 255, .06); }

        .tt-lg-options { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: -2px; font-size: 14px; }
        .tt-lg-check { display: flex; align-items: flex-start; gap: 11px; color: var(--muted); cursor: pointer; line-height: 1.45; }
        .tt-lg-check input { appearance: none; -webkit-appearance: none; flex: none; width: 21px; height: 21px; margin: 0; border-radius: 7px; background: rgba(255, 255, 255, .09); cursor: pointer; transition: background .2s, box-shadow .3s var(--out); }
        .tt-lg-check input:hover { background: rgba(255, 255, 255, .14); }
        .tt-lg-check input:checked { background: var(--lime) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%230a1200' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center / 15px no-repeat; box-shadow: 0 0 18px rgba(212, 251, 12, .4); }
        .tt-lg-check input:focus-visible { box-shadow: 0 0 0 2px var(--lime); }
        .tt-lg-agree { font-size: 13px; color: var(--faint); padding: 2px 2px 0; }
        .tt-lg-agree input { margin-top: 1px; }
        .tt-lg a { color: #dfe9d6; text-decoration: underline; text-decoration-color: rgba(212, 251, 12, .4); text-underline-offset: 3px; transition: color .2s; }
        .tt-lg a:hover { color: var(--lime); }
        .tt-lg-forgot { border: 0; background: none; padding: 4px 0; color: var(--lime); font: 700 14px/1 inherit; font-family: inherit; cursor: pointer; opacity: .9; }
        .tt-lg-forgot:hover { opacity: 1; text-decoration: underline; text-underline-offset: 3px; }
        .tt-lg-forgot:disabled { opacity: .4; cursor: default; }

        .tt-lg-submit { position: relative; overflow: hidden; height: 56px; margin-top: 4px; border: 0; border-radius: 99px; background: var(--lime); color: #0a1200; font: 800 15px/1 'DM Sans', system-ui, sans-serif; letter-spacing: .07em; cursor: pointer; box-shadow: 0 16px 46px -10px rgba(212, 251, 12, .55), inset 0 -3px 0 rgba(0, 0, 0, .08); transition: transform .35s var(--out), box-shadow .35s var(--out), filter .2s; }
        .tt-lg-submit::after { content: ""; position: absolute; inset: 0; background: linear-gradient(105deg, transparent 35%, rgba(255, 255, 255, .55) 50%, transparent 65%); transform: translateX(-120%); }
        .tt-lg-submit:hover:not(:disabled) { transform: translateY(-2px); box-shadow: 0 22px 60px -10px rgba(212, 251, 12, .7), inset 0 -3px 0 rgba(0, 0, 0, .08); }
        .tt-lg-submit:hover:not(:disabled)::after { transform: translateX(120%); transition: transform .9s var(--io); }
        .tt-lg-submit:active:not(:disabled) { transform: scale(.985); }
        .tt-lg-submit:focus-visible, .tt-lg-google:focus-visible, .tt-lg-tabs button:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
        .tt-lg-submit:disabled { opacity: .55; cursor: default; box-shadow: none; }
        .tt-lg-or { display: flex; align-items: center; gap: 14px; margin: 2px 0; color: var(--faint); font-size: 12px; font-weight: 700; letter-spacing: .2em; }
        .tt-lg-or::before, .tt-lg-or::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .12)); }
        .tt-lg-or::after { transform: scaleX(-1); }
        .tt-lg-google { display: flex; align-items: center; justify-content: center; gap: 12px; height: 52px; border: 0; border-radius: 99px; background: var(--field); color: #fff; font: 700 15px/1 'DM Sans', system-ui, sans-serif; cursor: pointer; transition: background .25s, transform .35s var(--out); }
        .tt-lg-google:hover:not(:disabled) { background: rgba(255, 255, 255, .11); transform: translateY(-1px); }
        .tt-lg-google:disabled { opacity: .5; cursor: default; }
        .tt-lg-notice { padding: 14px 16px; border-radius: 16px; background: rgba(212, 251, 12, .09); color: #e9f3d6; font-size: 14px; line-height: 1.45; animation: tt-lg-rise .5s var(--out) both; }

        .tt-lg-foot { margin-top: auto; padding-top: 18px; text-align: center; color: var(--faint); font-size: 12px; line-height: 1.6; }
        .tt-lg-foot p { margin: 0 auto 8px; max-width: 420px; }
        .tt-lg-foot nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 16px; font-weight: 600; letter-spacing: .02em; }
        .tt-lg-foot nav a { color: var(--faint); text-decoration: none; }
        .tt-lg-foot nav a:hover { color: var(--lime); }
        .tt-lg-foot nav a.tt-lg-getapp { color: var(--lime); font-weight: 800; }

        /* mini bubble strip (phone only) */
        .tt-lg-strip { display: none; }

        /* ---------- phone / small tablet ---------- */
        @media (max-width: 899px) {
          .tt-lg { display: block; }
          .tt-lg-hero { position: relative; height: auto; display: block; padding: 0 22px 46px; overflow: hidden; }
          .tt-lg-vig { display: none; }
          .tt-lg-scene, .tt-lg-orb.is-b, .tt-lg-trust, .tt-lg-sub { display: none; }
          .tt-lg-feat-phone { display: block; margin-top: 18px; max-width: 320px; }
          .tt-lg-feat.is-compact { width: 100%; padding: 12px 14px; }
          .tt-lg-feat.is-compact em { margin-bottom: 8px; }
          .tt-lg-feat.is-compact .tt-lg-feat-av { width: 32px; height: 32px; border-radius: 10px; }
          .tt-lg-feat.is-compact .tt-lg-feat-av .tt-mark { width: 22px; height: 22px; }
          .tt-lg-orb { left: -30%; top: -30%; width: 120%; }
          .tt-lg-strip { display: block; position: relative; margin: 0 -22px; padding: 18px 0 6px; overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent); mask-image: linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent); }
          .tt-lg-track { display: flex; gap: 12px; width: max-content; animation: tt-lg-marq 34s linear infinite; }
          @keyframes tt-lg-marq { to { transform: translateX(-50%); } }
          .tt-lg-mini { display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px 7px 7px; border-radius: 16px 16px 16px 5px; background: rgba(40, 48, 36, .9); font-size: 13px; font-weight: 600; color: #e8f3e2; white-space: nowrap; box-shadow: 0 12px 30px -10px rgba(0, 0, 0, .7); }
          .tt-lg-mini .tt-lg-av { width: 24px; height: 24px; font-size: 11px; }
          .tt-lg-mini.hot { background: rgba(212, 251, 12, .14); color: var(--lime); font-weight: 800; padding-left: 14px; }
          .tt-lg-top { margin-top: 22px; }
          .tt-lg-lock { font-size: 26px; }
          .tt-lg-copy { margin-top: 20px; }
          .tt-lg-h1 { font-size: clamp(36px, 10.4vw, 52px); }
          .tt-lg-panel { min-height: calc(100vh - 250px); min-height: calc(100dvh - 250px); margin-top: -24px; padding: 22px 22px calc(18px + env(safe-area-inset-bottom)); border-radius: 30px 30px 0 0; box-shadow: 0 -24px 60px -10px rgba(0, 0, 0, .7); animation-name: tt-lg-sheet; }
          @keyframes tt-lg-sheet { from { opacity: 0; transform: translateY(60px); } to { opacity: 1; transform: none; } }
          .tt-lg-panel::before { display: none; }
          .tt-lg-formwrap { margin: 0 auto; padding: 8px 0 18px; }
          .tt-lg-title { margin-top: 24px; font-size: 30px; }
          .tt-lg-form { margin-top: 20px; }
          /* keyboard open: give the form the room and keep the focused field visible */
          .tt-lg.is-kb .tt-lg-strip, .tt-lg.is-kb .tt-lg-copy, .tt-lg.is-kb .tt-lg-feat-phone { display: none; }
          .tt-lg.is-kb .tt-lg-hero { padding-bottom: 34px; }
          .tt-lg.is-kb .tt-lg-top { margin-top: 14px; }
          .tt-lg.is-kb .tt-lg-panel { min-height: 0; padding-bottom: 44vh; }
        }
        @media (min-width: 900px) and (max-height: 700px) { .tt-lg-trust { display: none; } .tt-lg-h1 { font-size: clamp(40px, 5vw, 64px); } }
        @media (min-width: 900px) and (max-width: 1100px) { .tt-lg-coin { transform: scale(.85); transform-origin: top right; } }

        /* ---------- reduced motion: no drifting, no sweeps; content simply fades in ---------- */
        @media (prefers-reduced-motion: reduce) {
          .tt-lg-rise, .tt-lg-word, .tt-lg-in, .tt-lg-panel { animation: tt-lg-fade .35s both !important; animation-play-state: running !important; transform: none !important; filter: none !important; }
          .tt-lg-rise, .tt-lg-word, .tt-lg-panel { opacity: 1 !important; }
          .tt-lg-in { opacity: var(--o, 1) !important; }
          .tt-lg-float, .tt-lg-track, .tt-lg-sweep, .tt-lg-orb { animation: none !important; }
          .tt-lg-orb { opacity: 1; }
          .tt-lg-coin svg path { animation: none; stroke-dashoffset: 0; }
          .tt-lg-layer { transform: none !important; transition: none; }
          .tt-lg-tabs i, .tt-lg-submit, .tt-lg-google { transition: none; }
        }
        @keyframes tt-lg-fade { from { opacity: 0; } }

        /* ================= TC-67: unified 3D launch + login page ================= */
        
        .tt-lg.tt-u3d {
          display: grid; grid-template-columns: minmax(0, 1fr) minmax(380px, 470px); grid-template-rows: auto 1fr auto;
          grid-template-areas: "top top" "hero panel" "foot foot";
          column-gap: clamp(24px, 4vw, 72px); min-height: 100vh; min-height: 100dvh; isolation: isolate;
          padding: 0 clamp(20px, 4.5vw, 80px); background: #040705;
        }
        .tt-u3d .tt-lg-hero { grid-area: hero; position: relative; top: auto; height: auto; align-self: stretch; overflow: visible; display: flex; flex-direction: column; justify-content: center; padding: clamp(20px, 4vh, 48px) 0; isolation: auto; }
        .tt-u3d .tt-lg-top { grid-area: top; position: relative; z-index: 5; display: flex; align-items: center; gap: 14px; padding: clamp(18px, 3.2vh, 34px) 0 0; }
        .tt-u3d .tt-lg-panel { grid-area: panel; position: relative; z-index: 3; align-self: center; min-height: 0; margin: clamp(16px, 3vh, 36px) 0; padding: clamp(22px, 2.6vw, 36px) clamp(20px, 2.6vw, 36px) clamp(20px, 2.4vw, 32px);
          border-radius: 40px; background: linear-gradient(165deg, rgba(24, 32, 22, .82), rgba(9, 13, 9, .88));
          -webkit-backdrop-filter: blur(26px) saturate(1.2); backdrop-filter: blur(26px) saturate(1.2);
          border: 1px solid rgba(212, 251, 12, .10);
          box-shadow: 0 60px 120px -30px rgba(0, 0, 0, .85), 0 24px 60px -24px rgba(0, 0, 0, .7), 0 0 90px -30px rgba(212, 251, 12, .28), inset 0 1px 0 rgba(255, 255, 255, .08);
          transform-style: preserve-3d; transition: transform .6s var(--out); }
        .tt-u3d .tt-lg-panel::before { display: none; }
        .tt-u3d .tt-lg-formwrap { margin: 0 auto; padding: 0; max-width: 400px; }
        .tt-u3d .tt-lg-foot { grid-area: foot; position: relative; z-index: 3; margin: 0; padding: 8px 0 calc(18px + env(safe-area-inset-bottom)); }
        .tt-u3d .tt-lg-title { font-family: 'Fraunces', Georgia, serif; font-weight: 700; font-variation-settings: 'SOFT' 100, 'opsz' 72; letter-spacing: -.02em; }

        /* atmosphere: big blurred radial gradients + central lime aura */
        .tt-u3d-atmo { position: fixed; inset: 0; z-index: -5; overflow: hidden; pointer-events: none; background: radial-gradient(120% 90% at 50% 110%, #0b1608 0%, #050906 55%, #030503 100%); }
        .tt-u3d-atmo i { position: absolute; border-radius: 50%; filter: blur(70px); will-change: transform; }
        .tt-u3d-atmo .a1 { left: -14%; top: -22%; width: 62vw; height: 62vw; background: radial-gradient(closest-side, rgba(46, 92, 22, .75), rgba(20, 44, 12, .35) 60%, transparent 100%); animation: tt-u3d-drift 22s var(--soft) infinite alternate; }
        .tt-u3d-atmo .a2 { right: -18%; bottom: -30%; width: 64vw; height: 64vw; background: radial-gradient(closest-side, rgba(28, 60, 16, .7), rgba(12, 26, 9, .3) 62%, transparent 100%); animation: tt-u3d-drift 26s -6s var(--soft) infinite alternate-reverse; }
        .tt-u3d-atmo .a3 { left: 24%; top: 18%; width: 54vw; height: 54vw; background: radial-gradient(closest-side, rgba(212, 251, 12, .20), rgba(150, 200, 10, .07) 48%, transparent 74%); animation: tt-u3d-drift 18s -3s var(--soft) infinite alternate; }
        .tt-u3d-atmo .a4 { right: 6%; top: -10%; width: 34vw; height: 34vw; background: radial-gradient(closest-side, rgba(61, 220, 132, .16), transparent 72%); }
        .tt-u3d-atmo::after { content: ""; position: absolute; inset: 0; background: radial-gradient(130% 110% at 50% 45%, transparent 55%, rgba(0, 0, 0, .62) 100%); }
        @keyframes tt-u3d-drift { from { transform: translate3d(0, 0, 0) scale(1); } to { transform: translate3d(4%, 5%, 0) scale(1.12); } }

        /* floating scene spans the whole page */
        .tt-u3d-scene { position: absolute; inset: 0; z-index: 1; pointer-events: none; perspective: 1400px; }
        .tt-u3d-scene .tt-lg-layer { transform-style: preserve-3d; }
        .tt-u3d-links { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; opacity: 0; animation: tt-lg-orb-in 2.4s .9s var(--out) forwards paused; }
        .tt-lg.is-in .tt-u3d-links { animation-play-state: running; }
        .tt-u3d-links path { fill: none; stroke: url(#tt-u3d-grad); stroke-width: 2.2; stroke-linecap: round; stroke-dasharray: 1; stroke-dashoffset: 1; animation: tt-lg-line 2.6s 1s var(--io) forwards paused; filter: drop-shadow(0 0 6px rgba(212, 251, 12, .55)); vector-effect: non-scaling-stroke; }
        .tt-lg.is-in .tt-u3d-links path { animation-play-state: running; }
        .tt-u3d-links circle { fill: #D4FB0C; filter: drop-shadow(0 0 6px rgba(212, 251, 12, .9)); }
        .tt-u3d .tt-lg-bub { border-radius: 999px 999px 999px 14px; box-shadow: 0 40px 80px -20px rgba(0, 0, 0, .85), 0 12px 30px -12px rgba(0, 0, 0, .6), inset 0 1px 0 rgba(255, 255, 255, .09); }
        .tt-u3d .tt-lg-bub.me { border-radius: 999px 999px 14px 999px; box-shadow: 0 44px 90px -20px rgba(0, 0, 0, .8), 0 0 70px -14px rgba(212, 251, 12, .55), inset 0 1px 0 rgba(255, 255, 255, .35); }
        .tt-u3d .tt-lg-react { box-shadow: 0 30px 60px -16px rgba(0, 0, 0, .8), inset 0 1px 0 rgba(255, 255, 255, .08); }
        .tt-u3d .tt-lg-coin { border-radius: 32px; box-shadow: 0 60px 110px -26px rgba(0, 0, 0, .9), 0 0 90px -16px rgba(212, 251, 12, .32), inset 0 1px 0 rgba(255, 255, 255, .09); }
        .tt-u3d .tt-lg-feat { border-radius: 30px; box-shadow: 0 50px 100px -24px rgba(0, 0, 0, .88), 0 0 60px -20px rgba(212, 251, 12, .25), inset 0 1px 0 rgba(255, 255, 255, .08); transition: transform .45s var(--out), box-shadow .45s var(--out); }
        .tt-u3d .tt-lg-feat:hover { transform: translateY(-3px); box-shadow: 0 60px 120px -24px rgba(0, 0, 0, .9), 0 0 80px -16px rgba(212, 251, 12, .38), inset 0 1px 0 rgba(255, 255, 255, .1); }

        /* hero copy + countdown */
        .tt-u3d-hero { position: relative; z-index: 2; max-width: 680px; }
        .tt-u3d .tt-u3d-kicker { display: inline-flex; align-items: center; gap: 9px; padding: 9px 16px; border-radius: 9999px; background: rgba(212, 251, 12, .09); border: 1px solid rgba(212, 251, 12, .18); color: var(--lime); font-size: 12px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; box-shadow: 0 18px 40px -18px rgba(0, 0, 0, .8); }
        .tt-u3d-kicker i { width: 7px; height: 7px; border-radius: 50%; background: var(--lime); box-shadow: 0 0 10px var(--lime); animation: tt-u3d-pulse 1.8s ease-in-out infinite; }
        @keyframes tt-u3d-pulse { 50% { opacity: .35; transform: scale(.8); } }
        .tt-u3d-h1 { margin: clamp(16px, 2.6vh, 26px) 0 0; font-family: 'Fraunces', Georgia, serif; font-weight: 800; font-variation-settings: 'SOFT' 100, 'opsz' 144; font-size: clamp(50px, 6.4vw, 104px); line-height: .94; letter-spacing: -.025em; text-wrap: balance; color: #f3f8ec; text-shadow: 0 18px 50px rgba(0, 0, 0, .55); }
        .tt-u3d-h1 em { font-style: normal; color: var(--lime); text-shadow: 0 0 44px rgba(212, 251, 12, .38), 0 18px 50px rgba(0, 0, 0, .5); }
        .tt-u3d-sub { margin: clamp(14px, 2.2vh, 22px) 0 0; max-width: 470px; font-size: clamp(15.5px, 1.3vw, 18.5px); line-height: 1.55; font-weight: 500; color: var(--muted); text-wrap: balance; }
        .tt-u3d-count { display: flex; align-items: stretch; gap: clamp(6px, .9vw, 12px); margin-top: clamp(22px, 4vh, 40px); }
        .tt-u3d-unit { flex: 0 1 auto; min-width: clamp(68px, 7.4vw, 112px); padding: clamp(12px, 1.6vh, 18px) clamp(8px, 1vw, 16px) clamp(10px, 1.4vh, 14px); text-align: center; border-radius: clamp(20px, 2vw, 30px);
          background: linear-gradient(165deg, rgba(34, 43, 30, .86), rgba(12, 17, 11, .9)); border: 1px solid rgba(212, 251, 12, .10);
          -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
          box-shadow: 0 40px 80px -24px rgba(0, 0, 0, .9), 0 0 50px -22px rgba(212, 251, 12, .4), inset 0 1px 0 rgba(255, 255, 255, .09);
          animation: tt-u3d-bob 7s var(--soft) infinite alternate; animation-delay: calc(var(--n, 0) * -1.6s); }
        @keyframes tt-u3d-bob { from { transform: translateY(0); } to { transform: translateY(-6px); } }
        .tt-u3d-unit b { display: block; font-family: 'Fraunces', Georgia, serif; font-weight: 800; font-variation-settings: 'SOFT' 100, 'opsz' 144; font-size: clamp(34px, 4.2vw, 64px); line-height: 1; letter-spacing: -.02em; color: #f4faec; font-variant-numeric: tabular-nums; text-shadow: 0 0 30px rgba(212, 251, 12, .22); }
        .tt-u3d-unit small { display: block; margin-top: 8px; font-size: clamp(9.5px, .8vw, 11.5px); font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: var(--lime); opacity: .85; }
        .tt-u3d-sep { align-self: center; padding-bottom: 18px; font-family: 'Fraunces', Georgia, serif; font-weight: 700; font-size: clamp(24px, 2.6vw, 40px); color: rgba(212, 251, 12, .45); }

        /* compact mobile showcase */
        .tt-u3d-mshow { display: none; }

        /* launch lock */
        .tt-u3d-head { position: relative; }
        .tt-u3d-lockpill { display: inline-flex; align-items: center; gap: 8px; margin-top: 18px; padding: 9px 15px; border-radius: 9999px; background: rgba(212, 251, 12, .1); border: 1px solid rgba(212, 251, 12, .22); color: var(--lime); font-size: 12.5px; font-weight: 800; letter-spacing: .04em; }
        .tt-u3d.is-locked .tt-lg-form, .tt-u3d.is-locked .tt-lg-tabs { opacity: .38; filter: saturate(.6) blur(.4px); pointer-events: none; user-select: none; transition: opacity .4s; }
        .tt-u3d-beta { display: flex; justify-content: center; margin-top: 16px; }
        .tt-u3d-beta > button { min-height: 40px; padding: 0 16px; border: 1px solid rgba(255, 255, 255, .08); border-radius: 9999px; background: rgba(255, 255, 255, .04); color: var(--faint); font: 700 12.5px/1 'DM Sans', system-ui, sans-serif; letter-spacing: .04em; cursor: pointer; transition: color .25s, background .25s, transform .35s var(--out); }
        .tt-u3d-beta > button:hover { color: var(--lime); background: rgba(212, 251, 12, .08); transform: translateY(-1px); }
        .tt-u3d-betaform { display: flex; flex-direction: column; gap: 10px; width: 100%; padding: 16px; border-radius: 26px; background: rgba(255, 255, 255, .035); border: 1px solid rgba(212, 251, 12, .12); animation: tt-lg-rise .5s var(--out) both; }
        .tt-u3d-betaform label { font-size: 12.5px; font-weight: 700; color: var(--muted); padding-left: 6px; }
        .tt-u3d-betaform input { width: 100%; min-height: 48px; padding: 0 18px; border: 0; border-radius: 9999px; outline: 0; background: var(--field); color: #fff; font: 500 16px/1 'DM Sans', system-ui, sans-serif; }
        .tt-u3d-betaform input:focus { box-shadow: 0 0 0 2px rgba(212, 251, 12, .55); }
        .tt-u3d-betarow { display: flex; gap: 8px; }
        .tt-u3d-betarow button { flex: 1; min-height: 46px; border: 0; border-radius: 9999px; font: 800 13px/1 'DM Sans', system-ui, sans-serif; letter-spacing: .06em; cursor: pointer; }
        .tt-u3d-betarow .go { background: var(--lime); color: #0a1200; }
        .tt-u3d-betarow .go:disabled { opacity: .45; cursor: default; }
        .tt-u3d-betarow .cancel { flex: 0 0 auto; padding: 0 18px; background: var(--field); color: #fff; }
        .tt-u3d-betaerr { padding: 10px 14px; border-radius: 9999px; background: rgba(255, 90, 90, .12); color: #ffb3b3; font-size: 13px; font-weight: 600; text-align: center; }
        .tt-u3d-betaform a { align-self: center; font-size: 12.5px; font-weight: 700; }

        /* pill UI + hover lift */
        .tt-u3d .tt-lg-field input[type="text"], .tt-u3d .tt-lg-field input[type="email"], .tt-u3d .tt-lg-field input[type="password"] { border-radius: 9999px; padding: 0 22px; min-height: 52px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .04); }
        .tt-u3d .tt-lg-field input:focus { box-shadow: 0 0 0 2px rgba(212, 251, 12, .55), 0 12px 30px -12px rgba(212, 251, 12, .35); }
        .tt-u3d .tt-lg-pw button { border-radius: 9999px; }
        .tt-u3d .tt-lg-google { border-radius: 9999px; min-height: 52px; }
        .tt-u3d .tt-lg-submit { min-height: 56px; }
        .tt-u3d .tt-lg-notice { border-radius: 22px; }
        .tt-u3d .tt-lg-tabs button { min-height: 44px; }
        .tt-u3d .tt-lg-beta { border-radius: 9999px; }

        /* desktop 3D tilt following the pointer */
        @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
          .tt-u3d .tt-lg-panel { transform: perspective(1400px) rotateY(calc(var(--px) * -3.2deg)) rotateX(calc(var(--py) * 2.6deg)); }
          .tt-u3d-hero { transform: perspective(1400px) rotateY(calc(var(--px) * 1.6deg)) rotateX(calc(var(--py) * -1.2deg)); transition: transform .6s var(--out); }
        }
        @media (min-width: 900px) and (max-width: 1180px) {
          .tt-lg.tt-u3d { grid-template-columns: minmax(0, 1fr) minmax(360px, 420px); }
          .tt-u3d .tt-lg-coin { transform: scale(.82); transform-origin: top right; }
        }

        /* ---------- tablet / phone ---------- */
        @media (max-width: 899px) {
          .tt-lg.tt-u3d { display: flex; flex-direction: column; padding: 0 16px; }
          .tt-u3d .tt-lg-top { padding-top: max(18px, env(safe-area-inset-top)); justify-content: center; }
          .tt-u3d .tt-lg-hero { display: block; padding: 18px 0 6px; overflow: visible; }
          .tt-u3d-hero { max-width: none; text-align: center; margin: 0 auto; }
          .tt-u3d-h1 { font-size: clamp(42px, 12.4vw, 68px); margin-top: 16px; }
          .tt-u3d-sub { margin-left: auto; margin-right: auto; font-size: 15px; }
          .tt-u3d-count { justify-content: center; gap: 6px; margin-top: 22px; }
          .tt-u3d-unit { flex: 1 1 0; min-width: 0; max-width: 96px; padding: 12px 4px 10px; border-radius: 20px; }
          .tt-u3d-unit b { font-size: clamp(30px, 9.4vw, 44px); }
          .tt-u3d-unit small { margin-top: 6px; letter-spacing: .12em; }
          .tt-u3d-sep { display: none; }
          .tt-u3d .tt-lg-panel { align-self: stretch; margin: 18px 0 6px; padding: 22px 18px 22px; border-radius: 34px; min-height: 0; animation-name: tt-lg-panel; box-shadow: 0 40px 90px -26px rgba(0, 0, 0, .9), 0 0 70px -26px rgba(212, 251, 12, .3), inset 0 1px 0 rgba(255, 255, 255, .08); }
          .tt-u3d .tt-lg-title { margin-top: 20px; font-size: 30px; }
          .tt-u3d .tt-lg-foot { padding-top: 14px; }
          .tt-u3d .tt-lg-strip, .tt-u3d .tt-lg-feat-phone { display: none; }

          .tt-u3d-mshow { position: relative; display: block; height: 162px; margin: 22px auto 0; max-width: 420px; }
          .tt-u3d-mshow .tt-lg-bub { padding: 8px 14px 8px 8px; gap: 9px; }
          .tt-u3d-mshow .tt-lg-av { width: 28px; height: 28px; font-size: 12px; }
          .tt-u3d-mshow .tt-lg-bub span { font-size: 13.5px; }
          .tt-u3d-mshow .tt-lg-bub small { font-size: 10.5px; }
          .tt-u3d-mshow > * { position: absolute; }
          .tt-u3d-mshow .m-links { inset: 0; width: 100%; height: 100%; }
          .tt-u3d-mshow .m1 { left: 0; top: 4px; transform: rotate(-3deg); }
          .tt-u3d-mshow .m2 { left: 14%; top: 62px; transform: rotate(2deg); }
          .tt-u3d-mshow .m3 { left: 22%; top: 118px; }
          .tt-u3d-mshow .m3 .tt-lg-react { padding: 6px 11px; font-size: 12px; }
          .tt-u3d-mshow .m4 { right: 0; top: 18px; transform: rotate(3deg); }
          .tt-u3d-mshow .m4 .tt-lg-coin { width: 138px; padding: 10px 12px 9px; border-radius: 22px; }
          .tt-u3d-mshow .m4 .tt-lg-coin header { font-size: 12.5px; gap: 7px; }
          .tt-u3d-mshow .m4 .tt-lg-coin .pct { font-size: 26px; margin: 6px 0 0; }
          .tt-u3d-mshow .m4 .tt-lg-coin svg { height: 26px; }
          .tt-u3d-mshow .m4 .tt-lg-coin footer { display: none; }
          .tt-u3d-mshow .m-float { animation: tt-lg-drift var(--dur, 8s) var(--dl, 0s) var(--soft) infinite alternate; }

          .tt-u3d.is-kb .tt-u3d-mshow, .tt-u3d.is-kb .tt-u3d-hero, .tt-u3d.is-kb .tt-u3d-scene { display: none; }
          .tt-u3d.is-kb .tt-lg-panel { margin-top: 14px; padding-bottom: 44vh; }
        }
        @media (max-width: 359px) { .tt-u3d-mshow .m2 { left: 6%; } .tt-u3d-mshow .m4 .tt-lg-coin { width: 124px; } }


        /* desktop floating showcase under the countdown (sculptural cluster + connector curves) */
        .tt-u3d-dshow { position: relative; width: min(100%, 660px); height: 330px; margin-top: clamp(18px, 3.4vh, 36px); }
        .tt-u3d-dshow > * { position: absolute; }
        .tt-u3d-dshow .d-links { inset: 0; width: 100%; height: 100%; }
        .tt-u3d-dshow .d1 { left: 0; top: 6px; }
        .tt-u3d-dshow .d2 { left: 15%; top: 92px; }
        .tt-u3d-dshow .d3 { left: 43%; top: 196px; }
        .tt-u3d-dshow .d4 { right: 0; top: 0; }
        .tt-u3d-dshow .d5 { left: auto; right: -4%; top: -262px; }
        .tt-u3d-dshow .d5 .tt-lg-feat { width: 230px; }
        @media (min-width: 900px) and (max-width: 1439px) { .tt-u3d-dshow .d5 { display: none; } }
        .tt-lg.is-launched .tt-u3d-dshow .d5 { top: -118px; right: -24%; }
        .tt-u3d-bgonly .tt-lg-coin, .tt-u3d-bgonly .tt-lg-feat { display: none; }
        .tt-u3d-dshow .d5 .tt-lg-feat { transform: scale(.92); transform-origin: top right; }
        @media (max-width: 899px) { .tt-u3d-dshow { display: none; } }
        @media (min-width: 900px) and (max-height: 820px) { .tt-u3d-dshow { height: 220px; transform: scale(.9); transform-origin: top left; margin-top: 14px; } .tt-u3d-h1 { font-size: clamp(46px, 5.4vw, 84px); } }

        /* ================= v2 rebuild: compact sculpted 3D launch stage ================= */
        .tt-lg.tt-u3d { grid-template-columns: minmax(0, 1.22fr) minmax(370px, 440px); padding: 0 clamp(20px, 3.6vw, 64px); }
        .tt-u3d .tt-lg-top { padding-top: clamp(14px, 2.4vh, 26px); }
        .tt-u3d .tt-lg-hero { padding: clamp(8px, 1.6vh, 18px) 0; justify-content: center; }
        .tt-u3d .tt-lg-foot { padding: 4px 0 clamp(10px, 1.8vh, 18px); }
        .tt-u3d .tt-lg-foot p { margin-bottom: 4px; }
        .tt-u3d, .tt-u3d * { font-family: 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; }
        .tt-u3d .tt-lg-title { font-family: 'DM Sans', system-ui, sans-serif; font-weight: 800; letter-spacing: -.04em; font-variation-settings: normal; }

        /* stage */
        .tt-u3d-stage { position: relative; z-index: 2; width: 100%; max-width: 760px; display: flex; flex-direction: column; align-items: flex-start; gap: clamp(14px, 2.6vh, 28px); perspective: 1200px; }
        .tt-u3d-stagebg { position: absolute; inset: -6% -4%; z-index: 0; pointer-events: none; }
        .tt-u3d-stagebg > div { position: absolute; }
        .tt-u3d-stagebg .b1 { right: 4%; top: -2%; }
        .tt-u3d-stagebg .b2 { left: 34%; bottom: -4%; }
        .tt-u3d-stagebg .tt-lg-bub { transform: scale(.82); filter: blur(3px); opacity: .38; background: linear-gradient(160deg, rgba(30, 38, 27, .9), rgba(16, 21, 15, .9)); box-shadow: 0 30px 60px -20px rgba(0,0,0,.8); }

        /* countdown bar */
        .tt-v2-count { position: relative; z-index: 2; display: inline-flex; align-items: center; gap: clamp(14px, 1.6vw, 26px); padding: clamp(10px, 1.6vh, 16px) clamp(16px, 1.6vw, 26px) clamp(10px, 1.6vh, 16px) clamp(16px, 1.6vw, 24px); border-radius: 28px;
          background: linear-gradient(180deg, #1a2317 0%, #111810 100%);
          box-shadow: inset 0 1px 0 rgba(255,255,255,.09), inset 0 -1px 0 rgba(0,0,0,.5), 0 2px 4px rgba(0,0,0,.35), 0 24px 48px -16px rgba(0,0,0,.85), 0 60px 100px -40px rgba(0,0,0,.9), 0 0 60px -28px rgba(212,251,12,.35); }
        .tt-v2-count-label { display: flex; flex-direction: column; gap: 6px; padding-right: clamp(14px, 1.6vw, 24px); border-right: 1px solid rgba(255,255,255,.08); }
        .tt-v2-count-label span { display: inline-flex; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 800; letter-spacing: .16em; color: var(--lime); white-space: nowrap; }
        .tt-v2-count-label span i { width: 7px; height: 7px; border-radius: 50%; background: var(--lime); box-shadow: 0 0 10px var(--lime); animation: tt-u3d-pulse 1.8s ease-in-out infinite; }
        .tt-v2-count-label small { font-size: 12px; font-weight: 600; color: var(--faint); white-space: nowrap; }
        .tt-v2-units { display: flex; align-items: flex-start; gap: clamp(6px, .7vw, 12px); }
        .tt-v2-unit { min-width: clamp(44px, 4vw, 64px); text-align: center; }
        .tt-v2-unit b { display: block; font-size: clamp(34px, 3.6vw, 54px); font-weight: 800; letter-spacing: -.05em; line-height: 1; color: #f4faec; font-variant-numeric: tabular-nums; font-feature-settings: 'tnum' 1; }
        .tt-v2-unit small { display: block; margin-top: 6px; font-size: 10px; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; color: rgba(212,251,12,.8); }
        .tt-v2-sep { font-size: clamp(26px, 2.6vw, 40px); font-weight: 700; line-height: 1; color: rgba(212,251,12,.4); margin-top: 1px; }
        .tt-v2-live { position: relative; z-index: 2; display: inline-flex; align-items: center; gap: 9px; padding: 10px 18px; border-radius: 9999px; background: linear-gradient(180deg, #1a2317, #111810); color: var(--lime); font-size: 12px; font-weight: 800; letter-spacing: .16em; box-shadow: inset 0 1px 0 rgba(255,255,255,.09), 0 20px 40px -16px rgba(0,0,0,.85); }
        .tt-v2-live i { width: 7px; height: 7px; border-radius: 50%; background: var(--lime); box-shadow: 0 0 10px var(--lime); }

        /* node scene */
        .tt-v2-scene { position: relative; z-index: 1; width: 100%; max-width: 720px; aspect-ratio: 720 / 440; transform-style: preserve-3d; }
        .tt-v2-tilt > * { position: absolute; }
        .tt-v2-tilt { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .5s var(--out); }
        @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
          .tt-v2-tilt { transform: rotateY(calc(var(--px) * 7deg)) rotateX(calc(var(--py) * -5deg)); }
        }
        .tt-v2-links { inset: 0; width: 100%; height: 100%; overflow: visible; opacity: 0; animation: tt-lg-orb-in 1.6s 1s var(--out) forwards paused; }
        .tt-lg.is-in .tt-v2-links { animation-play-state: running; }
        .tt-v2-links path { fill: none; stroke: rgba(226, 255, 140, .72); stroke-width: 1.8; stroke-linecap: round; filter: drop-shadow(0 0 5px rgba(212,251,12,.55)); vector-effect: non-scaling-stroke; }
        .tt-v2-links circle { fill: #eaff9a; stroke: rgba(212,251,12,.35); stroke-width: 4; filter: drop-shadow(0 0 6px rgba(212,251,12,.95)); }
        .tt-v2-node { transform-style: preserve-3d; opacity: 0; animation: tt-v2-pop 1.1s var(--d, .4s) var(--out) both paused; }
        .tt-lg.is-in .tt-v2-node { animation-play-state: running; }
        @keyframes tt-v2-pop { from { opacity: 0; transform: translate3d(0, 30px, -80px) scale(.92); } to { opacity: 1; transform: none; } }
        .tt-v2-node .tt-lg-float { animation: tt-v2-bob var(--dur, 8s) var(--dl, 0s) ease-in-out infinite alternate; }
        @keyframes tt-v2-bob { from { transform: translate3d(0, 0, 0) rotate(var(--r0, -1deg)); } to { transform: translate3d(var(--dx, 0px), var(--dy, -10px), 0) rotate(var(--r1, 1deg)); } }

        .tt-v2-scene .n-moon { left: 2%; top: 4%; transform: translateZ(30px); }
        .tt-v2-scene .n-feat { right: 1%; top: 0; transform: translateZ(10px); }
        .tt-v2-scene .n-you { left: 9%; top: 38%; transform: translateZ(60px); }
        .tt-v2-scene .n-react { left: 19%; top: 68%; transform: translateZ(80px); }
        .tt-v2-scene .n-ape { right: 0; top: 50%; transform: translateZ(40px); }

        /* matte sculpted surfaces */
        .tt-v2-scene .tt-lg-bub, .tt-u3d-mshow .tt-lg-bub { padding: 12px 22px 12px 12px; border-radius: 999px; background: linear-gradient(180deg, #232c1f 0%, #161d14 100%);
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), inset 0 -2px 0 rgba(0,0,0,.45), 0 2px 3px rgba(0,0,0,.35), 0 18px 30px -10px rgba(0,0,0,.75), 0 44px 70px -24px rgba(0,0,0,.9); }
        .tt-v2-scene .tt-lg-bub.me, .tt-u3d-mshow .tt-lg-bub.me { background: linear-gradient(180deg, #dcff2a 0%, #b6e307 100%);
          box-shadow: inset 0 1.5px 0 rgba(255,255,255,.55), inset 0 -3px 0 rgba(70, 95, 0, .55), 0 2px 3px rgba(0,0,0,.3), 0 22px 36px -10px rgba(0,0,0,.7), 0 50px 80px -26px rgba(0,0,0,.85), 0 0 60px -18px rgba(212,251,12,.55); }
        .tt-v2-scene .tt-lg-react, .tt-u3d-mshow .tt-lg-react { background: linear-gradient(180deg, #232c1f, #161d14); box-shadow: inset 0 1px 0 rgba(255,255,255,.10), inset 0 -2px 0 rgba(0,0,0,.45), 0 14px 26px -8px rgba(0,0,0,.75), 0 34px 56px -20px rgba(0,0,0,.85); }
        .tt-v2-scene .tt-lg-coin { width: 236px; }
        @media (min-width: 900px) and (max-width: 1360px) { .tt-v2-scene .tt-lg-coin { width: 214px; } .tt-v2-scene .n-ape { top: 54%; } .tt-v2-scene .n-you { left: 6%; } }
        .tt-v2-scene .tt-lg-coin, .tt-u3d-mshow .tt-lg-coin { border-radius: 30px; background: linear-gradient(180deg, #212a1d 0%, #131a11 100%);
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), inset 0 -2px 0 rgba(0,0,0,.5), 0 2px 4px rgba(0,0,0,.35), 0 26px 44px -14px rgba(0,0,0,.8), 0 60px 100px -30px rgba(0,0,0,.9), 0 0 70px -26px rgba(212,251,12,.4); }
        .tt-v2-scene .tt-lg-coin .pct { font-weight: 800; letter-spacing: -.05em; }
        .tt-v2-scene .tt-lg-feat { width: 236px; border-radius: 28px; background: linear-gradient(180deg, #212a1d 0%, #131a11 100%);
          box-shadow: inset 0 1px 0 rgba(255,255,255,.10), inset 0 -2px 0 rgba(0,0,0,.5), 0 2px 4px rgba(0,0,0,.35), 0 24px 40px -14px rgba(0,0,0,.8), 0 56px 90px -30px rgba(0,0,0,.9); }
        .tt-v2-scene .tt-lg-feat:hover { transform: translateY(-3px); }

        /* login card: matte sculpted, never muddy */
        .tt-u3d .tt-lg-panel { padding: clamp(18px, 2.6vh, 32px) clamp(20px, 2.2vw, 34px) clamp(16px, 2.2vh, 26px); margin: clamp(8px, 1.6vh, 20px) 0; border-radius: 36px;
          background: linear-gradient(180deg, #141c12 0%, #0e140d 100%); -webkit-backdrop-filter: none; backdrop-filter: none; border: 0;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.09), inset 0 0 0 1px rgba(212,251,12,.05), 0 2px 4px rgba(0,0,0,.4), 0 30px 60px -20px rgba(0,0,0,.85), 0 80px 140px -50px rgba(0,0,0,.95), 0 0 90px -40px rgba(212,251,12,.35); }
        .tt-u3d .tt-lg-title { margin-top: clamp(14px, 2vh, 22px); }
        .tt-u3d .tt-lg-form { margin-top: clamp(12px, 1.8vh, 18px); }
        .tt-u3d .tt-lg-field input[type="text"], .tt-u3d .tt-lg-field input[type="email"], .tt-u3d .tt-lg-field input[type="password"] { background: #0a0e09; box-shadow: inset 0 2px 4px rgba(0,0,0,.55), inset 0 -1px 0 rgba(255,255,255,.05); }
        .tt-u3d .tt-lg-tabs { background: #0a0e09; box-shadow: inset 0 2px 4px rgba(0,0,0,.5); }
        .tt-u3d .tt-lg-tabs i { background: linear-gradient(180deg, #26301f, #1b2318); box-shadow: inset 0 1px 0 rgba(255,255,255,.08), 0 4px 10px -4px rgba(0,0,0,.7); }

        /* intentional locked state */
        .tt-u3d.is-locked .tt-lg-form, .tt-u3d.is-locked .tt-lg-tabs { opacity: 1; filter: none; }
        .tt-u3d.is-locked .tt-lg-formwrap { pointer-events: none; user-select: none; }
        .tt-u3d.is-locked .tt-lg-field input { color: rgba(241,246,234,.55); }
        .tt-u3d.is-locked .tt-lg-field label, .tt-u3d.is-locked .tt-lg-lead { color: var(--muted); }
        .tt-u3d.is-locked .tt-lg-pw button, .tt-u3d.is-locked .tt-lg-check, .tt-u3d.is-locked .tt-lg-forgot { opacity: .55; }
        .tt-u3d.is-locked .tt-lg-google { opacity: .7; }
        .tt-u3d .tt-lg-submit.is-launchlock, .tt-u3d .tt-lg-submit.is-launchlock:disabled { opacity: 1; cursor: default; display: inline-flex; align-items: center; justify-content: center; gap: 10px; width: 100%;
          background: linear-gradient(180deg, #1f291b, #161e13); color: var(--lime); letter-spacing: .1em;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.09), inset 0 0 0 1px rgba(212,251,12,.22), inset 0 -2px 0 rgba(0,0,0,.45), 0 14px 30px -12px rgba(0,0,0,.8); }
        .tt-u3d .tt-lg-submit.is-launchlock::after { display: none; }
        .tt-u3d-beta { margin-top: 12px; }

        /* short laptop screens: tighten login card so everything fits */
        @media (min-width: 900px) and (max-height: 820px) {
          .tt-u3d .tt-lg-panel { padding: 18px 24px 14px; border-radius: 30px; }
          .tt-u3d .tt-lg-title { margin-top: 12px; font-size: 30px; }
          .tt-u3d .tt-lg-lead { margin-top: 6px; font-size: 14.5px; }
          .tt-u3d .tt-lg-form { margin-top: 12px; gap: 9px; }
          .tt-u3d .tt-lg-field label { margin-bottom: 5px; }
          .tt-u3d .tt-lg-field input[type="text"], .tt-u3d .tt-lg-field input[type="email"], .tt-u3d .tt-lg-field input[type="password"] { height: 46px; min-height: 46px; }
          .tt-u3d .tt-lg-submit { height: 48px; min-height: 48px; }
          .tt-u3d .tt-lg-google { height: 46px; min-height: 46px; }
          .tt-u3d-beta { margin-top: 8px; }
          .tt-u3d-beta > button { min-height: 34px; }
          .tt-u3d .tt-lg-tabs button { height: 38px; min-height: 38px; }
          .tt-v2-scene { max-width: 600px; }
          .tt-v2-count { padding: 10px 18px; }
        }
        @media (min-width: 900px) and (max-width: 1180px) {
          .tt-lg.tt-u3d { grid-template-columns: minmax(0, 1.15fr) minmax(350px, 400px); }
        }

        /* mobile */
        @media (max-width: 899px) {
          .tt-u3d-stage { align-items: center; gap: 14px; }
          .tt-u3d-stagebg { display: none; }
          .tt-v2-count { flex-direction: column; gap: 10px; width: 100%; max-width: 400px; padding: 14px 14px 12px; border-radius: 26px; }
          .tt-v2-count-label { flex-direction: row; align-items: center; justify-content: center; gap: 12px; padding: 0 0 10px; border-right: 0; border-bottom: 1px solid rgba(255,255,255,.07); width: 100%; }
          .tt-v2-units { justify-content: center; width: 100%; }
          .tt-v2-unit { flex: 1 1 0; min-width: 0; }
          .tt-v2-unit b { font-size: clamp(32px, 10vw, 44px); }
          .tt-v2-scene { display: none; }
        }

        @media (max-width: 899px) {
          .tt-u3d-mshow { height: 216px; max-width: 380px; width: 100%; margin-top: 16px; }
          .tt-u3d-mshow .m-links { z-index: 0; }
          .tt-u3d-mshow > div { z-index: 1; transform: none; }
          .tt-u3d-mshow .tt-lg-bub, .tt-u3d-mshow .tt-lg-bub.me { padding: 7px 14px 7px 7px; gap: 8px; white-space: nowrap; }
          .tt-u3d-mshow .m4 { left: 0; right: auto; top: 14px; transform: rotate(-3deg); }
          .tt-u3d-mshow .m4 .tt-lg-coin { width: 132px; padding: 10px 12px 9px; border-radius: 22px; }
          .tt-u3d-mshow .m4 .tt-lg-coin footer { display: none; }
          .tt-u3d-mshow .m1 { left: auto; right: 0; top: 0; transform: rotate(2deg); }
          .tt-u3d-mshow .m2 { left: auto; right: 0; top: 118px; transform: rotate(-2deg); }
          .tt-u3d-mshow .m3 { left: auto; right: 10%; top: 174px; }
        }
        @media (max-width: 359px) { .tt-u3d-mshow .m4 .tt-lg-coin { width: 118px; } .tt-u3d-mshow .m2 { right: 0; } }
        @media (prefers-reduced-motion: reduce) {
          .tt-v2-node, .tt-v2-links { animation: none !important; opacity: 1 !important; }
          .tt-v2-node .tt-lg-float, .tt-v2-count-label span i { animation: none !important; }
          .tt-v2-tilt { transform: none !important; transition: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .tt-u3d-atmo i, .tt-u3d-unit, .tt-u3d-kicker i, .tt-u3d-mshow .m-float, .tt-u3d-links path { animation: none !important; }
          .tt-u3d-links path { stroke-dashoffset: 0; }
          .tt-u3d .tt-lg-panel, .tt-u3d-hero { transform: none !important; transition: none; }
        }
      `}</style>

      <div className="tt-u3d-atmo" aria-hidden="true"><i className="a1" /><i className="a2" /><i className="a3" /><i className="a4" /></div>

        {/* floating chat scene, three depth layers (back ones are smaller, blurred and dimmer) */}
        <div className="tt-lg-scene tt-u3d-scene tt-u3d-bgonly" aria-hidden="true">
          
          <div className="tt-lg-layer l3">
            <div className="tt-lg-in" style={{ left: "40%", top: "80%", "--d": "1.0s", "--o": .28, "--b": "5px" }}><div className="tt-lg-float" style={{ "--dur": "11s", "--dy": "-18px", "--dx": "10px" }}><div className="tt-lg-bub" style={{ transform: "scale(.8)" }}><div className="tt-lg-av" style={{ "--c": "#ffc46b" }}>S</div><div><small>sol_sensei</small><span>aping in rn</span></div></div></div></div>
            <div className="tt-lg-in" style={{ left: "47%", top: "8%", "--d": "1.1s", "--o": .26, "--b": "6px" }}><div className="tt-lg-float" style={{ "--dur": "13s", "--dy": "16px", "--dx": "-12px", "--dl": "-3s" }}><div className="tt-lg-bub" style={{ transform: "scale(.7)" }}><div className="tt-lg-av" style={{ "--c": "#8fd3ff" }}>R</div><div><small>rugsurvivor</small><span>never again</span></div></div></div></div>
          </div>
          <div className="tt-lg-layer l2">
            <div className="tt-lg-in" style={{ left: "36%", top: "4%", "--d": ".8s", "--o": .55, "--b": "2px" }}><div className="tt-lg-float" style={{ "--dur": "10s", "--dy": "-20px", "--dx": "-8px", "--dl": "-2s" }}><div className="tt-lg-bub" style={{ transform: "scale(.88)" }}><div className="tt-lg-av" style={{ "--c": "#ffc46b" }}>A</div><div><small>ape_anon</small><span>dev?</span></div></div></div></div>
            <div className="tt-lg-in" style={{ left: "1.5%", top: "44%", "--d": ".9s", "--o": .5, "--b": "2.5px" }}><div className="tt-lg-float" style={{ "--dur": "12s", "--dy": "18px", "--dx": "10px", "--dl": "-5s" }}><div className="tt-lg-bub" style={{ transform: "scale(.85)" }}><div className="tt-lg-av" style={{ "--c": "#e4a2ff" }}>G</div><div><small>gm_trench</small><span>gm trenches ☀️</span></div></div></div></div>
          </div>
          
        </div>

      <div className="tt-lg-top tt-lg-rise" style={{ "--d": ".05s" }}>
        <div className="tt-lg-lock">
          <TTIcon />
          <b>TRENCH<i>TALK</i></b>
        </div>
        <span className="tt-lg-beta">{prelaunch ? "LAUNCHING SOON" : "BETA"}</span>
      </div>

      <section className="tt-lg-hero">
        <div className="tt-lg-bg" aria-hidden="true" />
        <div className="tt-lg-orb" aria-hidden="true" />
        <div className="tt-lg-orb is-b" aria-hidden="true" />
        <div className="tt-lg-sweep" aria-hidden="true" />
        <div className="tt-lg-vig" aria-hidden="true" />

        <div className="tt-lg-strip" aria-hidden="true">
          <div className="tt-lg-track">
            {[0, 1].map((rep) => stripItems.map(([letter, name, text, c], i) => (
              c === "hot"
                ? <span key={`${rep}-${i}`} className="tt-lg-mini hot">{text}</span>
                : <span key={`${rep}-${i}`} className="tt-lg-mini"><span className="tt-lg-av" style={{ "--c": c }}>{letter}</span>{text}</span>
            )))}
          </div>
        </div>

        <div className="tt-u3d-stage">
          <div className="tt-u3d-stagebg" aria-hidden="true">
            <div className="b1"><div className="tt-lg-float" style={{ "--dur": "12s", "--dy": "14px", "--dx": "-8px" }}><div className="tt-lg-bub"><div className="tt-lg-av" style={{ "--c": "#ffc46b" }}>A</div><div><small>ape_anon</small><span>dev?</span></div></div></div></div>
            <div className="b2"><div className="tt-lg-float" style={{ "--dur": "14s", "--dy": "-12px", "--dx": "10px", "--dl": "-4s" }}><div className="tt-lg-bub"><div className="tt-lg-av" style={{ "--c": "#e4a2ff" }}>G</div><div><small>gm_trench</small><span>gm trenches ☀️</span></div></div></div></div>
          </div>

          {prelaunch ? (
            <div className="tt-v2-count tt-lg-rise" style={{ "--d": ".2s" }} role="timer" aria-label="Time until TrenchTalk launches">
              <div className="tt-v2-count-label">
                <span><i aria-hidden="true" />LAUNCHING TODAY</span>
                <small>12:00 GMT · 20 Dec</small>
              </div>
              <div className="tt-v2-units">
                {launchUnits.map(([label, value], index) => (
                  <Fragment key={label}>
                    <div className="tt-v2-unit">
                      <b>{String(value).padStart(2, "0")}</b>
                      <small>{label}</small>
                    </div>
                    {index !== launchUnits.length - 1 && <span className="tt-v2-sep" aria-hidden="true">:</span>}
                  </Fragment>
                ))}
              </div>
            </div>
          ) : (
            <div className="tt-v2-live tt-lg-rise" style={{ "--d": ".2s" }}><i aria-hidden="true" />TRENCHTALK IS LIVE</div>
          )}

          <div className="tt-v2-scene tt-lg-rise" style={{ "--d": ".35s" }} aria-hidden="true">
            <div className="tt-v2-tilt">
              <svg className="tt-v2-links" viewBox="0 0 720 440" preserveAspectRatio="none">
                <path d="M112 80 C 112 128, 120 150, 150 176" />
                <path d="M250 258 C 250 284, 246 292, 236 306" />
                <path d="M372 226 C 410 250, 440 262, 486 262" />
                <path d="M612 128 C 640 150, 690 150, 690 212" />
                <circle cx="112" cy="80" r="3.5" /><circle cx="150" cy="176" r="3.5" /><circle cx="250" cy="258" r="3.5" /><circle cx="236" cy="306" r="3.5" /><circle cx="372" cy="226" r="3.5" /><circle cx="486" cy="262" r="3.5" /><circle cx="612" cy="128" r="3.5" /><circle cx="690" cy="212" r="3.5" />
              </svg>
              <div className="tt-v2-node n-moon" style={{ "--d": ".45s" }}><div className="tt-lg-float" style={{ "--dur": "7s", "--dy": "-10px", "--dx": "4px", "--r0": "-2deg", "--r1": ".5deg" }}><div className="tt-lg-bub"><div className="tt-lg-av">M</div><div><small>moonboi_7</small><span>wait what 👀</span></div></div></div></div>
              <div className="tt-v2-node n-feat" style={{ "--d": ".55s" }}><div className="tt-lg-float" style={{ "--dur": "10s", "--dy": "-8px", "--dx": "-5px", "--r0": "1.5deg", "--r1": "-.5deg" }}><FeaturedCard /></div></div>
              <div className="tt-v2-node n-you" style={{ "--d": ".6s" }}><div className="tt-lg-float" style={{ "--dur": "8.5s", "--dy": "10px", "--dx": "-6px", "--dl": "-3s", "--r0": "1.5deg", "--r1": "-1deg" }}><div className="tt-lg-bub me"><div className="tt-lg-av" style={{ "--c": "#0a1200", color: "#D4FB0C" }}>Z</div><div><small style={{ color: "rgba(10,18,0,.6)" }}>you</small><span>this one's actually moving 🔥</span></div></div></div></div>
              <div className="tt-v2-node n-react" style={{ "--d": ".75s" }}><div className="tt-lg-float" style={{ "--dur": "6.5s", "--dy": "-7px", "--dx": "5px", "--dl": "-2s" }}><div className="tt-lg-react">🔥 24 &nbsp;🚀 9 &nbsp;💎 5</div></div></div>
              <div className="tt-v2-node n-ape" style={{ "--d": ".5s" }}><div className="tt-lg-float" style={{ "--dur": "9s", "--dy": "-10px", "--dx": "-4px", "--dl": "-1s", "--r0": "2deg", "--r1": "-.5deg" }}>
                <div className="tt-lg-coin">
                  <header><div className="tt-lg-av" style={{ "--c": "#3ddc84", width: 30, height: 30, fontSize: 13 }}>$</div>$APE<em>1H</em></header>
                  <div className="pct">+312%</div>
                  <svg viewBox="0 0 220 54" preserveAspectRatio="none"><path pathLength="1" d="M2 48 L26 40 L44 44 L68 30 L88 34 L112 18 L132 24 L158 8 L176 14 L218 3" /></svg>
                  <footer><i>CA 7xKp…9fQz</i> 1.2k chatting</footer>
                </div>
              </div></div>
            </div>
          </div>

          <div className="tt-u3d-mshow tt-lg-rise" style={{ "--d": ".5s" }} aria-hidden="true">
            <svg className="m-links tt-v2-links" viewBox="0 0 360 204" preserveAspectRatio="none">
              <path d="M270 48 C 276 70, 286 80, 292 100" />
              <path d="M250 156 C 250 162, 252 164, 254 168" />
              <circle cx="270" cy="48" r="3" /><circle cx="292" cy="100" r="3" />
            </svg>
            <div className="m4"><div className="m-float" style={{ "--dur": "10s", "--dy": "-6px", "--dl": "-1s" }}>
              <div className="tt-lg-coin">
                <header><div className="tt-lg-av" style={{ "--c": "#3ddc84", width: 22, height: 22, fontSize: 11 }}>$</div>$APE<em>1H</em></header>
                <div className="pct">+312%</div>
                <svg viewBox="0 0 220 54" preserveAspectRatio="none"><path pathLength="1" d="M2 48 L26 40 L44 44 L68 30 L88 34 L112 18 L132 24 L158 8 L176 14 L218 3" /></svg>
                <footer><i>CA 7xKp…9fQz</i></footer>
              </div>
            </div></div>
            <div className="m1"><div className="m-float" style={{ "--dur": "8s", "--dy": "-6px" }}><div className="tt-lg-bub"><div className="tt-lg-av">M</div><div><small>moonboi_7</small><span>wait what 👀</span></div></div></div></div>
            <div className="m2"><div className="m-float" style={{ "--dur": "9s", "--dy": "6px", "--dl": "-3s" }}><div className="tt-lg-bub me"><div className="tt-lg-av" style={{ "--c": "#0a1200", color: "#D4FB0C" }}>Z</div><div><small style={{ color: "rgba(10,18,0,.6)" }}>you</small><span>this one's actually moving 🔥</span></div></div></div></div>
            <div className="m3"><div className="m-float" style={{ "--dur": "7s", "--dy": "-5px", "--dl": "-2s" }}><div className="tt-lg-react">🔥 24 &nbsp;🚀 9 &nbsp;💎 5</div></div></div>
          </div>
        </div>

        <div className="tt-lg-feat-phone tt-lg-rise" style={{ "--d": ".3s" }}>
          <FeaturedCard compact />
        </div>
      </section>

      <main className="tt-lg-panel">
        <div className="tt-lg-formwrap" inert={locked}>
          {!isGoogleRegistration && (
            <div className="tt-lg-tabs tt-lg-rise" style={{ "--d": ".2s" }} role="tablist" aria-label="Sign in or create an account">
              <i aria-hidden="true" />
              <button type="button" role="tab" aria-selected={!isRegister} onClick={() => tabTo("login")}>Sign in</button>
              <button type="button" role="tab" aria-selected={isRegister} onClick={() => tabTo("register")}>Create account</button>
            </div>
          )}

          <h2 className="tt-lg-title tt-lg-rise" style={{ "--d": ".3s" }}>
            {isGoogleRegistration ? "Choose a username" : isRegister ? "Join TrenchTalk" : "Welcome back"}
          </h2>
          <p className="tt-lg-lead tt-lg-rise" style={{ "--d": ".36s" }}>
            {isGoogleRegistration
              ? "Your Google account is connected. Choose your unique username."
              : isRegister
                ? "Create an account and find your community."
                : "Sign in to pick up where you left off."}
          </p>

          {isGoogleRegistration ? (
            <form className="tt-lg-form" onSubmit={handleGoogleRegistration}>
              <div className="tt-lg-field tt-lg-rise" style={{ "--d": ".44s" }}>
                <label htmlFor="username">Username</label>
                <input id="username" name="username" type="text" placeholder="Choose a username" minLength={3} maxLength={20} autoComplete="username" required />
              </div>
              <div className="tt-lg-rise" style={{ "--d": ".52s" }}>{agree}</div>
              <button type="submit" className={`tt-lg-submit tt-lg-rise ${locked ? "is-launchlock" : ""}`} style={{ "--d": ".6s" }} disabled={loading || locked}>
                {locked ? <>{lockIcon}OPENS AT 12:00 GMT</> : loading ? "PLEASE WAIT..." : "COMPLETE REGISTRATION"}
              </button>
              <button type="button" className="tt-lg-google tt-lg-rise" style={{ "--d": ".68s" }} onClick={cancelGoogleRegistration} disabled={loading}>
                Cancel
              </button>
              {notice && <div className="tt-lg-notice" role="status">{notice}</div>}
            </form>
          ) : (
            <form className="tt-lg-form" onSubmit={handleSubmit}>
              {isRegister && (
                <div className="tt-lg-field tt-lg-rise" style={{ "--d": ".42s" }}>
                  <label htmlFor="username">Username</label>
                  <input id="username" name="username" type="text" placeholder="Choose a username" autoComplete="username" minLength={3} maxLength={20} required />
                </div>
              )}

              <div className="tt-lg-field tt-lg-rise" style={{ "--d": ".44s" }}>
                <label htmlFor="email">Email address</label>
                <input id="email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required />
              </div>

              <div className="tt-lg-field tt-lg-rise" style={{ "--d": ".52s" }}>
                <label htmlFor="password">Password</label>
                <div className="tt-lg-pw">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter your password"
                    autoComplete={isRegister ? "new-password" : "current-password"}
                    minLength={6}
                    required
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "HIDE" : "SHOW"}</button>
                </div>
              </div>

              {!isRegister && (
                <div className="tt-lg-options tt-lg-rise" style={{ "--d": ".58s" }}>
                  <label className="tt-lg-check">
                    <input type="checkbox" />
                    Remember me
                  </label>
                  <button type="button" className="tt-lg-forgot" onClick={handlePasswordReset} disabled={loading}>
                    Forgot password?
                  </button>
                </div>
              )}

              {isRegister && <div className="tt-lg-rise" style={{ "--d": ".58s" }}>{agree}</div>}

              <button type="submit" className={`tt-lg-submit tt-lg-rise ${locked ? "is-launchlock" : ""}`} style={{ "--d": ".66s" }} disabled={loading || locked || (!isRegister && lockWait > 0)}>
                {locked ? <>{lockIcon}OPENS AT 12:00 GMT</> : loading
                  ? "PLEASE WAIT..."
                  : isRegister
                    ? "CREATE ACCOUNT"
                    : lockWait > 0
                      ? `TRY AGAIN IN ${formatWait(lockWait).toUpperCase()}`
                      : "SIGN IN"}
              </button>

              <div className="tt-lg-or tt-lg-rise" style={{ "--d": ".72s" }}>OR</div>

              <button type="button" className="tt-lg-google tt-lg-rise" style={{ "--d": ".78s" }} onClick={handleGoogleSignIn} disabled={loading}>
                <svg viewBox="0 0 48 48" width="19" height="19" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.76 7.18l7.73 6C44.42 37.96 46.98 31.92 46.98 24.55z" />
                  <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1-.76-4.59c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.86.92 7.51 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.9 2.3-8.18 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                Continue with Google
              </button>

              {notice && <div className="tt-lg-notice" role="status">{notice}</div>}
            </form>
          )}
        </div>

        {prelaunch && !betaUnlocked && (
          <div className="tt-u3d-beta">
            {betaOpen ? (
              <form className="tt-u3d-betaform" onSubmit={submitBetaCode}>
                <label htmlFor="tt-beta-code">Beta tester or admin passcode</label>
                <input id="tt-beta-code" type="password" placeholder="Enter passcode" value={betaCode} onChange={(event) => setBetaCode(event.target.value)} autoComplete="off" autoFocus />
                {betaError && <div className="tt-u3d-betaerr" role="alert">{betaError}</div>}
                <div className="tt-u3d-betarow">
                  <button type="button" className="cancel" onClick={() => { setBetaOpen(false); setBetaError(""); setBetaCode(""); }}>CANCEL</button>
                  <button type="submit" className="go" disabled={!betaCode.trim()}>UNLOCK ↗</button>
                </div>
                <a href="mailto:trenchtalker@gmail.com?subject=TrenchTalk%20Beta%20Testing">No code? Apply for beta access</a>
              </form>
            ) : (
              <button type="button" onClick={() => setBetaOpen(true)}>Beta access</button>
            )}
          </div>
        )}
      </main>

      <footer className="tt-lg-foot tt-lg-rise" style={{ "--d": ".9s" }}>
          <p>
            By continuing you agree to our{" "}
            <a href={legalPath("terms")} target="_blank" rel="noopener noreferrer">Terms</a> and{" "}
            <a href={legalPath("privacy")} target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
            Nothing on TrenchTalk is financial advice.
          </p>
          <nav aria-label="Legal">
            <span>© {new Date().getFullYear()} TRENCHTALK</span>
            {!isNativeApp() && <a className="tt-lg-getapp" href="/download">Get the app</a>}
            <a href={legalPath("terms")} target="_blank" rel="noopener noreferrer">Terms</a>
            <a href={legalPath("privacy")} target="_blank" rel="noopener noreferrer">Privacy</a>
            <a href={legalPath("risk")} target="_blank" rel="noopener noreferrer">Risk</a>
            <a href={legalPath("guidelines")} target="_blank" rel="noopener noreferrer">Guidelines</a>
            <a href={legalPath("cookies")} target="_blank" rel="noopener noreferrer">Cookies</a>
          </nav>
      </footer>
    </div>
  );
}
