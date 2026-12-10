// Live profiles: every avatar/name in the app resolves from publicProfiles/{uid}
// instead of the copies saved into conversations, messages, friends, posts, etc.
// One shared Firestore listener per uid (ref-counted, kept warm for a minute after
// the last user unmounts), so a list of 50 rows costs at most 50 tiny listeners
// that are reused everywhere. Denormalised fields are only a fallback while loading.
import { memo, useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase.js";
import { DecoratedAvatar, nameStyleId } from "../components/profileCosmetics.jsx";
import "./liveProfiles.css";

// out29: admin-granted badges. "team" = green TrenchTalk Verified, "blue" = Verified.
const VERIFIED_LABELS = { team: "TrenchTalk Verified", blue: "Verified" };
/** Small check badge next to a name. Pass `kind` directly, or `uid` to read it live. */
export function VerifiedBadge({ kind, size = 15, className = "" }) {
  const label = VERIFIED_LABELS[kind];
  if (!label) return null;
  return (
    <span className={`tt-verified is-${kind} ${className}`} title={label} aria-label={label} role="img" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
        <path className="tt-verified-seal" d="M12 1.6 14.6 3.5l3.2-.2 1 3.1 2.7 1.8-1 3.1 1 3.1-2.7 1.8-1 3.1-3.2-.2L12 22.4l-2.6-1.9-3.2.2-1-3.1-2.7-1.8 1-3.1-1-3.1 2.7-1.8 1-3.1 3.2.2z" />
        <path className="tt-verified-tick" d="m7.8 12.2 2.9 2.9 5.6-6" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
export function LiveVerifiedBadge({ uid, size, className }) {
  const p = useLiveProfile(uid);
  return <VerifiedBadge kind={p.verified} size={size} className={className} />;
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
  const p = useLiveProfile(uid, fallback);
  const name = profileName(p);
  const shape = p.avatarShape === "rounded" || p.avatarShape === "square" ? "is-rounded" : "";
  const face = (
    <span className={`tt-uavatar ${shape} ${ring ? "has-ring" : ""}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      {p.avatarUrl ? <img src={p.avatarUrl} alt="" loading="lazy" draggable="false" /> : <span>{name[0]?.toUpperCase() || "T"}</span>}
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
  const p = useLiveProfile(uid, fallback);
  const fx = nameStyleId(p.nameStyle);
  return (
    <Clickable onClick={onClick} label={onClick ? `Open ${profileName(p)}'s profile` : undefined}
      className={`tt-uname ${fx !== "none" ? `name-fx-${fx}` : ""} ${p.nameColor ? "has-colour" : ""} ${className}`} style={style ? { ...profileVars(p), ...style } : profileVars(p)}>
      <span className="tt-un" title={nameOverride ? profileName(p) : undefined}>{nameOverride || profileName(p)}</span>
      {p.verified && <VerifiedBadge kind={p.verified} size={15} />}
      {/* out30: user-set profile labels (badgeText) removed; only admin-granted verified checks show. */}
      {handle && p.username && <span className="tt-uhandle">@{p.username}</span>}
    </Clickable>
  );
});

/** Plain-text live name (for placeholders, aria labels, previews). */
export function useLiveName(uid, fallback) {
  return profileName(useLiveProfile(uid, fallback));
}
