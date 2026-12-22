// WalletConnect v2 (Reown) QR connect: scan with Phantom, Solflare, MetaMask or Trust on your phone.
// Works in the Windows desktop app and any browser (no extension needed). Non-custodial: the phone
// wallet signs; we only hold the public address + WalletConnect's own session in localStorage.
import "./polyfills.js";
import { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import {
  BaseMessageSignerWalletAdapter, WalletReadyState,
  WalletConnectionError, WalletNotConnectedError, WalletSignTransactionError, WalletSignMessageError
} from "@solana/wallet-adapter-base";
import { b58encode, b58decode } from "./deeplinkWallets.js";

export const WC_WALLET_NAME = "WalletConnect (QR)";
export const WC_PROJECT_ID = (import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || "").trim();
export const wcConfigured = () => !!WC_PROJECT_ID;
export const WC_MISSING_NOTE = "WalletConnect Project ID not configured yet — add VITE_WALLETCONNECT_PROJECT_ID in Cloudflare Pages.";
const SOL_CHAIN = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

let providerPromise = null;
async function getProvider() {
  if (!WC_PROJECT_ID) throw new Error(WC_MISSING_NOTE);
  if (!providerPromise) {
    providerPromise = import("@walletconnect/universal-provider").then(({ UniversalProvider }) => UniversalProvider.init({
      projectId: WC_PROJECT_ID,
      metadata: { name: "TrenchTalk", description: "TrenchTalk — Solana & Crypto Community", url: "https://www.trenchtalk.live", icons: ["https://www.trenchtalk.live/favicon.ico"] }
    })).catch(err => { providerPromise = null; throw err; });
  }
  return providerPromise;
}

const parseAccount = (acc) => { const p = String(acc || "").split(":"); return p.length >= 3 ? { chain: `${p[0]}:${p[1]}`, address: p.slice(2).join(":") } : null; };
export function sessionAddresses(session) {
  const sol = parseAccount(session?.namespaces?.solana?.accounts?.[0]);
  const evm = parseAccount(session?.namespaces?.eip155?.accounts?.[0]);
  return { solana: sol?.address || "", evm: evm?.address || "" };
}

/** Existing (restored) WalletConnect session, or null. Never shows a QR. */
export async function wcRestore() {
  if (!WC_PROJECT_ID) return null;
  try { const p = await getProvider(); return p.session || null; } catch { return null; }
}

/** Start a pairing. onUri(uri) fires with the WalletConnect URI to render as a QR. Resolves with the session. */
export async function wcConnect(onUri) {
  const provider = await getProvider();
  if (provider.session) return provider.session;
  const onDisplay = (uri) => onUri?.(uri);
  provider.on("display_uri", onDisplay);
  try {
    const session = await provider.connect({
      optionalNamespaces: {
        solana: { chains: [SOL_CHAIN], methods: ["solana_signTransaction", "solana_signAndSendTransaction", "solana_signMessage"], events: [] },
        eip155: { chains: ["eip155:1"], methods: ["eth_sendTransaction", "personal_sign"], events: ["accountsChanged", "chainChanged"] }
      }
    });
    return session || provider.session;
  } finally { provider.removeListener?.("display_uri", onDisplay); }
}

export async function wcDisconnect() {
  try { const p = await getProvider(); if (p.session) await p.disconnect(); } catch { /* already gone */ }
}

const isVersioned = (tx) => "version" in tx;
const serializeTx = (tx) => Buffer.from(isVersioned(tx) ? tx.serialize() : tx.serialize({ requireAllSignatures: false, verifySignatures: false })).toString("base64");

export class WalletConnectAdapter extends BaseMessageSignerWalletAdapter {
  constructor() {
    super();
    this.name = WC_WALLET_NAME;
    this.url = "https://walletconnect.network";
    this.icon = "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="12" fill="#1f5134"/><path fill="none" stroke="#fff" stroke-width="2.4" d="M9 9h8v8H9zM23 9h8v8h-8zM9 23h8v8H9zM23 23h3v3h-3zM28 28h3v3h-3zM23 28h2v3h-2z"/></svg>');
    this.supportedTransactionVersions = new Set(["legacy", 0]);
    this._publicKey = null;
  }
  get publicKey() { return this._publicKey; }
  get connecting() { return false; }
  get readyState() { return wcConfigured() ? WalletReadyState.Loadable : WalletReadyState.Unsupported; }

  async autoConnect() { if (this.connected) { this.emit("connect", this._publicKey); return; } const s = await wcRestore(); if (s && sessionAddresses(s).solana) await this.connect(); }

  async connect() {
    if (this.connected) return;
    const session = await wcRestore();
    const address = sessionAddresses(session).solana;
    if (!address) throw new WalletConnectionError("Scan the QR code with a Solana wallet first.");
    try { this._publicKey = new PublicKey(address); } catch (e) { throw new WalletConnectionError("Wallet returned an invalid address.", e); }
    this.emit("connect", this._publicKey);
  }

  async disconnect() { this._publicKey = null; await wcDisconnect(); this.emit("disconnect"); }

  async _request(method, params) { const p = await getProvider(); return p.request({ method, params }, SOL_CHAIN); }

  async signTransaction(tx) {
    if (!this._publicKey) throw new WalletNotConnectedError();
    try {
      const res = await this._request("solana_signTransaction", { transaction: serializeTx(tx) });
      if (res?.transaction) {
        const raw = Buffer.from(res.transaction, "base64");
        return isVersioned(tx) ? VersionedTransaction.deserialize(raw) : Transaction.from(raw);
      }
      if (res?.signature) {
        const sig = b58decode(res.signature);
        if (isVersioned(tx)) {
          const idx = tx.message.staticAccountKeys.findIndex(k => k.equals(this._publicKey));
          if (idx < 0) throw new Error("Wallet is not a signer of this transaction.");
          tx.signatures[idx] = sig;
        } else tx.addSignature(this._publicKey, Buffer.from(sig));
        return tx;
      }
      throw new Error("Wallet returned no signature.");
    } catch (err) { throw new WalletSignTransactionError(err?.message || "cancelled", err); }
  }

  /** WalletConnect solana_signAndSendTransaction: the wallet broadcasts. Returns the base58 signature. */
  async signAndSendTransaction(tx) {
    if (!this._publicKey) throw new WalletNotConnectedError();
    try {
      const res = await this._request("solana_signAndSendTransaction", { transaction: serializeTx(tx) });
      if (!res?.signature) throw new Error("Wallet returned no signature.");
      return res.signature;
    } catch (err) { throw new WalletSignTransactionError(err?.message || "cancelled", err); }
  }

  async signMessage(message) {
    if (!this._publicKey) throw new WalletNotConnectedError();
    try {
      const res = await this._request("solana_signMessage", { message: b58encode(message), pubkey: this._publicKey.toBase58() });
      return b58decode(res.signature);
    } catch (err) { throw new WalletSignMessageError(err?.message || "cancelled", err); }
  }
}
