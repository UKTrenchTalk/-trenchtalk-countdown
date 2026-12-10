// out31: connect mobile wallet APPS (Phantom, Solflare, Backpack) without a browser extension.
//
// Phone browsers and the TrenchTalk Android/Windows apps have no injected wallet, so the old
// connect sheet could only send people off to the wallet's own in-app browser. This adapter
// speaks the wallets' official "universal link" protocol instead (docs.phantom.com/phantom-deeplinks):
//   1. we make a throwaway x25519 encryption keypair (NOT a wallet key - it can't sign or move funds),
//   2. open https://phantom.com/ul/v1/connect?... ; the user approves in the wallet app,
//   3. the wallet redirects back to TrenchTalk with the user's PUBLIC address, encrypted to us.
// Sending works the same way with /ul/v1/signTransaction: the wallet app signs, we broadcast.
//
// NON-CUSTODIAL: the user's private key / seed phrase never leaves their wallet app. We only keep
// the public address, the wallet's opaque session token and our own throwaway encryption key,
// in this device's localStorage (never Firestore).
//
// Every return is a fresh page load of /?page=wallet&ttw=... :
//   - phone browser: the wallet opens that https URL in the browser again;
//   - Android app 1.1.3+: the wallet opens trenchtalk://wallet?... and MainActivity loads
//     https://www.trenchtalk.live/?page=wallet&... in the app's WebView (needs the new APK).
import "./polyfills.js";
import nacl from "tweetnacl";
import { PublicKey, Transaction } from "@solana/web3.js";
import {
  BaseSignerWalletAdapter, BaseWalletAdapter, WalletReadyState,
  WalletConnectionError, WalletNotConnectedError, WalletSignTransactionError, WalletSendTransactionError
} from "@solana/wallet-adapter-base";
import { parseAddress } from "./solanaService.js";

/* ------------------------------- base58 (tiny) ------------------------------ */
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58encode(bytes) {
  const digits = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) { carry += digits[i] << 8; digits[i] = carry % 58; carry = (carry / 58) | 0; }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = "";
  for (const byte of bytes) { if (byte === 0) out += "1"; else break; }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}
export function b58decode(text) {
  const bytes = [];
  for (const char of String(text)) {
    let carry = B58.indexOf(char);
    if (carry < 0) throw new Error("Bad base58");
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 0xff; carry >>= 8; }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const char of String(text)) { if (char === "1") bytes.push(0); else break; }
  return Uint8Array.from(bytes.reverse());
}

/* --------------------------------- platform -------------------------------- */
const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent || "");
export const isPhoneUA = () => /Android|iPhone|iPad|iPod/i.test(ua());
/** TrenchTalk Android app version from its user agent ("TrenchTalkApp/1.1.3 (Android)"), or "". */
export function androidAppVersion() {
  const match = ua().match(/TrenchTalkApp\/(\d+(?:\.\d+)*) \(Android\)/);
  if (match) return match[1];
  try { if (window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === "android") return "0"; } catch { /* ignore */ }
  return "";
}
const versionAtLeast = (version, min) => {
  const a = String(version).split(".").map(Number); const b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
  return true;
};
/** The Android app can receive wallet replies from 1.1.3 (trenchtalk://wallet intent filter). */
export const WALLET_RETURN_MIN_ANDROID = "1.1.3";
export function isWindowsApp() {
  try { return window.__TT_NATIVE__ === "windows" || !!(window.__TAURI__ || window.__TAURI_INTERNALS__); } catch { return false; }
}
/** Where wallet apps should send the user back to, or null when this surface can't receive it. */
export function walletReturnTarget() {
  if (typeof window === "undefined") return null;
  const appVersion = androidAppVersion();
  if (appVersion) {
    if (window.__TT_WALLET_RETURN__ === "trenchtalk://wallet" || versionAtLeast(appVersion, WALLET_RETURN_MIN_ANDROID)) {
      return { appUrl: "trenchtalk://app", redirect: (q) => `trenchtalk://wallet?${q}` };
    }
    return null; // older APK: the wallet's reply would land in Chrome, not the app
  }
  if (isWindowsApp()) return null; // no phone wallet apps on Windows
  if (!isPhoneUA()) return null;   // desktop browsers use the extension instead
  const origin = window.location.origin;
  return { appUrl: origin, redirect: (q) => `${origin}/?page=wallet&${q}` };
}

/* ---------------------------------- storage --------------------------------- */
const SESSION_KEY = "tt-wallet-link";      // { provider, publicKey, session, walletKey, dappSecret }
const PENDING_KEY = "tt-wallet-link-pending"; // { provider, kind:"connect"|"sign", dappSecret, at, meta }
const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } };
const write = (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

export const DEEPLINK_PROVIDERS = {
  phantom: { id: "phantom", name: "Phantom", base: "https://phantom.com/ul/v1" },
  solflare: { id: "solflare", name: "Solflare", base: "https://solflare.com/ul/v1" },
  backpack: { id: "backpack", name: "Backpack", base: "https://backpack.app/ul/v1" }
};
export const deeplinkWalletName = (id) => `${DEEPLINK_PROVIDERS[id].name} app`;

function sharedKey(walletKeyB58, dappSecretB58) {
  return nacl.box.before(b58decode(walletKeyB58), b58decode(dappSecretB58));
}
function decryptPayload(dataB58, nonceB58, shared) {
  const opened = nacl.box.open.after(b58decode(dataB58), b58decode(nonceB58), shared);
  if (!opened) throw new Error("Couldn't read the wallet's reply.");
  return JSON.parse(new TextDecoder().decode(opened));
}
function encryptPayload(payload, shared) {
  const nonce = nacl.randomBytes(24);
  const box = nacl.box.after(new TextEncoder().encode(JSON.stringify(payload)), nonce, shared);
  return [b58encode(nonce), b58encode(box)];
}

/* ------------------------------ return handling ----------------------------- */
// Runs once when the wallet module loads (the wallet page). Reads the wallet's reply from the URL,
// stores the result, and removes every reply parameter from the address bar and history.
let returnResult = null; // { kind:"connect"|"sign", provider, ok, error?, signed?, meta? }
export function takeReturnResult() { const result = returnResult; returnResult = null; return result; }
export function peekReturnResult() { return returnResult; }

function consumeReturn() {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const kind = params.get("ttw");
  if (kind !== "connect" && kind !== "sign") return;
  const providerId = params.get("ttp");
  const pending = read(PENDING_KEY);
  try {
    const clean = new URL(window.location.href);
    [...clean.searchParams.keys()].forEach(key => { if (key !== "page") clean.searchParams.delete(key); });
    window.history.replaceState(window.history.state, "", clean.pathname + (clean.search || "") + clean.hash);
  } catch { /* ignore */ }
  if (!DEEPLINK_PROVIDERS[providerId] || !pending || pending.provider !== providerId || pending.kind !== kind || Date.now() - pending.at > 15 * 60_000) {
    if (pending && Date.now() - pending.at > 15 * 60_000) write(PENDING_KEY, null);
    returnResult = { kind, provider: providerId, ok: false, error: "That wallet reply was out of date. Try again." };
    return;
  }
  write(PENDING_KEY, null);
  if (params.get("errorCode")) {
    const message = params.get("errorMessage") || "";
    returnResult = { kind, provider: providerId, ok: false, error: /reject|cancel|denied|4001/i.test(message + params.get("errorCode")) ? "You cancelled it in your wallet." : (message.slice(0, 160) || "The wallet couldn't finish that.") };
    return;
  }
  try {
    if (kind === "connect") {
      let walletKey = "";
      for (const [key, value] of params) { if (key.endsWith("_encryption_public_key") && key !== "dapp_encryption_public_key") walletKey = value; }
      if (!walletKey) throw new Error("The wallet didn't send its key back.");
      const data = decryptPayload(params.get("data"), params.get("nonce"), sharedKey(walletKey, pending.dappSecret));
      const address = parseAddress(data.public_key);
      if (!address || !data.session) throw new Error("The wallet sent an invalid address.");
      write(SESSION_KEY, { provider: providerId, publicKey: address.toBase58(), session: data.session, walletKey, dappSecret: pending.dappSecret });
      write("tt-wallet-name", deeplinkWalletName(providerId)); // WalletProvider's selected wallet (JSON string)
      returnResult = { kind, provider: providerId, ok: true };
    } else {
      const link = read(SESSION_KEY);
      if (!link || link.provider !== providerId) throw new Error("This wallet isn't connected any more.");
      const data = decryptPayload(params.get("data"), params.get("nonce"), sharedKey(link.walletKey, link.dappSecret));
      const raw = b58decode(data.transaction);
      const tx = Transaction.from(raw);
      if (!tx.feePayer || tx.feePayer.toBase58() !== link.publicKey) throw new Error("The wallet signed a different transaction.");
      if (pending.meta?.message && Buffer.from(tx.serializeMessage()).toString("base64") !== pending.meta.message) throw new Error("The wallet changed the transaction, so it wasn't sent.");
      returnResult = { kind, provider: providerId, ok: true, signed: raw, meta: pending.meta || {} };
    }
  } catch (err) {
    returnResult = { kind, provider: providerId, ok: false, error: String(err?.message || err).slice(0, 160) };
  }
}
consumeReturn();

/* --------------------------------- adapters --------------------------------- */
function waitForReturn(onCancel) {
  // The page normally reloads with the wallet's reply. If the user comes back without one
  // (switched apps, pressed back), stop waiting so the UI isn't stuck on "Connecting…".
  return new Promise((_, reject) => {
    let hiddenOnce = false;
    const started = Date.now();
    const onVisible = () => {
      if (document.visibilityState === "hidden") { hiddenOnce = true; return; }
      if (!hiddenOnce && Date.now() - started < 2500) return;
      window.setTimeout(() => {
        document.removeEventListener("visibilitychange", onVisible);
        onCancel?.();
        reject(new Error("cancelled"));
      }, 1200);
    };
    document.addEventListener("visibilitychange", onVisible);
    // Never opened (no wallet app and the browser stayed here): give up after 45s.
    window.setTimeout(() => { if (!hiddenOnce) { document.removeEventListener("visibilitychange", onVisible); onCancel?.(); reject(new Error("cancelled")); } }, 45_000);
  });
}

export class DeeplinkWalletAdapter extends BaseSignerWalletAdapter {
  constructor(providerId) {
    super();
    this.provider = DEEPLINK_PROVIDERS[providerId];
    this.name = deeplinkWalletName(providerId);
    this.url = this.provider.base.replace(/\/ul\/v1$/, "");
    this.icon = ""; // the connect sheet draws the brand colour badge
    this.supportedTransactionVersions = null; // legacy transactions only (all TrenchTalk sends are legacy)
    this._publicKey = null;
    this._connecting = false;
    this._pending = null;
    const link = read(SESSION_KEY);
    if (link?.provider === providerId) { try { this._publicKey = new PublicKey(link.publicKey); } catch { /* ignore */ } }
  }
  get publicKey() { return this._publicKey; }
  get connecting() { return this._connecting; }
  get readyState() { return walletReturnTarget() ? WalletReadyState.Loadable : WalletReadyState.Unsupported; }

  async autoConnect() {
    // Only restore an existing session on page load; never bounce the user to the wallet app unasked.
    const link = read(SESSION_KEY);
    if (link?.provider === this.provider.id) await this.connect();
  }

  async connect() {
    if (this.connected) { this.emit("connect", this._publicKey); return; }
    const link = read(SESSION_KEY);
    if (link?.provider === this.provider.id) {
      try { this._publicKey = new PublicKey(link.publicKey); } catch { write(SESSION_KEY, null); throw new WalletConnectionError("Saved wallet session was invalid."); }
      this.emit("connect", this._publicKey);
      return;
    }
    if (this._pending) return this._pending;
    const target = walletReturnTarget();
    if (!target) throw new WalletConnectionError("Wallet apps can't send you back to this version of TrenchTalk.");
    const keys = nacl.box.keyPair();
    write(PENDING_KEY, { provider: this.provider.id, kind: "connect", dappSecret: b58encode(keys.secretKey), at: Date.now() });
    const query = new URLSearchParams({
      app_url: target.appUrl,
      dapp_encryption_public_key: b58encode(keys.publicKey),
      redirect_link: target.redirect(`ttw=connect&ttp=${this.provider.id}`),
      cluster: "mainnet-beta"
    });
    this._connecting = true;
    this._pending = waitForReturn(() => { this._connecting = false; this._pending = null; });
    window.location.assign(`${this.provider.base}/connect?${query}`);
    try { return await this._pending; }
    catch (err) {
      // The wallet may have sent the reply to another tab (phone browsers often open a new one).
      const done = read(SESSION_KEY);
      if (done?.provider === this.provider.id) {
        try { this._publicKey = new PublicKey(done.publicKey); this.emit("connect", this._publicKey); return; } catch { /* fall through */ }
      }
      throw new WalletConnectionError(err?.message || "cancelled", err);
    }
  }

  async disconnect() {
    write(SESSION_KEY, null);
    this._publicKey = null;
    this.emit("disconnect");
  }

  async signTransaction(transaction) {
    const link = read(SESSION_KEY);
    if (!this._publicKey || !link || link.provider !== this.provider.id) throw new WalletNotConnectedError();
    const target = walletReturnTarget();
    if (!target) throw new WalletSignTransactionError("This version of TrenchTalk can't receive the signed transaction.");
    try {
      const serialized = transaction.serialize({ requireAllSignatures: false, verifySignatures: false });
      const shared = sharedKey(link.walletKey, link.dappSecret);
      const [nonce, payload] = encryptPayload({ transaction: b58encode(serialized), session: link.session }, shared);
      const meta = { ...(this._sendMeta || {}), message: Buffer.from(transaction.serializeMessage()).toString("base64") };
      write(PENDING_KEY, { provider: this.provider.id, kind: "sign", dappSecret: link.dappSecret, at: Date.now(), meta });
      const query = new URLSearchParams({
        dapp_encryption_public_key: b58encode(nacl.box.keyPair.fromSecretKey(b58decode(link.dappSecret)).publicKey),
        nonce, payload,
        redirect_link: target.redirect(`ttw=sign&ttp=${this.provider.id}`)
      });
      window.location.assign(`${this.provider.base}/signTransaction?${query}`);
    } catch (err) {
      throw new WalletSignTransactionError(err?.message, err);
    }
    // The signed transaction arrives with the next page load (see consumeReturn / WalletHome).
    await waitForReturn();
    throw new WalletSignTransactionError("cancelled");
  }

  /** Optional label shown when the send resumes after the wallet app returns. */
  setSendMeta(meta) { this._sendMeta = meta; }
}

/* ------------------------------- watch-only -------------------------------- */
const WATCH_KEY = "tt-wallet-watch"; // public address only
export const WATCH_WALLET_NAME = "Watch-only address";
export const readWatchAddress = () => { const v = read(WATCH_KEY); return typeof v === "string" ? v : ""; };
export const saveWatchAddress = (address) => write(WATCH_KEY, address || null);

const WATCH_ICON = "data:image/svg+xml;base64," + (typeof btoa === "function" ? btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="12" fill="#1f5134"/><path d="M8 20s4.5-8 12-8 12 8 12 8-4.5 8-12 8S8 20 8 20z" fill="none" stroke="#d6ff6b" stroke-width="2.4" stroke-linejoin="round"/><circle cx="20" cy="20" r="4" fill="#d6ff6b"/></svg>') : "");

/** Track any Solana address read-only: balances and history, no signing. Works on every device. */
export class WatchOnlyAdapter extends BaseWalletAdapter {
  constructor() {
    super();
    this.name = WATCH_WALLET_NAME;
    this.url = "https://www.trenchtalk.live";
    this.icon = WATCH_ICON;
    this.supportedTransactionVersions = null;
    this._publicKey = null;
    this.watchOnly = true;
  }
  get publicKey() { return this._publicKey; }
  get connecting() { return false; }
  get readyState() { return WalletReadyState.Loadable; }
  async connect() {
    const address = parseAddress(readWatchAddress());
    if (!address) throw new WalletConnectionError("Add a valid Solana address first.");
    this._publicKey = address;
    this.emit("connect", address);
  }
  async disconnect() { saveWatchAddress(""); this._publicKey = null; this.emit("disconnect"); }
  async sendTransaction() { throw new WalletSendTransactionError("This is a watch-only address. Connect a wallet app to send."); }
}
