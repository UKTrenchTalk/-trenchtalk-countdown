// TC-49: on-device account vault for 1-click account switching.
// Each saved sign-in is encrypted with AES-GCM (256-bit) using a NON-EXTRACTABLE CryptoKey that lives only in
// IndexedDB: the raw key bytes can never be read back out by script, and nothing sensitive ever touches
// localStorage (which only holds the public account list: uid, email, name, @username, avatar).
// Works on web and in the Capacitor Android WebView (secure https origin, IndexedDB + Web Crypto available).
const DB_NAME = "tt-account-vault";
const DB_VERSION = 1;
const KEY_STORE = "keys";
const CRED_STORE = "creds";
const KEY_ID = "device-key-v1";

const supported = () => typeof indexedDB !== "undefined" && typeof crypto !== "undefined" && !!crypto.subtle;

let dbPromise = null;
function openDb() {
  if (!supported()) return Promise.reject(new Error("vault-unsupported"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE);
        if (!db.objectStoreNames.contains(CRED_STORE)) db.createObjectStore(CRED_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("vault-blocked"));
    }).catch((error) => { dbPromise = null; throw error; });
  }
  return dbPromise;
}

function run(store, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

let keyPromise = null;
function deviceKey() {
  if (!keyPromise) {
    keyPromise = (async () => {
      const existing = await run(KEY_STORE, "readonly", (s) => s.get(KEY_ID));
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await run(KEY_STORE, "readwrite", (s) => s.put(key, KEY_ID));
      return key;
    })().catch((error) => { keyPromise = null; throw error; });
  }
  return keyPromise;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
// The uid is bound in as additional authenticated data, so a blob can't be swapped onto another account.
const aad = (uid) => enc.encode(`tt-account:${uid}`);

/** Encrypt and store an email/password sign-in for `uid`. Resolves false if the device can't store it. */
export async function saveCredential(uid, email, password) {
  if (!uid || !email || !password || !supported()) return false;
  try {
    const key = await deviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(uid) }, key, enc.encode(JSON.stringify({ e: email, p: password })));
    await run(CRED_STORE, "readwrite", (s) => s.put({ v: 1, iv, data, savedAt: Date.now() }, uid));
    notify();
    return true;
  } catch (error) {
    console.warn("Account vault: could not save sign-in", error?.name || error);
    return false;
  }
}

/** Decrypt the saved sign-in for `uid`, or null when none is saved / it can't be read. */
export async function loadCredential(uid) {
  if (!uid || !supported()) return null;
  try {
    const row = await run(CRED_STORE, "readonly", (s) => s.get(uid));
    if (!row?.data || !row?.iv) return null;
    const key = await deviceKey();
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: row.iv, additionalData: aad(uid) }, key, row.data);
    const parsed = JSON.parse(dec.decode(plain));
    return parsed?.e && parsed?.p ? { email: parsed.e, password: parsed.p } : null;
  } catch {
    return null;
  }
}

/** Delete the saved sign-in for `uid`. */
export async function forgetCredential(uid) {
  if (!uid || !supported()) return;
  try { await run(CRED_STORE, "readwrite", (s) => s.delete(uid)); notify(); } catch { /* ignore */ }
}

/** uids that have an encrypted sign-in saved on this device. */
export async function savedCredentialUids() {
  if (!supported()) return [];
  try { return (await run(CRED_STORE, "readonly", (s) => s.getAllKeys())) || []; } catch { return []; }
}

const listeners = new Set();
function notify() { listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } }); }
/** Subscribe to vault changes (save / forget). Returns an unsubscribe function. */
export function onVaultChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
