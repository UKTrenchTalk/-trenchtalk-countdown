// Discord-style roles, channels and permissions for communities (out12).
//
// Everything structural lives on the community doc so one read gives the whole
// picture (and the security rules need just one get()):
//   roles       { roleId: { name, color, icon, iconUrl, hoist, mentionable, position } }
//   permRoles   { permKey: [roleId, …] }     which roles grant each permission
//   everyone    [permKey, …]                 what @everyone can do
//   categories  { catId: { name, position, allow, deny } }
//   channels    { chId: { name, type, categoryId, position, topic, slowmode, content,
//                         icon, iconUrl, synced, allow: { perm: [ids] }, deny: { perm: [ids] } } }
// Override ids are a role id, a member uid, or "everyone".
// Communities made before out12 have none of these fields: normalizeCommunity()
// fills in the defaults below (same as the rules do), so nothing needs migrating.

export const PERM_GROUPS = [
  { id: "general", label: "General", perms: [
    ["viewChannels", "View Channels", "Lets members see channels and read them by default (private channels excluded)."],
    ["manageChannels", "Manage Channels", "Create, edit, reorder and delete channels and categories, including channel permissions."],
    ["manageRoles", "Manage Roles", "Create and edit roles below their highest role, and assign them to members."],
    ["manageCommunity", "Manage Community", "Change the community's name, icon, banner, description, tags and privacy."],
    ["viewAuditLog", "View Audit Log", "See a record of who changed what in this community."]
  ] },
  { id: "membership", label: "Membership", perms: [
    ["createInvite", "Create Invite", "Copy and share the invite link."],
    ["changeNickname", "Change Nickname", "Set their own nickname in this community."],
    ["manageNicknames", "Manage Nicknames", "Change other members' nicknames."],
    ["kickMembers", "Kick, Approve and Reject Members", "Remove members and approve or reject join requests."],
    ["banMembers", "Ban Members", "Ban members permanently and see the ban list."],
    ["timeoutMembers", "Time Out Members", "Stop a member posting, replying or reacting for a while."]
  ] },
  { id: "text", label: "Text", perms: [
    ["sendMessages", "Send Messages and Create Posts", "Post in text and announcement channels and start forum posts."],
    ["replyThreads", "Reply in Threads", "Reply to posts."],
    ["embedLinks", "Embed Links", "Attach token price cards (paste a CA)."],
    ["attachFiles", "Attach Files", "Upload images with posts."],
    ["addReactions", "Add Reactions", "Like posts."],
    ["mentionEveryone", "Mention @everyone and roles", "Use @everyone and mention roles that aren't mentionable."],
    ["manageMessages", "Manage Messages", "Delete other members' posts and replies."],
    ["pinMessages", "Pin Messages", "Pin and unpin posts."],
    ["bypassSlowmode", "Bypass Slowmode", "Not affected by channel slowmode."],
    ["readHistory", "Read Message History", "Read older posts. Without it, only the newest posts show."]
  ] },
  { id: "advanced", label: "Advanced", perms: [
    ["administrator", "Administrator", "Every permission, and bypasses channel overrides. Only give this to people you trust completely."]
  ] }
];

export const ALL_PERMS = PERM_GROUPS.flatMap(group => group.perms.map(([key]) => key));
export const PERM_LABEL = Object.fromEntries(PERM_GROUPS.flatMap(group => group.perms.map(([key, label]) => [key, label])));
/** Permissions that only the owner or an Administrator may hand out (rules enforce this too). */
export const DANGEROUS_PERMS = ["administrator", "manageRoles", "manageCommunity", "banMembers", "kickMembers"];
/** Permissions that can be overridden per channel / category. */
export const CHANNEL_PERMS = ["viewChannels", "manageChannels", "createInvite", "sendMessages", "replyThreads", "embedLinks",
  "attachFiles", "addReactions", "mentionEveryone", "manageMessages", "pinMessages", "bypassSlowmode", "readHistory"];

// Channel types. "voice"/"stage" are reserved for later (calls) and never offered in the UI yet.
export const CHANNEL_TYPES = {
  text: { label: "Text", hint: "Post messages, images, CAs and charts", icon: "#" },
  announcement: { label: "Announcement", hint: "Important updates; only roles you allow can post", icon: "📣" },
  forum: { label: "Forum", hint: "Every post is a titled thread people reply to", icon: "💬" }
};
export const FUTURE_CHANNEL_TYPES = ["voice", "stage"];
export const SLOWMODE_OPTIONS = [[0, "Off"], [5, "5s"], [10, "10s"], [30, "30s"], [60, "1m"], [300, "5m"], [900, "15m"], [3600, "1h"]];
export const CONTENT_OPTIONS = [["default", "Default"], ["spoiler", "Spoiler"], ["nsfw", "Age-restricted (18+)"]];
export const MAX_ROLES = 25;
export const MAX_CHANNELS = 50;
export const MAX_CATEGORIES = 20;
export const MAX_MEMBER_ROLES = 10;
export const TOPIC_MAX = 1024;

export const DEFAULT_EVERYONE = ["viewChannels", "createInvite", "changeNickname", "sendMessages", "replyThreads",
  "embedLinks", "attachFiles", "addReactions", "readHistory"];
// out11 had owner/mod/member. "mod" becomes a real role with the same powers.
export const DEFAULT_ROLES = {
  mod: { name: "Moderator", color: "#5b8def", icon: "🛡️", iconUrl: "", hoist: true, mentionable: true, position: 1 }
};
export const DEFAULT_PERM_ROLES = {
  manageChannels: ["mod"], manageCommunity: ["mod"], viewAuditLog: ["mod"], manageNicknames: ["mod"],
  kickMembers: ["mod"], banMembers: ["mod"], timeoutMembers: ["mod"], manageMessages: ["mod"], pinMessages: ["mod"],
  bypassSlowmode: ["mod"], mentionEveryone: ["mod"]
};
export const DEFAULT_CATEGORIES = {
  info: { name: "Info", position: 0 },
  chat: { name: "Chat", position: 1 }
};
export const DEFAULT_CHANNELS = {
  announcements: { name: "announcements", type: "announcement", categoryId: "info", position: 0, topic: "Updates from the team", slowmode: 0, content: "default", icon: "", iconUrl: "", synced: false,
    allow: { sendMessages: ["mod"] }, deny: { sendMessages: ["everyone"] } },
  general: { name: "general", type: "text", categoryId: "chat", position: 0, topic: "Chat, charts and calls", slowmode: 0, content: "default", icon: "", iconUrl: "", synced: true, allow: {}, deny: {} }
};

const clampStr = (value, max) => String(value ?? "").slice(0, max);
const listOf = (value) => (Array.isArray(value) ? value.filter(item => typeof item === "string") : []);
const overrideMap = (value) => {
  const out = {};
  if (value && typeof value === "object") for (const [perm, ids] of Object.entries(value)) if (CHANNEL_PERMS.includes(perm)) { const list = listOf(ids); if (list.length) out[perm] = list; }
  return out;
};

/** Structure with defaults filled in and every value sanitised (fields are written by managers). */
export function normalizeCommunity(community) {
  const c = community || {};
  const roles = {};
  for (const [id, role] of Object.entries(c.roles && typeof c.roles === "object" ? c.roles : DEFAULT_ROLES)) {
    if (!role || typeof role !== "object") continue;
    roles[id] = { name: clampStr(role.name, 32) || "role", color: /^#[0-9a-f]{6}$/i.test(role.color || "") ? role.color : "", icon: clampStr(role.icon, 8), iconUrl: clampStr(role.iconUrl, 600),
      hoist: Boolean(role.hoist), mentionable: Boolean(role.mentionable), position: Number(role.position) || 0 };
  }
  const permRolesRaw = c.permRoles && typeof c.permRoles === "object" ? c.permRoles : DEFAULT_PERM_ROLES;
  const permRoles = Object.fromEntries(ALL_PERMS.map(perm => [perm, listOf(permRolesRaw[perm])]));
  const everyone = Array.isArray(c.everyone) ? listOf(c.everyone).filter(perm => ALL_PERMS.includes(perm)) : [...DEFAULT_EVERYONE];
  const categories = {};
  for (const [id, cat] of Object.entries(c.categories && typeof c.categories === "object" ? c.categories : DEFAULT_CATEGORIES)) {
    if (!cat || typeof cat !== "object") continue;
    categories[id] = { name: clampStr(cat.name, 40) || "Category", position: Number(cat.position) || 0, allow: overrideMap(cat.allow), deny: overrideMap(cat.deny) };
  }
  const channels = {};
  for (const [id, ch] of Object.entries(c.channels && typeof c.channels === "object" ? c.channels : DEFAULT_CHANNELS)) {
    if (!ch || typeof ch !== "object") continue;
    channels[id] = {
      name: clampStr(ch.name, 40) || id, type: CHANNEL_TYPES[ch.type] || FUTURE_CHANNEL_TYPES.includes(ch.type) ? ch.type : "text",
      categoryId: categories[ch.categoryId] ? ch.categoryId : "", position: Number(ch.position) || 0,
      topic: clampStr(ch.topic, TOPIC_MAX), slowmode: SLOWMODE_OPTIONS.some(([s]) => s === Number(ch.slowmode)) ? Number(ch.slowmode) : 0,
      content: ["default", "spoiler", "nsfw"].includes(ch.content) ? ch.content : "default",
      icon: clampStr(ch.icon, 8), iconUrl: clampStr(ch.iconUrl, 600), synced: ch.synced !== false,
      allow: overrideMap(ch.allow), deny: overrideMap(ch.deny)
    };
  }
  return { roles, permRoles, everyone, categories, channels };
}

const byPosition = (a, b) => (a[1].position - b[1].position) || String(a[0]).localeCompare(String(b[0]));
/** Roles highest first. */
export function sortedRoles(struct) { return Object.entries(struct.roles).sort((a, b) => byPosition(b, a)); }
/** [{ id, name, channels: [[id, ch], …] }] with an "uncategorised" group first. */
export function channelTree(struct) {
  const cats = Object.entries(struct.categories).sort(byPosition);
  const loose = Object.entries(struct.channels).filter(([, ch]) => !ch.categoryId).sort(byPosition);
  const groups = [];
  if (loose.length) groups.push({ id: "", name: "", channels: loose });
  for (const [id, cat] of cats) groups.push({ id, name: cat.name, channels: Object.entries(struct.channels).filter(([, ch]) => ch.categoryId === id).sort(byPosition) });
  return groups;
}

/** A member's role ids (out11 "mod" members get the Moderator role). */
export function memberRoles(member) {
  if (!member) return [];
  const list = listOf(member.roles);
  if (member.role === "mod" && !list.includes("mod")) list.push("mod");
  return list;
}

/** Owner = ownerUid (or older ownerId / createdBy), or a legacy member doc with role "owner". */
export function ownerUidOf(community) { return community?.ownerUid || community?.ownerId || community?.createdBy || ""; }
export function isOwner(community, uid, member = null) { return Boolean(uid) && (ownerUidOf(community) === uid || (member?.role === "owner" && (member.uid || uid) === uid)); }

/** Permissions from roles only (no channel overrides). */
export function basePerms(community, struct, member, uid) {
  if (isOwner(community, uid, member)) return new Set(ALL_PERMS);
  const roles = memberRoles(member);
  if (roles.some(id => struct.permRoles.administrator.includes(id))) return new Set(ALL_PERMS);
  const set = new Set(member ? struct.everyone : struct.everyone.filter(perm => ["viewChannels", "readHistory", "createInvite"].includes(perm)));
  for (const perm of ALL_PERMS) if (member && roles.some(id => struct.permRoles[perm].includes(id))) set.add(perm);
  return set;
}

/** Same order as Discord (and the rules): @everyone → roles → member; allow beats deny at each step. */
export function channelPerms(community, struct, member, uid, channelId) {
  const base = basePerms(community, struct, member, uid);
  if (isOwner(community, uid, member) || base.has("administrator")) return base;
  const ch = struct.channels[channelId];
  if (!ch) return new Set();
  const roles = memberRoles(member);
  const out = new Set(base);
  for (const perm of CHANNEL_PERMS) {
    const allow = ch.allow[perm] || [];
    const deny = ch.deny[perm] || [];
    let value = base.has(perm);
    if (deny.includes("everyone")) value = false;
    if (allow.includes("everyone")) value = true;
    if (roles.some(id => deny.includes(id))) value = false;
    if (roles.some(id => allow.includes(id))) value = true;
    if (uid && deny.includes(uid)) value = false;
    if (uid && allow.includes(uid)) value = true;
    if (value) out.add(perm); else out.delete(perm);
  }
  return out;
}

/** Highest role position (owner = Infinity, no roles = 0). */
export function topPosition(community, struct, member, uid) {
  if (isOwner(community, uid, member)) return Infinity;
  return memberRoles(member).reduce((max, id) => Math.max(max, struct.roles[id]?.position ?? 0), 0);
}
/** Highest role that has a colour/icon, for name colour and the member list. */
export function displayRole(struct, member) {
  const roles = memberRoles(member).filter(id => struct.roles[id]).sort((a, b) => struct.roles[b].position - struct.roles[a].position);
  const coloured = roles.find(id => struct.roles[id].color);
  const hoisted = roles.find(id => struct.roles[id].hoist);
  return { colorRole: coloured ? { id: coloured, ...struct.roles[coloured] } : null, hoistRole: hoisted ? { id: hoisted, ...struct.roles[hoisted] } : null, roles };
}
export function isTimedOut(member) {
  const until = member?.timeoutUntil;
  const ms = until?.toMillis ? until.toMillis() : until ? new Date(until).getTime() : 0;
  return ms > Date.now() ? ms : 0;
}
export function newId(prefix) { return `${prefix}${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`; }
export function channelSlug(text) {
  return String(text || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "channel";
}
/** "Can this person act on that member?" — owner > everyone; otherwise strictly higher top role. */
export function outranks(community, struct, actor, actorUid, target, targetUid) {
  if (!targetUid || actorUid === targetUid) return false;
  if (isOwner(community, targetUid, target)) return false;
  if (isOwner(community, actorUid, actor)) return true;
  return topPosition(community, struct, actor, actorUid) > topPosition(community, struct, target, targetUid);
}
