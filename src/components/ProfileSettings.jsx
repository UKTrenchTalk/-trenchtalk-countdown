import React from "react";

export default function ProfileSettings({ page = "profile-settings", user, profile, onNavigate, onLogout, savedAccounts = [], onAddAccount, onSelectAccount }) {
  const username = profile?.username || user?.displayName || user?.email?.split("@")[0] || "member";
  const displayName = profile?.displayName || username;
  const isWallet = page === "wallet";
  return (
    <div className="ttpe-layout">
      <aside className="ttpe-sidebar">
        <div className="ttpe-sidebar-heading">USER SETTINGS</div>
        <button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile")}><span className="ttpe-nav-icon">◉</span>My Profile</button>
        <button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-customisation")}><span className="ttpe-nav-icon">✳</span>Profile Customisation</button>
        <button type="button" className={`ttpe-nav-item ${!isWallet ? "active" : ""}`} onClick={() => onNavigate("profile-settings")}><span className="ttpe-nav-icon">⚙</span>Settings</button>
        <button type="button" className={`ttpe-nav-item ${isWallet ? "active" : ""}`} onClick={() => onNavigate("wallet")}><span className="ttpe-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M3.75 6.5A2.75 2.75 0 0 1 6.5 3.75h12A1.75 1.75 0 0 1 20.25 5.5v1.25h.5A2.25 2.25 0 0 1 23 9v9a2.25 2.25 0 0 1-2.25 2.25H6.5A2.75 2.75 0 0 1 3.75 17.5v-11Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M3.9 7.25h15.85M16 13h5.75" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><circle cx="17.1" cy="13" r=".9" fill="currentColor"/></svg></span>Wallet</button>
        <div className="ttpe-sidebar-divider" />
        <div className="ttpe-sidebar-account"><div className="ttpe-sidebar-avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : displayName[0]?.toUpperCase()}</div><div className="ttpe-sidebar-account-info"><strong>{displayName}</strong><span>@{username}</span></div></div>
        <div className="ttpe-saved-accounts">
          <div className="ttpe-sidebar-heading">SAVED ACCOUNTS</div>
          {savedAccounts.filter(item => item?.uid && item.uid !== user?.uid).map(item => <div className="ttpe-saved-account-row" key={item.uid}><button type="button" className="ttpe-saved-account-select" onClick={() => onSelectAccount?.(item)}><span className="ttpe-saved-account-avatar">{item.avatarUrl ? <img src={item.avatarUrl} alt="" /> : (item.displayName || item.email || "T")[0].toUpperCase()}</span><span><strong>{item.displayName || item.email}</strong><small>{item.email}</small></span></button></div>)}
        </div>
        <div className="ttpe-sidebar-actions"><button type="button" className="ttpe-add-account" onClick={() => onAddAccount?.()}><span>+</span><span className="ttpe-add-account-label">Add another account</span></button><button type="button" className="ttpe-logout-button" onClick={onLogout}>Log out</button></div>
      </aside>
      <main className="ttpe-main">
        <section className="tt-profile-page">
          <div className="tt-profile-page-heading"><div><span className="tt-eyebrow">YOUR ACCOUNT</span><h1>{isWallet ? "Wallet" : "Settings"}</h1><p>{isWallet ? "Manage your TrenchTalk wallet and connected accounts." : "Manage your account, security, privacy and experience preferences."}</p></div></div>
          <div className="ttpe-placeholder-card"><h2>{isWallet ? "Wallet setup" : "Account settings"}</h2><p>{isWallet ? "Your TrenchTalk wallet features will be built here. No wallet has been connected or created yet." : "Your settings hub is ready. The individual settings sections will be added from your feature list."}</p></div>
        </section>
      </main>
    </div>
  );
}
