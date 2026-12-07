// Profile → Communities tab. Shows the communities a member has joined
// (private ones only on your own profile).
import { useEffect, useState } from "react";
import { listMyCommunities } from "./communityService.js";
import { CommunityIcon } from "./CommunityIcon.jsx";

export default function JoinedCommunities({ uid, own = false, onOpen }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    let live = true;
    setList(null);
    listMyCommunities(uid).then(items => { if (live) setList(own ? items : items.filter(item => item.visibility !== "private")); }).catch(() => { if (live) setList([]); });
    return () => { live = false; };
  }, [uid, own]);
  if (list === null) return <div className="tt-profile-communities is-loading" aria-busy="true" />;
  if (!list.length) return (
    <div className="tt-profile-empty"><span>◈</span><h2>No communities yet</h2><p>{own ? "Communities you join will appear here." : "Communities this member joins will appear here."}</p>{own && <button type="button" onClick={() => onOpen?.(null)}>Browse communities</button>}</div>
  );
  return (
    <div className="tt-profile-communities">
      {list.map(community => (
        <button type="button" key={community.id} className="tt-profile-community" onClick={() => onOpen?.(community.id)}>
          <CommunityIcon community={community} size={42} />
          <span><strong>{community.name}</strong><small>c/{community.id} · {(community.memberCount || 0).toLocaleString()} members</small></span>
        </button>
      ))}
    </div>
  );
}
