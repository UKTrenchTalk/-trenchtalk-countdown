import { useEffect, useMemo, useState } from "react";
import { doc, onSnapshot, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase.js";
import "./ProfileSettings.css";

const STORAGE_KEY = "tt-profile-settings-v1";

const GROUPS = [
  { title: "Account", items: [
    ["account-info", "Account Info", "♙"],
    ["password", "Password & Security", "▣"],
    ["account-status", "Account Status", "◉"]
  ]},
  { title: "Privacy & Safety", items: [
    ["privacy", "Data & Privacy", "⬡"],
    ["messaging", "Messaging Permissions", "▤"],
    ["notifications", "Notifications", "♧"]
  ]},
  { title: "Billing", items: [["billing", "Billing", "▤"]] },
  { title: "Experience", items: [
    ["voice", "Voice & Video", "♬"],
    ["appearance", "Appearance", "◐"],
    ["accessibility", "Accessibility", "◉"],
    ["system", "System", "⌨"],
    ["language", "Language & Time", "文"]
  ]}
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

export default function ProfileSettings({ page = "profile-settings", user, profile, onNavigate, onLogout, savedAccounts = [], onAddAccount, onSelectAccount }) {
  const isWallet = page === "wallet";
  const [activeSection, setActiveSection] = useState("account-info");
  const [settings, setSettings] = useState(loadSettings);
  const [notice, setNotice] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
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
    const timer = setTimeout(() => {
      setDoc(ref, { ...settings, updatedAt: serverTimestamp() }, { merge: true })
        .catch((error) => {
          console.error("Could not save preferences:", error);
          setNotice("Settings could not be saved to your account. Check Firestore rules.");
        });
    }, 450);
    return () => clearTimeout(timer);
  }, [settings, settingsLoaded, user?.uid]);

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
        <Panel title="Push notifications" description="These preferences are stored on this device for now. Delivery controls will be connected to notification services later.">{toggle("pushMessages", "Direct messages", "When someone sends you a message.")}{toggle("pushFriendRequests", "Friend requests", "When someone sends or accepts a friend request.")}{toggle("pushFollows", "New followers", "When someone starts following you.")}{toggle("pushProduct", "Product announcements", "New features, launches and important platform updates.")}</Panel>
        <Panel title="Email notifications">{toggle("emailSecurity", "Account and security", "Important account, sign-in and security messages.")}{toggle("emailSocial", "Social activity", "Friend requests and account activity summaries.")}{toggle("emailProduct", "News and updates", "Product news and occasional announcements.")}</Panel>
      </>;
      case "billing": return <>
        <SectionHeading title="Billing" description="Manage payments and future TrenchTalk subscriptions." />
        <Panel title="Your plan"><div className="tt-settings-plan-card"><div><span className="tt-settings-pill">CURRENT PLAN</span><h3>TrenchTalk Free</h3><p>Your account currently has access to the standard TrenchTalk experience.</p></div><button className="tt-settings-action" onClick={() => actionMessage("Paid plans are not available yet.")}>View plans</button></div></Panel>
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
        <SectionHeading title="Appearance" description="Personalise the look and feel of TrenchTalk." />
        <Panel title="App icon" description="Choose the icon used to represent TrenchTalk on supported devices.">
          <div className="tt-settings-icon-grid">{[["default","TT"],["lime","TT"],["forest","TT"],["sage","TT"],["mono","TT"],["night","TT"]].map(([id,label]) => <button type="button" key={id} className={`tt-settings-app-icon icon-${id} ${settings.appIcon === id ? "selected" : ""}`} onClick={() => update("appIcon", id)} aria-pressed={settings.appIcon === id}><span>{label}</span>{settings.appIcon === id && <i>✓</i>}</button>)}</div>
        </Panel>
        <Panel title="Colour themes" description="Select a theme for your TrenchTalk interface.">
          <div className="tt-settings-theme-grid">{[["sage","Sage"],["forest","Forest"],["midnight","Midnight"],["light","Light"],["lime","Lime"],["ocean","Ocean"],["plum","Plum"],["sand","Sand"],["rose","Rose"],["mono","Monochrome"]].map(([id,label]) => <button type="button" key={id} className={`tt-settings-theme theme-${id} ${settings.theme === id ? "selected" : ""}`} onClick={() => update("theme", id)} aria-pressed={settings.theme === id}><span /><strong>{label}</strong>{settings.theme === id && <i>✓</i>}</button>)}</div>
          <div className="tt-settings-theme-preview"><div className={`tt-settings-preview-window theme-${settings.theme}`}><div className="preview-sidebar"><b>TT</b><i /><i /><i /></div><div className="preview-content"><b>TrenchTalk</b><span /><span /><span /></div></div><div><strong>Theme preview</strong><p>{settings.theme.charAt(0).toUpperCase() + settings.theme.slice(1)} theme selected. Your selection is saved to your TrenchTalk account.</p></div></div>
          <SettingRow title="Preview theme" description="Preview your selection before applying it."><Toggle checked={settings.themePreview} onChange={value => update("themePreview", value)} label="Preview theme" /></SettingRow>
          <div className="tt-settings-theme-actions">
            <button type="button" className="tt-settings-action is-danger" onClick={() => { setSettings(current => ({ ...current, theme: DEFAULTS.theme, customColours: DEFAULTS.customColours, sidebarColor: DEFAULTS.sidebarColor, tabColor: DEFAULTS.tabColor, tabTextColor: DEFAULTS.tabTextColor, pageBackgroundColor: DEFAULTS.pageBackgroundColor, panelBackgroundColor: DEFAULTS.panelBackgroundColor, accentColor: DEFAULTS.accentColor, primaryTextColor: DEFAULTS.primaryTextColor })); actionMessage("Appearance reset to the default Sage theme."); }}>Reset to default</button>
          </div>
        </Panel>
        <Panel title="Theme preferences">{toggle("syncTheme", "Sync theme across my devices", "Keep your appearance preference consistent across devices when account sync is available.")}{toggle("applyThemeToProfiles", "Apply theme to other users' profiles", "Use your selected theme when viewing other members' profiles where supported.")}</Panel>
        <Panel title="Interface colours" description="Override the sidebar and navigation tab colours. These choices sync with your account.">
          {toggle("customColours", "Use custom interface colours", "Turn on separate colours for the sidebar and navigation tabs.")}
          {settings.customColours && <>
            <SettingRow title="Sidebar colour" description="Choose the background colour of the main navigation sidebar."><input className="tt-settings-color-input" type="color" value={settings.sidebarColor || "#1d3b26"} onChange={e => update("sidebarColor", e.target.value)} aria-label="Sidebar colour" /></SettingRow>
            <SettingRow title="Tab colour" description="Choose the background colour of navigation tabs and active tab surfaces."><input className="tt-settings-color-input" type="color" value={settings.tabColor || "#f4f6ee"} onChange={e => update("tabColor", e.target.value)} aria-label="Tab colour" /></SettingRow>
            <SettingRow title="Tab text colour" description="Choose the text and icon colour used on navigation tabs."><input className="tt-settings-color-input" type="color" value={settings.tabTextColor || "#203a27"} onChange={e => update("tabTextColor", e.target.value)} aria-label="Tab text colour" /></SettingRow>
            <div className="tt-settings-advanced-heading"><strong>Advanced theme colours</strong><span>Fine-tune the wider interface.</span></div>
            <SettingRow title="Page background" description="Main application background colour."><input className="tt-settings-color-input" type="color" value={settings.pageBackgroundColor || "#e9eddf"} onChange={e => update("pageBackgroundColor", e.target.value)} aria-label="Page background colour" /></SettingRow>
            <SettingRow title="Panels and cards" description="Background colour for content panels and cards."><input className="tt-settings-color-input" type="color" value={settings.panelBackgroundColor || "#f4f6ee"} onChange={e => update("panelBackgroundColor", e.target.value)} aria-label="Panel background colour" /></SettingRow>
            <SettingRow title="Accent colour" description="Highlights, buttons and selected interface elements."><input className="tt-settings-color-input" type="color" value={settings.accentColor || "#c5ff4a"} onChange={e => update("accentColor", e.target.value)} aria-label="Accent colour" /></SettingRow>
            <SettingRow title="Primary text" description="Main text colour across themed surfaces."><input className="tt-settings-color-input" type="color" value={settings.primaryTextColor || "#203a27"} onChange={e => update("primaryTextColor", e.target.value)} aria-label="Primary text colour" /></SettingRow>
          </>}
        </Panel>
      </>;
      case "accessibility": return <>
        <SectionHeading title="Accessibility" description="Adjust TrenchTalk to make it more comfortable to use." />
        <Panel title="Motion & visual effects">{toggle("reduceMotion", "Reduce motion", "Reduce animations and transitions throughout the interface.")}{toggle("reduceFlashing", "Reduce flashing effects", "Limit animated or flashing visual effects.")}{toggle("highContrast", "High contrast", "Increase contrast between text, controls and backgrounds.")}</Panel>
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
      default: return null;
    }
  }

  if (isWallet) return <div className="ttpe-layout"><aside className="ttpe-sidebar"><div className="ttpe-sidebar-heading">USER SETTINGS</div><button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile")}>◉　My Profile</button><button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-customisation")}>✳　Profile Customisation</button><button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-settings")}>⚙　Settings</button><button type="button" className="ttpe-nav-item active">▣　Wallet</button><div className="ttpe-sidebar-divider"/><div className="ttpe-sidebar-account"><div className="ttpe-sidebar-avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt=""/> : displayName[0]?.toUpperCase()}</div><div className="ttpe-sidebar-account-info"><strong>{displayName}</strong><span>@{username}</span></div></div><div className="ttpe-sidebar-actions"><button className="ttpe-add-account" onClick={onAddAccount}>＋　Add another account</button><button className="ttpe-logout-button" onClick={onLogout}>Log out</button></div></aside><main className="ttpe-main"><section className="tt-profile-page"><div className="tt-profile-page-heading"><div><span className="tt-eyebrow">YOUR ACCOUNT</span><h1>Wallet</h1><p>Manage your TrenchTalk wallet and connected accounts.</p></div></div><div className="tt-settings-wallet-card"><div className="tt-settings-wallet-mark">◈</div><span className="tt-settings-pill">COMING SOON</span><h2>Your TrenchTalk wallet</h2><p>Wallet creation, connection, balances and transaction history will be added here. No wallet has been created or connected.</p><button className="tt-settings-action" onClick={() => actionMessage("Wallet functionality will be built as a separate feature.")}>Learn more</button></div></section></main></div>;

  return <div className="tt-settings-shell">
    <aside className="tt-settings-nav">
      <div className="tt-settings-nav-brand"><div className="tt-settings-brand-avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt=""/> : displayName[0]?.toUpperCase()}</div><div><strong>{displayName}</strong><span>Edit Profiles ✎</span></div></div>
      <div className="tt-settings-search"><span>⌕</span><input aria-label="Search settings" placeholder="Search settings" onChange={event => { const term = event.target.value.toLowerCase(); if (!term) return; const found = GROUPS.flatMap(group => group.items).find(item => item[1].toLowerCase().includes(term)); if (found) setActiveSection(found[0]); }} /></div>
      <nav aria-label="Settings categories">{GROUPS.map(group => <div className="tt-settings-nav-group" key={group.title}><div className="tt-settings-nav-group-title">{group.title}</div>{group.items.map(([id,label,icon]) => <button type="button" key={id} className={`tt-settings-nav-item ${activeSection === id ? "active" : ""}`} onClick={() => setActiveSection(id)}><span>{icon}</span>{label}</button>)}</div>)}</nav>
      <div className="tt-settings-nav-footer"><button type="button" onClick={() => onNavigate("profile")}>← Back to profile</button><button type="button" onClick={onLogout}>Log out</button></div>
    </aside>
    <main className="tt-settings-main">
      <div className="tt-settings-topbar"><div><span>SETTINGS</span><strong>{activeItem?.[1] || "Account"}</strong></div><button type="button" aria-label="Close settings" onClick={() => onNavigate("profile")}>×</button></div>
      <div className="tt-settings-content" key={activeSection}>{renderSection()}</div>
      {notice && <div className="tt-settings-toast" role="status">{notice}</div>}
      <div className="tt-settings-mobile-nav"><select value={activeSection} onChange={event => setActiveSection(event.target.value)} aria-label="Settings section">{GROUPS.map(group => <optgroup key={group.title} label={group.title}>{group.items.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</optgroup>)}</select><button type="button" onClick={() => onNavigate("profile")}>Close</button></div>
    </main>
  </div>;
}
