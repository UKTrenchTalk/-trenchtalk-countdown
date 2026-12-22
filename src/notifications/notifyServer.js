// out16: ask /api/notify to push to another user. The server re-reads the Firestore doc that our write just created
// and builds the text itself, so we only send what happened (kind) and where (ref).
// TC-103: transient failures (network, 5xx, 429, or the Firestore doc not visible to the server yet) are retried
// instead of being dropped silently. Each attempt waits for the write to be readable server-side.
import { auth } from "../firebase.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_DELAYS = [1500, 5000, 15000];

async function post(user, payload) {
  const res = await fetch("/api/notify", { method: "POST", keepalive: true,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(payload) });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

export async function pushFor(kind, targetUid, ref = undefined) {
  try {
    const user = auth.currentUser;
    if (!user || !targetUid || (kind !== "test" && targetUid === user.uid)) return null;
    if (kind !== "test") try { window.dispatchEvent(new Event("tt:engaged")); } catch { /* lets the pop-up ask at a good moment */ }
    const payload = { kind, targetUid, ...(ref ? { ref } : {}) };
    let last = null;
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt += 1) {
      if (attempt) await sleep(RETRY_DELAYS[attempt - 1]);
      try {
        const { status, data } = await post(user, payload);
        last = data;
        if (status === 200) {
          // The source doc wasn't readable yet (clock skew / replication delay): try again shortly.
          const waiting = data?.skipped && ["no-message", "no-notification", "no-follow", "no-request", "no-friend"].includes(data.skipped);
          if (!waiting || attempt === RETRY_DELAYS.length) return data;
          continue;
        }
        if (status < 500 && status !== 429 && status !== 401) return data;   // permanent client error
      } catch (error) { last = null; void error; }
    }
    return last;
  } catch (error) { console.warn("Push request failed:", error?.message || error); return null; }
}
export const sendTestPush = () => pushFor("test", auth.currentUser?.uid);

/** TC-103: tell the server to run its unacknowledged-notification check (it runs at most once a minute overall). */
export async function pingSweep() {
  try {
    const user = auth.currentUser;
    if (!user) return;
    await post(user, { action: "sweep" });
  } catch { /* ignore */ }
}
