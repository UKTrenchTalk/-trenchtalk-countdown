// Community settings (out12): Profile · Roles · Members · Join requests · Bans ·
// Audit log · Delete. Every section is gated by the matching permission, and the
// security rules check the same things server-side.
import { useCallback, useEffect, useMemo, useState } from "react";
import { UserAvatar, UserName, getCachedProfile, useLiveProfile, profileName } from "../profiles/liveProfiles.jsx";
import CommunityForm from "./CommunityForm.jsx";
import {
  approveRequest, declineRequest, deleteCommunity, listAudit, listBans, listMembers, listRequests, listRoleMembers,
  removeMember, setMemberRole, setNickname, setTimeoutFor, unban, updateCommunitySettings
} from "./communityService.js";
import { CommunityName, IconPicker, Modal, RoleChip, RoleIcon, Switch, useCommunity, useDraft } from "./communityUi.jsx";
import { approveApplication, declineApplication, listApplications, transferOwnership } from "./communityV2Service.js";
import { resolveBotsConfig } from "./communityBots.js";
import {
  ALL_PERMS, DANGEROUS_PERMS, MAX_MEMBER_ROLES, MAX_ROLES, PERM_GROUPS, PERM_LABEL, isOwner, isTimedOut, memberRoles, newId, outranks, sortedRoles, topPosition
} from "./permissions.js";

const SWATCHES = ["#5b8def", "#3ba55c", "#faa61a", "#ed4245", "#eb459e", "#9b59b6", "#1abc9c", "#e67e22", "#f1c40f", "#99aab5", "#c5ff4a", "#7fe0d4"];
const TIMEOUTS = [[60, "60 seconds"], [300, "5 minutes"], [600, "10 minutes"], [3600, "1 hour"], [86400, "1 day"], [604800, "1 week"]];

function permissionError(error, fallback = "That didn't work.") {
  return error?.code === "permission-denied" ? "You don't have permission to do that (it may be above your highest role)." : fallback;
}

/* ---------------- Roles ---------------- */
function RoleEditor({ roleId, onBack }) {
  const ctx = useCommunity();
  const { struct, community, save, base, myTop, isBoss } = ctx;
  const isEveryone = roleId === "everyone";
  const original = useMemo(() => isEveryone
    ? { name: "@everyone", perms: struct.everyone }
    : { ...struct.roles[roleId], perms: ALL_PERMS.filter(perm => struct.permRoles[perm].includes(roleId)) }, [struct, roleId, isEveryone]);
  const { draft, setDraft, dirty, markSaved } = useDraft(original, roleId);
  const [tab, setTab] = useState(isEveryone ? "permissions" : "display");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editable = isEveryone || isBoss || (original?.position ?? 0) < myTop;
  const set = (patch) => setDraft(current => ({ ...current, ...patch }));
  const togglePerm = (perm, on) => set({ perms: on ? [...new Set([...draft.perms, perm])] : draft.perms.filter(item => item !== perm) });
  async function commit() {
    setBusy(true); setError("");
    try {
      if (isEveryone) await save({ everyone: [...draft.perms] }, { action: "role_update", targetType: "role", targetId: "everyone", detail: "@everyone permissions" });
      else {
        const permRoles = Object.fromEntries(ALL_PERMS.map(perm => {
          const list = struct.permRoles[perm].filter(id => id !== roleId);
          if (draft.perms.includes(perm)) list.push(roleId);
          return [perm, list];
        }).filter(([, list]) => list.length));
        const { perms, ...display } = draft; // eslint-disable-line no-unused-vars
        await save({ roles: { ...struct.roles, [roleId]: { ...display, name: display.name.trim().slice(0, 32) || "new role" } }, permRoles },
          { action: "role_update", targetType: "role", targetId: roleId, detail: display.name });
      }
      markSaved();
    } catch (saveError) { setError(permissionError(saveError, "Couldn't save the role.")); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(`Delete the ${original.name} role? Members keep their other roles.`)) return;
    const roles = { ...struct.roles }; delete roles[roleId];
    const permRoles = Object.fromEntries(ALL_PERMS.map(perm => [perm, struct.permRoles[perm].filter(id => id !== roleId)]).filter(([, list]) => list.length));
    try { await save({ roles, permRoles }, { action: "role_delete", targetType: "role", targetId: roleId, detail: original.name }); onBack(); }
    catch (saveError) { setError(permissionError(saveError, "Couldn't delete the role.")); }
  }
  return (
    <div className="tt-cm-role-editor">
      <div className="tt-cm-role-editor-head">
        <button type="button" className="tt-cm-small-button" onClick={onBack}>← Back</button>
        <h3>Edit role — <span style={draft.color ? { color: draft.color } : undefined}>{draft.name || "role"}</span></h3>
      </div>
      {!editable && <p className="tt-cm-note">🔒 This role is at or above your highest role, so you can't edit it.</p>}
      <div className="tt-cm-subtabs" role="tablist">
        {[...(isEveryone ? [] : [["display", "Display"]]), ["permissions", "Permissions"], ...(isEveryone ? [] : [["members", "Manage Members"]])].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === "display" && <fieldset className="tt-cm-form" disabled={!editable}>
        <label className="tt-cm-field"><span>Role name</span><input value={draft.name} maxLength={32} onChange={event => set({ name: event.target.value })} /></label>
        <div className="tt-cm-field"><span>Role colour</span>
          <small>Members use the colour of their highest coloured role.</small>
          <div className="tt-cm-swatches">
            <button type="button" className={`tt-cm-swatch is-none ${!draft.color ? "is-on" : ""}`} aria-label="No colour" title="Default" onClick={() => set({ color: "" })} />
            {SWATCHES.map(color => <button key={color} type="button" className={`tt-cm-swatch ${draft.color === color ? "is-on" : ""}`} style={{ background: color }} aria-label={color} title={color} onClick={() => set({ color })} />)}
            <label className="tt-cm-swatch is-custom" title="Custom colour"><input type="color" value={draft.color || "#99aab5"} onChange={event => set({ color: event.target.value })} aria-label="Custom colour" /></label>
          </div>
        </div>
        <IconPicker label="Role icon" emoji={draft.icon} url={draft.iconUrl} onChange={patch => set(patch)} hint="Shown next to members' names. An emoji or a small image." />
        <Switch id="tt-cm-hoist" checked={draft.hoist} onChange={on => set({ hoist: on })} label="Display role members separately" description="Members with this role get their own group in the member list." />
        <Switch id="tt-cm-mention" checked={draft.mentionable} onChange={on => set({ mentionable: on })} label="Allow anyone to @mention this role" description="Members with Mention @everyone can always mention it." />
      </fieldset>}
      {tab === "permissions" && <div className="tt-cm-permlist">
        {isEveryone && <p className="tt-cm-note">These apply to every member. Roles add to them.</p>}
        {PERM_GROUPS.map(group => (
          <section key={group.id}>
            <h4>{group.label} permissions</h4>
            {group.perms.map(([key, label, description]) => {
              const locked = !editable || (!isBoss && (DANGEROUS_PERMS.includes(key) || !base.has(key)));
              return <Switch key={key} id={`tt-cm-perm-${key}`} checked={draft.perms.includes(key)} disabled={locked} onChange={on => togglePerm(key, on)} label={label}
                description={locked && editable ? `${description} (Only the owner or an Administrator${DANGEROUS_PERMS.includes(key) ? "" : " — or someone who has it"} can change this.)` : description} />;
            })}
          </section>
        ))}
      </div>}
      {tab === "members" && <RoleMembers roleId={roleId} editable={editable} />}
      {tab !== "members" && (dirty || error) && <div className="tt-cm-savebar" role="status">
        <span>{error || "Careful — you have unsaved changes!"}</span>
        <button type="button" className="tt-button-ghost" disabled={busy} onClick={() => { setDraft(original); setError(""); }}>Reset</button>
        <button type="button" className="tt-button-primary" disabled={busy || !dirty || !editable} onClick={commit}>{busy ? "Saving…" : "Save changes"}</button>
      </div>}
      {!isEveryone && editable && <button type="button" className="tt-cm-danger-button tt-cm-role-delete" onClick={remove}>Delete role</button>}
    </div>
  );
}

function RoleMembers({ roleId, editable }) {
  const { community, actor } = useCommunity();
  const [rows, setRows] = useState(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => listRoleMembers(community.id, roleId).then(setRows).catch(() => setRows([])), [community.id, roleId]);
  useEffect(() => { load(); }, [load]);
  async function toggle(member, on) {
    setError("");
    const target = { ...member, uid: member.uid || member.id };
    try {
      await setMemberRole(actor, community.id, target, roleId, on);
      setRows(list => on ? [...(list || []).filter(row => (row.uid || row.id) !== target.uid), target] : (list || []).filter(row => (row.uid || row.id) !== target.uid));
      load();
    }
    catch (toggleError) { setError(permissionError(toggleError)); }
  }
  return (
    <div className="tt-cm-rolemembers">
      {editable && <button type="button" className="tt-cm-small-button" onClick={() => setAdding(value => !value)}>{adding ? "Done" : "+ Add members"}</button>}
      {adding && <AddMemberList exclude={(rows || []).map(row => row.uid || row.id)} onPick={member => toggle(member, true)} />}
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
      {rows === null ? <div className="tt-cm-skel-line" /> : rows.length === 0 ? <p className="tt-cm-muted">No members have this role yet.</p> : rows.map(row => (
        <div className="tt-cm-member" key={row.id}>
          <UserAvatar uid={row.uid || row.id} size={32} />
          <div className="tt-cm-member-copy"><UserName uid={row.uid || row.id} handle /></div>
          {editable && <div className="tt-cm-member-actions"><button type="button" onClick={() => toggle(row, false)}>Remove</button></div>}
        </div>
      ))}
    </div>
  );
}

function AddMemberList({ exclude, onPick }) {
  const { community } = useCommunity();
  const [rows, setRows] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  async function load(next) {
    const page = await listMembers(community.id, next).catch(() => ({ items: [], cursor: null, done: true }));
    setRows(list => [...(next ? list || [] : []), ...page.items]); setCursor(page.cursor); setDone(page.done);
  }
  useEffect(() => { load(null); }, [community.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = (rows || []).filter(row => !exclude.includes(row.uid || row.id) && !isOwner(community, row.uid || row.id, row));
  return (
    <div className="tt-cm-picker">
      {rows === null ? <div className="tt-cm-skel-line" /> : list.map(row => (
        <button key={row.id} type="button" onClick={() => onPick(row)}><UserAvatar uid={row.uid || row.id} size={26} /><UserName uid={row.uid || row.id} handle /><em>Add</em></button>
      ))}
      {!done && rows && <button type="button" className="tt-cm-picker-more" onClick={() => load(cursor)}>Load more</button>}
    </div>
  );
}

function RolesSection() {
  const { struct, save, isBoss, myTop } = useCommunity();
  const [editing, setEditing] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [error, setError] = useState("");
  const roles = sortedRoles(struct);
  if (editing) return <RoleEditor roleId={editing} onBack={() => setEditing(null)} />;
  const canMove = (role) => isBoss || role.position < myTop;
  async function create() {
    if (roles.length >= MAX_ROLES) return;
    const lowest = roles.length ? roles[roles.length - 1][1].position : 2;
    const id = newId("r");
    const position = lowest > 0 ? lowest / 2 : 1;
    try { await save({ roles: { ...struct.roles, [id]: { name: "new role", color: "", icon: "", iconUrl: "", hoist: false, mentionable: false, position } } }, { action: "role_create", targetType: "role", targetId: id, detail: "new role" }); setEditing(id); }
    catch (createError) { setError(permissionError(createError, "Couldn't create a role.")); }
  }
  /** Move `id` to just above `targetId` (or to the bottom when null). Only the moved role changes position. */
  async function moveTo(id, targetIndex) {
    const list = roles.filter(([rid]) => rid !== id);
    const above = list[targetIndex - 1]?.[1].position;
    const below = list[targetIndex]?.[1].position;
    let position;
    if (above == null && below == null) position = 1;
    else if (above == null) position = below + 1;
    else if (below == null) position = above / 2;
    else position = (above + below) / 2;
    if (!isBoss && position >= myTop) { setError("You can only move roles below your highest role."); return; }
    try { await save({ roles: { ...struct.roles, [id]: { ...struct.roles[id], position } } }, { action: "role_reorder", targetType: "role", targetId: id, detail: struct.roles[id].name }); setError(""); }
    catch (moveError) { setError(permissionError(moveError, "Couldn't reorder.")); }
  }
  return (
    <div className="tt-cm-roles">
      <div className="tt-cm-section-head">
        <div><h3 className="tt-cm-settings-h">Roles</h3><p className="tt-cm-note">Higher roles outrank lower ones. Members use the colour of their highest role. Drag to reorder.</p></div>
        <button type="button" className="tt-button-primary" onClick={create} disabled={roles.length >= MAX_ROLES}>Create role</button>
      </div>
      {error && <p className="tt-cm-error" role="alert">{error}</p>}
      <button type="button" className="tt-cm-role-row is-everyone" onClick={() => setEditing("everyone")}>
        <i className="tt-cm-dot" /><span><b>@everyone</b><small>Default permissions for all members</small></span><em>Edit ›</em>
      </button>
      <ol className="tt-cm-role-list">
        {roles.map(([id, role], index) => (
          <li key={id} draggable={canMove(role)} className={dragging === id ? "is-dragging" : ""}
            onDragStart={event => { setDragging(id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", id); }}
            onDragEnd={() => setDragging(null)} onDragOver={event => { if (dragging) event.preventDefault(); }}
            onDrop={event => { event.preventDefault(); const from = dragging; setDragging(null); if (from && from !== id) moveTo(from, roles.filter(([rid]) => rid !== from).findIndex(([rid]) => rid === id)); }}>
            <button type="button" className="tt-cm-role-row" onClick={() => setEditing(id)}>
              <span className="tt-cm-grip" aria-hidden="true">{canMove(role) ? "⠿" : "🔒"}</span>
              <i className="tt-cm-dot" style={role.color ? { background: role.color } : undefined} /><RoleIcon role={role} />
              <span><b>{role.name}</b><small>{ALL_PERMS.filter(perm => struct.permRoles[perm].includes(id)).length} permissions{role.hoist ? " · shown separately" : ""}</small></span>
              <em>Edit ›</em>
            </button>
            {canMove(role) && <span className="tt-cm-move">
              <button type="button" aria-label={`Move ${role.name} up`} title="Move up" disabled={index === 0} onClick={() => moveTo(id, index - 1)}>▲</button>
              <button type="button" aria-label={`Move ${role.name} down`} title="Move down" disabled={index === roles.length - 1} onClick={() => moveTo(id, index + 1)}>▼</button>
            </span>}
          </li>
        ))}
      </ol>
      {roles.length === 0 && <p className="tt-cm-muted">No roles yet. Create one for mods, OGs or holders.</p>}
    </div>
  );
}

/* ---------------- Members ---------------- */
function MemberRow({ row, onChanged }) {
  const ctx = useCommunity();
  const { community, struct, user, actor, base, member: me } = ctx;
  const uid = row.uid || row.id;
  const live = useLiveProfile(uid);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const above = outranks(community, struct, me, user.uid, row, uid);
  const roles = memberRoles(row);
  const myTop = topPosition(community, struct, me, user.uid);
  const assignable = sortedRoles(struct).filter(([id, role]) => !roles.includes(id) && (ctx.isBoss || (role.position < myTop && !Object.entries(struct.permRoles).some(([perm, list]) => DANGEROUS_PERMS.includes(perm) && list.includes(id)))));
  const canRoles = base.has("manageRoles") && !isOwner(community, uid, row) && (above || uid === user.uid);
  const timedOut = isTimedOut(row);
  async function act(fn) { setBusy(true); setError(""); try { const next = await fn(); onChanged?.(next && typeof next === "object" ? next : null); } catch (actError) { setError(permissionError(actError)); } finally { setBusy(false); } }
  return (
    <div className="tt-cm-member is-settings">
      <UserAvatar uid={uid} size={36} />
      <div className="tt-cm-member-copy">
        <CommunityName uid={uid} showRole={false} />
        <small>{live.username ? `@${live.username}` : "Member"}{row.nick ? ` · nickname “${row.nick}”` : ""}{timedOut ? ` · ⏳ timed out until ${new Date(timedOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}</small>
        <span className="tt-cm-rolechips">
          {isOwner(community, uid, row) && <span className="tt-cm-rolechip is-owner">👑 Owner</span>}
          {roles.filter(id => struct.roles[id]).sort((a, b) => struct.roles[b].position - struct.roles[a].position).map(id => (
            <RoleChip key={id} role={struct.roles[id]} removable={canRoles && (ctx.isBoss || struct.roles[id].position < myTop)} onRemove={() => act(() => setMemberRole(actor, community.id, { ...row, uid }, id, false))} />
          ))}
          {canRoles && roles.length < MAX_MEMBER_ROLES && assignable.length > 0 && <select className="tt-cm-addrole" value="" aria-label="Add role" disabled={busy}
            onChange={event => { const id = event.target.value; if (id) act(() => setMemberRole(actor, community.id, { ...row, uid }, id, true)); }}>
            <option value="">+ Role</option>
            {assignable.map(([id, role]) => <option key={id} value={id}>{role.name}</option>)}
          </select>}
        </span>
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
      </div>
      {above && (base.has("kickMembers") || base.has("banMembers") || base.has("timeoutMembers") || base.has("manageNicknames")) && (
        <div className="tt-cm-post-menu">
          <button type="button" className="tt-cm-icon-button" aria-label={`Moderate ${profileName(live)}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>⋯</button>
          {open && <div className="tt-cm-menu" role="menu" onMouseLeave={() => setOpen(false)}>
            {base.has("manageNicknames") && <button type="button" role="menuitem" onClick={() => { setOpen(false); const nick = window.prompt(`Nickname for ${profileName(live)} (blank to clear)`, row.nick || ""); if (nick !== null) act(() => setNickname(actor, community.id, uid, nick)); }}>Change nickname</button>}
            {base.has("timeoutMembers") && (timedOut
              ? <button type="button" role="menuitem" onClick={() => { setOpen(false); act(() => setTimeoutFor(actor, community.id, uid, 0)); }}>Remove timeout</button>
              : TIMEOUTS.map(([seconds, label]) => <button key={seconds} type="button" role="menuitem" onClick={() => { setOpen(false); act(() => setTimeoutFor(actor, community.id, uid, seconds)); }}>Time out · {label}</button>))}
            {base.has("kickMembers") && <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); if (window.confirm(`Kick ${profileName(live)}?`)) act(() => removeMember(actor, community.id, uid)); }}>Kick</button>}
            {base.has("banMembers") && <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); const reason = window.prompt(`Ban ${profileName(live)}? Optional reason:`, ""); if (reason !== null) act(() => removeMember(actor, community.id, uid, { ban: true, reason })); }}>Ban</button>}
          </div>}
        </div>
      )}
    </div>
  );
}

function MembersSection() {
  const { community } = useCommunity();
  const [rows, setRows] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  const [search, setSearch] = useState("");
  const load = useCallback(async (next = null) => {
    const page = await listMembers(community.id, next).catch(() => ({ items: [], cursor: null, done: true }));
    setRows(list => [...(next ? list || [] : []), ...page.items]); setCursor(page.cursor); setDone(page.done);
  }, [community.id]);
  useEffect(() => { load(null); }, [load]);
  const term = search.trim().toLowerCase();
  return (
    <div className="tt-cm-members-admin">
      <div className="tt-cm-section-head"><div><h3 className="tt-cm-settings-h">Members <span className="tt-cm-count-pill">{community.memberCount || 0}</span></h3><p className="tt-cm-note">Assign roles, change nicknames, time out, kick or ban. You can only act on members below your highest role.</p></div></div>
      <input className="tt-cm-search-input" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search loaded members by name or @handle" aria-label="Search members" />
      {rows === null ? <div className="tt-cm-skel-line" /> : rows.filter(row => !term || SearchMatch(row, term)).map(row => <MemberRow key={row.id} row={row} onChanged={next => next ? setRows(list => (list || []).map(item => item.id === row.id ? { ...item, ...next } : item)) : load(null)} />)}
      {!done && rows && <button type="button" className="tt-cm-more" onClick={() => load(cursor)}>Load more members</button>}
    </div>
  );
}
function SearchMatch(row, term) {
  // Uses the shared live-profile cache (already warm for rows on screen).
  const cached = getCachedProfile(row.uid || row.id);
  const text = `${row.nick || ""} ${cached?.displayName || ""} ${cached?.username || ""}`.toLowerCase();
  return text.includes(term);
}

/* ---------------- Requests, bans, audit ---------------- */
function RequestsSection() {
  const { community, actor } = useCommunity();
  const [rows, setRows] = useState(null);
  const reload = useCallback(() => listRequests(community.id).then(setRows).catch(() => setRows([])), [community.id]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <div>
      <h3 className="tt-cm-settings-h">Join requests <span className="tt-cm-count-pill">{rows?.length || 0}</span></h3>
      {community.visibility !== "private" && <p className="tt-cm-note">This community is public, so people join straight away. Make it private in Profile to review requests.</p>}
      {rows === null ? <div className="tt-cm-skel-line" /> : rows.length === 0 ? <p className="tt-cm-muted">No pending requests.</p> : rows.map(item => (
        <div className="tt-cm-member is-settings" key={item.uid}>
          <UserAvatar uid={item.uid} size={36} />
          <div className="tt-cm-member-copy"><UserName uid={item.uid} handle />{item.note && <small>“{item.note}”</small>}</div>
          <div className="tt-cm-member-actions">
            <button type="button" onClick={() => approveRequest(community.id, item.uid, actor).then(reload).catch(() => window.alert("Couldn't approve."))}>Approve</button>
            <button type="button" className="danger" onClick={() => declineRequest(community.id, item.uid).then(reload).catch(() => {})}>Reject</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function BansSection() {
  const { community, actor } = useCommunity();
  const [rows, setRows] = useState(null);
  const reload = useCallback(() => listBans(community.id).then(setRows).catch(() => setRows([])), [community.id]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <div>
      <h3 className="tt-cm-settings-h">Bans <span className="tt-cm-count-pill">{rows?.length || 0}</span></h3>
      {rows === null ? <div className="tt-cm-skel-line" /> : rows.length === 0 ? <p className="tt-cm-muted">Nobody is banned.</p> : rows.map(item => (
        <div className="tt-cm-member is-settings" key={item.uid}>
          <UserAvatar uid={item.uid} size={34} />
          <div className="tt-cm-member-copy"><UserName uid={item.uid} handle />{item.reason && <small>Reason: {item.reason}</small>}</div>
          <div className="tt-cm-member-actions"><button type="button" onClick={() => unban(community.id, item.uid, actor).then(reload).catch(() => {})}>Revoke ban</button></div>
        </div>
      ))}
    </div>
  );
}

const AUDIT_LABEL = {
  community_update: "updated the community profile", channel_create: "created channel", channel_update: "updated channel", channel_delete: "deleted channel",
  channel_reorder: "reordered channels", category_create: "created category", category_update: "updated category", category_delete: "deleted category",
  role_create: "created a role", role_update: "updated role", role_delete: "deleted role", role_reorder: "moved role", role_add: "gave a role to", role_remove: "removed a role from",
  member_kick: "kicked", member_ban: "banned", member_unban: "unbanned", member_timeout: "timed out", timeout_clear: "removed the timeout for",
  nick_change: "changed the nickname of", request_approve: "approved", post_delete: "deleted a post"
};
function AuditSection() {
  const { community, struct } = useCommunity();
  const [rows, setRows] = useState(null);
  useEffect(() => { listAudit(community.id).then(setRows).catch(() => setRows([])); }, [community.id]);
  return (
    <div>
      <h3 className="tt-cm-settings-h">Audit log</h3>
      <p className="tt-cm-note">The last 60 changes made by the owner and staff.</p>
      {rows === null ? <div className="tt-cm-skel-line" /> : rows.length === 0 ? <p className="tt-cm-muted">Nothing logged yet.</p> : (
        <ol className="tt-cm-audit">
          {rows.map(row => (
            <li key={row.id}>
              <UserAvatar uid={row.actorUid} size={28} />
              <div>
                <p><UserName uid={row.actorUid} /> {AUDIT_LABEL[row.action] || row.action}{" "}
                  {row.targetType === "member" ? <UserName uid={row.targetId} /> : null}
                  {row.detail && <b> {row.action.startsWith("role_") && struct.roles[row.detail] ? struct.roles[row.detail].name : row.detail}</b>}</p>
                <time>{row.createdAt?.toDate ? row.createdAt.toDate().toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "just now"}</time>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}


/* ---------------- Applications (Communities v2) ---------------- */
function ApplicationsSection() {
  const { community, actor } = useCommunity();
  const [rows, setRows] = useState(null);
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    listApplications(community.id).then(setRows).catch(() => setRows([]));
  }, [community.id]);

  async function act(uid, approve) {
    setBusyId(uid);
    try {
      if (approve) await approveApplication(actor, community.id, uid);
      else await declineApplication(actor, community.id, uid);
      setRows(list => (list || []).filter(r => r.id !== uid));
    } catch (err) {
      window.alert(err?.message || "Action failed.");
    } finally { setBusyId(""); }
  }

  return (
    <div>
      <h3 className="tt-cm-settings-h">Applications</h3>
      <p className="tt-cm-note">Review pending applications for Application-Only access.</p>
      {rows === null ? <div className="tt-cm-skel-line" /> : rows.length === 0 ? (
        <p className="tt-cm-muted">No pending applications.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rows.map(app => (
            <div key={app.id} className="ttv2-card">
              <div className="ttv2-row">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <UserAvatar uid={app.uid || app.id} size={30} />
                  <strong><UserName uid={app.uid || app.id} /></strong>
                </div>
                <div className="ttv2-row" style={{ gap: 6 }}>
                  <button type="button" className="ttv2-btn is-primary" disabled={busyId === app.id} onClick={() => act(app.id, true)}>Approve</button>
                  <button type="button" className="ttv2-btn is-danger" disabled={busyId === app.id} onClick={() => act(app.id, false)}>Decline</button>
                </div>
              </div>
              {(app.answers || []).map((qa, i) => (
                <div key={i} style={{ fontSize: 13 }}>
                  <div style={{ color: "var(--tt-text-muted)", fontWeight: 700 }}>{qa.question}</div>
                  <div>{qa.answer}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Bots & AutoMod (Communities v2) ---------------- */
function BotsSection() {
  const { community, actor } = useCommunity();
  const [bots, setBots] = useState(() => resolveBotsConfig(community));
  const [badWordsText, setBadWordsText] = useState(() => (resolveBotsConfig(community).automod.badWords || []).join(", "));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function saveBots() {
    setSaving(true);
    try {
      const next = {
        ...bots,
        automod: {
          ...bots.automod,
          badWords: badWordsText.split(",").map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 40),
        },
      };
      await updateCommunitySettings(actor, community.id, {
        name: community.name,
        description: community.description || "",
        iconUrl: community.iconUrl || "",
        bannerUrl: community.bannerUrl || "",
        visibility: community.visibility || "public",
        tokenMint: community.tokenMint || "",
        tokenSymbol: community.tokenSymbol || "",
        tokenName: community.tokenName || "",
        holderMinAmount: community.holderMinAmount || 0,
        tags: community.tags || [],
        bots: next,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } catch (err) {
      window.alert(err?.message || "Couldn't save bot settings.");
    } finally { setSaving(false); }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h3 className="tt-cm-settings-h">TrenchTalk Community Bots</h3>
      <p className="tt-cm-note">Toggle built-in bots &amp; slash commands for your rooms. Members can type <code>/</code> in chat to trigger enabled commands.</p>

      <div className="ttv2-bot-grid">
        <div className="ttv2-bot-tile">
          <div className="ttv2-row">
            <strong>Welcome Bot</strong>
            <Switch checked={bots.welcome.enabled} onChange={v => setBots(b => ({ ...b, welcome: { ...b.welcome, enabled: v } }))} />
          </div>
          <small style={{ color: "var(--tt-text-muted)" }}>Auto-greets new members. Supports <code>{"{user}"}</code> &amp; <code>{"{community}"}</code> + <code>/welcome</code>.</small>
          <textarea className="ttv2-input" rows={2} value={bots.welcome.message} onChange={e => setBots(b => ({ ...b, welcome: { ...b.welcome, message: e.target.value } }))} />
          <label className="ttv2-row" style={{ fontSize: 13, gap: 8 }}><span>Welcome room</span>
            <select className="ttv2-input" style={{ width: "auto", maxWidth: 220 }} value={bots.welcome.channelId || ""} onChange={e => setBots(b => ({ ...b, welcome: { ...b.welcome, channelId: e.target.value } }))} aria-label="Room for welcome messages">
              <option value="">Automatic (#general)</option>
              {Object.entries(normalizeCommunity(community).channels).filter(([, ch]) => (ch.type || "text") === "text").map(([id, ch]) => <option key={id} value={id}>#{ch.name || id}</option>)}
            </select>
          </label>
        </div>

        <div className="ttv2-bot-tile">
          <div className="ttv2-row">
            <strong>Security &amp; AutoMod Bot</strong>
            <Switch checked={bots.automod.enabled} onChange={v => setBots(b => ({ ...b, automod: { ...b.automod, enabled: v } }))} />
          </div>
          <small style={{ color: "var(--tt-text-muted)" }}>Commands: <code>/warn</code>, <code>/mute</code>, <code>/kick</code>, <code>/ban</code>, <code>/clear</code>, <code>/rules</code></small>
          <label className="ttv2-row" style={{ fontSize: 13 }}><span>Anti-spam protection</span><Switch checked={bots.automod.antiSpam} onChange={v => setBots(b => ({ ...b, automod: { ...b.automod, antiSpam: v } }))} /></label>
          <label className="ttv2-row" style={{ fontSize: 13 }}><span>Scam / drainer link filter</span><Switch checked={bots.automod.scamLinkFilter} onChange={v => setBots(b => ({ ...b, automod: { ...b.automod, scamLinkFilter: v } }))} /></label>
          <label className="ttv2-row" style={{ fontSize: 13 }}><span>Bad-word filter</span><Switch checked={bots.automod.badWordFilter} onChange={v => setBots(b => ({ ...b, automod: { ...b.automod, badWordFilter: v } }))} /></label>
          {bots.automod.badWordFilter && (
            <input className="ttv2-input" value={badWordsText} onChange={e => setBadWordsText(e.target.value)} placeholder="Comma-separated blocked words" />
          )}
          <label className="ttv2-row" style={{ fontSize: 13 }}>
            <span>Slowmode (sec)</span>
            <input className="ttv2-input" style={{ width: 80 }} type="number" min="0" max="120" value={bots.automod.slowmodeSec || 0} onChange={e => setBots(b => ({ ...b, automod: { ...b.automod, slowmodeSec: Math.max(0, Number(e.target.value) || 0) } }))} />
          </label>
        </div>

        <div className="ttv2-bot-tile">
          <div className="ttv2-row">
            <strong>Alpha &amp; Price Bot</strong>
            <Switch checked={bots.alpha.enabled} onChange={v => setBots(b => ({ ...b, alpha: { ...b.alpha, enabled: v } }))} />
          </div>
          <small style={{ color: "var(--tt-text-muted)" }}>Live DexScreener cards via <code>/price</code>, <code>/ca</code>, and PnL calls via <code>/call</code>.</small>
        </div>

        <div className="ttv2-bot-tile">
          <div className="ttv2-row">
            <strong>Poll &amp; Raid Bot</strong>
            <Switch checked={bots.pollRaid.enabled} onChange={v => setBots(b => ({ ...b, pollRaid: { ...b.pollRaid, enabled: v } }))} />
          </div>
          <small style={{ color: "var(--tt-text-muted)" }}>Interactive polls via <code>/poll</code> and coordinated X raids via <code>/raid</code>.</small>
        </div>

        <div className="ttv2-bot-tile">
          <div className="ttv2-row">
            <strong>Help Bot</strong>
            <Switch checked={bots.help.enabled} onChange={v => setBots(b => ({ ...b, help: { ...b.help, enabled: v } }))} />
          </div>
          <small style={{ color: "var(--tt-text-muted)" }}>Lists all active bot commands cleanly when members type <code>/help</code>.</small>
        </div>
      </div>

      <div>
        <button type="button" className="tt-button-primary" disabled={saving} onClick={saveBots}>
          {saving ? "Saving…" : saved ? "Bot settings saved ✓" : "Save Bot Settings"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- Transfer Ownership (Communities v2) ---------------- */
function TransferOwnershipSection({ onTransferred }) {
  const { community, user } = useCommunity();
  const [members, setMembers] = useState([]);
  const [targetUid, setTargetUid] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    listMembers(community.id).then(p => {
      setMembers((p?.items || []).filter(m => (m.uid || m.id) !== user.uid));
    }).catch(() => setMembers([]));
  }, [community.id, user.uid]);

  async function doTransfer(e) {
    e.preventDefault();
    if (!targetUid || confirmText.trim().toUpperCase() !== "TRANSFER") return;
    setBusy(true); setError("");
    try {
      await transferOwnership(user, community.id, targetUid);
      onTransferred?.();
    } catch (err) {
      setError(err?.message || "Couldn't transfer ownership.");
    } finally { setBusy(false); }
  }

  return (
    <div className="tt-cm-panel is-danger" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h3>Transfer Ownership</h3>
      <p className="tt-cm-muted">Hand full ownership of <strong>c/{community.id}</strong> to another existing member. You will remain a member but lose owner privileges.</p>
      <form onSubmit={doTransfer} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label className="tt-cm-field">
          <span>New owner</span>
          <select className="ttv2-input" value={targetUid} onChange={e => setTargetUid(e.target.value)} required>
            <option value="">-- Pick a member --</option>
            {members.map(m => {
              const uid = m.uid || m.id;
              return <option key={uid} value={uid}>{m.nick || uid} ({m.role || "member"})</option>;
            })}
          </select>
        </label>
        <label className="tt-cm-field">
          <span>Type <code>TRANSFER</code> to confirm</span>
          <input className="ttv2-input" value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="TRANSFER" required />
        </label>
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
        <div>
          <button type="submit" className="tt-cm-danger-button" disabled={busy || !targetUid || confirmText.trim().toUpperCase() !== "TRANSFER"}>
            {busy ? "Transferring…" : "Transfer Ownership"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- Shell ---------------- */
export default function CommunitySettingsModal({ initialTab = "profile", onClose, onDeleted }) {
  const ctx = useCommunity();
  const { community, base, isOwner: owner, actor } = ctx;
  const [saved, setSaved] = useState(false);
  const sections = [
    ["profile", "Profile & Access", base.has("manageCommunity")],
    ["bots", "Bots & AutoMod", base.has("manageCommunity")],
    ["applications", "Applications", base.has("kickMembers") || base.has("manageCommunity")],
    ["roles", "Roles", base.has("manageRoles")],
    ["members", "Members", base.has("manageRoles") || base.has("kickMembers") || base.has("banMembers") || base.has("timeoutMembers") || base.has("manageNicknames")],
    ["requests", "Join requests", base.has("kickMembers")],
    ["bans", "Bans", base.has("banMembers")],
    ["audit", "Audit log", base.has("viewAuditLog")],
    ["transfer", "Transfer Ownership", owner]
  ].filter(([, , ok]) => ok);
  const [tab, setTab] = useState(sections.some(([key]) => key === initialTab) ? initialTab : sections[0]?.[0] || "none");
  return (
    <Modal title={null} onClose={onClose} wide className="tt-cm-settings-modal" labelledBy="tt-cm-cset-title">
      <div className="tt-cm-settings-shell">
        <nav className="tt-cm-settings-nav" aria-label="Community settings">
          <span className="tt-cm-settings-nav-title" id="tt-cm-cset-title">{community.name.toUpperCase()}</span>
          {sections.map(([key, label]) => <button key={key} type="button" className={tab === key ? "active" : ""} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>{label}</button>)}
          {owner && <><hr /><button type="button" className="danger" onClick={() => setTab("delete")}>Delete community</button></>}
        </nav>
        <div className="tt-cm-settings-body">
          <button type="button" className="tt-cm-icon-button tt-cm-settings-close" aria-label="Close" onClick={onClose}>✕</button>
          {tab === "none" && <p className="tt-cm-muted">You don't have any community permissions.</p>}
          {tab === "profile" && <div><h3 className="tt-cm-settings-h">Community profile</h3>
            <CommunityForm initial={community} profile={ctx.profile} isOwner={owner} submitLabel={saved ? "Saved ✓" : "Save changes"} busyLabel="Saving…"
              onSubmit={async (form) => { await updateCommunitySettings(actor, community.id, form); setSaved(true); setTimeout(() => setSaved(false), 1800); }} /></div>}
          {tab === "bots" && <BotsSection />}
          {tab === "applications" && <ApplicationsSection />}
          {tab === "transfer" && owner && <TransferOwnershipSection onTransferred={onClose} />}
          {tab === "roles" && <RolesSection />}
          {tab === "members" && <MembersSection />}
          {tab === "requests" && <RequestsSection />}
          {tab === "bans" && <BansSection />}
          {tab === "audit" && <AuditSection />}
          {tab === "delete" && owner && <div className="tt-cm-panel is-danger">
            <h3>Delete community</h3>
            <p className="tt-cm-muted">Deleting removes c/{community.id} for everyone. This can't be undone.</p>
            <button type="button" className="tt-cm-danger-button" onClick={async () => {
              if (window.prompt(`Type ${community.id} to delete this community`) !== community.id) return;
              try { await deleteCommunity(community.id); onDeleted?.(); } catch { window.alert("Couldn't delete the community."); }
            }}>Delete community</button>
          </div>}
        </div>
      </div>
    </Modal>
  );
}

export { PERM_LABEL };

/** Compact role picker used from the member list (out13). */
export function QuickRoleMenu({ row, onUpdated }) {
  const ctx = useCommunity();
  const { community, struct, user, actor, base, member: me } = ctx;
  const uid = row.uid || row.id;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!base.has("manageRoles") || isOwner(community, uid, row)) return null;
  if (!(outranks(community, struct, me, user.uid, row, uid) || uid === user.uid)) return null;
  const myTop = topPosition(community, struct, me, user.uid);
  const roles = memberRoles(row);
  const options = sortedRoles(struct).filter(([id, role]) => ctx.isBoss || (role.position < myTop && !Object.entries(struct.permRoles).some(([perm, list]) => DANGEROUS_PERMS.includes(perm) && list.includes(id))));
  if (!options.length) return null;
  async function toggle(id, on) {
    if (on && roles.length >= MAX_MEMBER_ROLES) { setError(`Members can have up to ${MAX_MEMBER_ROLES} roles.`); return; }
    setBusy(id); setError("");
    try { const next = await setMemberRole(actor, community.id, { ...row, uid }, id, on); onUpdated?.(next); }
    catch (toggleError) { setError(permissionError(toggleError)); }
    finally { setBusy(""); }
  }
  return (
    <div className="tt-cm-quickroles">
      <button type="button" className="tt-cm-icon-button" aria-label="Edit roles" aria-expanded={open} title="Roles" onClick={() => setOpen(value => !value)}>＋</button>
      {open && <div className="tt-cm-menu tt-cm-quickroles-menu" role="menu">
        <strong>Roles</strong>
        {options.map(([id, role]) => {
          const on = roles.includes(id);
          return <label key={id} className="tt-cm-quickrole"><input type="checkbox" checked={on} disabled={Boolean(busy)} onChange={event => toggle(id, event.target.checked)} />
            <i className="tt-cm-dot" style={role.color ? { background: role.color } : undefined} /><span>{role.name}</span>{busy === id && <small>…</small>}</label>;
        })}
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
        <button type="button" className="tt-cm-small-button" onClick={() => setOpen(false)}>Done</button>
      </div>}
    </div>
  );
}
