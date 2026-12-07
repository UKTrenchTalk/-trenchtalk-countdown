// Shared bits for the out12 community screens: context, modal, switch,
// emoji-or-image icon picker, channel glyphs, role chips and live member docs.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Icon from "../components/Icon.jsx";
import { UserName } from "../profiles/liveProfiles.jsx";
import { uploadProfileImage } from "../Services/cloudinaryService.js";
import { subscribeMember } from "./communityService.js";
import { CHANNEL_TYPES, displayRole } from "./permissions.js";

export const CommunityCtx = createContext(null);
export const useCommunity = () => useContext(CommunityCtx);

/** Live member doc (role colour, nickname). undefined = loading, null = not a member. */
export function useMemberDoc(communityId, uid) {
  const [value, setValue] = useState(undefined);
  useEffect(() => (communityId && uid ? subscribeMember(communityId, uid, setValue) : undefined), [communityId, uid]);
  return value;
}

/** Name colour + nickname + top role for someone in this community. */
export function useMemberLook(uid) {
  const ctx = useCommunity();
  const member = useMemberDoc(ctx?.community?.id, uid);
  if (!ctx || !member) return { member, color: "", nick: "", role: null };
  const { colorRole, hoistRole } = displayRole(ctx.struct, member);
  const owner = ctx.community.ownerUid === uid || member.role === "owner";
  return { member, color: colorRole?.color || "", nick: member.nick || "", role: hoistRole || colorRole, owner };
}

export function Modal({ title, eyebrow, onClose, children, wide = false, className = "", labelledBy }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    const previous = document.activeElement;
    (ref.current?.querySelector("[autofocus], input:not([type=hidden]):not([type=file]), textarea, select") || ref.current)?.focus?.({ preventScroll: true });
    return () => { document.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, [onClose]);
  return (
    <div className="tt-cm-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div ref={ref} tabIndex={-1} className={`tt-cm-modal ${wide ? "is-wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={labelledBy ? undefined : title} aria-labelledby={labelledBy}>
        {title && <header>
          <div>{eyebrow && <span className="tt-cm-eyebrow">{eyebrow}</span>}<h2>{title}</h2></div>
          <button type="button" className="tt-cm-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
        </header>}
        {children}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label, description, disabled = false, id }) {
  return (
    <label className={`tt-cm-switch-row ${disabled ? "is-disabled" : ""}`} htmlFor={id}>
      <span className="tt-cm-switch-copy"><b>{label}</b>{description && <small>{description}</small>}</span>
      <span className="tt-cm-switch">
        <input id={id} type="checkbox" role="switch" checked={Boolean(checked)} disabled={disabled} onChange={event => onChange?.(event.target.checked)} />
        <i aria-hidden="true" />
      </span>
    </label>
  );
}

/** Allow / Neutral / Deny for one permission override. */
export function TriState({ value, onChange, label, description, disabled }) {
  const options = [["deny", "✕", "Deny"], ["neutral", "/", "Neutral (inherit)"], ["allow", "✓", "Allow"]];
  return (
    <div className={`tt-cm-tri-row ${disabled ? "is-disabled" : ""}`}>
      <span className="tt-cm-switch-copy"><b>{label}</b>{description && <small>{description}</small>}</span>
      <span className="tt-cm-tri" role="radiogroup" aria-label={label}>
        {options.map(([key, glyph, title]) => (
          <button key={key} type="button" role="radio" aria-checked={value === key} title={title} aria-label={`${label}: ${title}`} disabled={disabled}
            className={`is-${key} ${value === key ? "is-on" : ""}`} onClick={() => onChange(key)}>{glyph}</button>
        ))}
      </span>
    </div>
  );
}

/** Custom icon: an emoji, or an image uploaded through the existing Cloudinary flow. */
export function IconPicker({ emoji = "", url = "", onChange, label = "Icon", hint = "An emoji, or upload a small square image." }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function upload(file) {
    if (!file) return;
    setBusy(true); setError("");
    try { const result = await uploadProfileImage(file, "avatar"); onChange({ icon: "", iconUrl: result?.url || result?.secure_url || result }); }
    catch (uploadError) { setError(uploadError?.message || "Upload failed."); }
    finally { setBusy(false); }
  }
  return (
    <div className="tt-cm-field tt-cm-iconpick">
      <span>{label}</span>
      <div className="tt-cm-iconpick-row">
        <span className="tt-cm-iconpick-preview" aria-hidden="true">{url ? <img src={url} alt="" /> : emoji || "—"}</span>
        <input value={emoji} maxLength={8} placeholder="😀" aria-label={`${label} emoji`} onChange={event => onChange({ icon: event.target.value.trim().slice(0, 8), iconUrl: "" })} />
        <input ref={input} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { upload(event.target.files?.[0]); event.target.value = ""; }} />
        <button type="button" className="tt-cm-small-button" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : "Upload image"}</button>
        {(emoji || url) && <button type="button" className="tt-cm-small-button" onClick={() => onChange({ icon: "", iconUrl: "" })}>Remove</button>}
      </div>
      <small>{hint}</small>
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
    </div>
  );
}

export function ChannelGlyph({ channel, className = "" }) {
  if (channel?.iconUrl) return <img className={`tt-cm-chglyph is-img ${className}`} src={channel.iconUrl} alt="" />;
  if (channel?.icon) return <span className={`tt-cm-chglyph is-emoji ${className}`} aria-hidden="true">{channel.icon}</span>;
  const type = CHANNEL_TYPES[channel?.type] ? channel.type : "text";
  if (type === "announcement") return <svg className={`tt-cm-chglyph ${className}`} viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10v4h3l6 4V6L6 10H3z" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></svg>;
  if (type === "forum") return <svg className={`tt-cm-chglyph ${className}`} viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h11v8H8l-4 3V5z" /><path d="M15 9h5v10l-3-2.5h-6V13" /></svg>;
  return <span className={`tt-cm-chglyph is-hash ${className}`} aria-hidden="true">#</span>;
}

export function RoleIcon({ role, size = 14 }) {
  if (!role) return null;
  if (role.iconUrl) return <img className="tt-cm-roleicon" src={role.iconUrl} alt="" width={size} height={size} />;
  if (role.icon) return <span className="tt-cm-roleicon" aria-hidden="true">{role.icon}</span>;
  return null;
}

export function RoleChip({ role, onRemove, removable = false }) {
  if (!role) return null;
  return (
    <span className="tt-cm-rolechip" style={role.color ? { "--role-color": role.color } : undefined}>
      <i aria-hidden="true" /><RoleIcon role={role} size={12} />{role.name}
      {removable && <button type="button" aria-label={`Remove ${role.name}`} title={`Remove ${role.name}`} onClick={onRemove}>×</button>}
    </span>
  );
}

/** "3m 20s" style countdown text. */
export function formatWait(ms) {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60 ? `${s % 60}s` : ""}`.trim();
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** Name as shown inside a community: nickname if set, coloured by the highest coloured role. */
export function CommunityName({ uid, onClick, badge = false, handle = false, showRole = true }) {
  const look = useMemberLook(uid);
  return (
    <span className="tt-cm-namewrap">
      <UserName uid={uid} badge={badge} handle={handle} onClick={onClick} nameOverride={look.nick}
        className={look.color ? "tt-cm-rolename" : ""} style={look.color ? { "--cm-role": look.color } : null} />
      {showRole && look.owner && <span className="tt-cm-crown" title="Community owner" aria-label="Owner">👑</span>}
      {showRole && look.role && <span className="tt-cm-toprole" style={look.role.color ? { "--role-color": look.role.color } : undefined} title={look.role.name}><RoleIcon role={look.role} size={12} />{look.role.name}</span>}
      {look.member?.holder && <span className="tt-cm-role is-holder" title="Verified token holder">Holder</span>}
    </span>
  );
}

/* ---------- settings drafts (out13) ---------- */
// Compare two settings values ignoring key order, the order of id/perm lists,
// and empty lists/maps (the saved structure drops those), so the "unsaved
// changes" bar disappears as soon as what's saved matches what's on screen.
function canon(value) {
  if (Array.isArray(value)) {
    const list = value.map(canon);
    return list.every(item => typeof item === "string") ? [...list].sort() : list;
  }
  if (value && typeof value === "object" && !(value.toMillis)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      const item = canon(value[key]);
      if (item === undefined || (Array.isArray(item) && !item.length) || (item && typeof item === "object" && !Array.isArray(item) && !Object.keys(item).length)) continue;
      out[key] = item;
    }
    return out;
  }
  return value;
}
export const sameValue = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/** Draft state for a settings panel. Call markSaved() after a successful save:
 *  the draft then follows the saved value, so the save bar closes. */
export function useDraft(original, resetKey) {
  const [draft, setDraft] = useState(original);
  const originalRef = useRef(original);
  originalRef.current = original;
  const following = useRef(0);
  useEffect(() => { setDraft(originalRef.current); }, [resetKey]);
  useEffect(() => { if (following.current > Date.now()) setDraft(original); }, [original]);
  const markSaved = useCallback(() => { following.current = Date.now() + 5000; setDraft(originalRef.current); }, []);
  const reset = useCallback(() => setDraft(originalRef.current), []);
  return { draft, setDraft, dirty: Boolean(original && draft) && !sameValue(draft, original), markSaved, reset };
}
