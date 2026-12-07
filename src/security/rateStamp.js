// out13: server-side cooldown stamps. Every throttled write (follow, friend request,
// community post, DM) is batched with users/{uid}/rate/{kind} = { at: serverTimestamp() }.
// firestore.rules only accepts the write when that stamp moved forward by the minimum gap.
import { doc, serverTimestamp } from "firebase/firestore";

export function addRateStamp(batch, db, uid, kind) {
  batch.set(doc(db, "users", uid, "rate", kind), { at: serverTimestamp() });
  return batch;
}
/** A denied write caused by the cooldown reads as "permission-denied". */
export const cooldownMessage = (what = "doing that") => `Slow down a little — wait a second before ${what} again.`;
