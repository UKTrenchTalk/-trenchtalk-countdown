// out29: TrenchTalk admin tools. Every write here is also enforced by firestore.rules
// (only admins can set badges, lock/ban, read reports or the audit log), so the UI
// checks are only for showing the right buttons.
import {
  collection, doc, getCountFromServer, getDocs, limit, onSnapshot, orderBy, query,
  serverTimestamp, Timestamp, where, writeBatch,
} from "firebase/firestore";
import { db } from "../firebase.js";
import { addRateStamp } from "../security/rateStamp.js";

/** @trenchtalk: always an admin; the only account that can manage the team badge. */
export const OWNER_UID = "lnnNJFyoPZb6ON7oZ8VHFGsHEHf1";

export const BADGES = {
  team: { label: "TrenchTalk Verified", short: "TrenchTalk team" },
  blue: { label: "Verified", short: "Verified" },
};

export const isOwnerUid = (uid) => uid === OWNER_UID;
/** Admin = @trenchtalk or anyone holding the green team badge. */
export const isStaffProfile = (uid, verified) => Boolean(uid) && (uid === OWNER_UID || verified === "team");

export const REPORT_REASONS = [
  ["spam", "Spam"],
  ["scam", "Scam or fake giveaway"],
  ["harassment", "Harassment or bullying"],
  ["hate", "Hate speech"],
  ["nsfw", "Sexual or graphic content"],
  ["impersonation", "Impersonation"],
  ["other", "Something else"],
];
export const reasonLabel = (key) => (REPORT_REASONS.find(([k]) => k === key) || [key, key])[1];

export const LOCK_PRESETS = [
  ["1h", "1 hour", 3_600_000],
  ["24h", "24 hours", 86_400_000],
  ["7d", "7 days", 7 * 86_400_000],
  ["30d", "30 days", 30 * 86_400_000],
];

const millis = (v) => (v?.toMillis ? v.toMillis() : v instanceof Date ? v.getTime() : typeof v === "number" ? v : 0);

/** Active restriction from a moderation doc, or null. */
export function restrictionOf(m, now = Date.now()) {
  if (!m) return null;
  if (m.status === "banned") return { kind: "banned", reason: m.reason || "", at: millis(m.at) };
  if (m.status === "locked" && millis(m.until) > now) return { kind: "locked", until: millis(m.until), reason: m.reason || "", at: millis(m.at) };
  return null;
}

export function watchModeration(uid, cb) {
  if (!uid) { cb(null); return () => {}; }
  return onSnapshot(doc(db, "moderation", uid), (snap) => cb(snap.exists() ? snap.data() : null), () => cb(null));
}

function audit(batch, actorUid, action, fields = {}) {
  const entry = { actorUid, action, at: serverTimestamp() };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== "") entry[k] = String(v).slice(0, k === "details" ? 600 : 200);
  batch.set(doc(collection(db, "adminAudit")), entry);
}

/** kind: "team" | "blue" | "" (remove). */
export async function setBadge(actorUid, targetUid, kind, previous = "") {
  const batch = writeBatch(db);
  batch.update(doc(db, "publicProfiles", targetUid), { verified: kind, verifiedBy: actorUid, verifiedAt: serverTimestamp() });
  audit(batch, actorUid, kind ? "badge_grant" : "badge_revoke", { targetUid, targetType: "user", details: kind ? BADGES[kind].label : `removed ${BADGES[previous]?.label || "badge"}` });
  await batch.commit();
}

/** status: "locked" (needs untilMs) | "banned" | "clear". */
export async function moderateUser(actorUid, targetUid, status, { untilMs = 0, reason = "" } = {}) {
  const batch = writeBatch(db);
  batch.set(doc(db, "moderation", targetUid), {
    uid: targetUid, status,
    until: status === "locked" ? Timestamp.fromMillis(untilMs) : null,
    reason: String(reason || "").slice(0, 500), by: actorUid, at: serverTimestamp(),
  });
  const when = status === "locked" ? ` until ${new Date(untilMs).toLocaleString()}` : "";
  audit(batch, actorUid, status === "locked" ? "lock" : status === "banned" ? "ban" : "unlock", { targetUid, targetType: "user", details: `${reason ? reason.slice(0, 400) : "No reason given"}${when}` });
  await batch.commit();
}

/** One report per reporter per target; a second one is refused by the rules. */
export async function fileReport(uid, { targetType, targetId, targetUid = "", communityId = "", reason, details = "", preview = "" }) {
  const batch = writeBatch(db);
  const data = { reporterUid: uid, targetType, targetId, reason, status: "open", createdAt: serverTimestamp() };
  if (targetUid) data.targetUid = targetUid;
  if (communityId) data.communityId = communityId;
  if (details.trim()) data.details = details.trim().slice(0, 500);
  if (preview) data.preview = String(preview).slice(0, 200);
  batch.set(doc(db, "reports", `${uid}_${targetType}_${targetId}`), data);
  addRateStamp(batch, db, uid, "report");
  await batch.commit();
}

export async function setReportStatus(actorUid, report, status, resolution = "") {
  const batch = writeBatch(db);
  const patch = { status, resolvedBy: actorUid, resolvedAt: serverTimestamp() };
  if (resolution) patch.resolution = resolution.slice(0, 300);
  batch.update(doc(db, "reports", report.id), patch);
  audit(batch, actorUid, status === "resolved" ? "report_resolve" : status === "dismissed" ? "report_dismiss" : "report_reopen", { targetUid: report.targetUid, targetType: report.targetType, targetId: report.targetId, details: resolution || reasonLabel(report.reason) });
  await batch.commit();
}

/** Remove a reported post (home feed or community). */
export async function adminDeletePost(actorUid, report) {
  const batch = writeBatch(db);
  if (report.targetType === "cpost") batch.delete(doc(db, "communities", report.communityId, "posts", report.targetId));
  else batch.delete(doc(db, "posts", report.targetId));
  audit(batch, actorUid, "delete_post", { targetUid: report.targetUid, targetType: report.targetType, targetId: report.communityId ? `${report.communityId}/${report.targetId}` : report.targetId, details: report.preview || "" });
  await batch.commit();
}

export const watchReports = (status, cb) => onSnapshot(
  query(collection(db, "reports"), where("status", "==", status), limit(100)),
  (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => millis(b.createdAt) - millis(a.createdAt)), null),
  (error) => cb([], error));

export const watchAudit = (cb) => onSnapshot(
  query(collection(db, "adminAudit"), orderBy("at", "desc"), limit(100)),
  (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })), null), (error) => cb([], error));

export const watchRestricted = (cb) => onSnapshot(
  query(collection(db, "moderation"), where("status", "in", ["locked", "banned"]), limit(200)),
  (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })), null), (error) => cb([], error));

/** Username prefix search (usernames are lowercase). */
export async function searchUsers(text) {
  const q = String(text || "").trim().replace(/^@/, "").toLowerCase();
  const base = collection(db, "publicProfiles");
  const snap = q
    ? await getDocs(query(base, where("username", ">=", q), where("username", "<=", `${q}\uf8ff`), limit(25)))
    : await getDocs(query(base, limit(25)));
  return snap.docs.map((d) => ({ id: d.id, uid: d.id, ...d.data() }));
}

const countOf = async (q) => { try { return (await getCountFromServer(q)).data().count; } catch { return null; } };
const DAY = 86_400_000;

/** Cheap aggregate counts (1 read per 1000 docs counted) plus a 30-day sign-up chart. */
export async function loadStats() {
  const now = Date.now();
  const since = (ms) => Timestamp.fromMillis(now - ms);
  const users = collection(db, "usernames");
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const [total, today, week, month, posts, communities, online, active24h, restricted, openReports] = await Promise.all([
    countOf(users),
    countOf(query(users, where("createdAt", ">=", Timestamp.fromMillis(startOfToday.getTime())))),
    countOf(query(users, where("createdAt", ">=", since(7 * DAY)))),
    countOf(query(users, where("createdAt", ">=", since(30 * DAY)))),
    countOf(collection(db, "posts")),
    countOf(collection(db, "communities")),
    countOf(query(collection(db, "publicProfiles"), where("lastActive", ">=", since(5 * 60_000)))),
    countOf(query(collection(db, "publicProfiles"), where("lastActive", ">=", since(DAY)))),
    countOf(query(collection(db, "moderation"), where("status", "in", ["locked", "banned"]))),
    countOf(query(collection(db, "reports"), where("status", "==", "open"))),
  ]);
  // Sign-ups per day for the last 30 days (only the createdAt field is used).
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(startOfToday.getTime() - (29 - i) * DAY); return { t: d.getTime(), n: 0 }; });
  try {
    const snap = await getDocs(query(users, where("createdAt", ">=", Timestamp.fromMillis(days[0].t)), limit(3000)));
    snap.docs.forEach((d) => {
      const t = millis(d.data().createdAt);
      const i = Math.floor((t - days[0].t) / DAY);
      if (i >= 0 && i < 30) days[i].n += 1;
    });
  } catch { /* chart is optional */ }
  return { total, today, week, month, posts, communities, online, active24h, restricted, openReports, days };
}
