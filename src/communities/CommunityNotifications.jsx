// Community likes/replies in the Notifications page (users/{uid}/notifications).
import { UserAvatar, UserName } from "../profiles/liveProfiles.jsx";
import "./communitiesShared.css";
import { mentionTitle, mentionWhere, requestOpenMention } from "../mentions/mentionService.js"; // TC-54
import "../mentions/mentions.css";

function ago(value) {
  const ms = value?.toMillis ? value.toMillis() : Date.now();
  const diff = Date.now() - ms;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export default function CommunityNotifications({ items, onOpenCommunity, onOpenPost, onOpenProfile, onDismiss }) {
  return items.map(item => {
    if (item.type === "everyone") {
      // TC-147: @everyone ping (broadcast record on the community, not a per-user notification doc).
      const go = () => requestOpenMention({ ...item, type: "mention", surface: "community" });
      return (
        <article key={item.id} className={`tt-notification-card is-community is-mention ${item.read ? "" : "is-unread"}`} role="button" tabIndex={0}
          onClick={go} onKeyDown={e => { if (e.key === "Enter") go(); }}>
          <UserAvatar uid={item.fromUid} size={44} onClick={e => { e?.stopPropagation?.(); onOpenProfile(item.fromUid); }} />
          <div className="tt-notif-copy">
            <span><b>@everyone</b> in c/{item.communityId}{item.channelName ? ` · #${item.channelName}` : ""}</span>
            {item.text && <em>“{item.text}”</em>}
            <small>{ago(item.createdAt)}</small>
          </div>
          <button type="button" className="tt-notif-go" onClick={e => { e.stopPropagation(); go(); }}>Go to chat</button>
        </article>
      );
    }
    if (item.type === "mention") {
      // TC-54: "{user} mentioned you" with a button straight to that coin chat / room / DM.
      const go = () => requestOpenMention(item);
      return (
        <article key={item.id} className={`tt-notification-card is-community is-mention ${item.read ? "" : "is-unread"}`} role="button" tabIndex={0}
          onClick={go} onKeyDown={e => { if (e.key === "Enter") go(); }}>
          <UserAvatar uid={item.fromUid} size={44} onClick={e => { e?.stopPropagation?.(); onOpenProfile(item.fromUid); }} />
          <div className="tt-notif-copy">
            <span><b>{mentionTitle(item)}</b> {mentionWhere(item)}</span>
            {item.text && <em>“{item.text}”</em>}
            <small>{ago(item.createdAt)}</small>
          </div>
          <button type="button" className="tt-notif-go" onClick={e => { e.stopPropagation(); go(); }}>{item.surface === "post" ? "View post" : "Go to chat"}</button>
          <button type="button" className="tt-notif-dismiss" aria-label="Dismiss notification" onClick={e => { e.stopPropagation(); onDismiss(item.id); }}>×</button>
        </article>
      );
    }
    // out20: post_like / post_reply come from the home feed (no community).
    const isPost = item.type === "post_like" || item.type === "post_reply";
    const reply = item.type === "community_reply" || item.type === "post_reply";
    const go = () => (isPost ? onOpenPost?.(item.postId) : onOpenCommunity(item.communityId, item.postId));
    return (
      <article key={item.id} className={`tt-notification-card is-community ${isPost ? "is-post" : ""} ${item.read ? "" : "is-unread"}`} role="button" tabIndex={0}
        onClick={go} onKeyDown={e => { if (e.key === "Enter") go(); }}>
        <UserAvatar uid={item.fromUid} size={44} onClick={() => onOpenProfile(item.fromUid)} />
        <div className="tt-notif-copy">
          <span><UserName uid={item.fromUid} onClick={() => onOpenProfile(item.fromUid)} /> {reply ? (item.type === "post_reply" && item.replyToId ? "replied to your comment" : "replied to your post") : "liked your post"}{!isPost && <> in <b>c/{item.communityId}</b></>}</span>
          {item.text && <em>{reply ? `“${item.text}”` : item.text}</em>}
          <small>{ago(item.createdAt)}</small>
        </div>
        <span className="tt-notif-kind" aria-hidden="true">{reply ? "💬" : "❤️"}</span>
        <button type="button" className="tt-notif-dismiss" aria-label="Dismiss notification" onClick={e => { e.stopPropagation(); onDismiss(item.id); }}>×</button>
      </article>
    );
  });
}
