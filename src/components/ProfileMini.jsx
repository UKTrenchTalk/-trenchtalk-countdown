// Small versions of the profile card: Explore people cards, the desktop
// bottom-left profile button and the phone account drawer header. They read the
// same fields as the full profile (cardColor, profileTheme, bannerUrl,
// decoration, nameStyle, badgeText), so everyone's customisation shows up.
import { DecoratedAvatar, decorationId, nameStyleId } from "./profileCosmetics.jsx";
import { BotTag, isBotAccount, LiveBotTag, LivePremiumBadge, LiveVerifiedBadge, VerifiedBadge, useLiveProfile } from "../profiles/liveProfiles.jsx";
import { gateCosmetics } from "../premium/premium.js"; // TC-47
import IncognitoPill from "../privacy/IncognitoPill.jsx"; // TC-102

// TC-47: Premium-only looks only show while the member's Premium is active (status read live).
const PREMIUM_LIVE = ["premiumUntil", "premiumLifetime"];
function useGated(uid, profile) {
  const live = useLiveProfile(uid);
  const merged = { ...(profile || {}) };
  for (const k of PREMIUM_LIVE) if (live?.[k] !== undefined) merged[k] = live[k];
  return gateCosmetics(merged);
}

export function miniVars(profile) {
  const vars = {};
  if (profile?.accentColor) vars["--profile-accent"] = profile.accentColor;
  if (profile?.cardColor) vars["--profile-card"] = profile.cardColor;
  if (profile?.borderColor) vars["--profile-border"] = profile.borderColor;
  if (profile?.nameColor) vars["--profile-name"] = profile.nameColor;
  if (profile?.avatarBorderColor) vars["--profile-avatar-border"] = profile.avatarBorderColor;
  return vars;
}

export function miniClass(profile, extra = "") {
  const theme = profile?.profileTheme || "minimal";
  const nameFx = nameStyleId(profile?.nameStyle);
  return `tt-mini theme-${theme} ${profile?.cardColor ? "has-card" : ""} ${nameFx !== "none" ? `name-fx-${nameFx}` : ""} ${extra}`.replace(/\s+/g, " ").trim();
}

export function miniBannerStyle(profile) {
  return profile?.bannerUrl
    ? { backgroundImage: `url(${JSON.stringify(String(profile.bannerUrl))})`, backgroundPosition: profile.bannerPosition || "center" }
    : undefined;
}

function MiniAvatar({ profile, name, className = "" }) {
  const shape = profile?.avatarShape === "rounded" ? "is-rounded" : "";
  return (
    <DecoratedAvatar decoration={profile?.decoration} className={`is-small ${className}`}>
      <span className={`tt-mini-avatar ${shape}`}>
        {profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" loading="lazy" decoding="async" /> : <span>{(name || "T")[0]?.toUpperCase()}</span>}
      </span>
    </DecoratedAvatar>
  );
}

/** Explore → People card. */
export function PersonCard({ person: rawPerson, onOpen }) {
  // TC-113: render directly from the Explore publicProfiles snapshot instead of opening an individual
  // Firestore onSnapshot listener per card (which spawned up to 250+ listeners when opening People).
  const person = gateCosmetics(rawPerson || {});
  const name = person.displayName || person.name || person.username || "TrenchTalk member";
  const handle = person.username || person.handle || "";
  const open = (event) => {
    if (event.type === "keydown") {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
    }
    onOpen(person);
  };
  return (
    <article role="button" tabIndex={0} onClick={open} onKeyDown={open}
      className={miniClass(person, "tt-discovery-card tt-person-card")} style={miniVars(person)}>
      <div className="tt-mini-banner" style={miniBannerStyle(person)} />
      <div className="tt-mini-body">
        <MiniAvatar profile={person} name={name} />
        <div className="tt-mini-identity">
          <span className="tt-mini-nameline"><h2 className="tt-mini-name">{name}</h2><VerifiedBadge kind={person.verified} size={16} />{isBotAccount(person.uid || person.id, person) ? <BotTag /> : null}</span>
          <span className="tt-mini-handle">{handle ? `@${handle}` : "TrenchTalk member"}</span>
        </div>
        {person.bio && <p className="tt-mini-bio">{person.bio}</p>}
      </div>
    </article>
  );
}

/** Badges: badgeText may hold several, separated by commas, "|" or "·". */
export function splitBadges(text) {
  return String(text || "").split(/\s*[,|·]\s*/).map(item => item.trim()).filter(Boolean);
}

/** Top badge as a small pill; the rest go in its tooltip. */
export function TopBadge({ text, className = "" }) {
  const badges = splitBadges(text);
  if (!badges.length) return null;
  const extra = badges.length - 1;
  return (
    <span className={`tt-mini-badge ${className}`} title={badges.join(" · ")}>
      {badges[0]}{extra > 0 && <em className="tt-mini-badge-more">+{extra}</em>}
    </span>
  );
}

/** out28: desktop sidebar profile card. The tag becomes a small rounded icon chip
 * next to the name; the full tag title(s) show in a tooltip (title) and to
 * screen readers (aria-label). Works for any tag text. */
export function SideBadgeChip({ text }) {
  const badges = splitBadges(text);
  if (!badges.length) return null;
  const label = badges.join(" · ");
  return (
    <span className="tt-sidebadge-chip" title={label} aria-label={`Badge: ${label}`} role="img">
      <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3.2 14 5l2.7-.3.8 2.6 2.3 1.5-1 2.5 1 2.5-2.3 1.5-.8 2.6L14 17.6 12 19.4l-2-1.8-2.7.3-.8-2.6-2.3-1.5 1-2.5-1-2.5 2.3-1.5.8-2.6L10 5z" transform="translate(0 0.6)" />
        <path d="m9.2 11.4 2 2 3.6-3.8" />
      </svg>
    </span>
  );
}

/** Desktop bottom-left profile card (compact): banner behind the row, small
 * decorated avatar, name (with name style), @handle + top badge pill, cog. */
export function RailProfile({ uid, profile: rawProfile, name, username, active, onOpen, onSettings }) {
  const profile = useGated(uid, rawProfile);
  return (
    <div className={miniClass(profile, `tt-sidecard ${active ? "active" : ""}`)} style={miniVars(profile)}>
      <div className="tt-sidecard-banner" aria-hidden="true" />
      <div className="tt-sidecard-row">
        <button type="button" className="tt-sidecard-open" onClick={onOpen} aria-label={`Open my profile (${name})`}>
          <MiniAvatar profile={profile} name={name} className="tt-sidecard-avatar" />
          <span className="tt-sidecard-identity tt-profile-details">
            <span className="tt-sidecard-nameline">
              <h2 className="tt-mini-name">{name}</h2>
              {uid && <LiveVerifiedBadge uid={uid} size={15} />}
              {uid && <LivePremiumBadge uid={uid} size={14} />}
            </span>
            <small className="tt-sidecard-handle">@{username}</small>
            {uid && <IncognitoPill uid={uid} className="is-sidecard" />}
          </span>
        </button>
        {onSettings && (
          <button type="button" className="tt-sidebar-settings tt-sidecard-settings" aria-label="Settings" title="Settings" onClick={onSettings}>
            <svg className="tt-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
          </button>
        )}
      </div>
    </div>
  );
}

const StatNumber = ({ value }) => (value == null ? <i className="tt-skel" aria-label="Loading" /> : <b>{value}</b>);

/** Phone account drawer header: the profile card, shrunk. */
export function DrawerProfile({ uid, profile: rawProfile, name, username, stats, onOpen, onClose, closeTabIndex = 0 }) {
  const profile = useGated(uid, rawProfile);
  return (
    <div className={miniClass(profile, "tt-mini-drawer")} style={miniVars(profile)} data-tour="profile">
      <div className="tt-mini-banner" style={miniBannerStyle(profile)}>
        <button type="button" className="tt-mini-close" onClick={onClose} aria-label="Close" tabIndex={closeTabIndex}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="tt-mini-body">
        <div className="tt-mini-drawer-row">
          <button type="button" className="tt-mini-avatar-button" onClick={onOpen} aria-label="My profile" tabIndex={closeTabIndex}>
            <MiniAvatar profile={profile} name={name} />
          </button>
          <div className="tt-mini-identity">
            <span className="tt-mini-nameline"><h2 className="tt-mini-name">{name}</h2>{uid && <LiveVerifiedBadge uid={uid} size={16} />}{uid && <LivePremiumBadge uid={uid} size={15} />}</span>
            <span className="tt-mini-sub">
              <span className="tt-mini-handle">@{username}</span>
              {uid && <IncognitoPill uid={uid} />}
            </span>
          </div>
        </div>
        <div className="tt-mini-stats" aria-live="polite">
          <span><StatNumber value={stats?.following} /> Following</span>
          <span><StatNumber value={stats?.followers} /> Followers</span>
          <span><StatNumber value={stats?.friends} /> Friends</span>
        </div>
      </div>
    </div>
  );
}
