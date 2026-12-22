// TC-102: Incognito Mode.
// The flag lives on publicProfiles/{uid}.incognitoMode so every client (Explore, member lists,
// profile pages, chat presence) can respect it. The owner writes it from Settings → Data & Privacy.
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../firebase.js";

export const isIncognito = (profile) => profile?.incognitoMode === true;

/** Hide incognito accounts from discovery lists (Explore → People, @mention picker...). */
export const withoutIncognito = (rows) => (rows || []).filter((row) => !isIncognito(row));

export async function setIncognitoMode(uid, on) {
  if (!uid) return;
  await setDoc(doc(db, "publicProfiles", uid), { incognitoMode: Boolean(on), updatedAt: serverTimestamp() }, { merge: true });
}

/** Ask Settings to open straight on the Data & Privacy section (used by the "Incognito" pill). */
export function openPrivacySettings() {
  try { sessionStorage.setItem("tt-settings-section", "privacy"); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent("tt:open-privacy-settings"));
}
