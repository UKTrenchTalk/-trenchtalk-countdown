import { useEffect, useMemo, useState } from "react";
import { doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { isIncognito, setIncognitoMode } from "../privacy/incognito.js"; // TC-102
import "../privacy/incognito.css"; // TC-102
import { db } from "../firebase.js";
import "./ProfileSettings.css";
import Icon from "./Icon.jsx";
import { isNativeApp } from "../native/nativeBridge.js"; // out14
import NotificationSettings from "../notifications/NotificationSettings.jsx"; // out16
import { RedeemBox } from "../premium/RedeemBox.jsx"; // TC-46
import { Spark } from "../premium/PremiumLock.jsx"; // TC-47
import { PLANS, PREMIUM_ENABLED, premiumStatus } from "../premium/premium.js"; // TC-46
import { useLiveProfile } from "../profiles/liveProfiles.jsx"; // TC-46
import { THEMES, APPEARANCE_KEYS, broadcastAppearance, readDeviceAppearance, writeDeviceAppearance } from "../theme.js";

const STORAGE_KEY = "tt-profile-settings-v1";

// [id, label, icon, search keywords]
const GROUPS = [
  { title: "User Settings", items: [
    ["account-info", "My Account", "♙", "account info profile name username email phone"],
    ["password", "Password & Security", "▣", "password security mfa 2fa devices login"],
    ["account-status", "Account Status", "◉", "status standing age"]
  ]},
  { title: "Privacy & Safety", items: [
    ["privacy", "Data & Privacy", "⬡", "privacy data discoverable activity read receipts incognito hidden private"],
    ["messaging", "Messaging Permissions", "✉", "messages dm friend requests"],
    ["notifications", "Notifications", "bell", "notifications push email alerts bell turn on test"]
  ]},
  { title: "Billing", items: [["billing", "Premium & Billing", "✦", "billing plan payment subscription premium code redeem"]] },
  { title: "App Settings", items: [
    ["appearance", "Appearance", "◐", "appearance theme colour color dark light sidebar"],
    ["accessibility", "Accessibility", "◎", "accessibility motion contrast text size compact"],
    ["voice", "Voice & Video", "♬", "voice video microphone audio"],
    ["language", "Language & Time", "文", "language time zone date format"],
    ["system", "System", "⌨", "system hardware startup reset"]
  ]},
  { title: "Help & Legal", items: [
    ["help-legal", "Help & Legal", "§", "help get the app download apk exe android windows desktop tutorial replay tour onboarding terms privacy legal risk disclaimer guidelines cookies financial advice"]
  ]}
];

const LEGAL_LINKS = [
  ["terms", "Terms of Service", "The agreement between you and TrenchTalk."],
  ["privacy", "Privacy Policy", "What data we collect and your UK GDPR rights."],
  ["risk", "Risk Disclaimer", "Crypto is high risk. Nothing here is financial advice."],
  ["guidelines", "Community Guidelines", "What is and isn’t allowed on TrenchTalk."],
  ["cookies", "Cookie Notice", "The strictly necessary storage we use."]
];

const DEFAULTS = {
  activeStatus: true, readReceipts: true, activitySharing: true,
  discoverable: true, personalisedRecommendations: false,
  dmFriends: "Everyone", dmOthers: "Friends", friendRequests: "Everyone",
  pushMessages: true, pushFriendRequests: true, pushFollows: true, pushProduct: false,
  emailSecurity: true, emailProduct: false, emailSocial: true,
  inputDevice: "Default microphone", outputDevice: "Default speakers",
  inputMode: "Voice activity", noiseSuppression: true, echoCancellation: true,
  autoGain: true, showAvatars: true, reduceMotion: false, reduceFlashing: false,
  highContrast: false, fontScale: "100%", hardwareAcceleration: true,
  startup: false, compactMode: false, language: "English (UK)", timezone: "Europe/London",
  timeFormat: "24-hour", dateFormat: "DD/MM/YYYY", syncTheme: true,
  applyThemeToProfiles: false, theme: "sage", appIcon: "default", themePreview: false,
  customColours: false, sidebarColor: "#1d3b26", tabColor: "#f4f6ee", tabTextColor: "#203a27",
  pageBackgroundColor: "#e9eddf", panelBackgroundColor: "#f4f6ee", accentColor: "#c5ff4a", primaryTextColor: "#203a27",
  marketingOptIn: false, ageGroup: "Not specified"
};

function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") }; }
  catch { return DEFAULTS; }
}

function Toggle({ checked, onChange, label }) {
  return <button type="button" className={`tt-setting-toggle ${checked ? "is-on" : ""}`} role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}><span /></button>;
}

function SettingRow({ title, description, children, icon }) {
  return <div className="tt-setting-row">{icon && <div className="tt-setting-row-icon">{icon}</div>}<div className="tt-setting-row-copy"><strong>{title}</strong>{description && <p>{description}</p>}</div><div className="tt-setting-row-control">{children}</div></div>;
}

function SectionHeading({ eyebrow, title, description }) {
  return <header className="tt-settings-section-heading"><span>{eyebrow || "TRENCHTALK SETTINGS"}</span><h2>{title}</h2>{description && <p>{description}</p>}</header>;
}

function Panel({ title, description, children }) {
  return <section className="tt-settings-panel"><div className="tt-settings-panel-heading"><h3>{title}</h3>{description && <p>{description}</p>}</div>{children}</section>;
}

function SelectControl({ value, onChange, options, label }) {
  return <select className="tt-setting-select" aria-label={label} value={value} onChange={event => onChange(event.target.value)}>{options.map(option => <option key={option} value={option}>{option}</option>)}</select>;
}

export default function ProfileSettings({ page = "profile-settings", user, profile, onNavigate, onLogout, savedAccounts = [], onAddAccount, onSelectAccount, onClose, onReplayTutorial, onOpenLegal }) {
  const isWallet = page === "wallet";
  const premium = premiumStatus(useLiveProfile(user?.uid)); // TC-46
  const [activeSection, setActiveSection] = useState("account-info");
  const [settings, setSettings] = useState(loadSettings);
  const [notice, setNotice] = useState("");
  const [navQuery, setNavQuery] = useState("");
  const [mobileDetail, setMobileDetail] = useState(false);
  const closeSettings = () => (onClose ? onClose() : onNavigate("profile"));
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  // TC-102: Incognito Mode lives on publicProfiles/{uid} (so other members' apps can respect it).
  const [incognito, setIncognito] = useState(false);
  const [incognitoBusy, setIncognitoBusy] = useState(false);
  const [incognitoError, setIncognitoError] = useState("");
  useEffect(() => {
    // The "Incognito" pill asks Settings to open straight on Data & Privacy.
    const openPrivacy = () => { setActiveSection("privacy"); setMobileDetail(true); try { sessionStorage.removeItem("tt-settings-section"); } catch {} };
    try { if (sessionStorage.getItem("tt-settings-section") === "privacy") openPrivacy(); } catch {}
    window.addEventListener("tt:open-privacy-settings", openPrivacy);
    return () => window.removeEventListener("tt:open-privacy-settings", openPrivacy);
  }, []);
  useEffect(() => {
    if (!user?.uid) { setIncognito(false); return undefined; }
    return onSnapshot(doc(db, "publicProfiles", user.uid), (snap) => setIncognito(isIncognito(snap.exists() ? snap.data() : null)), () => {});
  }, [user?.uid]);
  async function toggleIncognito(next) {
    if (!user?.uid || incognitoBusy) return;
    setIncognitoBusy(true); setIncognitoError("");
    setIncognito(next);
    try { await setIncognitoMode(user.uid, next); setNotice(next ? "Incognito Mode is on. Your profile is hidden." : "Incognito Mode is off. Your profile is public again."); }
    catch (error) { console.error("Could not update Incognito Mode:", error); setIncognito(!next); setIncognitoError("Couldn't save Incognito Mode. Please try again."); }
    finally { setIncognitoBusy(false); }
  }
  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [showMfaPanel, setShowMfaPanel] = useState(false);
  const [showDevices, setShowDevices] = useState(false);
  const username = profile?.username || user?.displayName || user?.email?.split("@")[0] || "member";
  const displayName = profile?.displayName || user?.displayName || username;
  const email = user?.email || "No email available";
  const activeItem = useMemo(() => GROUPS.flatMap(group => group.items).find(item => item[0] === activeSection), [activeSection]);

  // Load the signed-in user's preferences from Firestore so they follow the account
  // between desktop, mobile and other browsers. Local storage is only a fast cache.
  useEffect(() => {
    if (!user?.uid) { setSettings(loadSettings()); setSettingsLoaded(true); return; }
    setSettingsLoaded(false);
    const ref = doc(db, "users", user.uid, "preferences", "app");
    const unsubscribe = onSnapshot(ref, (snapshot) => {
      const remote = snapshot.exists() ? snapshot.data() : {};
      const merged = { ...DEFAULTS, ...remote };
      // "Sync theme across my devices" off → this device keeps its own look.
      if (remote.syncTheme === false) Object.assign(merged, readDeviceAppearance() || {});
      setSettings(merged);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch {}
      setSettingsLoaded(true);
    }, (error) => {
      console.error("Could not load synced preferences:", error);
      setSettings(loadSettings());
      setSettingsLoaded(true);
      setNotice("Could not sync settings. Using this device's saved preferences.");
    });
    return unsubscribe;
  }, [user?.uid]);

  useEffect(() => {
    if (!settingsLoaded || !user?.uid) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch {}
    const ref = doc(db, "users", user.uid, "preferences", "app");
    const syncAppearance = settings.syncTheme !== false;
    if (!syncAppearance) writeDeviceAppearance(settings);
    const payload = syncAppearance ? settings : Object.fromEntries(Object.entries(settings).filter(([key]) => !APPEARANCE_KEYS.includes(key)));
    const timer = setTimeout(() => {
      setDoc(ref, { ...payload, updatedAt: serverTimestamp() }, { merge: true })
        .catch((error) => {
          console.error("Could not save preferences:", error);
          setNotice("Settings could not be saved to your account. Check Firestore rules.");
        });
    }, 450);
    return () => clearTimeout(timer);
  }, [settings, settingsLoaded, user?.uid]);

  // Re-theme the whole app the moment a setting changes.
  useEffect(() => { if (settingsLoaded) broadcastAppearance(settings); }, [settings, settingsLoaded]);

  // Esc closes settings (like Discord). On phones it steps back to the list first.
  useEffect(() => {
    if (isWallet) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName) && document.activeElement.type !== "color") { document.activeElement.blur(); return; }
      if (mobileDetail && window.matchMedia("(max-width: 750px)").matches) setMobileDetail(false);
      else closeSettings();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 3200); return () => clearTimeout(timer); }, [notice]);

  function update(key, value) { setSettings(current => ({ ...current, [key]: value })); }
  function actionMessage(message) { setNotice(message); }

  const toggle = (key, title, description) => <SettingRow title={title} description={description}><Toggle checked={Boolean(settings[key])} onChange={value => update(key, value)} label={title} /></SettingRow>;
  const select = (key, title, description, options) => <SettingRow title={title} description={description}><SelectControl value={settings[key]} onChange={value => update(key, value)} options={options} label={title} /></SettingRow>;

  function renderSection() {
    switch (activeSection) {
      case "account-info": return <>
        <SectionHeading title="Account Information" description="Your TrenchTalk identity and sign-in details." />
        <Panel title="Profile details" description="These details identify your account across TrenchTalk.">
          <SettingRow title="Display name" description="The name other members see."><div className="tt-settings-value">{displayName}</div><button className="tt-settings-action" onClick={() => actionMessage("Profile name editing is managed in Profile Customisation for now.")}>Edit</button></SettingRow>
          <SettingRow title="Username" description="Your unique TrenchTalk handle."><div className="tt-settings-value">@{username}</div><button className="tt-settings-action" onClick={() => actionMessage("Username editing will be connected to account services later.")}>Edit</button></SettingRow>
          <SettingRow title="Email address" description="Used for account access and important updates."><div className="tt-settings-value">{email}</div><button className="tt-settings-action" onClick={() => actionMessage("Email changes will be connected to Firebase authentication later.")}>Edit</button></SettingRow>
          <SettingRow title="Phone number" description="Add a number for account recovery (optional)."><div className="tt-settings-muted">Not added</div><button className="tt-settings-action" onClick={() => actionMessage("Phone verification will be added with the account backend.")}>Add</button></SettingRow>
        </Panel>
        <Panel title="Account management"><SettingRow title="Download your information" description="Request a copy of the information associated with your account."><button className="tt-settings-action" onClick={() => actionMessage("Data export will be implemented with the privacy backend.")}>Request data</button></SettingRow><SettingRow title="Deactivate account" description="Temporarily disable your account. This will require a secure confirmation flow."><button className="tt-settings-action is-subtle" onClick={() => actionMessage("Account deactivation is not connected yet.")}>Learn more</button></SettingRow></Panel>
      </>;
      case "password": return <>
        <SectionHeading title="Password & Security" description="Protect your account and manage where you're signed in." />
        <Panel title="Sign-in security">
          <SettingRow title="Password" description="Change the password used to sign in."><button className="tt-settings-action" onClick={() => setShowPasswordPanel(value => !value)}>Change password</button></SettingRow>
          {showPasswordPanel && <div className="tt-settings-inline-note"><strong>Password management</strong><p>Password changes will use Firebase's secure re-authentication flow. No password is stored in these settings.</p><button className="tt-settings-action" onClick={() => { setShowPasswordPanel(false); actionMessage("Password change flow will be connected next."); }}>Got it</button></div>}
          <SettingRow title="Multi-factor authentication" description="Add another layer of protection to your account."><button className="tt-settings-action" onClick={() => setShowMfaPanel(value => !value)}>Set up <span>›</span></button></SettingRow>
          {showMfaPanel && <div className="tt-settings-inline-note"><strong>Extra account protection</strong><p>Authenticator-app and passkey setup need a verified backend flow. The settings interface is ready; activation will be added later.</p><button className="tt-settings-action" onClick={() => setShowMfaPanel(false)}>Close</button></div>}
          <SettingRow title="Logged-in devices" description="Review devices that have accessed your account."><button className="tt-settings-action" onClick={() => setShowDevices(value => !value)}>This device <span>›</span></button></SettingRow>
          {showDevices && <div className="tt-settings-device"><span className="tt-settings-device-icon">▣</span><div><strong>Current device</strong><p>Browser session · This device</p></div><span className="tt-settings-current">ACTIVE</span></div>}
        </Panel>
        <Panel title="Security preferences">{toggle("emailSecurity", "Security emails", "Receive important alerts about sign-ins and account changes.")}</Panel>
      </>;
      case "account-status": return <>
        <SectionHeading title="Account Status" description="Information about your account and its standing." />
        <Panel title="Account overview">
          <SettingRow icon="◉" title="Age group" description="Age-based access controls for your account."><span className="tt-settings-pill">{settings.ageGroup} · Set by account</span></SettingRow>
          <SettingRow icon="✓" title="Account standing" description="Your account status and any enforcement actions will appear here."><span className="tt-settings-status-good">● All good</span></SettingRow>
          <SettingRow icon="♙" title="Account created" description="Your TrenchTalk membership."><span className="tt-settings-muted">Available from account records</span></SettingRow>
        </Panel>
      </>;
      case "privacy": return <>
        <SectionHeading title="Data & Privacy" description="Choose what information you share and how TrenchTalk uses your data." />
        <div className={"tt-incog-card " + (incognito ? "is-on" : "")}>
          <div className="tt-incog-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11h18" /><path d="M5 11c0-3.5 3-6 7-6s7 2.5 7 6" /><circle cx="8" cy="16" r="2.6" /><circle cx="16" cy="16" r="2.6" /><path d="M10.6 16h2.8" /></svg></div>
          <div className="tt-incog-card-copy">
            <strong>Incognito Mode {incognito && <span className="tt-incog-on-tag">ON</span>}</strong>
            <p>Browse TrenchTalk privately without using your public account. You can still browse, message and post as normal.</p>
            <ul>
              <li>Hidden from People search, Explore and member lists</li>
              <li>Your profile shows as private to other members</li>
              <li>No online status, typing indicators or read receipts</li>
            </ul>
            {incognitoError && <p className="tt-incog-error" role="alert">{incognitoError}</p>}
          </div>
          <Toggle checked={incognito} onChange={toggleIncognito} label="Incognito Mode" />
        </div>
        <Panel title="Privacy controls">{toggle("discoverable", "Profile discoverability", "Allow other members to find your profile in search and Explore.")}{toggle("activeStatus", "Show activity status", "Let friends see when you're active on TrenchTalk.")}{toggle("readReceipts", "Read receipts", "Let people know when you've read their direct messages.")}{toggle("activitySharing", "Share activity", "Show selected activity on your profile.")}</Panel>
        <Panel title="Your data">{toggle("personalisedRecommendations", "Personalised recommendations", "Use your activity to tailor recommendations and discovery.")}{toggle("marketingOptIn", "Product research and updates", "Receive occasional requests to help improve TrenchTalk.") }<SettingRow title="Download your data" description="Get a portable copy of your account information."><button className="tt-settings-action" onClick={() => actionMessage("Data export will be connected to the backend later.")}>Request data</button></SettingRow><SettingRow title="Close your account" description="Permanently delete your account and associated data. This requires additional confirmation and backend processing."><button className="tt-settings-action is-danger" onClick={() => actionMessage("Account deletion is not available from this prototype.")}>Learn more</button></SettingRow></Panel>
      </>;
      case "messaging": return <>
        <SectionHeading title="Messaging Permissions" description="Control who can contact you and how message requests are handled." />
        <Panel title="Direct messages">{select("dmFriends", "Messages from friends", "Choose who can send you a direct message.", ["Everyone", "Friends", "Nobody"])}{select("dmOthers", "Messages from other members", "Messages from people you aren't connected with.", ["Everyone", "Friends", "Nobody"])}{select("friendRequests", "Friend requests", "Choose who can send you a friend request.", ["Everyone", "People you follow", "Nobody"])}</Panel>
        <Panel title="Message experience">{toggle("readReceipts", "Read receipts", "Show senders when you've read their message.")}{toggle("activeStatus", "Show when you're active", "Allow friends to see your activity status.")}</Panel>
      </>;
      case "notifications": return <>
        <SectionHeading title="Notifications" description="Choose which alerts you receive from TrenchTalk." />
        <NotificationSettings uid={user?.uid} Panel={Panel} SettingRow={SettingRow} Toggle={Toggle} />
        <Panel title="Email notifications">{toggle("emailSecurity", "Account and security", "Important account, sign-in and security messages.")}{toggle("emailSocial", "Social activity", "Friend requests and account activity summaries.")}{toggle("emailProduct", "News and updates", "Product news and occasional announcements.")}</Panel>
      </>;
      case "billing": if (!PREMIUM_ENABLED) return null; return <> // TC-100
        <SectionHeading title="Premium & Billing" description="Your TrenchTalk plan, Premium codes and payments." />
        <Panel title="Your plan"><div className="tt-settings-plan-card"><div><span className="tt-settings-pill">CURRENT PLAN</span><h3 className="ttpm-plan-h3">{premium.active && <Spark size={15} className="ttpm-spark-inline" />}{premium.active ? (premium.lifetime ? "TrenchTalk Premium · Lifetime" : "TrenchTalk Premium") : "TrenchTalk Free"}</h3><p>{premium.active ? (premium.lifetime ? "Lifetime Premium. Never expires." : `Premium is active until ${new Date(premium.until).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`) : `Upgrade to Premium from ${PLANS.monthly.gbp}/month or ${PLANS.annual.gbp}/year.`}</p></div><button className="tt-settings-action" onClick={() => onNavigate("premium")}>{premium.active ? "Your perks" : "View Premium"}</button></div></Panel>
        <Panel title="Redeem a Premium code" description="Codes look like TT-7K4M-9P2X. Time is added on top of any Premium you already have."><RedeemBox user={user} profile={profile} compact /></Panel>
        <Panel title="Payment methods"><div className="tt-settings-empty"><span>▤</span><strong>No payment methods</strong><p>When billing is available, your saved payment methods will appear here.</p><button className="tt-settings-action" onClick={() => actionMessage("Payment processing will be added when subscriptions launch.")}>Add payment method</button></div></Panel>
        <Panel title="Billing history"><p className="tt-settings-panel-empty">You don't have any billing activity yet.</p></Panel>
      </>;
      case "voice": return <>
        <SectionHeading title="Voice & Video" description="Configure your microphone, speakers and call experience." />
        <Panel title="Audio devices">{select("inputDevice", "Input device", "Choose the microphone used for voice features.", ["Default microphone", "System microphone", "No input device"])}{select("outputDevice", "Output device", "Choose where voice audio plays.", ["Default speakers", "System speakers", "Headphones"])}{select("inputMode", "Input mode", "How your microphone is activated.", ["Voice activity", "Push to talk"])}</Panel>
        <Panel title="Audio processing">{toggle("noiseSuppression", "Noise suppression", "Reduce background noise from your microphone.")}{toggle("echoCancellation", "Echo cancellation", "Reduce audio feedback during calls.")}{toggle("autoGain", "Automatic input sensitivity", "Automatically adjust microphone input level.")}</Panel>
        <Panel title="Video">{toggle("showAvatars", "Show profile images when video is off", "Use profile images as call placeholders.")}</Panel>
      </>;
      case "appearance": return <>
        <SectionHeading title="Appearance" description="Pick a theme and the whole of TrenchTalk follows it — sidebar, logo, tabs, buttons, cards and these settings." />
        <Panel title="Theme" description="Changes apply instantly.">
          <div className="tt-settings-theme-grid">{THEMES.map(theme => {
            const [side, page, card, accent] = theme.preview;
            const selected = settings.theme === theme.id;
            return <button type="button" key={theme.id} className={`tt-settings-theme theme-${theme.id} ${selected ? "selected" : ""}`} onClick={() => update("theme", theme.id)} aria-pressed={selected} aria-label={`${theme.label} theme`}>
              <span className="tt-theme-swatch" style={{ background: page }}>
                <span className="tt-theme-swatch-side" style={{ background: side }}><i style={{ background: accent }} /><i /><i /></span>
                <span className="tt-theme-swatch-main"><span style={{ background: card }}><i style={{ background: side }} /><b style={{ background: accent }} /></span><span style={{ background: card }} /></span>
              </span>
              <strong>{theme.label}</strong>
              {selected && <i className="tt-theme-check"><Icon name="check" size={12} stroke={3} /></i>}
            </button>;
          })}</div>
        </Panel>
        <Panel title="Preview" description="How TrenchTalk looks with your current choices.">
          <div className="tt-settings-live-preview" aria-hidden="true">
            <div className="tt-lp-side"><div className="tt-lp-brand"><span className="tt-brand-mark" /><b>TRENCH<span>TALK</span></b></div><i className="is-active" /><i /><i /><i /><span className="tt-lp-create">+ Create</span></div>
            <div className="tt-lp-main"><div className="tt-lp-tabs"><b className="is-active">For you</b><b>Following</b></div><div className="tt-lp-card"><span className="tt-lp-avatar" /><div><b /><i /><i /></div></div><div className="tt-lp-card"><span className="tt-lp-avatar" /><div><b /><i /></div><span className="tt-lp-button">Post</span></div></div>
          </div>
        </Panel>
        <Panel title="Theme preferences">
          {toggle("syncTheme", "Sync theme across my devices", "On: your theme follows your account everywhere you sign in. Off: this device keeps its own theme.")}
          {toggle("applyThemeToProfiles", "Apply my theme to other people's profiles", "Show other members' profile cards in your colours instead of their custom ones.")}
        </Panel>
        <Panel title="Custom interface colours" description="Override parts of the theme with your own colours. Text colours adjust automatically so everything stays readable.">
          {toggle("customColours", "Use custom interface colours", "Turn on to pick your own sidebar, tab, background, card, accent and text colours.")}
          {settings.customColours && <div className="tt-settings-colour-list">
            {[
              ["sidebarColor", "Sidebar", "Main navigation background.", "#1d3b26"],
              ["tabColor", "Tabs", "Tab bars and selected tab surfaces.", "#f4f6ee"],
              ["tabTextColor", "Tab text", "Text and icons on tabs.", "#203a27"],
              ["pageBackgroundColor", "Page background", "Behind everything.", "#e9eddf"],
              ["panelBackgroundColor", "Cards & panels", "Posts, cards and panels.", "#f4f6ee"],
              ["accentColor", "Accent", "Highlights, badges and the Create button.", "#c5ff4a"],
              ["primaryTextColor", "Primary text", "Main text colour.", "#203a27"]
            ].map(([key, title, description, fallback]) => <SettingRow key={key} title={title} description={description}>
              <label className="tt-settings-colour-chip"><input className="tt-settings-color-input" type="color" value={settings[key] || fallback} onChange={e => update(key, e.target.value)} aria-label={`${title} colour`} /><span>{(settings[key] || fallback).toUpperCase()}</span></label>
            </SettingRow>)}
          </div>}
        </Panel>
        <div className="tt-settings-theme-actions">
          <button type="button" className="tt-settings-action is-danger" onClick={() => { setSettings(current => ({ ...current, theme: DEFAULTS.theme, customColours: DEFAULTS.customColours, sidebarColor: DEFAULTS.sidebarColor, tabColor: DEFAULTS.tabColor, tabTextColor: DEFAULTS.tabTextColor, pageBackgroundColor: DEFAULTS.pageBackgroundColor, panelBackgroundColor: DEFAULTS.panelBackgroundColor, accentColor: DEFAULTS.accentColor, primaryTextColor: DEFAULTS.primaryTextColor })); actionMessage("Appearance reset to the default Sage theme."); }}>Reset appearance to default</button>
        </div>
      </>;
      case "accessibility": return <>
        <SectionHeading title="Accessibility" description="Adjust TrenchTalk to make it more comfortable to use." />
        <Panel title="Motion & visual effects" description="These apply across the whole app straight away.">{toggle("reduceMotion", "Reduce motion", "Reduce animations and transitions throughout the interface.")}{toggle("reduceFlashing", "Reduce flashing effects", "Limit animated or flashing visual effects.")}{toggle("highContrast", "High contrast", "Increase contrast between text, controls and backgrounds.")}</Panel>
        <Panel title="Text & layout">{select("fontScale", "Text size", "Adjust the size of interface text.", ["85%", "90%", "100%", "110%", "120%", "130%"])}{toggle("compactMode", "Compact layout", "Reduce spacing in lists and navigation where possible.")}</Panel>
      </>;
      case "system": return <>
        <SectionHeading title="System" description="Manage application behaviour on this device." />
        <Panel title="Application preferences">{toggle("hardwareAcceleration", "Hardware acceleration", "Use device graphics acceleration where supported. A restart may be required.")}{toggle("startup", "Open TrenchTalk on startup", "Remember this preference for a future desktop application.")}{toggle("compactMode", "Compact mode", "Use tighter spacing in supported areas of the interface.")}</Panel>
        <Panel title="Storage & diagnostics"><SettingRow title="Clear local preferences" description="Reset the preferences stored by this settings screen on this device."><button className="tt-settings-action is-danger" onClick={() => { setSettings(DEFAULTS); actionMessage("Local settings have been reset."); }}>Reset preferences</button></SettingRow><SettingRow title="Application version" description="Current web application build."><span className="tt-settings-muted">Web version</span></SettingRow></Panel>
      </>;
      case "language": return <>
        <SectionHeading title="Language & Time" description="Set the language, time zone and date format used by TrenchTalk." />
        <Panel title="Language & region">{select("language", "Language", "Choose the language used for the interface.", ["English (UK)", "English (US)", "Español", "Français", "Deutsch"])}{select("timezone", "Time zone", "Choose the time zone used to display dates and times.", ["Europe/London", "Europe/Dublin", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "UTC"])}{select("timeFormat", "Time format", "Choose how times are displayed.", ["24-hour", "12-hour"])}{select("dateFormat", "Date format", "Choose how dates are displayed.", ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"])}</Panel>
      </>;
      case "help-legal": return <>
        <SectionHeading title="Help & Legal" description="Replay the welcome tour and read TrenchTalk’s legal documents." />
        <Panel title="Getting started">
          <SettingRow title="Replay tutorial" description="Take the quick tour of Home, Explore, Communities, Messages and Profile Customisation again."><button type="button" className="tt-settings-action" onClick={() => onReplayTutorial ? onReplayTutorial() : actionMessage("The tutorial is not available here.")}>Replay tutorial</button></SettingRow>
        </Panel>
        {!isNativeApp() && (
          <Panel title="Get the app">
            <SettingRow title="TrenchTalk for Android & Windows" description="Install the app for a full-screen TrenchTalk with its own icon and window. Free, about 1–2 MB."><button type="button" className="tt-settings-action" onClick={() => window.location.assign("/download")}>Get the app</button></SettingRow>
          </Panel>
        )}
        <Panel title="Legal" description="Nothing on TrenchTalk is financial, investment or tax advice.">
          {LEGAL_LINKS.map(([id, title, description]) => <SettingRow key={id} title={title} description={description}><button type="button" className="tt-settings-action" onClick={() => onOpenLegal ? onOpenLegal(id) : window.open(`/legal/${id}.html`, "_blank", "noopener,noreferrer")}>Read</button></SettingRow>)}
        </Panel>
        <Panel title="Your agreement">
          <SettingRow title="Terms accepted" description={profile?.acceptedAt?.toDate ? `Accepted ${profile.acceptedAt.toDate().toLocaleDateString("en-GB")}` : "Recorded on your account when you agreed."}><div className="tt-settings-value">{profile?.acceptedTermsVersion ? `Version ${profile.acceptedTermsVersion}` : "Not recorded yet"}</div></SettingRow>
        </Panel>
      </>;
      default: return null;
    }
  }

  if (isWallet) return <div className="ttpe-layout"><aside className="ttpe-sidebar"><div className="ttpe-sidebar-heading">USER SETTINGS</div><button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile")}>◉　My Profile</button><button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-customisation")}>✳　Profile Customisation</button><button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-settings")}>⚙　Settings</button><button type="button" className="ttpe-nav-item active">▣　Wallet</button><div className="ttpe-sidebar-divider"/><div className="ttpe-sidebar-account"><div className="ttpe-sidebar-avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt=""/> : displayName[0]?.toUpperCase()}</div><div className="ttpe-sidebar-account-info"><strong>{displayName}</strong><span>@{username}</span></div></div><div className="ttpe-sidebar-actions"><button className="ttpe-add-account" onClick={onAddAccount}>＋　Add another account</button><button className="ttpe-logout-button" onClick={onLogout}>Log out</button></div></aside><main className="ttpe-main"><section className="tt-profile-page"><div className="tt-profile-page-heading"><div><span className="tt-eyebrow">YOUR ACCOUNT</span><h1>Wallet</h1><p>Manage your TrenchTalk wallet and connected accounts.</p></div></div><div className="tt-settings-wallet-card"><div className="tt-settings-wallet-mark">◈</div><span className="tt-settings-pill">LIVE</span><h2>Your TrenchTalk Wallet</h2><p>Connect your desktop Solana extensions (Phantom, Solflare, Backpack, MetaMask &amp; more), send and claim money directly in chats, and view live balances and transaction history.</p><button type="button" className="tt-settings-action" onClick={() => onNavigate("wallet")}>Open Wallet</button></div></section></main></div>;

  const query = navQuery.trim().toLowerCase();
  const visibleGroups = GROUPS
    .map(group => ({ ...group, items: group.items.filter(([id, label, , keywords]) => (PREMIUM_ENABLED || id !== "billing") && (!query || `${label} ${keywords || ""}`.toLowerCase().includes(query))) })) // TC-100
    .filter(group => group.items.length);
  const openSection = (id) => { setActiveSection(id); setMobileDetail(true); document.querySelector(".tt-settings-main")?.scrollTo?.({ top: 0 }); };

  return <div className={`tt-settings-shell ${mobileDetail ? "is-detail" : "is-list"}`} role="dialog" aria-modal="true" aria-label="Settings">
    <aside className="tt-settings-nav">
      <div className="tt-settings-nav-inner">
        <div className="tt-settings-mobile-head">
          <button type="button" className="tt-settings-icon-btn" aria-label="Close settings" onClick={closeSettings}><Icon name="back" size={22} stroke={2.2} /></button>
          <strong>Settings</strong>
        </div>
        <button type="button" className="tt-settings-nav-brand" onClick={() => onNavigate("profile-customisation")}>
          <div className="tt-settings-brand-avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt=""/> : displayName[0]?.toUpperCase()}</div>
          <div><strong>{displayName}</strong><span>Edit profile <Icon name="pen" size={12} /></span></div>
        </button>
        <div className="tt-settings-search"><Icon name="search" size={15} /><input aria-label="Search settings" placeholder="Search" value={navQuery} onChange={event => setNavQuery(event.target.value)} /></div>
        <nav aria-label="Settings categories">
          {visibleGroups.map(group => <div className="tt-settings-nav-group" key={group.title}>
            <div className="tt-settings-nav-group-title">{group.title}</div>
            <div className="tt-settings-nav-list">
              {group.items.map(([id, label, icon]) => <button type="button" key={id} className={`tt-settings-nav-item ${activeSection === id ? "active" : ""}`} aria-current={activeSection === id ? "page" : undefined} onClick={() => openSection(id)}><span className="tt-settings-nav-icon">{icon === "bell" ? <Icon name="bell" size={17} /> : icon}</span><span className="tt-settings-nav-label">{label}</span><span className="tt-settings-nav-chevron"><Icon name="chevron" size={16} /></span></button>)}
            </div>
          </div>)}
          {visibleGroups.length === 0 && <p className="tt-settings-nav-empty">No settings match “{navQuery}”.</p>}
          <div className="tt-settings-nav-group">
            <div className="tt-settings-nav-list">
              <button type="button" className="tt-settings-nav-item" onClick={() => onNavigate("profile")}><span className="tt-settings-nav-icon">◉</span><span className="tt-settings-nav-label">My Profile</span><span className="tt-settings-nav-chevron"><Icon name="chevron" size={16} /></span></button>
              <button type="button" className="tt-settings-nav-item is-danger" onClick={onLogout}><span className="tt-settings-nav-icon"><Icon name="logout" size={16} /></span><span className="tt-settings-nav-label">Log out</span></button>
            </div>
          </div>
        </nav>
        <p className="tt-settings-version">TrenchTalk · Web</p>
      </div>
    </aside>
    <main className="tt-settings-main">
      <div className="tt-settings-topbar">
        <button type="button" className="tt-settings-icon-btn tt-settings-back" aria-label="Back to settings" onClick={() => setMobileDetail(false)}><Icon name="back" size={22} stroke={2.2} /></button>
        <div><span>SETTINGS</span><strong>{activeItem?.[1] || "Account"}</strong></div>
        <button type="button" className="tt-settings-close" aria-label="Close settings" onClick={closeSettings}><Icon name="close" size={18} stroke={2.2} /><span>ESC</span></button>
      </div>
      <div className="tt-settings-content" key={activeSection}>{renderSection()}</div>
      {notice && <div className="tt-settings-toast" role="status">{notice}</div>}
    </main>
  </div>;
}
