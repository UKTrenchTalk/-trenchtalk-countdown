// Small versions of the profile card: Explore people cards, the desktop
// bottom-left profile button and the phone account drawer header. They read the
// same fields as the full profile (cardColor, profileTheme, bannerUrl,
// decoration, nameStyle, badgeText), so everyone's customisation shows up.
import { DecoratedAvatar, decorationId, nameStyleId } from "./profileCosmetics.jsx";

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
    ? { backgroundImage: `url(${profile.bannerUrl})`, backgroundPosition: profile.bannerPosition || "center" }
    : undefined;
}

function MiniAvatar({ profile, name, className = "" }) {
  const shape = profile?.avatarShape === "rounded" ? "is-rounded" : "";
  return (
    <DecoratedAvatar decoration={profile?.decoration} className={`is-small ${className}`}>
      <span className={`tt-mini-avatar ${shape}`}>
        {profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <span>{(name || "T")[0]?.toUpperCase()}</span>}
      </span>
    </DecoratedAvatar>
  );
}

/** Explore → People card. */
export function PersonCard({ person, onOpen }) {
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
          <h2 className="tt-mini-name">{name}</h2>
          <span className="tt-mini-handle">{handle ? `@${handle}` : "TrenchTalk member"}</span>
        </div>
        {person.badgeText && <span className="tt-mini-badge">{person.badgeText}</span>}
        {person.bio && <p className="tt-mini-bio">{person.bio}</p>}
      </div>
    </article>
  );
}

/** Desktop bottom-left button. */
export function RailProfile({ profile, name, username, active, onOpen }) {
  const open = (event) => {
    if (event.type === "keydown") {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
    }
    onOpen();
  };
  return (
    <div role="button" tabIndex={0} aria-label="Open my profile" title="My profile" onClick={open} onKeyDown={open}
      className={miniClass(profile, `tt-profile-button tt-mini-rail ${active ? "active" : ""}`)} style={miniVars(profile)}>
      <div className="tt-mini-banner" style={miniBannerStyle(profile)} />
      <div className="tt-mini-rail-row">
        <MiniAvatar profile={profile} name={name} />
        <span className="tt-profile-details">
          <h2 className="tt-mini-name">{name}</h2>
          <small>@{username}</small>
        </span>
      </div>
      {profile?.badgeText && <span className="tt-mini-badge tt-mini-rail-badge">{profile.badgeText}</span>}
    </div>
  );
}

const StatNumber = ({ value }) => (value == null ? <i className="tt-skel" aria-label="Loading" /> : <b>{value}</b>);

/** Phone account drawer header: the profile card, shrunk. */
export function DrawerProfile({ profile, name, username, stats, onOpen, onClose, closeTabIndex = 0 }) {
  return (
    <div className={miniClass(profile, "tt-mini-drawer")} style={miniVars(profile)}>
      <div className="tt-mini-banner" style={miniBannerStyle(profile)}>
        <button type="button" className="tt-mini-close" onClick={onClose} aria-label="Close" tabIndex={closeTabIndex}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="tt-mini-body">
        <button type="button" className="tt-mini-avatar-button" onClick={onOpen} aria-label="My profile" tabIndex={closeTabIndex}>
          <MiniAvatar profile={profile} name={name} />
        </button>
        <div className="tt-mini-identity">
          <h2 className="tt-mini-name">{name}</h2>
          <span className="tt-mini-handle">@{username}</span>
        </div>
        {profile?.badgeText && <span className="tt-mini-badge">{profile.badgeText}</span>}
        <div className="tt-mini-stats" aria-live="polite">
          <span><StatNumber value={stats?.following} /> Following</span>
          <span><StatNumber value={stats?.followers} /> Followers</span>
          <span><StatNumber value={stats?.friends} /> Friends</span>
        </div>
      </div>
    </div>
  );
}
