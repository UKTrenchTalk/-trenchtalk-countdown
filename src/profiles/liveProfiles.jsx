// Live profiles: every avatar/name in the app resolves from publicProfiles/{uid}
// instead of the copies saved into conversations, messages, friends, posts, etc.
// One shared Firestore listener per uid (ref-counted, kept warm for a minute after
// the last user unmounts), so a list of 50 rows costs at most 50 tiny listeners
// that are reused everywhere. Denormalised fields are only a fallback while loading.
import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { DecoratedAvatar, nameStyleId } from "../components/profileCosmetics.jsx";
import { gateCosmetics, isPremiumActive } from "../premium/premium.js"; // TC-46
import "./liveProfiles.css";

// out29: admin-granted badges. "team" = green TrenchTalk team, "blue" = Verified.
// out31: the badge explains itself on hover (mouse) and on click/tap (small popover, for mobile).
export const VERIFIED_LABELS = { team: "A member of the TrenchTalk team", blue: "Verified account", premium: "TrenchTalk Premium" };

// TC-47: the Premium mark is a crisp four-point spark in the theme's own colours (deliberately NOT a check seal),
// so it reads differently from the green team / blue verified ticks even at 14px.
function BadgeArt({ kind, size }) {
  const gid = `ttpg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  if (kind === "premium") {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="tt-premium-art">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="tt-premium-stop-a" /><stop offset="1" className="tt-premium-stop-b" />
          </linearGradient>
        </defs>
        <path className="tt-premium-spark" fill={`url(#${gid})`} d="M12 1.6c.5 5.3 5.1 9.9 10.4 10.4-5.3.5-9.9 5.1-10.4 10.4C11.5 17.1 6.9 12.5 1.6 12 6.9 11.5 11.5 6.9 12 1.6Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path className="tt-verified-seal" d="M12 1.6 14.6 3.5l3.2-.2 1 3.1 2.7 1.8-1 3.1 1 3.1-2.7 1.8-1 3.1-3.2-.2L12 22.4l-2.6-1.9-3.2.2-1-3.1-2.7-1.8 1-3.1-1-3.1 2.7-1.8 1-3.1 3.2.2z" />
      <path className="tt-verified-tick" d="m7.8 12.2 2.9 2.9 5.6-6" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
/** Small check badge next to a name. Pass `kind` directly, or `uid` to read it live. */
export function VerifiedBadge({ kind, size = 15, className = "" }) {
  const label = VERIFIED_LABELS[kind];
  const ref = useRef(null);
  const [open, setOpen] = useState(null); // null | "hover" | "tap"
  const [pos, setPos] = useState(null);
  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const half = 120;
    const x = Math.min(Math.max(r.left + r.width / 2, half + 8), window.innerWidth - half - 8);
    const below = r.top < 56;
    setPos({ x, y: below ? r.bottom + 8 : r.top - 8, below });
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    place();
    if (open !== "tap") return undefined;
    const close = (event) => { if (!ref.current?.contains(event.target)) setOpen(null); };
    const onKey = (event) => { if (event.key === "Escape") setOpen(null); };
    const onScroll = () => setOpen(null);
    const timer = window.setTimeout(() => setOpen(null), 4000);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, place]);
  if (!label) return null;
  const toggle = (event) => {
    // Badges often sit inside clickable rows (posts, chats): don't open the row too.
    event.preventDefault();
    event.stopPropagation();
    setOpen(current => (current === "tap" ? null : "tap"));
  };
  return (
    <span
      ref={ref}
      className={`tt-verified is-${kind} ${open ? "is-open" : ""} ${className}`}
      aria-label={label}
      role="button"
      tabIndex={0}
      aria-expanded={open === "tap"}
      style={{ width: size, height: size }}
      onClick={toggle}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") toggle(event); }}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(current => current || "hover"); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(current => (current === "hover" ? null : current)); }}
      onFocus={() => setOpen(current => current || "hover")}
      onBlur={() => setOpen(current => (current === "hover" ? null : current))}
    >
      <BadgeArt kind={kind} size={size} />
      {open && pos && typeof document !== "undefined" && createPortal(
        <span className={`tt-verified-tip is-${kind} ${pos.below ? "is-below" : ""}`} role="tooltip" style={{ left: pos.x, top: pos.y }}>
          <BadgeArt kind={kind} size={14} />
          {label}
        </span>,
        document.body,
      )}
    </span>
  );
}
export function LiveVerifiedBadge({ uid, size, className }) {
  const p = useLiveProfile(uid);
  return <VerifiedBadge kind={p.verified} size={size} className={className} />;
}
/** TC-50: mirrored crypto feed accounts (X mirror) get a small "BOT" tag. */
export function isBotAccount(uid, profile) {
  return profile?.mirrorAccount === true || String(uid || "").startsWith("xmirror_");
}
export function BotTag({ className = "" }) {
  return <span className={`tt-bot-tag ${className}`} title="Automated feed account" aria-label="Automated feed account">BOT</span>;
}
export function LiveBotTag({ uid, profile, className }) {
  const live = useLiveProfile(uid, profile);
  return isBotAccount(uid, profile) || isBotAccount(uid, live) ? <BotTag className={className} /> : null;
}

/** TC-46/47: spark badge for active Premium members. Pass `profile` (or `uid` to read it live). */
export function PremiumBadge({ profile, size = 15, className = "" }) {
  if (!isPremiumActive(profile)) return null;
  return <VerifiedBadge kind="premium" size={size} className={className} />;
}
export function LivePremiumBadge({ uid, size, className }) {
  const p = useLiveProfile(uid);
  return <PremiumBadge profile={p} size={size} className={className} />;
}

const KEEP_WARM_MS = 60_000;
const entries = new Map(); // uid -> { data, subs:Set, unsub, timer, loaded }

function ensure(uid) {
  let entry = entries.get(uid);
  if (!entry) {
    entry = { data: null, subs: new Set(), unsub: null, timer: null, loaded: false };
    entries.set(uid, entry);
  }
  if (!entry.unsub) {
    entry.unsub = onSnapshot(doc(db, "publicProfiles", uid), (snap) => {
      entry.data = snap.exists() ? { uid, ...snap.data() } : null;
      entry.loaded = true;
      entry.subs.forEach((cb) => cb(entry.data));
    }, (error) => {
      entry.loaded = true;
      console.warn("Live profile unavailable:", uid, error?.code || error);
    });
  }
  return entry;
}

export function subscribeProfile(uid, cb) {
  if (!uid) return () => {};
  const entry = ensure(uid);
  clearTimeout(entry.timer);
  entry.subs.add(cb);
  if (entry.loaded) cb(entry.data);
  return () => {
    entry.subs.delete(cb);
    if (entry.subs.size === 0) {
      entry.timer = setTimeout(() => {
        if (entry.subs.size === 0 && entry.unsub) { entry.unsub(); entry.unsub = null; entry.loaded = false; }
      }, KEEP_WARM_MS);
    }
  };
}

export const getCachedProfile = (uid) => entries.get(uid)?.data || null;

/** Push a known-fresh profile into the cache (e.g. your own profile after saving). */
export function primeProfile(uid, data) {
  if (!uid || !data) return;
  const entry = entries.get(uid) || { data: null, subs: new Set(), unsub: null, timer: null, loaded: false };
  entries.set(uid, entry);
  entry.data = { ...(entry.data || {}), ...data, uid };
  entry.subs.forEach((cb) => cb(entry.data));
}

function clean(fallback) {
  if (!fallback) return {};
  return Object.fromEntries(Object.entries(fallback).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}

/** Live profile for uid, merged over the denormalised fallback. */
export function useLiveProfile(uid, fallback) {
  const [live, setLive] = useState(() => getCachedProfile(uid));
  useEffect(() => {
    setLive(getCachedProfile(uid));
    return subscribeProfile(uid, setLive);
  }, [uid]);
  return { uid, ...clean(fallback), ...(live || {}) };
}

export const profileName = (p) => p?.displayName || p?.username || p?.name || "TrenchTalk member";

export function profileVars(p) {
  const vars = {};
  if (p?.accentColor) vars["--un-accent"] = p.accentColor;
  if (p?.nameColor) vars["--un-name"] = p.nameColor;
  if (p?.avatarBorderColor) vars["--profile-avatar-border"] = p.avatarBorderColor;
  return vars;
}

function Clickable({ onClick, label, className, children, style }) {
  if (!onClick) return <span className={className} style={style}>{children}</span>;
  return <button type="button" className={`${className} is-clickable`} style={style} aria-label={label} title={label}
    onClick={(event) => { event.stopPropagation(); onClick(event); }}>{children}</button>;
}

/** Avatar with the member's current picture, shape and decoration. */
export const UserAvatar = memo(function UserAvatar({ uid, fallback, size = 40, decoration = true, onClick, className = "", ring = false }) {
  const p = gateCosmetics(useLiveProfile(uid, fallback));
  const name = profileName(p);
  const [failedUrl, setFailedUrl] = useState("");
  const showImg = Boolean(p.avatarUrl) && failedUrl !== p.avatarUrl;
  const shape = p.avatarShape === "rounded" || p.avatarShape === "square" ? "is-rounded" : "";
  const face = (
    <span className={`tt-uavatar ${shape} ${ring ? "has-ring" : ""}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      {showImg ? <img src={p.avatarUrl} alt="" loading="lazy" decoding="async" draggable="false" onError={() => setFailedUrl(p.avatarUrl)} /> : <span>{name[0]?.toUpperCase() || "T"}</span>}
    </span>
  );
  return (
    <Clickable onClick={onClick} label={onClick ? `Open ${name}'s profile` : undefined} className={`tt-uavatar-wrap ${className}`} style={{ ...profileVars(p), ...(p.accentColor ? { "--profile-accent": p.accentColor } : {}) }}>
      {decoration ? <DecoratedAvatar decoration={p.decoration} className={size < 44 ? "is-small" : ""}>{face}</DecoratedAvatar> : face}
    </Clickable>
  );
});

/** Display name with the member's name colour + name style, optional @handle and badge. */
export const UserName = memo(function UserName({ uid, fallback, handle = false, badge = false, onClick, className = "", nameOverride = "", style = null }) {
  const p = gateCosmetics(useLiveProfile(uid, fallback));
  const fx = nameStyleId(p.nameStyle);
  return (
    <Clickable onClick={onClick} label={onClick ? `Open ${profileName(p)}'s profile` : undefined}
      className={`tt-uname ${fx !== "none" ? `name-fx-${fx}` : ""} ${p.nameColor ? "has-colour" : ""} ${className}`} style={style ? { ...profileVars(p), ...style } : profileVars(p)}>
      <span className="tt-un" title={nameOverride ? profileName(p) : undefined}>{nameOverride || profileName(p)}</span>
      {p.verified && <VerifiedBadge kind={p.verified} size={15} />}
      {isPremiumActive(p) && <VerifiedBadge kind="premium" size={15} />}
      {(isBotAccount(uid, p) || isBotAccount(uid, fallback)) && <BotTag />}
      {/* out30: user-set profile labels (badgeText) removed; only admin-granted verified checks show. */}
      {handle && p.username && <span className="tt-uhandle">@{p.username}</span>}
    </Clickable>
  );
});

/** Plain-text live name (for placeholders, aria labels, previews). */
export function useLiveName(uid, fallback) {
  return profileName(useLiveProfile(uid, fallback));
}
