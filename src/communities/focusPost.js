// out21: "open this exact post" hand-off from notifications to CommunityView.
let pending = null;
export function setFocusPost(communityId, postId) {
  pending = communityId && postId && /^[A-Za-z0-9_-]{1,64}$/.test(String(postId)) ? { communityId, postId: String(postId), at: Date.now() } : null;
  if (pending && typeof window !== "undefined") setTimeout(() => window.dispatchEvent(new CustomEvent("tt-focus-post")), 0);
}
export function takeFocusPost(communityId) {
  if (!pending || pending.communityId !== communityId || Date.now() - pending.at > 60000) return null;
  return pending.postId;
}
export function clearFocusPost(postId) {
  if (pending && pending.postId === postId) pending = null;
}
/** Scrolls to a rendered post (chat row or forum card) and flashes it; retries while it loads. */
export function revealPost(postId, tries = 24) {
  const el = document.getElementById(`tt-msg-${postId}`) || document.getElementById(`tt-cmpost-${postId}`);
  if (el) {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("is-flash", "tt-focus-post");
    setTimeout(() => el.classList.remove("is-flash"), 2200);
    setTimeout(() => el.classList.remove("tt-focus-post"), 3200);
    return;
  }
  if (tries > 0) setTimeout(() => revealPost(postId, tries - 1), 250);
}
