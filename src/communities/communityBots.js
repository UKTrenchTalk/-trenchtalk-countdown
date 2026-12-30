// Built-in TrenchTalk Community Bots & Slash Command Engine.
// Supports Welcome Bot, Security/AutoMod Bot, Alpha/Price Bot, Poll & Raid Bot, and Help Bot.
import {
  collection, doc, getDocs, limit, orderBy, query, serverTimestamp, where, writeBatch
} from "firebase/firestore";
import { db } from "../firebase.js";
import { addRateStamp } from "../security/rateStamp.js";
import {
  deletePost, listMembers, removeMember, setTimeoutFor, updateCommunitySettings
} from "./communityService.js";
import { channelTree, normalizeCommunity } from "./permissions.js";
import {
  createAlphaCall, createPoll, createRaid, fetchDexToken
} from "./communityV2Service.js";

export const DEFAULT_BOTS = {
  welcome: {
    enabled: true,
    message: "Welcome {user} to {community}! Check /rules and drop your best alpha.",
  },
  automod: {
    enabled: true,
    antiSpam: true,
    scamLinkFilter: true,
    badWordFilter: false,
    badWords: [],
    slowmodeSec: 0,
  },
  alpha: { enabled: true },
  pollRaid: { enabled: true },
  help: { enabled: true },
};

export function resolveBotsConfig(community) {
  const raw = community?.bots || {};
  return {
    welcome: { ...DEFAULT_BOTS.welcome, ...(raw.welcome || {}) },
    automod: { ...DEFAULT_BOTS.automod, ...(raw.automod || {}) },
    alpha: { ...DEFAULT_BOTS.alpha, ...(raw.alpha || {}) },
    pollRaid: { ...DEFAULT_BOTS.pollRaid, ...(raw.pollRaid || {}) },
    help: { ...DEFAULT_BOTS.help, ...(raw.help || {}) },
  };
}

export const SLASH_COMMANDS = [
  { cmd: "/price", args: "<ticker or CA>", desc: "Live DexScreener price, mcap, 24h change & liquidity", bot: "alpha", modOnly: false },
  { cmd: "/ca", args: "<solana_address>", desc: "Inspect a Solana contract address with live metrics", bot: "alpha", modOnly: false },
  { cmd: "/call", args: "<CA> [note]", desc: "Log an Alpha Call to the community PnL leaderboard", bot: "alpha", modOnly: false },
  { cmd: "/poll", args: '"Question" | Opt 1 | Opt 2', desc: "Post an interactive live-voting poll card", bot: "pollRaid", modOnly: false },
  { cmd: "/raid", args: "<x_url> [target]", desc: "Launch a coordinated Raid card with live engage counter", bot: "pollRaid", modOnly: false },
  { cmd: "/rules", args: "", desc: "Post the community rules in chat", bot: "automod", modOnly: false },
  { cmd: "/help", args: "", desc: "List all enabled TrenchTalk bot commands", bot: "help", modOnly: false },
  { cmd: "/welcome", args: "<message>", desc: "Update the Welcome Bot message ({user}, {community})", bot: "welcome", modOnly: true },
  { cmd: "/warn", args: "@user [reason]", desc: "Issue a formal Security Bot warning", bot: "automod", modOnly: true },
  { cmd: "/mute", args: "@user [mins]", desc: "Timeout / mute a member (default 10m)", bot: "automod", modOnly: true },
  { cmd: "/kick", args: "@user", desc: "Kick a member from the community", bot: "automod", modOnly: true },
  { cmd: "/ban", args: "@user [reason]", desc: "Ban a member from the community", bot: "automod", modOnly: true },
  { cmd: "/clear", args: "<n>", desc: "Delete the last N messages in this room (max 20)", bot: "automod", modOnly: true },
];

export function enabledSlashCommands(community, isMod = false) {
  const cfg = resolveBotsConfig(community);
  return SLASH_COMMANDS.filter(item => {
    if (item.modOnly && !isMod) return false;
    return cfg[item.bot]?.enabled !== false;
  });
}

const SCAM_LINK_RE = /(free-?airdrop|claim-?sol|drainer|seed-?phrase|wallet-?sync|connect-?claim|t\.me\/[+][^\s]+|bit\.ly\/|tinyurl\.com\/)/i;
const DEFAULT_BAD_WORDS = ["scammer", "rugpuller"];

export function checkAutoMod(text, community, recentTimestamps = []) {
  const cfg = resolveBotsConfig(community).automod;
  if (!cfg.enabled) return { ok: true };
  const s = String(text || "");

  if (cfg.antiSpam) {
    const now = Date.now();
    const recent = recentTimestamps.filter(t => now - t < 6000);
    if (recent.length >= 4) {
      return { ok: false, reason: "AutoMod: Slow down — anti-spam protection triggered." };
    }
    if (/(.)\1{14,}/.test(s)) {
      return { ok: false, reason: "AutoMod: Repeated character spam blocked." };
    }
  }

  if (cfg.slowmodeSec > 0 && recentTimestamps.length > 0) {
    const last = recentTimestamps[recentTimestamps.length - 1];
    const wait = Math.ceil((cfg.slowmodeSec * 1000 - (Date.now() - last)) / 1000);
    if (wait > 0) {
      return { ok: false, reason: `AutoMod Slowmode: Wait ${wait}s before sending another message.` };
    }
  }

  if (cfg.scamLinkFilter && SCAM_LINK_RE.test(s)) {
    return { ok: false, reason: "AutoMod Security: Suspicious or phishing link blocked." };
  }

  if (cfg.badWordFilter) {
    const words = (Array.isArray(cfg.badWords) && cfg.badWords.length ? cfg.badWords : DEFAULT_BAD_WORDS)
      .map(w => String(w || "").trim().toLowerCase()).filter(Boolean);
    const lower = s.toLowerCase();
    const hit = words.find(w => lower.includes(w));
    if (hit) {
      return { ok: false, reason: "AutoMod: Message blocked by community word filter." };
    }
  }

  return { ok: true };
}

async function postBotMessage(user, communityId, channel, text, botData) {
  const payload = {
    authorUid: user.uid,
    channel,
    title: "",
    text: String(text || "").slice(0, 2000),
    imageUrls: [],
    coinMint: botData?.address && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(botData.address) ? botData.address : "",
    likeCount: 0,
    replyCount: 0,
    pinned: false,
    createdAt: serverTimestamp(),
    botData,
  };
  const batch = writeBatch(db);
  addRateStamp(batch, db, user.uid, "cpost");
  batch.set(doc(collection(db, "communities", communityId, "posts")), payload);
  await batch.commit();
}

/**
 * Where the Welcome Bot posts. Owner-configured room (bots.welcome.channelId) if it still exists and is a
 * text room; otherwise #general; otherwise the first text room in the sidebar's display order
 * (category position, then room position, then id) so it never depends on Firestore map key order.
 */
export function welcomeChannelId(community) {
  const struct = normalizeCommunity(community);
  const channels = struct.channels || {};
  const isText = (id) => Boolean(id) && channels[id] && (channels[id].type || "text") === "text";
  const configured = resolveBotsConfig(community).welcome.channelId;
  if (isText(configured)) return configured;
  if (isText("general")) return "general";
  for (const group of channelTree(struct)) {
    const hit = group.channels.find(([id, ch]) => (ch.type || "text") === "text");
    if (hit) return hit[0];
  }
  return "general";
}

export async function postWelcomeMessage(community, user, profile) {
  const cfg = resolveBotsConfig(community).welcome;
  if (!cfg.enabled) return;
  const firstChannel = welcomeChannelId(community);
  const who = profile?.username ? `@${profile.username}` : (profile?.displayName || user?.displayName || "trencher");
  const msg = (cfg.message || DEFAULT_BOTS.welcome.message)
    .replace(/\{user\}/gi, who)
    .replace(/\{community\}/gi, community.name || `c/${community.id}`);
  try {
    await postBotMessage(user, community.id, firstChannel, msg, {
      kind: "welcome",
      botName: "Welcome Bot",
      message: msg,
    });
  } catch { /* non-blocking if channel is read-only */ }
}

async function findMemberByHandle(communityId, handleRaw) {
  const target = String(handleRaw || "").replace(/^@/, "").trim().toLowerCase();
  if (!target) return null;
  const page = await listMembers(communityId);
  const members = page?.items || [];
  // Look up matching publicProfiles
  const { getDoc, doc } = await import("firebase/firestore");
  for (const m of members) {
    const uid = m.uid || m.id;
    if (uid.toLowerCase() === target) return { uid, member: m, label: uid };
    try {
      const p = await getDoc(doc(db, "publicProfiles", uid));
      if (p.exists()) {
        const d = p.data();
        const u = String(d.username || "").toLowerCase();
        const n = String(d.displayName || "").toLowerCase();
        if (u === target || n === target) return { uid, member: m, label: d.username ? `@${d.username}` : (d.displayName || uid) };
      }
    } catch { /* ignore */ }
  }
  return null;
}

export function formatUsdCompact(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  if (v > 0) return `$${v.toPrecision(4)}`;
  return "$0";
}

export async function executeSlashCommand({ text, community, channelId, user, profile, canMod, canManageCommunity }) {
  const trimmed = String(text || "").trim();
  if (!trimmed.startsWith("/")) return { handled: false };

  const spaceIdx = trimmed.indexOf(" ");
  const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const rest = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();
  const cfg = resolveBotsConfig(community);

  if (cmd === "/help") {
    if (!cfg.help.enabled) return { handled: true, error: "Help Bot is disabled in this community." };
    const cmds = enabledSlashCommands(community, canMod);
    const lines = cmds.map(c => `${c.cmd}${c.args ? " " + c.args : ""} — ${c.desc}`);
    await postBotMessage(user, community.id, channelId, `Bot Commands:\n${lines.join("\n")}`, {
      kind: "help",
      botName: "Help Bot",
      commands: cmds.map(c => ({ cmd: c.cmd, args: c.args, desc: c.desc })),
    });
    return { handled: true };
  }

  if (cmd === "/rules") {
    const rulesText = community.rulesText?.trim() || "1. Be respectful to fellow trenchers.\n2. No scam links, wallet drainers, or spam.\n3. DYOR — calls are not financial advice.";
    await postBotMessage(user, community.id, channelId, `Community Rules:\n${rulesText}`, {
      kind: "rules",
      botName: "Security Bot",
      rulesText,
    });
    return { handled: true };
  }

  if (cmd === "/price" || cmd === "/ca") {
    if (!cfg.alpha.enabled) return { handled: true, error: "Alpha / Price Bot is disabled in this community." };
    if (!rest) return { handled: true, error: `Usage: ${cmd} <ticker or contract address>` };
    const token = await fetchDexToken(rest.split(/\s+/)[0]);
    if (!token) return { handled: true, error: `Couldn't find "${rest}" on DexScreener.` };
    const sign = token.change24h >= 0 ? "+" : "";
    const summary = `$${token.symbol} (${token.name}) · ${formatUsdCompact(token.priceUsd)} (${sign}${token.change24h.toFixed(1)}% 24h) · MCap ${formatUsdCompact(token.mcap)} · Liq ${formatUsdCompact(token.liquidityUsd)}`;
    await postBotMessage(user, community.id, channelId, summary, {
      kind: "price",
      botName: "Alpha Bot",
      ...token,
    });
    return { handled: true };
  }

  if (cmd === "/call") {
    if (!cfg.alpha.enabled) return { handled: true, error: "Alpha / Price Bot is disabled in this community." };
    const parts = rest.split(/\s+/);
    const ca = parts[0];
    const note = parts.slice(1).join(" ");
    if (!ca) return { handled: true, error: "Usage: /call <contract_address_or_ticker> [note]" };
    const { id: callId, token } = await createAlphaCall(user, community.id, { ca, note });
    const summary = `Alpha Call: $${token.symbol} at ${formatUsdCompact(token.mcap)} MCap (${formatUsdCompact(token.priceUsd)})${note ? " — " + note : ""}`;
    await postBotMessage(user, community.id, channelId, summary, {
      kind: "alpha_call",
      botName: "Alpha Bot",
      callId,
      note,
      ...token,
    });
    return { handled: true };
  }

  if (cmd === "/poll") {
    if (!cfg.pollRaid.enabled) return { handled: true, error: "Poll & Raid Bot is disabled in this community." };
    const parts = rest.split("|").map(s => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    if (parts.length < 3) return { handled: true, error: 'Usage: /poll "Question" | Option 1 | Option 2' };
    const [question, ...options] = parts;
    const pollId = await createPoll(user, community.id, { question, options });
    await postBotMessage(user, community.id, channelId, `Poll: ${question}`, {
      kind: "poll",
      botName: "Poll Bot",
      pollId,
      question,
      options: options.slice(0, 6),
    });
    return { handled: true };
  }

  if (cmd === "/raid") {
    if (!cfg.pollRaid.enabled) return { handled: true, error: "Poll & Raid Bot is disabled in this community." };
    const parts = rest.split(/\s+/).filter(Boolean);
    const url = parts[0];
    const target = Number(parts[1]) || 25;
    const note = parts.slice(parts[1] && !Number.isNaN(Number(parts[1])) ? 2 : 1).join(" ");
    if (!url || !/^https?:\/\//i.test(url)) return { handled: true, error: "Usage: /raid <https://x.com/...> [target]" };
    const raidId = await createRaid(user, community.id, { url, target, note, skipGeneral: channelId === "general" });
    await postBotMessage(user, community.id, channelId, `Raid started: ${url} (Target: ${target})`, {
      kind: "raid",
      botName: "Raid Bot",
      raidId,
      url,
      target,
      note,
    });
    return { handled: true };
  }

  if (cmd === "/welcome") {
    if (!canManageCommunity) return { handled: true, error: "Only owners/admins can update the Welcome Bot message." };
    if (!rest) return { handled: true, error: "Usage: /welcome Welcome {user} to {community}!" };
    const nextBots = { ...resolveBotsConfig(community), welcome: { ...cfg.welcome, enabled: true, message: rest.slice(0, 400) } };
    await updateCommunitySettings(user, community.id, {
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
      bots: nextBots,
    });
    await postBotMessage(user, community.id, channelId, `Welcome message updated: "${rest.slice(0, 400)}"`, {
      kind: "security",
      botName: "Welcome Bot",
      title: "Welcome Message Updated",
      detail: rest.slice(0, 400),
    });
    return { handled: true };
  }

  if (cmd === "/warn" || cmd === "/mute" || cmd === "/kick" || cmd === "/ban") {
    if (!canMod) return { handled: true, error: "You need moderator permissions to use moderation commands." };
    const [targetHandle, ...extra] = rest.split(/\s+/).filter(Boolean);
    if (!targetHandle) return { handled: true, error: `Usage: ${cmd} @username [reason/minutes]` };
    const found = await findMemberByHandle(community.id, targetHandle);
    if (!found) return { handled: true, error: `Member "${targetHandle}" not found in this community.` };
    const reason = extra.join(" ").trim();

    if (cmd === "/warn") {
      await postBotMessage(user, community.id, channelId, `Warning issued to ${found.label}${reason ? ": " + reason : ""}`, {
        kind: "security",
        botName: "Security Bot",
        title: `Warning · ${found.label}`,
        detail: reason || "Please follow community rules.",
      });
      return { handled: true };
    }
    if (cmd === "/mute") {
      const mins = Math.max(1, Math.min(10080, Number(extra[0]) || 10));
      await setTimeoutFor(user, community.id, found.uid, mins * 60);
      await postBotMessage(user, community.id, channelId, `${found.label} was muted for ${mins}m.`, {
        kind: "security",
        botName: "Security Bot",
        title: `Muted · ${found.label}`,
        detail: `Timed out for ${mins} minute${mins === 1 ? "" : "s"}.`,
      });
      return { handled: true };
    }
    if (cmd === "/kick") {
      await removeMember(user, community.id, found.uid);
      await postBotMessage(user, community.id, channelId, `${found.label} was kicked from the community.`, {
        kind: "security",
        botName: "Security Bot",
        title: `Kicked · ${found.label}`,
        detail: reason || "Removed by moderator.",
      });
      return { handled: true };
    }
    if (cmd === "/ban") {
      await removeMember(user, community.id, found.uid, { ban: true, reason: reason || "Banned via /ban" });
      await postBotMessage(user, community.id, channelId, `${found.label} was banned from the community.`, {
        kind: "security",
        botName: "Security Bot",
        title: `Banned · ${found.label}`,
        detail: reason || "Banned by moderator.",
      });
      return { handled: true };
    }
  }

  if (cmd === "/clear") {
    if (!canMod) return { handled: true, error: "You need moderator permissions to use /clear." };
    const n = Math.max(1, Math.min(20, Number(rest) || 5));
    const snap = await getDocs(query(
      collection(db, "communities", community.id, "posts"),
      where("channel", "==", channelId),
      orderBy("createdAt", "desc"),
      limit(n)
    ));
    let deleted = 0;
    for (const d of snap.docs) {
      try { await deletePost(community.id, d.id, user, d.data()); deleted++; } catch { /* skip */ }
    }
    await postBotMessage(user, community.id, channelId, `Cleared ${deleted} recent message${deleted === 1 ? "" : "s"}.`, {
      kind: "security",
      botName: "Security Bot",
      title: "Room Cleaned",
      detail: `Removed ${deleted} recent message${deleted === 1 ? "" : "s"}.`,
    });
    return { handled: true };
  }

  return { handled: true, error: `Unknown command "${cmd}". Type /help to see available commands.` };
}
