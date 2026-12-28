import { cloneElement, isValidElement, useState } from "react";
import { LiveBotTag, LiveVerifiedBadge, PremiumBadge, UserAvatar, UserName, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { gateCosmetics } from "../premium/premium.js"; // TC-46
import FeaturedCoinCard from "../premium/FeaturedCoinCard.jsx"; // TC-46
import { ProfileInsightsButton } from "../premium/Insights.jsx"; // TC-46
import { CallRecord } from "../premium/CallCard.jsx"; // TC-47
import { hasPremiumAccess } from "../premium/premium.js"; // TC-47
import Icon from "./Icon.jsx";
import { DecoratedAvatar, ProfileEffect, nameStyleId } from "./profileCosmetics.jsx";
import { safeUrl, EXTERNAL_LINK } from "../security/guard.js";
import { isIncognito } from "../privacy/incognito.js"; // TC-102
import IncognitoPill from "../privacy/IncognitoPill.jsx"; // TC-102
import "../privacy/incognito.css"; // TC-102
import { bannerGradientCss, isLiveBanner } from "../profiles/bannerGradients.js";

const PREMIUM_FIELDS = ["premiumUntil", "premiumLifetime", "premiumSource", "featuredCoin", "pinnedPostId"];
function ProfileCard({ uid, profile: rawProfile, displayName, username, relationshipStats = {}, postsCount = null, own = false }) {
  // TC-46: Premium status + featured coin come from the live public profile; Premium-only looks are
  // dropped if the member's Premium has ended.
  const live = useLiveProfile(uid);
  const merged = { ...(rawProfile || {}) };
  for (const k of PREMIUM_FIELDS) if (live[k] !== undefined) merged[k] = live[k];
  const profile = gateCosmetics(merged);
  const accent = profile?.accentColor || "#b9d85a";
  const stats = [
    { label: "Following", value: relationshipStats.following ?? 0 },
    { label: "Posts", value: postsCount ?? profile?.postsCount ?? 0 },
    { label: "Followers", value: relationshipStats.followers ?? 0 },
    { label: "Friends", value: relationshipStats.friends ?? 0 }
  ];
  const customStyle = {
    "--profile-accent": accent,
    "--profile-card": profile?.cardColor || "#e4eadc",
    "--profile-border": profile?.borderColor || "#bac8ae",
    "--profile-name": profile?.nameColor || "#263827",
    "--profile-avatar-border": profile?.avatarBorderColor || "#e4eadc"
  };
  // out30: website + Telegram removed (can't be verified); stored data untouched.
  const links = [["Twitter", profile?.twitter]].map(([label, url]) => [label, safeUrl(url)]).filter(([, url]) => url);
  const bannerUrl = safeUrl(profile?.bannerUrl);
  return (
    <div className={`tt-public-profile-card theme-${profile?.profileTheme || "minimal"} layout-${profile?.profileLayout || "standard"} decoration-${profile?.decoration || "none"}`} style={customStyle}>
      <ProfileEffect id={profile?.profileEffect} />
      <div className={`tt-public-profile-banner ${!bannerUrl && isLiveBanner(profile?.bannerGradient) ? "tt-banner-live" : ""}`} style={{ backgroundColor: accent, backgroundImage: bannerUrl ? `url("${bannerUrl.replace(/["\\]/g, "")}")` : bannerGradientCss(profile?.bannerGradient) || "none", backgroundPosition: profile?.bannerPosition || "center", height: `clamp(130px, ${profile?.bannerHeight || 220}px, 360px)` }} />
      <div className="tt-public-profile-content">
        <DecoratedAvatar decoration={profile?.decoration}>
          <div className={`tt-public-profile-avatar shape-${profile?.avatarShape || "circle"} avatar-${profile?.avatarSize || "large"}`}>
            {profile?.avatarUrl ? <img src={profile.avatarUrl} alt={`${displayName}'s profile`} /> : <span>{displayName[0]?.toUpperCase() || "T"}</span>}
          </div>
        </DecoratedAvatar>
        <div className={`tt-public-profile-identity font-${profile?.fontFamily || "space"} name-${profile?.nameSize || "large"} name-fx-${nameStyleId(profile?.nameStyle)}`}>
          <div className="tt-profile-namestack"><h2>{displayName}{uid && <LiveVerifiedBadge uid={uid} size={22} className="tt-profile-verified" />}<PremiumBadge profile={profile} size={22} className="tt-profile-verified" /><LiveBotTag uid={uid} profile={profile} className="is-large" /></h2><span className="tt-profile-handle">@{username}</span></div>
          <p>{profile?.bio || "No bio added yet."}</p>
          {profile?.featuredCoin?.address || profile?.featuredCoin?.coinId ? <FeaturedCoinCard coin={profile.featuredCoin} own={own} uid={uid} /> : null}
        </div>
        <div className="tt-profile-stats">{stats.map(stat => <div className="tt-profile-stat" key={stat.label}><strong>{stat.value}</strong><span>{stat.label}</span></div>)}</div>
        {(own || links.length > 0) && (
          <div className="tt-profile-bottom-actions">
            {own && <ProfileInsightsButton uid={uid} />}
            {links.map(([label, url]) => (
              <a key={label} className="tt-profile-social-pill" href={url} {...EXTERNAL_LINK}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                <span>{label} ↗</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Friends resolve live from publicProfiles (the friend docs only hold a copy).
function FriendCard({ friend, onOpen }) {
  const live = useLiveProfile(friend.uid, friend);
  const open = onOpen ? () => onOpen(friend.uid) : undefined;
  return (
    <article className={`tt-profile-friend-card ${open ? "is-clickable" : ""}`} onClick={open} role={open ? "button" : undefined} tabIndex={open ? 0 : undefined}
      onKeyDown={open ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } } : undefined}>
      <UserAvatar uid={friend.uid} fallback={friend} size={44} />
      <div><strong><UserName uid={friend.uid} fallback={friend} badge /></strong><span>{live.username ? `@${live.username}` : "Friend"}</span></div>
    </article>
  );
}
function FriendGrid({ friends, onOpen }) {
  return <div className="tt-profile-friends-grid">{friends.map(friend => <FriendCard key={friend.uid} friend={friend} onOpen={onOpen} />)}</div>;
}

const TABS = ["Posts", "Calls", "Reposts", "Communities", "Friends"]; // TC-47: Calls = Premium call record
function CallsTab({ uid, own }) {
  const live = useLiveProfile(uid);
  return <CallRecord uid={uid} own={own} premium={hasPremiumAccess(live)} />;
}
// out20: a live tab (posts / reposts) that falls back to the original empty card.
const withEmpty = (slot, empty) => (isValidElement(slot) ? cloneElement(slot, { empty }) : empty);

export default function ProfilePage({
  user, profile, onNavigate, onLogout, viewOnly = false,
  savedAccounts = [], onAddAccount, onSelectAccount,
  currentUid, socialState = {}, onFollow, onFriendRequest,
  friendRequests = [], onFriendRequestDecision,
  relationshipStats = {}, friends = [], backLabel = "Back to Explore",
  onOpenProfile, communitiesSlot = null, onReport, onAdmin, // out29
  postsSlot = null, repostsSlot = null, postsCount = null, // out20: live posts / reposts tabs
  savedSlot = null // Tools Hub: Saved posts moved here from the sidebar
}) {
  const [activeTab, setActiveTab] = useState(() => {
    // TC-47: the Premium page can deep-link to a tab (e.g. Calls).
    try { const t = sessionStorage.getItem("tt-profile-tab"); if (t) { sessionStorage.removeItem("tt-profile-tab"); if (TABS.includes(t)) return t; } } catch { /* ignore */ }
    return "Posts";
  });
  const username = profile?.username || user?.displayName || user?.email?.split("@")[0] || "member";
  const displayName = profile?.displayName || username;
  const uid = user?.uid;
  const isOwnProfile = !viewOnly || (currentUid && uid === currentUid);
  // TC-102: Incognito Mode. Other members see a private profile; the owner still sees everything.
  const liveForIncognito = useLiveProfile(uid);
  const targetIncognito = isIncognito(liveForIncognito) || isIncognito(profile);
  const incognitoHidden = Boolean(viewOnly && targetIncognito && !isOwnProfile);

  if (viewOnly) {
    return (
      <main className="tt-public-view">
        <div className="tt-public-view-heading">
          <button type="button" className="tt-public-back" onClick={() => onNavigate("explore")}><Icon name="back" size={16} /> {backLabel}</button>
          <span className="tt-eyebrow">PUBLIC PROFILE</span>
        </div>
        {incognitoHidden ? (
          <div className="tt-public-profile-card tt-incog-private-card">
            <div className="tt-public-profile-content">
              <div className="tt-public-profile-avatar shape-circle avatar-large"><span>{displayName[0]?.toUpperCase() || "T"}</span></div>
              <div className="tt-public-profile-identity"><div className="tt-profile-namestack"><h2>{displayName}</h2><span className="tt-profile-handle">@{username}</span></div></div>
            </div>
          </div>
        ) : (
          <ProfileCard uid={uid} profile={profile} displayName={displayName} username={username} relationshipStats={relationshipStats} postsCount={incognitoHidden ? 0 : postsCount} />
        )}
        {viewOnly && isOwnProfile && targetIncognito && <p className="tt-incog-own-note">Incognito Mode is on. Other members see this profile as private.</p>}
        {incognitoHidden ? (
          <div className="tt-incog-private" role="status">
            <div className="tt-incog-private-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11h18" /><path d="M5 11c0-3.5 3-6 7-6s7 2.5 7 6" /><circle cx="8" cy="16" r="2.6" /><circle cx="16" cy="16" r="2.6" /><path d="M10.6 16h2.8" /></svg></div>
            <h2>This account is in Incognito Mode</h2>
            <p>Their posts, bio, links and activity are hidden while they're browsing privately.</p>
          </div>
        ) : (<>
        {!isOwnProfile && (
          <div className="tt-social-actions">
            <div className="tt-social-action-buttons">
              <button type="button" className={`tt-social-button ${socialState.following ? "is-active" : ""}`} disabled={socialState.busy} onClick={() => onFollow?.(!socialState.following)}>
                {socialState.following ? "Following" : "Follow"}
              </button>
              <button type="button" className="tt-social-button secondary" disabled={socialState.busy || socialState.friendStatus === "friends" || socialState.friendStatus === "sent" || socialState.friendStatus === "received"} onClick={() => onFriendRequest?.()}>
                {socialState.friendStatus === "friends" ? "Friends" : socialState.friendStatus === "sent" ? "Request sent" : socialState.friendStatus === "received" ? "Request received" : "Add friend"}
              </button>
            </div>
            {(onReport || onAdmin) && (
              <div className="tt-social-action-buttons tt-social-secondary">
                {onAdmin && <button type="button" className="tt-social-button secondary" onClick={onAdmin}><Icon name="shield" size={15} /> Admin</button>}
                {onReport && <button type="button" className="tt-social-button secondary is-report" onClick={onReport}><Icon name="flag" size={15} /> Report</button>}
              </div>
            )}
            {socialState.friendStatus === "received" && <span className="tt-social-hint">They've already sent you a request. You can respond in Notifications.</span>}
            {socialState.error && <p className="tt-social-error" role="alert">{socialState.error}</p>}
          </div>
        )}
        <div className="tt-public-profile-tabs" role="tablist" aria-label="Profile content">
          {TABS.map(tab => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? "selected" : ""} onClick={() => setActiveTab(tab)}>{tab}</button>)}
        </div>
        {activeTab === "Calls" && uid ? <CallsTab uid={uid} own={Boolean(currentUid && uid === currentUid)} /> : activeTab === "Friends" ? (friends.length ? <FriendGrid friends={friends} onOpen={onOpenProfile} /> : <div className="tt-profile-empty"><span>♧</span><h2>No friends yet</h2><p>Accepted friendships will appear here.</p></div>) : activeTab === "Communities" && communitiesSlot ? communitiesSlot : withEmpty(activeTab === "Posts" ? postsSlot : activeTab === "Reposts" ? repostsSlot : null, <div className="tt-profile-empty"><span>{activeTab === "Communities" ? "◈" : "▤"}</span><h2>No {activeTab.toLowerCase()} yet</h2><p>{activeTab === "Communities" ? "Communities this member joins will appear here." : activeTab === "Reposts" ? "Posts this member reposts will appear here." : "Posts shared by this member will appear here."}</p></div>)}
        </>)}
      </main>
    );
  }

  return (
    <div className="ttpe-layout">
      <aside className="ttpe-sidebar">
        <div className="ttpe-sidebar-heading">USER SETTINGS</div>
        <button type="button" className="ttpe-nav-item active" onClick={() => onNavigate("profile")}><span className="ttpe-nav-icon"><Icon name="user" size={18} /></span>My Profile</button>
        <button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-customisation")}><span className="ttpe-nav-icon"><Icon name="sparkle" size={18} /></span>Profile Customisation</button>
        <button type="button" className="ttpe-nav-item" onClick={() => onNavigate("profile-settings")}><span className="ttpe-nav-icon"><Icon name="settings" size={18} /></span>Settings</button>
        <div className="ttpe-sidebar-divider" />
        <div className="ttpe-sidebar-account"><div className="ttpe-sidebar-avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : displayName[0]?.toUpperCase()}</div><div className="ttpe-sidebar-account-info"><strong>{displayName}</strong><span>@{username}</span></div></div>
        <div className="ttpe-saved-accounts">
          <div className="ttpe-sidebar-heading">SAVED ACCOUNTS</div>
          {savedAccounts.filter(item => item?.uid && item.uid !== user?.uid).map(item => (
            <div className="ttpe-saved-account-row" key={item.uid}>
              <button type="button" className="ttpe-saved-account-select" onClick={() => onSelectAccount?.(item)}>
                <span className="ttpe-saved-account-avatar">{item.avatarUrl ? <img src={item.avatarUrl} alt="" /> : (item.displayName || item.email || "T")[0].toUpperCase()}</span>
                <span><strong>{item.displayName || item.email}</strong><small>{item.email}</small></span>
              </button>
            </div>
          ))}
        </div>
        <div className="ttpe-sidebar-actions">
          <button type="button" className="ttpe-add-account" onClick={() => onAddAccount?.()}><span><Icon name="plus" size={16} /></span><span className="ttpe-add-account-label">Add another account</span></button>
          <button type="button" className="ttpe-logout-button" onClick={onLogout}>Log out</button>
        </div>
      </aside>
      <main className="ttpe-main">
        <section className="tt-profile-page">
          <div className="tt-profile-page-heading"><div><span className="tt-eyebrow">YOUR ACCOUNT</span><h1>My Profile</h1><p>Your activity and identity across TrenchTalk.</p></div><button type="button" className="ttpe-save-button" onClick={() => onNavigate("profile-customisation")}>Edit profile</button></div>
          <ProfileCard uid={uid} profile={profile} displayName={displayName} username={username} relationshipStats={relationshipStats} postsCount={postsCount} own />
          {targetIncognito && <p className="tt-incog-own-note"><IncognitoPill uid={uid} /> Incognito Mode is on. Other members can't find you in search and see your profile as private. <button type="button" className="tt-settings-action is-subtle" onClick={() => onNavigate("profile-settings")}>Manage</button></p>}
          <section className="tt-friend-requests">
            <div className="tt-friend-requests-heading"><div><span className="tt-eyebrow">CONNECTIONS</span><h2>Friend requests</h2></div><span>{friendRequests.length} pending</span></div>
            {friendRequests.length === 0 ? <p className="tt-friend-empty">No pending friend requests.</p> : friendRequests.map(request => (
              <div className="tt-friend-request-row" key={request.uid}>
                <UserAvatar uid={request.uid} fallback={{ displayName: request.fromName, username: request.fromUsername, avatarUrl: request.fromAvatarUrl }} size={42} onClick={onOpenProfile ? () => onOpenProfile(request.uid) : undefined} />
                <div className="tt-friend-request-copy"><strong><UserName uid={request.uid} fallback={{ displayName: request.fromName, username: request.fromUsername }} badge onClick={onOpenProfile ? () => onOpenProfile(request.uid) : undefined} /></strong><span>Wants to add you as a friend</span></div>
                <button type="button" onClick={() => onFriendRequestDecision?.(request, true)}>Accept</button>
                <button type="button" className="decline" onClick={() => onFriendRequestDecision?.(request, false)}>Decline</button>
              </div>
            ))}
          </section>
          <div className="tt-public-profile-tabs" role="tablist" aria-label="Profile content">{(savedSlot ? [...TABS, "Saved"] : TABS).map(tab => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? "selected" : ""} onClick={() => setActiveTab(tab)}>{tab}</button>)}</div>
          {activeTab === "Saved" && savedSlot ? savedSlot : activeTab === "Calls" && uid ? <CallsTab uid={uid} own /> : activeTab === "Friends" ? (friends.length ? <FriendGrid friends={friends} onOpen={onOpenProfile} /> : <div className="tt-profile-empty"><span>♧</span><h2>No friends yet</h2><p>When you accept friend requests, your friends will appear here.</p></div>) : activeTab === "Communities" && communitiesSlot ? communitiesSlot : withEmpty(activeTab === "Posts" ? postsSlot : activeTab === "Reposts" ? repostsSlot : null, <div className="tt-profile-empty"><span>{activeTab === "Communities" ? "◈" : "▤"}</span><h2>No {activeTab.toLowerCase()} yet</h2><p>{activeTab === "Communities" ? "Communities this member joins will appear here." : activeTab === "Reposts" ? "Tap the repost button on any post to share it on your profile." : "When you share something on TrenchTalk, it will appear here."}</p>{activeTab === "Posts" ? <button type="button" onClick={() => onNavigate(typeof window !== "undefined" && window.matchMedia("(max-width: 750px)").matches ? "create" : "home")}>Write a post</button> : <button type="button" onClick={() => onNavigate("explore")}>Explore TrenchTalk</button>}</div>)}
        </section>
        <div className="ttpe-mobile-actions">
          <button type="button" className="ttpe-add-account" onClick={() => onAddAccount?.()}><Icon name="plus" size={16} /> Add another account</button>
          <button type="button" className="ttpe-logout-button" onClick={onLogout}><Icon name="logout" size={16} /> Log out</button>
        </div>
      </main>
    </div>
  );
}
