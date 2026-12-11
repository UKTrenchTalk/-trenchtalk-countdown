// tt31: minimal monochrome room marks (replaces cartoon emoji / "#" glyphs in the Communities rooms UI).
// A room's mark is stored in the existing channel `icon` field as "@key" (<= 8 chars, so every old
// client/rule keeps working). Old emoji icons are ignored when drawing; names get leading emoji stripped.
const P = {
  hash: <><path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4V5z" /></>,
  mega: <><path d="M3 10v4h3l7 4V6L6 10H3z" /><path d="M17 9a4 4 0 0 1 0 6" /></>,
  chart: <><path d="M4 20V4M4 20h16" /><path d="m8 15 4-4 3 3 5-6" /></>,
  flame: <><path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z" /></>,
  spark: <><path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3" /></>,
  coins: <><ellipse cx="9" cy="8" rx="5" ry="3" /><path d="M4 8v4c0 1.7 2.2 3 5 3s5-1.3 5-3V8" /><path d="M14 12c3 0 6 1 6 3v3c0 1.7-2.7 3-6 3-1.8 0-3.4-.4-4.5-1" /></>,
  rocket: <><path d="M12 3c3 2 5 5 5 9l-2 3H9l-2-3c0-4 2-7 5-9z" /><circle cx="12" cy="10" r="1.5" /><path d="M9 15l-2 4 3-1M15 15l2 4-3-1" /></>,
  shield: <><path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3z" /></>,
  image: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="m4 18 5-5 4 4 3-3 4 4" /></>,
  wrench: <><path d="M14 6a4 4 0 0 0 5 5l-9 9a2.1 2.1 0 0 1-3-3l9-9a4 4 0 0 0-2-2z" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2z" /></>,
  bolt: <><path d="M13 3 5 13h6l-1 8 8-10h-6l1-8z" /></>,
  book: <><path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z" /><path d="M5 17a3 3 0 0 1 3-3h10" /></>,
  star: <><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.100L12 17l-5.4 2.9 1-6.100L3.2 9.500l6.1-.9L12 3z" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2z" /><path d="M10 21h4" /></>,
  trophy: <><path d="M8 4h8v6a4 4 0 0 1-8 0V4z" /><path d="M8 6H4v2a3 3 0 0 0 4 3M16 6h4v2a3 3 0 0 1-4 3M12 14v4M8 21h8" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5a3.5 3.5 0 0 1 0 6.500M17 14c2.5.6 4 2.8 4 6" /></>
};
export const ROOM_ICON_KEYS = ["chat", "mega", "chart", "flame", "spark", "coins", "rocket", "shield", "image", "wrench", "compass", "bolt", "book", "star", "bell", "trophy", "lock", "users"];
const BY_NAME = [[/announce|news|update/, "mega"], [/general|chat|lounge|talk/, "chat"], [/rule|info|faq|guide/, "book"], [/road ?map|plan/, "compass"], [/media|image|pics?|art|gallery/, "image"],
  [/meme|fun|jokes?|shitpost/, "spark"], [/alpha|call|chart|trade|trading|signal/, "chart"], [/welcome|start|intro/, "star"], [/support|help|mod|admin/, "shield"], [/launch|ape|gem|moon/, "rocket"], [/vip|team|dev/, "users"]];
/** Leading emoji / separators stripped for display only (stored names are untouched). */
export const cleanRoomName = (name = "") => String(name).replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\u20E3\s|｜\-–—_•·:]+/u, "") || String(name);
export function roomIconKey(channel) {
  const raw = channel?.icon || "";
  if (raw.startsWith("@") && P[raw.slice(1)]) return raw.slice(1);
  const n = cleanRoomName(channel?.name).toLowerCase();
  const hit = BY_NAME.find(([re]) => re.test(n));
  if (hit) return hit[1];
  return channel?.type === "announcement" ? "mega" : channel?.type === "forum" ? "chat" : "hash";
}
export function RoomMark({ channel, size = 15, className = "" }) {
  if (channel?.iconUrl) return <img className={`tt31-mark is-img ${className}`} src={channel.iconUrl} alt="" width={size} height={size} />;
  return <svg className={`tt31-mark ${className}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[roomIconKey(channel)]}</svg>;
}
export function RoomIconPicker({ icon = "", onChange, label = "Room icon" }) {
  const cur = icon.startsWith("@") ? icon.slice(1) : "";
  return (
    <div className="tt-cm-field tt31-picker">
      <span>{label}</span>
      <div className="tt31-picker-grid" role="radiogroup" aria-label={label}>
        <button type="button" role="radio" aria-checked={!cur} className={`tt31-pick ${!cur ? "is-on" : ""}`} title="Automatic" onClick={() => onChange({ icon: "", iconUrl: "" })}>Auto</button>
        {ROOM_ICON_KEYS.map(key => <button key={key} type="button" role="radio" aria-checked={cur === key} aria-label={key} title={key} className={`tt31-pick ${cur === key ? "is-on" : ""}`} onClick={() => onChange({ icon: `@${key}`, iconUrl: "" })}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[key]}</svg></button>)}
      </div>
    </div>
  );
}
