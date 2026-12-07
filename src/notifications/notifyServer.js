// out16: ask /api/notify to push to another user. The server re-reads the Firestore doc that our write just created
// and builds the text itself, so we only send what happened (kind) and where (ref).
import { auth } from "../firebase.js";

export async function pushFor(kind, targetUid, ref = undefined) {
  try {
    const user = auth.currentUser;
    if (!user || !targetUid || (kind !== "test" && targetUid === user.uid)) return null;
    if (kind !== "test") try { window.dispatchEvent(new Event("tt:engaged")); } catch { /* lets the pop-up ask at a good moment */ }
    const res = await fetch("/api/notify", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ kind, targetUid, ...(ref ? { ref } : {}) }) });
    return await res.json().catch(() => null);
  } catch (error) { console.warn("Push request failed:", error?.message || error); return null; }
}
export const sendTestPush = () => pushFor("test", auth.currentUser?.uid);
