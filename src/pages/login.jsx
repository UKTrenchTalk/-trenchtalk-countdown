import React, { useEffect, useRef, useState } from "react";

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
  onSnapshot,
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
import SignupCaptcha from "../components/SignupCaptcha.jsx";
import { rememberVerifySend } from "../components/EmailVerifyGate.jsx";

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
// TC-88: never surface internal server-configuration details to users.
function userSafeServerError(msg, fallback) {
  const m = typeof msg === "string" ? msg : "";
  if (!m || /not configured|isn.t configured|unconfigured|RESEND_API_KEY|on this server|Cloudflare/i.test(m)) return fallback;
  return m;
}
function messageFor(error) {
  if (error?.code && String(error.code).startsWith("auth/")) return getErrorMessage(error);
  return error?.message || getErrorMessage(error || {});
}
const CREDENTIAL_ERRORS = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email", "auth/user-disabled", "auth/invalid-login-credentials"];


// Featured community on the login hero. TC-81: pulled live from the admin-picked Featured Community
// (siteConfig/communities -> communities/{id}); the old hardcoded card is the fallback while loading
// or when nothing is featured / the featured community can't be read.
const FEATURED_COMMUNITY = {
  name: "TrenchTalk",
  handle: "c/trenchtalkhq",
  line: "Official updates and news",
  iconUrl: ""
};

function useLiveFeaturedCommunity() {
  const [featured, setFeatured] = useState(FEATURED_COMMUNITY);
  useEffect(() => {
    let alive = true;
    let stopCommunity = () => {};
    const stopConfig = onSnapshot(doc(db, "siteConfig", "communities"), cfgSnap => {
      stopCommunity(); stopCommunity = () => {};
      const cfg = cfgSnap.exists() ? cfgSnap.data() : null;
      // TC-82: the Frontpage has its own featured slot (loginFeaturedCommunityId). Only when that
      // field was never set do we fall back to the Communities-tab featured community.
      const hasOwnSlot = !!cfg && Object.prototype.hasOwnProperty.call(cfg, "loginFeaturedCommunityId");
      const id = hasOwnSlot
        ? String(cfg.loginFeaturedCommunityId || "").trim()
        : String(cfg?.featuredCommunityId || "").trim();
      const tagline = String((hasOwnSlot ? cfg.loginFeaturedTagline : cfg?.featuredTagline) || "").trim();
      if (!id) { if (alive) setFeatured(FEATURED_COMMUNITY); return; }
      stopCommunity = onSnapshot(doc(db, "communities", id), snap => {
        if (!alive) return;
        if (!snap.exists()) { setFeatured(FEATURED_COMMUNITY); return; }
        const c = snap.data() || {};
        setFeatured({
          name: String(c.name || id),
          handle: "c/" + (c.slug || id),
          line: tagline || String(c.description || "").trim() || FEATURED_COMMUNITY.line,
          iconUrl: String(c.iconUrl || c.avatarUrl || c.avatar || "")
        });
      }, () => { if (alive) setFeatured(FEATURED_COMMUNITY); });
    }, () => { if (alive) setFeatured(FEATURED_COMMUNITY); });
    return () => { alive = false; stopConfig(); stopCommunity(); };
  }, []);
  return featured;
}

function FeaturedCard({ compact = false, className = "", featured = FEATURED_COMMUNITY }) {
  const { name, handle, line, iconUrl } = featured;
  const focusForm = () => { try { document.getElementById("email")?.focus(); } catch { /* ignore */ } };
  return (
    <button type="button" className={"tt-lg-feat " + (compact ? "is-compact" : "") + " " + className} onClick={focusForm} aria-label={"Featured community: " + name}>
      <em>Featured community</em>
      <div className="tt-lg-feat-row">
        <span className="tt-lg-feat-av" aria-hidden="true">{iconUrl ? <img src={iconUrl} alt="" onError={e => { e.currentTarget.style.display = "none"; }} /> : <TTIcon size={compact ? 22 : 36} />}</span>
        <span className="tt-lg-feat-meta">
          <strong>{name}</strong>
          <span>{handle}</span>
        </span>
      </div>
      {!compact && <p>{line}</p>}
    </button>
  );
}

// Public sign-in stays locked until launch; the countdown sits over the main button.
const LAUNCH_AT_MS = new Date("2026-12-20T16:00:00Z").getTime();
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


// Secret code on the login page opens the 3D Christmas tree fullscreen.
const XMAS_TREE_CODES = new Set(["caitlan", "2512", "merrychristmas", "merry christmas"]);
function isXmasTreeCode(value) {
  return XMAS_TREE_CODES.has(String(value || "").trim().toLowerCase().replace(/\s+/g, " "));
}

export default function Login({ finishProfileFor = null, onProfileFinished = null } = {}) {
  const liveFeatured = useLiveFeaturedCommunity();
  const [mode, setMode] = useState("login");
  const [xmasOpen, setXmasOpen] = useState(false);
  const [xmasCodeOpen, setXmasCodeOpen] = useState(false);
  const [xmasCode, setXmasCode] = useState("");
  const [xmasError, setXmasError] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  // TC-106: App passes a signed-in account that never finished choosing a username.
  const [googleUser, setGoogleUser] = useState(finishProfileFor || null);
  const [launchNow, setLaunchNow] = useState(() => Date.now());
  const [betaUnlocked, setBetaUnlocked] = useState(readLaunchUnlock);
  const [betaOpen, setBetaOpen] = useState(false);
  const [betaCode, setBetaCode] = useState("");
  const [betaError, setBetaError] = useState("");
  const prelaunch = launchNow < LAUNCH_AT_MS;
  const launchLocked = prelaunch && !betaUnlocked;
  useEffect(() => {
    if (Date.now() >= LAUNCH_AT_MS) return;
    const t = setInterval(() => {
      const n = Date.now();
      setLaunchNow(n);
      if (n >= LAUNCH_AT_MS) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, []);
  function submitBeta(event) {
    event.preventDefault();
    const code = betaCode.trim();
    if (code.toUpperCase() === BETA_PASSCODE || code === ADMIN_PASSCODE) {
      try {
        if (code === ADMIN_PASSCODE) sessionStorage.setItem("tt-admin-unlocked", "true");
        else sessionStorage.setItem(BETA_UNLOCK_KEY, "true");
      } catch {}
      setBetaUnlocked(true);
      setBetaOpen(false);
      setBetaCode("");
      setBetaError("");
    } else {
      setBetaError("That code isn't right.");
    }
  }
  const launchLeft = Math.max(0, LAUNCH_AT_MS - launchNow);
  const lh = Math.floor(launchLeft / 3600000);
  const lm = Math.floor((launchLeft % 3600000) / 60000);
  const ls = Math.floor((launchLeft % 60000) / 1000);
  const launchLabel = `OPENS IN ${[lh, lm, ls].map((n) => String(n).padStart(2, "0")).join(":")}`;
  const launchOverlay = launchLocked ? (
    <div className="tt-lg-launchcover" role="timer" aria-live="off" aria-label={`Sign-in ${launchLabel.toLowerCase()}`}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="2.5" /><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" /></svg>
      <span>{launchLabel}</span>
    </div>
  ) : null;
  // out13: login lockout countdown (client-side; Firebase also throttles on its side).
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (lockedUntil <= Date.now()) return undefined;
    const timer = setInterval(() => { setNow(Date.now()); if (Date.now() >= lockedUntil) setNotice(""); }, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);
  const lockWait = Math.max(0, lockedUntil - now);

  const [captchaProof, setCaptchaProof] = useState(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [verifyStep, setVerifyStep] = useState(null); // { email, username, password, verifySessionToken, fallbackMode }
  const [verifyCode, setVerifyCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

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
  async function reserveUsername(user, rawUsername, extra = {}) {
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
        ...(extra.emailVerifiedByCode ? { emailVerifiedByCode: true, emailVerifiedAt: serverTimestamp() } : {}),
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
    const typedEmail = event.currentTarget?.elements?.email?.value;
    if (isXmasTreeCode(typedEmail)) {
      setXmasOpen(true);
      return;
    }
    if (launchLockedNow()) return;

    setNotice("");
    setLoading(true);

    let createdUser = null;

    try {
      // TC-86: capture the form NOW (event.currentTarget is null after the first await) and read
      // fields via form.elements with optional chaining. On the signup verification step the
      // email/password/username inputs are not mounted, so form.email is undefined; that step
      // uses the details saved in verifyStep instead.
      const form = event.currentTarget;
      const field = (name) => {
        const el = form?.elements?.namedItem?.(name);
        return el && typeof el.value === "string" ? el.value : "";
      };
      const email = field("email").trim();
      const password = field("password");

      if (isRegister) {
        // Step 2: Verify the 6-digit email code BEFORE creating the Firebase account
        if (verifyStep) {
          if (!verifyStep.fallbackMode) {
            const cleanCode = verifyCode.replace(/\s+/g, "");
            if (!/^\d{6}$/.test(cleanCode)) {
              throw new Error("Please enter the 6-digit verification code sent to your email.");
            }
            const vRes = await fetch("/api/signup-verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "verify_code",
                email: verifyStep.email,
                code: cleanCode,
                verifySessionToken: verifyStep.verifySessionToken,
              }),
            });
            const vData = await vRes.json().catch(() => ({}));
            if (!vRes.ok || !vData.ok) {
              throw new Error(vData.error || "Incorrect or expired verification code.");
            }
          }

          const result = await createUserWithEmailAndPassword(
            auth,
            verifyStep.email,
            verifyStep.password
          );

          createdUser = result.user;

          await reserveUsername(createdUser, verifyStep.username, {
            emailVerifiedByCode: !verifyStep.fallbackMode,
          });
          if (verifyStep.fallbackMode) {
            try { await sendEmailVerification(createdUser); rememberVerifySend(createdUser.uid, null); } catch (mailError) { console.warn("Verification email not sent:", mailError?.code || mailError); rememberVerifySend(createdUser.uid, mailError); }
          }
          saveCredential(createdUser.uid, createdUser.email || verifyStep.email, verifyStep.password); // TC-49: 1-click account switching

          const uname = verifyStep.username;
          setVerifyStep(null);
          setVerifyCode("");
          setCaptchaProof(null);
          setNotice(
            `Account created successfully. Welcome to TrenchTalk, ${uname}.`
          );
          return;
        }

        // Step 1: Validate details + captcha, then send 6-digit verification code
        if (!form.acceptTerms?.checked) {
          throw new Error("Please agree to the Terms and Privacy Policy and confirm you understand the risks.");
        }

        const validation = validateUsername(field("username"));

        if (!validation.valid) {
          throw new Error(validation.message);
        }

        if (!password || password.length < 6) {
          throw new Error("Your password must be at least 6 characters.");
        }

        if (!captchaProof) {
          throw new Error("Please complete the human verification check first.");
        }

        const usernameRef = doc(db, "usernames", validation.username);
        const existingUsername = await getDoc(usernameRef);

        if (existingUsername.exists()) {
          throw new Error("That username has already been taken. Please choose another.");
        }

        const sendRes = await fetch("/api/signup-verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_code",
            email,
            captcha: captchaProof,
          }),
        });
        const sendData = await sendRes.json().catch(() => ({}));

        // TC-88: if 6-digit code email delivery isn't available on the server, don't stop or show a
        // banner. Finish signup in this same submit: create the account, save the profile and send
        // the standard Firebase verification email. Once RESEND_API_KEY is set the code flow runs as normal.
        const codeDeliveryUnavailable =
          sendData.unconfigured === true ||
          sendRes.status === 501 ||
          sendRes.status === 503 ||
          /not configured|isn.t configured|unconfigured|RESEND_API_KEY/i.test(String(sendData.error || ""));
        if (codeDeliveryUnavailable && !(sendRes.ok && sendData.ok)) {
          const result = await createUserWithEmailAndPassword(auth, email, password);
          createdUser = result.user;
          await reserveUsername(createdUser, validation.username, { emailVerifiedByCode: false });
          try { await sendEmailVerification(createdUser); rememberVerifySend(createdUser.uid, null); } catch (mailError) { console.warn("Verification email not sent:", mailError?.code || mailError); rememberVerifySend(createdUser.uid, mailError); }
          saveCredential(createdUser.uid, createdUser.email || email, password);
          const uname = validation.username;
          setVerifyStep(null);
          setVerifyCode("");
          setCaptchaProof(null);
          setNotice("Account created successfully. Welcome to TrenchTalk, " + uname + ". Check your inbox for a verification email.");
          return;
        }

        if (!sendRes.ok || !sendData.ok) {
          if (/expired|invalid|captcha|slider/i.test(sendData.error || "")) {
            setCaptchaProof(null);
            setCaptchaResetKey((k) => k + 1);
          }
          throw new Error(userSafeServerError(sendData.error, "Could not send verification code. Please try again."));
        }

        setVerifyStep({
          email,
          username: validation.username,
          password,
          verifySessionToken: sendData.verifySessionToken || "",
          fallbackMode: false,
        });
        setVerifyCode("");
        setResendCooldown(sendData.cooldownSeconds || 60);
        setNotice(`We sent a 6-digit verification code to ${email}. Check your inbox and spam folder.`);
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
    if (launchLockedNow()) return;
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
    if (launchLockedNow()) return;

    setNotice("");
    setLoading(true);

    try {
      if (!event.currentTarget.acceptTerms?.checked) {
        throw new Error("Please agree to the Terms and Privacy Policy and confirm you understand the risks.");
      }

      const usernameEl = event.currentTarget?.elements?.namedItem?.("username");
      const username = usernameEl && typeof usernameEl.value === "string" ? usernameEl.value : "";

      await reserveUsername(googleUser, username);

      setNotice("Your TrenchTalk account has been created successfully.");
      setGoogleUser(null);
      if (onProfileFinished) await onProfileFinished(); // TC-106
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
    if (launchLockedNow()) return;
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

  const stripItems = [
    ["M", "moonboi_7", "wait what 👀", "#b9e24a"], ["", "", "$APE  +312%", "hot"], ["D", "degen88", "this one is moving 🔥", "#8fd3ff"],
    ["A", "ape_anon", "dev?", "#ffc46b"], ["", "", "CA 7xKp…9fQz", "hot"], ["G", "gm_trench", "gm trenches ☀️", "#e4a2ff"]
  ];
  async function handleResendCode() {
    if (!verifyStep || verifyStep.fallbackMode || resendCooldown > 0 || loading) return;
    if (!captchaProof) {
      setNotice("Please go back and complete the human check again to request a new code.");
      return;
    }
    setLoading(true);
    setNotice("");
    try {
      const res = await fetch("/api/signup-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_code", email: verifyStep.email, captcha: captchaProof }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (/expired|invalid|captcha|slider/i.test(data.error || "")) {
          setVerifyStep(null);
          setCaptchaProof(null);
          setCaptchaResetKey((k) => k + 1);
        }
        throw new Error(userSafeServerError(data.error, "Could not resend verification code."));
      }
      setVerifyStep((prev) => (prev ? { ...prev, verifySessionToken: data.verifySessionToken || prev.verifySessionToken } : prev));
      setResendCooldown(data.cooldownSeconds || 60);
      setNotice(`A new 6-digit code was sent to ${verifyStep.email}.`);
    } catch (err) {
      setNotice(messageFor(err));
    } finally {
      setLoading(false);
    }
  }

  const tabTo = (next) => {
    setMode(next);
    setNotice("");
    setShowPassword(false);
    setVerifyStep(null);
    setVerifyCode("");
    setCaptchaProof(null);
    setCaptchaResetKey((k) => k + 1);
  };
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


  useEffect(() => {
    const onInvalid = (event) => {
      const field = event.target;
      const form = field && field.form;
      if (!form || !form.classList || !form.classList.contains("tt-lg-form")) return;
      const email = form.elements?.email?.value;
      if (isXmasTreeCode(email)) {
        event.preventDefault();
        setXmasOpen(true);
      }
    };
    document.addEventListener("invalid", onInvalid, true);
    return () => document.removeEventListener("invalid", onInvalid, true);
  }, []);

  useEffect(() => {
    if (!xmasOpen) return undefined;
    const overlay = document.createElement("div");
    overlay.setAttribute("data-xmas-tree", "1");
    overlay.style.cssText = "position:fixed;inset:0;z-index:99999;background:#000;";
    const canvas = document.createElement("canvas");
    canvas.id = "scene";
    const replay = document.createElement("button");
    replay.id = "replay";
    replay.type = "button";
    replay.title = "Replay assembly";
    replay.setAttribute("aria-label", "Replay assembly");
    replay.textContent = "↻ replay";
    const close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    close.style.cssText = "position:absolute;top:calc(8px + env(safe-area-inset-top, 0px));right:calc(10px + env(safe-area-inset-right, 0px));z-index:3;width:36px;height:36px;border:0;background:transparent;color:rgba(255,255,255,0.45);font-size:28px;line-height:36px;cursor:pointer;";
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = "/xmas-tree/style.css";
    overlay.append(canvas, replay, close);
    document.head.appendChild(sheet);
    document.body.appendChild(overlay);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeTree = () => setXmasOpen(false);
    close.addEventListener("click", closeTree);
    import(/* @vite-ignore */ "/xmas-tree/main.js?boot=" + Date.now()).catch((err) => console.error("Christmas tree failed to load", err));
    return () => {
      try { window.__xmasTreeStop?.(); } catch { /* ignore */ }
      close.removeEventListener("click", closeTree);
      overlay.remove();
      sheet.remove();
      document.body.style.overflow = previousOverflow;
    };
  }, [xmasOpen]);

  return (
    <div ref={rootRef} className={`tt-lg ${entered ? "is-in" : ""} ${kbOpen ? "is-kb" : ""} ${isRegister ? "is-register" : ""}`}>
      <style>{`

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
        .tt-lg-coin footer { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 12px; font-weight: 700; color: var(--muted); }
        .tt-lg-coin footer i { font-style: normal; padding: 4px 9px; border-radius: 99px; background: rgba(255, 255, 255, .07); font-size: 11.5px; }


        .tt-lg-feat { display: block; width: 252px; padding: 14px 16px 15px; border: 0; text-align: left; cursor: default; pointer-events: auto; border-radius: 24px; background: linear-gradient(160deg, rgba(38, 46, 34, .94), rgba(22, 28, 20, .94)); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .7), inset 0 1px 0 rgba(255, 255, 255, .06); color: inherit; font: inherit; }
        .tt-lg-feat em { display: block; margin: 0 0 10px; font-style: normal; font-size: 10px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--lime); }
        .tt-lg-feat-row { display: flex; align-items: center; gap: 11px; }
        .tt-lg-feat-av { flex: none; width: 40px; height: 40px; border-radius: 13px; display: grid; place-items: center; background: #0a1200; box-shadow: inset 0 0 0 1px rgba(212, 251, 12, .35); }
        .tt-lg-feat-av .tt-mark { width: 28px; height: 28px; }
        .tt-lg-feat-meta { min-width: 0; }
        .tt-lg-feat strong { display: block; font-size: 16px; font-weight: 800; color: #fff; letter-spacing: -.01em; }
        .tt-lg-feat-meta > span { display: block; margin-top: 1px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
        .tt-lg-feat p { margin: 10px 0 0; font-size: 13.5px; font-weight: 500; line-height: 1.4; color: var(--faint); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
        .tt-lg-feat-av { overflow: hidden; }
        .tt-lg-feat-av img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .tt-lg-feat-meta { max-width: 170px; }
        .tt-lg-feat strong, .tt-lg-feat-meta > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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

        /* TC-83: the app shell locks body/#root to height:100% + overflow:hidden, which clipped the
           taller Create account form with no way to scroll. Let the login page scroll instead. */
        html, body, #root { height: auto !important; max-height: none !important; overflow-x: hidden !important; overflow-y: auto !important; }
        /* TC-99: on phones (<=750px) mobile20.css sets overscroll-behavior-y:none on html/body. The rule above
           makes body/#root overflow-y:auto scroll boxes that are as tall as their content, so a finger swipe
           landed in them, could not scroll, and could not chain up to the page: Create account would not scroll.
           Let overscroll chain through on the login page so touch scrolling reaches the viewport. */
        @media (max-width: 899px) {
          html, body, #root { overscroll-behavior-y: auto !important; }
          html, body { touch-action: pan-x pan-y pinch-zoom; }
        }
        @media (min-width: 900px) {
          /* Desktop split: keep the shell locked and make the right auth column its own scroller.
             Percentage heights (not vh) stay correct under the html { zoom } large-screen scaling. */
          html, body, #root { height: 100% !important; max-height: 100% !important; overflow: hidden !important; }
          .tt-lg { height: 100%; min-height: 0; }
          .tt-lg-hero { height: 100%; }
          .tt-lg-panel { height: 100%; min-height: 0; max-height: 100%; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; padding-bottom: 48px; }
          .tt-lg-formwrap { margin: auto; padding: 12px 0 24px; }
        }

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
          /* TC-99: room below the footer so browser bars / safe-area insets never cover the bottom links */
          .tt-lg-panel { padding-bottom: calc(44px + env(safe-area-inset-bottom)); }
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
        .tt-lg-launchwrap { position: relative; display: flex; flex-direction: column; }
        .tt-lg-launchwrap > .tt-lg-submit { width: 100%; }
        .tt-lg-launchcover { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 9px; border-radius: 99px; background: var(--lime); color: #0a1200; font: 800 15px/1 'DM Sans', system-ui, sans-serif; letter-spacing: .07em; font-variant-numeric: tabular-nums; box-shadow: 0 18px 50px -14px rgba(212, 251, 12, .55); cursor: default; user-select: none; }
        .tt-lg-launchbeta { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 12px; }
        .tt-lg-launchbetal { border: 0; background: none; padding: 4px 8px; color: var(--muted, rgba(255,255,255,.5)); font: 600 12px/1 'DM Sans', system-ui, sans-serif; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; opacity: .7; }
        .tt-lg-launchbetal:hover { opacity: 1; }
        .tt-lg-launchbetaf { display: flex; gap: 6px; width: 100%; max-width: 280px; }
        .tt-lg-launchbetaf input { flex: 1; min-width: 0; height: 38px; padding: 0 14px; border: 1px solid rgba(255,255,255,.1); border-radius: 99px; background: var(--field); color: #fff; font: 500 14px/1 'DM Sans', system-ui, sans-serif; outline: 0; }
        .tt-lg-launchbetaf button { height: 38px; padding: 0 16px; border: 0; border-radius: 99px; background: var(--lime); color: #0a1200; font: 800 12px/1 'DM Sans', system-ui, sans-serif; cursor: pointer; }
        .tt-lg-launchbetae { color: #ff8a8a; font: 600 12px/1.3 'DM Sans', system-ui, sans-serif; }
        /* Signup Captcha & 6-digit Email Verification */
        .tt-cap-box { display: grid; gap: 8px; padding: 11px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.035); transition: border-color .2s; }
        .tt-cap-box.is-ok { border-color: rgba(212,251,12,.45); background: rgba(212,251,12,.06); }
        .tt-cap-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font: 600 12px/1.3 'DM Sans', system-ui, sans-serif; color: rgba(255,255,255,.78); }
        .tt-cap-box.is-ok .tt-cap-head { color: #D4FB0C; }
        .tt-cap-ok { font-style: normal; font-weight: 700; color: #D4FB0C; }
        .tt-cap-refresh { border: 0; background: rgba(255,255,255,.08); color: rgba(255,255,255,.75); width: 24px; height: 24px; border-radius: 50%; cursor: pointer; font-size: 13px; display: grid; place-items: center; }
        .tt-cap-refresh:hover:not(:disabled) { background: rgba(255,255,255,.16); color: #fff; }
        .tt-cap-track { position: relative; height: 44px; border-radius: 10px; background: rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.1); overflow: hidden; user-select: none; touch-action: none; }
        .tt-cap-fill { position: absolute; inset: 0 auto 0 0; background: linear-gradient(90deg, rgba(212,251,12,.12), rgba(212,251,12,.26)); pointer-events: none; }
        .tt-cap-target { position: absolute; top: 3px; bottom: 3px; width: 44px; border-radius: 8px; border: 2px dashed rgba(212,251,12,.85); background: rgba(212,251,12,.12); box-shadow: 0 0 12px rgba(212,251,12,.22) inset; pointer-events: none; }
        .tt-cap-track.is-ok .tt-cap-target { border-style: solid; background: rgba(212,251,12,.24); }
        .tt-cap-hint { position: absolute; inset: 0; display: grid; place-items: center; font: 600 12px/1 'DM Sans', system-ui, sans-serif; color: rgba(255,255,255,.45); pointer-events: none; letter-spacing: .3px; }
        .tt-cap-track.is-ok .tt-cap-hint { color: #D4FB0C; }
        .tt-cap-thumb { position: absolute; top: 2px; width: 44px; height: 38px; border-radius: 8px; border: 0; background: #D4FB0C; color: #0a1200; font: 800 16px/1 'DM Sans', system-ui, sans-serif; cursor: grab; display: grid; place-items: center; box-shadow: 0 3px 10px rgba(0,0,0,.35); transition: background .15s; }
        .tt-cap-track.is-drag .tt-cap-thumb { cursor: grabbing; transform: scale(1.03); }
        .tt-cap-thumb:disabled { opacity: .5; cursor: default; }
        .tt-cap-err { margin: 0; font: 600 12px/1.3 'DM Sans', system-ui, sans-serif; color: #ff8a8a; }
        .tt-verify-card { display: grid; gap: 12px; padding: 14px; border-radius: 14px; border: 1px solid rgba(212,251,12,.3); background: rgba(212,251,12,.05); }
        .tt-verify-card p { margin: 0; font: 500 13px/1.45 'DM Sans', system-ui, sans-serif; color: rgba(255,255,255,.82); }
        .tt-verify-card strong { color: #fff; }
        .tt-verify-input { width: 100%; box-sizing: border-box; text-align: center; font: 800 24px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 10px; padding: 12px 14px; border-radius: 11px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.45); color: #D4FB0C; outline: none; }
        .tt-verify-input:focus { border-color: #D4FB0C; box-shadow: 0 0 0 3px rgba(212,251,12,.16); }
        .tt-verify-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
        .tt-verify-link { border: 0; background: none; padding: 0; color: #D4FB0C; font: 600 12.5px/1.3 'DM Sans', system-ui, sans-serif; cursor: pointer; }
        .tt-verify-link:disabled { opacity: .45; cursor: default; }
        .tt-verify-link.is-muted { color: rgba(255,255,255,.65); }
        .tt-verify-link:hover:not(:disabled) { text-decoration: underline; }
      `}</style>

      <section className="tt-lg-hero">
        <div className="tt-lg-bg" aria-hidden="true" />
        <div className="tt-lg-orb" aria-hidden="true" />
        <div className="tt-lg-orb is-b" aria-hidden="true" />
        <div className="tt-lg-sweep" aria-hidden="true" />
        <div className="tt-lg-vig" aria-hidden="true" />

        {/* floating chat scene, three depth layers (back ones are smaller, blurred and dimmer) */}
        <div className="tt-lg-scene" aria-hidden="true">
          <div className="tt-lg-layer l3">
            <div className="tt-lg-in" style={{ left: "60%", top: "63%", "--d": "1.0s", "--o": .28, "--b": "5px" }}><div className="tt-lg-float" style={{ "--dur": "11s", "--dy": "-18px", "--dx": "10px" }}><div className="tt-lg-bub" style={{ transform: "scale(.8)" }}><div className="tt-lg-av" style={{ "--c": "#ffc46b" }}>S</div><div><small>sol_sensei</small><span>aping in rn</span></div></div></div></div>
            <div className="tt-lg-in" style={{ left: "70%", top: "48%", "--d": "1.1s", "--o": .26, "--b": "6px" }}><div className="tt-lg-float" style={{ "--dur": "13s", "--dy": "16px", "--dx": "-12px", "--dl": "-3s" }}><div className="tt-lg-bub" style={{ transform: "scale(.7)" }}><div className="tt-lg-av" style={{ "--c": "#8fd3ff" }}>R</div><div><small>rugsurvivor</small><span>never again</span></div></div></div></div>
          </div>
          <div className="tt-lg-layer l2">
            <div className="tt-lg-in" style={{ left: "58%", top: "30%", "--d": ".8s", "--o": .55, "--b": "2px" }}><div className="tt-lg-float" style={{ "--dur": "10s", "--dy": "-20px", "--dx": "-8px", "--dl": "-2s" }}><div className="tt-lg-bub" style={{ transform: "scale(.88)" }}><div className="tt-lg-av" style={{ "--c": "#ffc46b" }}>A</div><div><small>ape_anon</small><span>dev?</span></div></div></div></div>
            <div className="tt-lg-in" style={{ left: "3%", top: "46%", "--d": ".9s", "--o": .5, "--b": "2.5px" }}><div className="tt-lg-float" style={{ "--dur": "12s", "--dy": "18px", "--dx": "10px", "--dl": "-5s" }}><div className="tt-lg-bub" style={{ transform: "scale(.85)" }}><div className="tt-lg-av" style={{ "--c": "#e4a2ff" }}>G</div><div><small>gm_trench</small><span>gm trenches ☀️</span></div></div></div></div>
          </div>
          <div className="tt-lg-layer l1">
            <div className="tt-lg-in" style={{ left: "8%", top: "19%", "--d": ".45s" }}><div className="tt-lg-float" style={{ "--dur": "8s", "--dy": "-14px", "--dx": "6px", "--r0": "-1.5deg", "--r1": ".5deg" }}><div className="tt-lg-bub"><div className="tt-lg-av">M</div><div><small>moonboi_7</small><span>wait what 👀</span></div></div></div></div>
            <div className="tt-lg-in" style={{ left: "19%", top: "38%", "--d": ".65s" }}><div className="tt-lg-float" style={{ "--dur": "9.5s", "--dy": "16px", "--dx": "-10px", "--dl": "-3s", "--r0": "1deg", "--r1": "-1deg" }}><div className="tt-lg-bub me"><div className="tt-lg-av" style={{ "--c": "#0a1200", color: "#D4FB0C" }}>Z</div><div><small style={{ color: "rgba(10,18,0,.6)" }}>you</small><span>this one's actually moving 🔥</span></div></div></div></div>
            <div className="tt-lg-in" style={{ right: "6%", top: "10%", "--d": ".55s" }}><div className="tt-lg-float" style={{ "--dur": "10s", "--dy": "-12px", "--dx": "-6px", "--dl": "-1s", "--r0": "1.5deg", "--r1": "-.5deg" }}>
              <div className="tt-lg-coin">
                <header><div className="tt-lg-av" style={{ "--c": "#3ddc84", width: 30, height: 30, fontSize: 13 }}>$</div>$APE<em>1H</em></header>
                <div className="pct">+312%</div>
                <svg viewBox="0 0 220 54" preserveAspectRatio="none"><path pathLength="1" d="M2 48 L26 40 L44 44 L68 30 L88 34 L112 18 L132 24 L158 8 L176 14 L218 3" /></svg>
                <footer><i>CA 7xKp…9fQz</i> 1.2k chatting</footer>
              </div>
            </div></div>
            <div className="tt-lg-in" style={{ left: "52%", top: "51%", "--d": "1.2s" }}><div className="tt-lg-float" style={{ "--dur": "7s", "--dy": "-10px", "--dx": "8px", "--dl": "-2s" }}><div className="tt-lg-react">🔥 24 &nbsp;🚀 9 &nbsp;💎 5</div></div></div>
            <div className="tt-lg-in" style={{ left: "7%", top: "62%", "--d": ".5s" }}><div className="tt-lg-float" style={{ "--dur": "11s", "--dy": "-14px", "--dx": "8px", "--r0": "-1deg", "--r1": ".6deg" }}><FeaturedCard featured={liveFeatured} /></div></div>
          </div>
        </div>

        <div className="tt-lg-strip" aria-hidden="true">
          <div className="tt-lg-track">
            {[0, 1].map((rep) => stripItems.map(([letter, name, text, c], i) => (
              c === "hot"
                ? <span key={`${rep}-${i}`} className="tt-lg-mini hot">{text}</span>
                : <span key={`${rep}-${i}`} className="tt-lg-mini"><span className="tt-lg-av" style={{ "--c": c }}>{letter}</span>{text}</span>
            )))}
          </div>
        </div>

        <div className="tt-lg-top tt-lg-rise" style={{ "--d": ".05s" }}>
          <div className="tt-lg-lock">
            <TTIcon />
            <b>TRENCH<i>TALK</i></b>
          </div>
          <span className="tt-lg-beta">BETA</span>
        </div>

        <div className="tt-lg-feat-phone tt-lg-rise" style={{ "--d": ".3s" }}>
          <FeaturedCard compact featured={liveFeatured} />
        </div>
      </section>

      <main className="tt-lg-panel">
        <div className="tt-lg-formwrap">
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
              <div className="tt-lg-launchwrap tt-lg-rise" style={{ "--d": ".6s" }}>
              <button type="submit" className="tt-lg-submit" disabled={loading || launchLocked} style={launchLocked ? { visibility: "hidden" } : undefined}>
                {loading ? "PLEASE WAIT..." : "COMPLETE REGISTRATION"}
              </button>
              {launchOverlay}
              </div>
              <button type="button" className="tt-lg-google tt-lg-rise" style={{ "--d": ".68s" }} onClick={cancelGoogleRegistration} disabled={loading}>
                Cancel
              </button>
              {notice && <div className="tt-lg-notice" role="status">{notice}</div>}
            </form>
          ) : (
            <form className="tt-lg-form" onSubmit={handleSubmit}>
              {isRegister && verifyStep ? (
                <div className="tt-verify-card">
                  {verifyStep.fallbackMode ? (
                    <p>
                      Ready to create <strong>@{verifyStep.username}</strong> for <strong>{verifyStep.email}</strong>. We&apos;ll send a verification link to your inbox right away.
                    </p>
                  ) : (
                    <>
                      <p>
                        Enter the 6-digit code sent to <strong>{verifyStep.email}</strong> to finish creating <strong>@{verifyStep.username}</strong>.
                      </p>
                      <input
                        id="signup-verify-code"
                        name="verifyCode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        placeholder="000000"
                        value={verifyCode}
                        onChange={(e) => setVerifyCode(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                        className="tt-verify-input"
                        autoFocus
                        required
                      />
                    </>
                  )}
                  <div className="tt-verify-actions">
                    <button
                      type="button"
                      className="tt-verify-link is-muted"
                      onClick={() => { setVerifyStep(null); setVerifyCode(""); setNotice(""); }}
                      disabled={loading}
                    >
                      ← Change details
                    </button>
                    {!verifyStep.fallbackMode && (
                      <button
                        type="button"
                        className="tt-verify-link"
                        onClick={handleResendCode}
                        disabled={loading || resendCooldown > 0}
                      >
                        {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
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

                  {isRegister && (
                    <div className="tt-lg-rise" style={{ "--d": ".56s" }}>
                      <SignupCaptcha onChange={setCaptchaProof} resetKey={captchaResetKey} disabled={loading || launchLocked} />
                    </div>
                  )}

                  {isRegister && <div className="tt-lg-rise" style={{ "--d": ".60s" }}>{agree}</div>}
                </>
              )}

              <div className="tt-lg-launchwrap tt-lg-rise" style={{ "--d": ".66s" }}>
              <button
                type="submit"
                className="tt-lg-submit"
                disabled={
                  loading ||
                  launchLocked ||
                  (!isRegister && lockWait > 0) ||
                  (isRegister && !verifyStep && !captchaProof) ||
                  (isRegister && Boolean(verifyStep) && !verifyStep.fallbackMode && verifyCode.length !== 6)
                }
                style={launchLocked ? { visibility: "hidden" } : undefined}
              >
                {loading
                  ? "PLEASE WAIT..."
                  : isRegister
                    ? verifyStep
                      ? verifyStep.fallbackMode
                        ? "CREATE ACCOUNT"
                        : "VERIFY & CREATE ACCOUNT"
                      : "SEND VERIFICATION CODE"
                    : lockWait > 0
                      ? `TRY AGAIN IN ${formatWait(lockWait).toUpperCase()}`
                      : "SIGN IN"}
              </button>
              {launchOverlay}
              </div>

              <div className="tt-lg-or tt-lg-rise" style={{ "--d": ".72s" }}>OR</div>

              <button type="button" className="tt-lg-google tt-lg-rise" style={{ "--d": ".78s" }} onClick={handleGoogleSignIn} disabled={loading || launchLocked}>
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

          <div className="tt-lg-xmascode" style={{ marginTop: 14, textAlign: "center" }}>
            {!xmasCodeOpen ? (
              <button type="button" onClick={() => { setXmasCodeOpen(true); setXmasError(""); }} style={{ background: "none", border: 0, color: "rgba(255,255,255,0.38)", fontSize: 12, letterSpacing: "0.04em", cursor: "pointer", padding: "4px 8px" }}>
                Have a code?
              </button>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (isXmasTreeCode(xmasCode)) {
                    setXmasError("");
                    setXmasOpen(true);
                  } else {
                    setXmasError("That code didn't work.");
                  }
                }}
                style={{ display: "flex", gap: 8, justifyContent: "center", alignItems: "center" }}
              >
                <input
                  type="text"
                  value={xmasCode}
                  onChange={(e) => { setXmasCode(e.target.value); setXmasError(""); }}
                  placeholder="Code"
                  aria-label="Secret code"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoFocus
                  style={{ width: 140, padding: "6px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.16)", background: "rgba(255,255,255,0.04)", color: "#fff" }}
                />
                <button type="submit" style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.18)", background: "transparent", color: "rgba(255,255,255,0.8)", cursor: "pointer" }}>Go</button>
              </form>
            )}
            {xmasError && <div role="alert" style={{ marginTop: 6, color: "rgba(255,180,180,0.8)", fontSize: 12 }}>{xmasError}</div>}
          </div>
          {prelaunch && !betaUnlocked && (
            <div className="tt-lg-launchbeta">
              {!betaOpen ? (
                <button type="button" className="tt-lg-launchbetal" onClick={() => setBetaOpen(true)}>Beta access</button>
              ) : (
                <form className="tt-lg-launchbetaf" onSubmit={submitBeta}>
                  <input type="password" value={betaCode} onChange={(e) => { setBetaCode(e.target.value); setBetaError(""); }} placeholder="Beta code" aria-label="Beta code" autoFocus />
                  <button type="submit">Unlock</button>
                </form>
              )}
              {betaError && <span className="tt-lg-launchbetae" role="alert">{betaError}</span>}
            </div>
          )}
        </div>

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
      </main>
    </div>
  );
}
