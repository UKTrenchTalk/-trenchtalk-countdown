// Channels and categories (out12): create, settings (overview, permissions), delete.
// Permission overrides work like Discord: per role / member, Allow · Neutral · Deny.
import { useEffect, useMemo, useState } from "react";
import { UserAvatar, UserName } from "../profiles/liveProfiles.jsx";
import { listMembers } from "./communityService.js";
import { ChannelGlyph, IconPicker, Modal, RoleIcon, Switch, TriState, useCommunity } from "./communityUi.jsx";
import {
  CHANNEL_PERMS, CHANNEL_TYPES, CONTENT_OPTIONS, MAX_CATEGORIES, MAX_CHANNELS, PERM_GROUPS, SLOWMODE_OPTIONS, TOPIC_MAX,
  channelSlug, newId, sortedRoles
} from "./permissions.js";

const PERM_INFO = Object.fromEntries(PERM_GROUPS.flatMap(group => group.perms.map(([key, label, description]) => [key, { label, description, group: group.label }])));

export function overrideState(over, perm, id) {
  if ((over.deny?.[perm] || []).includes(id)) return "deny";
  if ((over.allow?.[perm] || []).includes(id)) return "allow";
  return "neutral";
}
export function withOverride(over, perm, id, state) {
  const allow = { ...(over.allow || {}) };
  const deny = { ...(over.deny || {}) };
  allow[perm] = (allow[perm] || []).filter(item => item !== id);
  deny[perm] = (deny[perm] || []).filter(item => item !== id);
  if (state === "allow") allow[perm].push(id);
  if (state === "deny") deny[perm].push(id);
  for (const map of [allow, deny]) for (const key of Object.keys(map)) if (!map[key].length) delete map[key];
  return { allow, deny };
}
const isPrivate = (over) => (over.deny?.viewChannels || []).includes("everyone");
const subjectsOf = (over) => {
  const ids = new Set(["everyone"]);
  for (const map of [over.allow || {}, over.deny || {}]) for (const list of Object.values(map)) list.forEach(id => ids.add(id));
  return [...ids];
};

function MemberPicker({ onPick, exclude = [] }) {
  const { community } = useCommunity();
  const [rows, setRows] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [done, setDone] = useState(false);
  async function load(next = null) {
    const page = await listMembers(community.id, next).catch(() => ({ items: [], cursor: null, done: true }));
    setRows(list => [...(next ? list || [] : []), ...page.items]); setCursor(page.cursor); setDone(page.done);
  }
  useEffect(() => { load(null); }, [community.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = (rows || []).filter(row => !exclude.includes(row.uid || row.id));
  return (
    <div className="tt-cm-picker" role="listbox" aria-label="Members">
      {rows === null ? <div className="tt-cm-skel-line" /> : list.length === 0 ? <p className="tt-cm-muted">No more members to add.</p> : list.map(row => (
        <button type="button" role="option" aria-selected="false" key={row.uid || row.id} onClick={() => onPick(row.uid || row.id)}>
          <UserAvatar uid={row.uid || row.id} size={26} /><UserName uid={row.uid || row.id} handle />
        </button>
      ))}
      {!done && rows && <button type="button" className="tt-cm-picker-more" onClick={() => load(cursor)}>Load more</button>}
    </div>
  );
}

/** Override editor for a channel or category (`over` = { allow, deny }). */
export function PermissionOverrides({ over, onChange, disabled = false, privateToggle = false }) {
  const { struct, community } = useCommunity();
  const [selected, setSelected] = useState("everyone");
  const [adding, setAdding] = useState("");
  const subjects = subjectsOf(over);
  const roleEntries = sortedRoles(struct);
  const labelFor = (id) => id === "everyone" ? "@everyone" : struct.roles[id]?.name || null;
  const priv = isPrivate(over);
  function togglePrivate(on) {
    let next = withOverride(over, "viewChannels", "everyone", on ? "deny" : "neutral");
    if (on && community.ownerUid) { /* owner always sees everything */ }
    onChange(next);
  }
  function add(id) { if (!subjects.includes(id)) onChange(withOverride(over, "viewChannels", id, priv ? "allow" : "neutral")); setSelected(id); setAdding(""); }
  function removeSubject(id) {
    let next = over;
    for (const perm of CHANNEL_PERMS) next = withOverride(next, perm, id, "neutral");
    onChange(next); setSelected("everyone");
  }
  const kept = subjects.includes(selected) ? selected : "everyone";
  const rolesNotAdded = roleEntries.filter(([id]) => !subjects.includes(id));
  return (
    <div className="tt-cm-perms">
      {privateToggle && <div className="tt-cm-perms-private">
        <Switch id="tt-cm-private" checked={priv} disabled={disabled} onChange={togglePrivate} label="🔒 Private channel"
          description="Only the roles and members you add below (plus the owner and Administrators) can see it." />
      </div>}
      <div className="tt-cm-perms-grid">
        <aside className="tt-cm-perms-subjects" aria-label="Roles and members">
          <div className="tt-cm-perms-head"><span>ROLES / MEMBERS</span>
            {!disabled && <button type="button" className="tt-cm-icon-button" aria-label="Add a role or member" title="Add a role or member" onClick={() => setAdding(adding ? "" : "menu")}>+</button>}
          </div>
          {adding === "menu" && <div className="tt-cm-perms-add">
            {rolesNotAdded.map(([id, role]) => <button key={id} type="button" onClick={() => add(id)}><i className="tt-cm-dot" style={role.color ? { background: role.color } : undefined} />{role.name}</button>)}
            <button type="button" onClick={() => setAdding("member")}>👤 A member…</button>
          </div>}
          {adding === "member" && <MemberPicker exclude={subjects} onPick={add} />}
          {subjects.map(id => {
            const roleLabel = labelFor(id);
            return (
              <button key={id} type="button" className={`tt-cm-perms-subject ${kept === id ? "active" : ""}`} onClick={() => setSelected(id)} aria-pressed={kept === id}>
                {roleLabel ? <><i className="tt-cm-dot" style={struct.roles[id]?.color ? { background: struct.roles[id].color } : undefined} /><RoleIcon role={struct.roles[id]} /><span>{roleLabel}</span></>
                  : <><UserAvatar uid={id} size={20} /><UserName uid={id} /></>}
                {id !== "everyone" && !disabled && <em role="button" tabIndex={0} aria-label="Remove override" title="Remove" onClick={event => { event.stopPropagation(); removeSubject(id); }} onKeyDown={event => { if (event.key === "Enter") { event.stopPropagation(); removeSubject(id); } }}>×</em>}
              </button>
            );
          })}
        </aside>
        <div className="tt-cm-perms-list">
          {PERM_GROUPS.filter(group => group.perms.some(([key]) => CHANNEL_PERMS.includes(key))).map(group => (
            <section key={group.id}>
              <h4>{group.label}</h4>
              {group.perms.filter(([key]) => CHANNEL_PERMS.includes(key)).map(([key]) => (
                <TriState key={key} label={PERM_INFO[key].label} description={PERM_INFO[key].description} disabled={disabled}
                  value={overrideState(over, key, kept)} onChange={state => onChange(withOverride(over, key, kept, state))} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function uniqueChannelId(struct, name) {
  const base = channelSlug(name).slice(0, 34);
  let id = base; let n = 2;
  while (struct.channels[id]) id = `${base}-${n++}`;
  return id;
}

export function CreateChannelModal({ categoryId = "", onClose, onCreated }) {
  const { struct, save } = useCommunity();
  const [type, setType] = useState("text");
  const [name, setName] = useState("");
  const [priv, setPriv] = useState(false);
  const [cat, setCat] = useState(categoryId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const full = Object.keys(struct.channels).length >= MAX_CHANNELS;
  async function submit(event) {
    event.preventDefault();
    if (!name.trim() || busy || full) return;
    setBusy(true); setError("");
    const id = uniqueChannelId(struct, name);
    const siblings = Object.values(struct.channels).filter(ch => ch.categoryId === cat);
    const position = siblings.reduce((max, ch) => Math.max(max, ch.position), -1) + 1;
    const catOver = cat ? struct.categories[cat] : null;
    let allow = catOver && !priv ? { ...catOver.allow } : {};
    let deny = catOver && !priv ? { ...catOver.deny } : {};
    if (type === "announcement") { deny = { ...deny, sendMessages: [...new Set([...(deny.sendMessages || []), "everyone"])] }; if (struct.roles.mod) allow = { ...allow, sendMessages: [...new Set([...(allow.sendMessages || []), "mod"])] }; }
    if (priv) deny = { ...deny, viewChannels: ["everyone"] };
    const channel = { name: channelSlug(name), type, categoryId: cat, position, topic: "", slowmode: 0, content: "default", icon: "", iconUrl: "", synced: Boolean(cat) && !priv && type !== "announcement", allow, deny };
    try { await save({ channels: { ...struct.channels, [id]: channel } }, { action: "channel_create", targetType: "channel", targetId: id, detail: `#${channel.name} (${type}${priv ? ", private" : ""})` }); onCreated?.(id); onClose(); }
    catch (saveError) { setError(saveError?.code === "permission-denied" ? "You need Manage Channels to do that." : "Couldn't create the channel."); setBusy(false); }
  }
  return (
    <Modal title="Create channel" eyebrow={cat ? `in ${struct.categories[cat]?.name || "category"}` : "Community"} onClose={onClose}>
      <form className="tt-cm-form" onSubmit={submit}>
        <fieldset className="tt-cm-field"><span>Channel type</span>
          <div className="tt-cm-typepick">
            {Object.entries(CHANNEL_TYPES).map(([key, info]) => (
              <label key={key} className={type === key ? "is-on" : ""}>
                <input type="radio" name="tt-cm-chtype" value={key} checked={type === key} onChange={() => setType(key)} />
                <ChannelGlyph channel={{ type: key }} /><span><b>{info.label}</b><small>{info.hint}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="tt-cm-field"><span>Channel name</span>
          <div className="tt-cm-chname"><ChannelGlyph channel={{ type }} /><input value={name} onChange={event => setName(event.target.value)} maxLength={40} placeholder="new-channel" required autoFocus /></div>
          {name && <small>Shows as #{channelSlug(name)}</small>}
        </label>
        {Object.keys(struct.categories).length > 0 && <label className="tt-cm-field"><span>Category</span>
          <select value={cat} onChange={event => setCat(event.target.value)}>
            <option value="">No category</option>
            {Object.entries(struct.categories).sort((a, b) => a[1].position - b[1].position).map(([id, c]) => <option key={id} value={id}>{c.name}</option>)}
          </select>
        </label>}
        <Switch id="tt-cm-newpriv" checked={priv} onChange={setPriv} label="🔒 Private channel" description="Only selected roles and members can see it. You can add them in the channel's Permissions." />
        {full && <p className="tt-cm-error">This community has the maximum of {MAX_CHANNELS} channels.</p>}
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
        <div className="tt-cm-form-actions">
          <button type="button" className="tt-button-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="tt-button-primary" disabled={!name.trim() || busy || full}>{busy ? "Creating…" : "Create channel"}</button>
        </div>
      </form>
    </Modal>
  );
}

export function CreateCategoryModal({ onClose }) {
  const { struct, save } = useCommunity();
  const [name, setName] = useState("");
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const full = Object.keys(struct.categories).length >= MAX_CATEGORIES;
  async function submit(event) {
    event.preventDefault();
    if (!name.trim() || busy || full) return;
    setBusy(true);
    const id = newId("cat");
    const position = Object.values(struct.categories).reduce((max, c) => Math.max(max, c.position), -1) + 1;
    try { await save({ categories: { ...struct.categories, [id]: { name: name.trim().slice(0, 40), position, allow: {}, deny: priv ? { viewChannels: ["everyone"] } : {} } } }, { action: "category_create", targetType: "category", targetId: id, detail: name.trim() }); onClose(); }
    catch (saveError) { setError(saveError?.code === "permission-denied" ? "You need Manage Channels to do that." : "Couldn't create the category."); setBusy(false); }
  }
  return (
    <Modal title="Create category" onClose={onClose}>
      <form className="tt-cm-form" onSubmit={submit}>
        <label className="tt-cm-field"><span>Category name</span><input value={name} onChange={event => setName(event.target.value)} maxLength={40} placeholder="New category" required autoFocus /></label>
        <Switch id="tt-cm-catpriv" checked={priv} onChange={setPriv} label="🔒 Private category" description="New channels in it that stay synced will be private too." />
        {full && <p className="tt-cm-error">Maximum of {MAX_CATEGORIES} categories.</p>}
        {error && <p className="tt-cm-error" role="alert">{error}</p>}
        <div className="tt-cm-form-actions">
          <button type="button" className="tt-button-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="tt-button-primary" disabled={!name.trim() || busy || full}>{busy ? "Creating…" : "Create category"}</button>
        </div>
      </form>
    </Modal>
  );
}

function SaveBar({ dirty, busy, onReset, onSave, error }) {
  if (!dirty && !error) return null;
  return (
    <div className="tt-cm-savebar" role="status">
      <span>{error || "Careful — you have unsaved changes!"}</span>
      <button type="button" className="tt-button-ghost" onClick={onReset} disabled={busy}>Reset</button>
      <button type="button" className="tt-button-primary" onClick={onSave} disabled={busy || !dirty}>{busy ? "Saving…" : "Save changes"}</button>
    </div>
  );
}

export function ChannelSettingsModal({ channelId, onClose, onDeleted }) {
  const { struct, save } = useCommunity();
  const original = struct.channels[channelId];
  const [tab, setTab] = useState("overview");
  const [draft, setDraft] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setDraft(struct.channels[channelId]); }, [channelId]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(original), [draft, original]);
  if (!original || !draft) return null;
  const set = (patch) => setDraft(current => ({ ...current, ...patch }));
  const category = draft.categoryId ? struct.categories[draft.categoryId] : null;
  const over = draft.synced && category ? { allow: category.allow, deny: category.deny } : { allow: draft.allow, deny: draft.deny };
  async function commit() {
    setBusy(true); setError("");
    const next = { ...draft, name: channelSlug(draft.name), topic: String(draft.topic || "").slice(0, TOPIC_MAX) };
    if (next.synced && category) { next.allow = { ...category.allow }; next.deny = { ...category.deny }; }
    try { await save({ channels: { ...struct.channels, [channelId]: next } }, { action: "channel_update", targetType: "channel", targetId: channelId, detail: `#${next.name}` }); }
    catch (saveError) { setError(saveError?.code === "permission-denied" ? "You need Manage Channels to change this channel." : "Couldn't save."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(`Delete #${original.name}? Its posts will no longer be shown. This can't be undone.`)) return;
    const channels = { ...struct.channels }; delete channels[channelId];
    try { await save({ channels }, { action: "channel_delete", targetType: "channel", targetId: channelId, detail: `#${original.name}` }); onDeleted?.(); onClose(); }
    catch { setError("Couldn't delete the channel."); }
  }
  return (
    <Modal title={null} onClose={onClose} wide className="tt-cm-settings-modal" labelledBy="tt-cm-chset-title">
      <div className="tt-cm-settings-shell">
        <nav className="tt-cm-settings-nav" aria-label="Channel settings">
          <span className="tt-cm-settings-nav-title" id="tt-cm-chset-title"><ChannelGlyph channel={draft} /> {original.name}</span>
          {[["overview", "Overview"], ["permissions", "Permissions"]].map(([key, label]) => <button key={key} type="button" className={tab === key ? "active" : ""} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>{label}</button>)}
          <hr />
          <button type="button" className="danger" onClick={remove}>Delete channel</button>
        </nav>
        <div className="tt-cm-settings-body">
          <button type="button" className="tt-cm-icon-button tt-cm-settings-close" aria-label="Close" onClick={onClose}>✕</button>
          {tab === "overview" && <div className="tt-cm-form">
            <h3 className="tt-cm-settings-h">Overview</h3>
            <label className="tt-cm-field"><span>Channel name</span><div className="tt-cm-chname"><ChannelGlyph channel={draft} /><input value={draft.name} maxLength={40} onChange={event => set({ name: event.target.value })} /></div></label>
            <label className="tt-cm-field"><span>Channel type</span>
              <select value={draft.type} onChange={event => set({ type: event.target.value })}>
                {Object.entries(CHANNEL_TYPES).map(([key, info]) => <option key={key} value={key}>{info.label}</option>)}
              </select>
              {draft.type === "forum" && <small>Forum posts need a title; replies form the thread.</small>}
            </label>
            <label className="tt-cm-field"><span>Channel topic <em>{(draft.topic || "").length}/{TOPIC_MAX}</em></span>
              <textarea rows={3} value={draft.topic || ""} maxLength={TOPIC_MAX} placeholder="Let everyone know how to use this channel!" onChange={event => set({ topic: event.target.value })} />
            </label>
            <label className="tt-cm-field"><span>Slowmode</span>
              <div className="tt-cm-slowmode">
                <input type="range" min={0} max={SLOWMODE_OPTIONS.length - 1} step={1} aria-label="Slowmode"
                  value={Math.max(0, SLOWMODE_OPTIONS.findIndex(([s]) => s === draft.slowmode))}
                  onChange={event => set({ slowmode: SLOWMODE_OPTIONS[Number(event.target.value)][0] })} />
                <b>{SLOWMODE_OPTIONS.find(([s]) => s === draft.slowmode)?.[1] || "Off"}</b>
              </div>
              <small>Members can post once per interval. Roles with Bypass Slowmode aren't affected.</small>
            </label>
            <fieldset className="tt-cm-field"><span>Content visibility</span>
              <div className="tt-cm-segment" role="radiogroup">
                {CONTENT_OPTIONS.map(([key, label]) => <label key={key} className={draft.content === key ? "is-on" : ""}><input type="radio" name="tt-cm-content" checked={draft.content === key} onChange={() => set({ content: key })} />{label}</label>)}
              </div>
              <small>{draft.content === "nsfw" ? "Members must confirm they're 18 or over (or have a date of birth showing it) before they can see this channel." : draft.content === "spoiler" ? "Posts are blurred until someone taps to reveal them." : "Posts show normally."}</small>
            </fieldset>
            <IconPicker label="Channel icon" emoji={draft.icon} url={draft.iconUrl} onChange={patch => set(patch)} hint="Replaces the # in the channel list. An emoji or a small square image." />
          </div>}
          {tab === "permissions" && <div className="tt-cm-form">
            <h3 className="tt-cm-settings-h">Channel permissions</h3>
            <p className="tt-cm-note">Use permissions to customise who can do what in this channel.</p>
            {category && <Switch id="tt-cm-sync" checked={draft.synced} onChange={on => set(on ? { synced: true } : { synced: false, allow: { ...category.allow }, deny: { ...category.deny } })}
              label={`Synced with ${category.name}`} description={draft.synced ? "Permissions come from the category. Turn off to customise this channel." : "This channel has its own permissions."} />}
            <PermissionOverrides over={over} privateToggle disabled={Boolean(draft.synced && category)} onChange={next => set({ ...next, synced: false })} />
          </div>}
          <SaveBar dirty={dirty} busy={busy} error={error} onReset={() => { setDraft(original); setError(""); }} onSave={commit} />
        </div>
      </div>
    </Modal>
  );
}

export function CategorySettingsModal({ categoryId, onClose }) {
  const { struct, save } = useCommunity();
  const original = struct.categories[categoryId];
  const [draft, setDraft] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(original);
  if (!original || !draft) return null;
  async function commit() {
    setBusy(true); setError("");
    const channels = { ...struct.channels };
    for (const [id, ch] of Object.entries(channels)) if (ch.categoryId === categoryId && ch.synced) channels[id] = { ...ch, allow: { ...draft.allow }, deny: { ...draft.deny } };
    try { await save({ categories: { ...struct.categories, [categoryId]: { ...draft, name: draft.name.trim().slice(0, 40) || "Category" } }, channels }, { action: "category_update", targetType: "category", targetId: categoryId, detail: draft.name }); }
    catch (saveError) { setError(saveError?.code === "permission-denied" ? "You need Manage Channels." : "Couldn't save."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(`Delete the ${original.name} category? Its channels stay, without a category.`)) return;
    const categories = { ...struct.categories }; delete categories[categoryId];
    const channels = Object.fromEntries(Object.entries(struct.channels).map(([id, ch]) => [id, ch.categoryId === categoryId ? { ...ch, categoryId: "", synced: false } : ch]));
    try { await save({ categories, channels }, { action: "category_delete", targetType: "category", targetId: categoryId, detail: original.name }); onClose(); }
    catch { setError("Couldn't delete the category."); }
  }
  return (
    <Modal title={null} onClose={onClose} wide className="tt-cm-settings-modal" labelledBy="tt-cm-catset-title">
      <div className="tt-cm-settings-shell">
        <nav className="tt-cm-settings-nav" aria-label="Category settings">
          <span className="tt-cm-settings-nav-title" id="tt-cm-catset-title">{original.name.toUpperCase()}</span>
          <button type="button" className="active">Overview &amp; permissions</button>
          <hr />
          <button type="button" className="danger" onClick={remove}>Delete category</button>
        </nav>
        <div className="tt-cm-settings-body">
          <button type="button" className="tt-cm-icon-button tt-cm-settings-close" aria-label="Close" onClick={onClose}>✕</button>
          <div className="tt-cm-form">
            <h3 className="tt-cm-settings-h">Category</h3>
            <label className="tt-cm-field"><span>Category name</span><input value={draft.name} maxLength={40} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
            <p className="tt-cm-note">Channels that are synced with this category use these permissions.</p>
            <PermissionOverrides over={{ allow: draft.allow, deny: draft.deny }} privateToggle onChange={next => setDraft({ ...draft, ...next })} />
          </div>
          <SaveBar dirty={dirty} busy={busy} error={error} onReset={() => setDraft(original)} onSave={commit} />
        </div>
      </div>
    </Modal>
  );
}
