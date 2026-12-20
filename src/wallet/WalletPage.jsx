// TrenchTalk wallet: connect a Solana wallet (extension, wallet app or watch-only address), see balances, send.
// out31: wallet apps connect by universal link on phones and the Android app (deeplinkWallets.js),
// more wallets are listed, and any address can be added read-only (works in the Windows app too).
// Non-custodial: the user's own wallet signs everything. We never ask for or
// store private keys or seed phrases, and nothing is written to Firestore.
import "./polyfills.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import Icon from "../components/Icon.jsx";
import WalletMark, { hasWalletMark } from "./WalletMarks.jsx";
import { openExternal, copyText } from "../native/openExternal.js";
import {
  RPC_URL, USING_PUBLIC_RPC, LAMPORTS_PER_SOL, parseAddress, shortAddress, toBaseUnits, fromBaseUnits,
  loadPortfolio, loadActivity, buildTransfer, estimateSolFee, clearPriceCache,
  solscanTx, solscanAccount, solscanToken
} from "./solanaService.js";
import {
  DeeplinkWalletAdapter, WatchOnlyAdapter, DEEPLINK_PROVIDERS, WATCH_WALLET_NAME, deeplinkWalletName,
  walletReturnTarget, androidAppVersion, isWindowsApp, isPhoneUA, saveWatchAddress, takeReturnResult, WALLET_RETURN_MIN_ANDROID
} from "./deeplinkWallets.js";
import { WalletConnectAdapter, WC_WALLET_NAME } from "./walletConnect.js";
import QRCode from "qrcode";
import WalletConnectQr, { QrIcon } from "./WalletConnectQr.jsx";
import {
  clearLinkedWallet,
  createWalletLinkSession,
  getCachedLinkedWallet,
  saveLinkedWallet,
  subscribeLinkedWallet,
  subscribeWalletLinkSession,
} from "./walletBridgeService.js";
import {
  claimChatTransfer,
  formatAssetAmount,
  subscribeUserChatTransfers,
} from "./chatTransferService.js";
import TxSignBridgeModal from "./TxSignBridgeModal.jsx";
import "./Wallet.css";

// Solana wallets we list by name. `match` = prefixes of the wallet-standard name the wallet
// registers when installed (desktop extension or the wallet's own in-app browser).
// `browse` opens TrenchTalk inside that wallet app's browser on phones (it then connects in one tap).
// `app` = wallet supports the encrypted connect universal link (connects and returns to TrenchTalk).
const KNOWN_WALLETS = [
  {
    name: "Phantom", colour: "#ab9ff2", match: ["phantom"], app: "phantom", install: "https://phantom.com/download",
    browse: (url) => `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`
  },
  {
    name: "Solflare", colour: "#fc7227", match: ["solflare"], app: "solflare", install: "https://solflare.com/download",
    browse: (url) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`
  },
  {
    name: "Backpack", colour: "#e33e3f", match: ["backpack"], app: "backpack", install: "https://backpack.app/download",
    browse: (url) => `https://backpack.app/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`
  },
  {
    name: "MetaMask", colour: "#f6851b", match: ["metamask"], install: "https://metamask.io/download",
    browse: (url) => `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, "")}`
  },
  {
    name: "Coinbase Wallet", colour: "#0052ff", match: ["coinbase"], install: "https://www.coinbase.com/wallet/downloads",
    browse: (url) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`
  },
  {
    name: "Trust Wallet", colour: "#0500ff", match: ["trust"], install: "https://trustwallet.com/download",
    browse: (url) => `https://link.trustwallet.com/open_url?coin_id=501&url=${encodeURIComponent(url)}`
  },
  {
    name: "OKX Wallet", colour: "#111111", match: ["okx"], install: "https://web3.okx.com/download",
    browse: (url) => `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`)}`
  }
];
const knownFor = (adapterName = "") => {
  const name = adapterName.toLowerCase();
  return KNOWN_WALLETS.find(item => item.match.some(prefix => name.startsWith(prefix)));
};
const OUR_ADAPTERS = new Set([WATCH_WALLET_NAME, WC_WALLET_NAME, ...Object.keys(DEEPLINK_PROVIDERS).map(deeplinkWalletName)]);
const MWA_NAME = "Mobile Wallet Adapter";
const isPhone = () => isPhoneUA();
const usd = (value) => {
  const number = Number(value) || 0;
  if (number > 0 && number < 0.01) return "<$0.01";
  return number.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });
};
const amountText = (value, max = 6) => {
  const number = Number(value) || 0;
  if (number === 0) return "0";
  if (number < 0.000001) return "<0.000001";
  return number.toLocaleString(undefined, { maximumFractionDigits: number >= 1000 ? 2 : max });
};
const timeAgo = (ms) => {
  if (!ms) return "Pending";
  const seconds = Math.max(1, Math.round((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const friendlyError = (error) => {
  const text = String(error?.message || error || "");
  if (/reject|denied|cancel|declined/i.test(text)) return "You cancelled it in your wallet.";
  if (/429|Too many requests/i.test(text)) return "The Solana network is busy (rate limited). Try again in a moment.";
  if (/403|forbidden/i.test(text)) return "The Solana RPC refused the request. Add your own RPC URL (see setup).";
  if (/insufficient|0x1\b/i.test(text)) return "Not enough balance to cover this and the network fee.";
  if (/simulation failed/i.test(text)) return "The network rejected it before sending (often not enough SOL for the amount and fee). Nothing was sent.";
  if (/blockhash|expired/i.test(text)) return "The transaction expired before it was confirmed. Nothing was sent; try again.";
  return text.slice(0, 180) || "Something went wrong.";
};

// "Hide balances": blurs every amount/value in the wallet UI. Persisted in
// localStorage and synced across the page + Send sheet via a window event.
// Blurred values never reveal on tap/hover; only the eye toggle shows them.
const HIDE_KEY = "tt-wallet-hide-balances";
const HIDE_EVENT = "tt-wallet-hide-balances";
const readHidden = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };
function useHideBalances() {
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => {
    const sync = () => setHidden(readHidden());
    window.addEventListener(HIDE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(HIDE_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const toggle = useCallback(() => {
    const next = !readHidden();
    try { localStorage.setItem(HIDE_KEY, next ? "1" : "0"); } catch { /* private mode */ }
    setHidden(next);
    window.dispatchEvent(new Event(HIDE_EVENT));
  }, []);
  return [hidden, toggle];
}
function Secret({ hidden, children, className = "" }) {
  return <span className={`tt-wallet-secret ${hidden ? "is-hidden" : ""} ${className}`} aria-hidden={hidden || undefined}>{children}{hidden && <span className="tt-wallet-sr">hidden</span>}</span>;
}
function EyeIcon({ off }) {
  return off
    ? <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18" /><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c5.5 0 9 5.5 9.6 7a13 13 0 0 1-3 4.1M6.6 6.6A13.4 13.4 0 0 0 2.4 12c.6 1.5 4.1 7 9.6 7 1.8 0 3.4-.6 4.8-1.4" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>
    : <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.4 12C3 10.5 6.5 5 12 5s9 5.5 9.6 7c-.6 1.5-4.1 7-9.6 7s-9-5.5-9.6-7z" /><circle cx="12" cy="12" r="3" /></svg>;
}

function TokenLogo({ asset, size = 40 }) {
  const [broken, setBroken] = useState(false);
  if (asset?.logo && !broken) {
    return <img className="tt-wallet-logo" src={asset.logo} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} style={{ width: size, height: size }} />;
  }
  return <span className="tt-wallet-logo is-fallback" style={{ width: size, height: size }}>{(asset?.symbol || "?").slice(0, 3)}</span>;
}

function WalletBadge({ wallet, known, size = 40 }) {
  if (known && hasWalletMark(known.name)) return <WalletMark name={known.name} size={size} />;
  const icon = wallet?.adapter?.icon;
  if (icon) return <img className="tt-wallet-brand" src={icon} alt="" style={{ width: size, height: size }} />;
  return <span className="tt-wallet-brand is-fallback" style={{ width: size, height: size, background: known?.colour }}>{(known?.name || wallet?.adapter?.name || "?")[0]}</span>;
}

function Sheet({ title, onClose, children, labelledBy }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="tt-wallet-sheet-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="tt-wallet-sheet" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        <header className="tt-wallet-sheet-head">
          <h2 id={labelledBy}>{title}</h2>
          <button type="button" className="tt-wallet-icon-button" onClick={onClose} aria-label="Close"><Icon name="close" size={20} /></button>
        </header>
        <div className="tt-wallet-sheet-body">{children}</div>
      </section>
    </div>
  );
}

/* ---------------------------------- Connect --------------------------------- */

function WatchForm({ onDone }) {
  const { select, wallet, connect } = useWallet();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const submit = (event) => {
    event.preventDefault();
    const address = parseAddress(value.trim());
    if (!address) { setError("That isn't a valid Solana address."); return; }
    saveWatchAddress(address.toBase58());
    if (wallet?.adapter.name === WATCH_WALLET_NAME) connect().catch(() => {});
    else select(WATCH_WALLET_NAME);
    onDone();
  };
  return (
    <form className="tt-wallet-watch" onSubmit={submit}>
      <label className="tt-wallet-field">
        <span>Watch an address (view only)</span>
        <div className="tt-wallet-watch-row">
          <input value={value} onChange={(event) => { setValue(event.target.value); setError(""); }} placeholder="Paste a Solana address" autoComplete="off" autoCapitalize="off" spellCheck="false" />
          <button type="submit" className="tt-wallet-secondary" disabled={!value.trim()}>Add</button>
        </div>
      </label>
      {error && <p className="tt-wallet-error" role="alert">{error}</p>}
      <small className="tt-wallet-hint">Shows balances and activity for any public address. Sending needs a connected wallet. Only paste a public address, never a seed phrase or private key.</small>
    </form>
  );
}

function PickRow({ known, wallet, label, sub, onClick, href, self }) {
  const content = (
    <>
      <WalletBadge wallet={wallet} known={known} />
      <span className="tt-wallet-pick-text"><strong>{label}</strong><small>{sub}</small></span>
      <Icon name="chevron" size={18} />
    </>
  );
  if (href) return <a className={`tt-wallet-pick ${wallet ? "" : "is-missing"}`} href={href} target={self ? "_self" : "_blank"} rel="noreferrer">{content}</a>;
  return <button type="button" className="tt-wallet-pick" onClick={onClick}>{content}</button>;
}

function OpenInBrowserCard({ url }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const say = (text) => { setStatus(text); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setStatus(""), 3500); };
  const open = async () => {
    setBusy(true);
    const result = await openExternal(url);
    setBusy(false);
    say(result === "opened" ? "Opening your browser…" : result === "copied" ? "Couldn't open it here, so the link is copied. Paste it in your browser." : `Couldn't open or copy it. Go to ${url}`);
  };
  const copy = async () => say((await copyText(url)) ? "Link copied" : "Couldn't copy the link");
  return (
    <div className="tt-wallet-callout">
      <span className="tt-wallet-callout-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3Z" /></svg></span>
      <div className="tt-wallet-callout-body">
        <strong>Using a browser extension?</strong>
        <p>Wallet extensions only run in a web browser. Open this page there to connect Phantom, Solflare, Backpack or MetaMask.</p>
        <div className="tt-wallet-callout-actions">
          <button type="button" className="tt-wallet-pill" onClick={open} disabled={busy}>Open in browser ↗</button>
          <button type="button" className="tt-wallet-pill-ghost" onClick={copy} aria-label="Copy link" title="Copy link">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></svg>
          </button>
        </div>
        <p className="tt-wallet-callout-status" role="status" aria-live="polite">{status}</p>
      </div>
    </div>
  );
}

function BridgeConnectBox({ uid, onLinked }) {
  const [session, setSession] = useState(null);
  const [qrUrl, setQrUrl] = useState("");
  const [status, setStatus] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!uid) return undefined;
    let alive = true;
    let unsub = () => {};
    (async () => {
      try {
        const s = await createWalletLinkSession(uid);
        if (!alive) return;
        setSession(s);
        const qr = await QRCode.toDataURL(s.phantomQrUrl, { margin: 2, width: 204 });
        if (alive) setQrUrl(qr);
        unsub = subscribeWalletLinkSession(s.sessionId, (doc) => {
          if (alive && doc?.status === "connected" && doc.address) {
            onLinked?.({ address: doc.address, provider: doc.provider || "Phantom" });
          }
        });
      } catch (e) {
        if (alive) setStatus(e?.message || "Could not start wallet link session.");
      }
    })();
    return () => { alive = false; unsub(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const openBrowser = async () => {
    if (!session?.bridgeUrl) return;
    const res = await openExternal(session.bridgeUrl);
    if (res === "copied") setStatus("Link copied — paste it into Chrome/Edge where Phantom is installed.");
    else if (res === "opened") setStatus("Opening your browser… approve in Phantom and this page updates automatically.");
  };

  const copyLink = async () => {
    if (!session?.bridgeUrl) return;
    if (await copyText(session.bridgeUrl)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="tt-wallet-bridge-box">
      <div className="tt-wallet-bridge-head">
        <strong>Connect Phantom / Solflare / Backpack</strong>
        <p>Approve in your browser extension or scan with your phone's normal camera to open Phantom directly.</p>
      </div>
      <button type="button" className="tt-wallet-primary" onClick={openBrowser} disabled={!session} style={{ width: "100%" }}>
        Open in Browser (Phantom / Solflare / Backpack) ↗
      </button>
      <div className="tt-wallet-bridge-qr">
        {qrUrl ? (
          <img src={qrUrl} alt="Scan with phone camera to open Phantom" width={192} height={192} />
        ) : (
          <div style={{ height: 192, display: "grid", placeItems: "center" }}><span className="tt-wallet-spinner" /></div>
        )}
        <small>Scan with your phone's normal camera → opens Phantom</small>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="tt-wallet-secondary" onClick={copyLink} disabled={!session} style={{ flex: 1 }}>
          {copied ? "Bridge link copied ✓" : "Copy bridge link"}
        </button>
      </div>
      {status && <p className="tt-wallet-muted" style={{ margin: 0, fontSize: "0.78rem" }} role="status">{status}</p>}
    </div>
  );
}

function ConnectSheet({ uid, onClose, onBridgeLinked }) {
  const { wallets, select, wallet: current, connect } = useWallet();
  const phone = isPhone();
  const appVersion = androidAppVersion();
  const inAndroidApp = !!appVersion;
  const inWindowsApp = isWindowsApp();
  const returnTarget = walletReturnTarget();
  const pageUrl = typeof window !== "undefined" ? `${window.location.origin}/?page=wallet` : "";
  const ready = (item) => item.readyState === WalletReadyState.Installed || item.readyState === WalletReadyState.Loadable;
  const detected = wallets.filter(item => ready(item) && !OUR_ADAPTERS.has(item.adapter.name) && !(item.adapter.name === MWA_NAME && inAndroidApp));
  const detectedKnown = new Set(detected.map(item => knownFor(item.adapter.name)?.name).filter(Boolean));
  const deeplinkRows = returnTarget
    ? KNOWN_WALLETS.filter(known => known.app && !detectedKnown.has(known.name)).map(known => ({ known, wallet: wallets.find(item => item.adapter.name === deeplinkWalletName(known.app)) })).filter(row => row.wallet)
    : [];
  const otherRows = KNOWN_WALLETS.filter(known => !detectedKnown.has(known.name) && !deeplinkRows.some(row => row.known === known));

  const choose = (name) => {
    if (current?.adapter.name === name) connect().catch(() => {});
    else select(name);
    onClose();
  };
  const [qrView, setQrView] = useState(false);
  const [showBridge, setShowBridge] = useState(inWindowsApp || detected.length === 0);

  if (qrView) {
    return (
      <Sheet title="WalletConnect QR" onClose={onClose} labelledBy="tt-wallet-connect-title">
        <WalletConnectQr onBack={() => setQrView(false)} onConnected={() => choose(WC_WALLET_NAME)} />
      </Sheet>
    );
  }

  return (
    <Sheet title="Connect a wallet" onClose={onClose} labelledBy="tt-wallet-connect-title">
      <p className="tt-wallet-muted">Your connected Solana address syncs across every browser, phone, and the PC app.</p>

      {uid && showBridge && (
        <BridgeConnectBox
          uid={uid}
          onLinked={(w) => { onBridgeLinked?.(w); onClose(); }}
        />
      )}

      {detected.length > 0 && (
        <>
          <h3 className="tt-wallet-section">Desktop extensions</h3>
          <div className="tt-wallet-picker">
            {detected.map(wallet => {
              const known = knownFor(wallet.adapter.name);
              const mwa = wallet.adapter.name === MWA_NAME;
              return <PickRow key={wallet.adapter.name} wallet={wallet} known={known} label={mwa ? "Other Android wallet" : wallet.adapter.name} sub={mwa ? "Any wallet app that supports Mobile Wallet Adapter" : "Detected"} onClick={() => choose(wallet.adapter.name)} />;
            })}
          </div>
        </>
      )}

      {deeplinkRows.length > 0 && (
        <>
          <h3 className="tt-wallet-section">Connect with your wallet app</h3>
          <div className="tt-wallet-picker">
            {deeplinkRows.map(({ known, wallet }) => (
              <PickRow key={known.name} known={known} label={known.name} sub="Approve in the app, then you're sent straight back" onClick={() => choose(wallet.adapter.name)} />
            ))}
          </div>
        </>
      )}

      <div className="tt-wallet-picker" style={{ marginTop: 8 }}>
        {uid && !showBridge && (
          <button type="button" className="tt-wallet-pick" onClick={() => setShowBridge(true)}>
            <span style={{ width: 40, height: 40, display: "grid", placeItems: "center", borderRadius: 12, background: "var(--tt-surface)" }}><QrIcon size={22} /></span>
            <span className="tt-wallet-pick-text"><strong>Phone camera → Phantom / Browser Bridge</strong><small>Scan with normal phone camera or approve in another browser</small></span>
            <Icon name="chevron" size={18} />
          </button>
        )}
        <button type="button" className="tt-wallet-pick" onClick={() => setQrView(true)}>
          <span style={{ width: 40, height: 40, display: "grid", placeItems: "center", borderRadius: 12, background: "var(--tt-surface)" }}><QrIcon size={22} /></span>
          <span className="tt-wallet-pick-text"><strong>WalletConnect QR</strong><small>Scan inside MetaMask, Trust Wallet, or Solflare app — not your phone camera</small></span>
          <Icon name="chevron" size={18} />
        </button>
      </div>

      {inAndroidApp && !returnTarget && (
        <p className="tt-wallet-note">Update the TrenchTalk app ({WALLET_RETURN_MIN_ANDROID} or newer) to connect Phantom, Solflare or Backpack in one tap.</p>
      )}

      {otherRows.length > 0 && !inWindowsApp && (
        <>
          <h3 className="tt-wallet-section">{phone ? "Open TrenchTalk in a wallet app" : "Install a wallet extension"}</h3>
          <div className="tt-wallet-picker">
            {otherRows.map(known => phone && known.browse
              ? <PickRow key={known.name} known={known} label={known.name} sub={`Opens TrenchTalk inside the ${known.name} app`} href={known.browse(pageUrl)} self />
              : <PickRow key={known.name} known={known} label={known.name} sub={phone ? "Get the app" : "Get the extension"} href={known.install} />)}
          </div>
        </>
      )}

      <WatchForm onDone={onClose} />
      <p className="tt-wallet-trust"><Icon name="check" size={13} /> Solana wallets only. TrenchTalk never sees or asks for your private key or seed phrase.</p>
    </Sheet>
  );
}

/* ---------------------------- Resume after wallet --------------------------- */

// The wallet app signed a transfer and sent the user back here (fresh page load). Broadcast it.
function ResumeSheet({ result, onClose, onSent }) {
  const { connection } = useConnection();
  const [step, setStep] = useState(result.ok ? "pending" : "failed");
  const [error, setError] = useState(result.ok ? "" : result.error);
  const [signature, setSignature] = useState("");
  const [bridgeSign, setBridgeSign] = useState(null);
  const started = useRef(false);
  useEffect(() => {
    if (!result.ok || started.current) return;
    started.current = true;
    (async () => {
      try {
        const sig = await connection.sendRawTransaction(result.signed, { skipPreflight: false, maxRetries: 3 });
        setSignature(sig);
        for (let i = 0; i < 40; i++) {
          const { value } = await connection.getSignatureStatuses([sig]);
          const status = value?.[0];
          if (status?.err) throw new Error("The network rejected the transaction.");
          if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) { setStep("done"); onSent?.(); return; }
          await new Promise(resolve => setTimeout(resolve, 1500));
        }
        throw new Error("The transaction expired before it was confirmed. Nothing was sent; try again.");
      } catch (err) { setError(friendlyError(err)); setStep("failed"); }
    })();
  }, [connection, result, onSent]);
  return (
    <Sheet title="Transaction" onClose={step === "pending" ? () => {} : onClose} labelledBy="tt-wallet-resume-title">
      <div className={`tt-wallet-status is-${step}`}>
        <div className="tt-wallet-status-mark">{step === "pending" ? <span className="tt-wallet-spinner" /> : step === "done" ? <Icon name="check" size={30} /> : <Icon name="close" size={30} />}</div>
        <h3>{step === "pending" ? "Sending…" : step === "done" ? "Sent" : "Not sent"}</h3>
        <p>{step === "pending" ? "Your wallet signed it. Waiting for the Solana network to confirm." : step === "done" ? (result.meta?.summary || "Your transfer went through.") : error || "The transaction didn't go through."}</p>
        {signature && <a className="tt-wallet-link" href={solscanTx(signature)} target="_blank" rel="noopener noreferrer">View on Solscan ↗</a>}
        {step !== "pending" && <button type="button" className="tt-wallet-primary" onClick={onClose}>Done</button>}
      </div>
    </Sheet>
  );
}

/* ----------------------------------- Send ----------------------------------- */

function SendSheet({ uid, assets, initialMint, useBridgeSigner, onClose, onSent }) {
  const [hidden] = useHideBalances();
  const { connection } = useConnection();
  const { publicKey, sendTransaction, wallet } = useWallet();
  const [mint, setMint] = useState(initialMint || assets[0]?.mint);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [solFee, setSolFee] = useState(null);
  const [step, setStep] = useState("form"); // form | review | pending | done | failed
  const [review, setReview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signature, setSignature] = useState("");
  const asset = assets.find(item => item.mint === mint) || assets[0];
  const sol = assets.find(item => item.isSol);

  useEffect(() => {
    let live = true;
    estimateSolFee(connection, publicKey).then(fee => { if (live) setSolFee(fee); }).catch(() => { if (live) setSolFee(10000); });
    return () => { live = false; };
  }, [connection, publicKey]);

  const to = parseAddress(recipient);
  const amountRaw = asset ? toBaseUnits(amount, asset.decimals) : null;
  const self = to && publicKey && to.equals(publicKey);
  let problem = "";
  if (recipient && !to) problem = "That isn't a valid Solana address.";
  else if (self) problem = "That's your own address.";
  else if (amount && amountRaw == null) problem = `Use a number with up to ${asset?.decimals} decimal places.`;
  else if (amountRaw != null && amountRaw <= 0n) problem = "Enter an amount above zero.";
  else if (amountRaw != null && asset && amountRaw > asset.raw) problem = `You only have ${amountText(asset.uiAmount)} ${asset.symbol}.`;
  else if (amountRaw != null && asset?.isSol && solFee != null && amountRaw + BigInt(solFee) > asset.raw) problem = "Leave enough SOL for the network fee (use Max).";
  else if (!asset?.isSol && sol && solFee != null && sol.raw < BigInt(solFee)) problem = "You need a little SOL to pay the network fee.";
  const canReview = to && !self && amountRaw != null && amountRaw > 0n && !problem;

  const setMax = () => {
    if (!asset) return;
    if (asset.isSol) {
      const fee = BigInt(solFee ?? 10000);
      const max = asset.raw > fee ? asset.raw - fee : 0n;
      setAmount(fromBaseUnits(max, 9));
    } else {
      setAmount(fromBaseUnits(asset.raw, asset.decimals));
    }
  };

  const goReview = async () => {
    setError(""); setBusy(true);
    try {
      const built = await buildTransfer(connection, { from: publicKey, to, asset, amountRaw });
      const needSol = BigInt(built.fee + built.rentLamports) + (asset.isSol ? amountRaw : 0n);
      if (sol && needSol > sol.raw) throw new Error(built.rentLamports
        ? `The recipient doesn't have a ${asset.symbol} account yet, so this send also costs ${(built.rentLamports / LAMPORTS_PER_SOL).toFixed(5)} SOL to create it. You don't have enough SOL.`
        : "Not enough SOL to cover this and the network fee.");
      setReview(built); setStep("review");
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  };

  const confirmSend = async () => {
    setError(""); setBusy(true);
    let sentSig = "";
    try {
      // Rebuild with a fresh blockhash right before signing.
      const built = await buildTransfer(connection, { from: publicKey, to, asset, amountRaw });
      wallet?.adapter?.setSendMeta?.({ summary: `${amountText(fromBaseUnits(amountRaw, asset.decimals))} ${asset.symbol} sent to ${shortAddress(to.toBase58())}.` });
      const sig = await sendTransaction(built.transaction, connection, { skipPreflight: false, maxRetries: 3 });
      sentSig = sig;
      setSignature(sig); setStep("pending"); setBusy(false);
      const result = await connection.confirmTransaction({ signature: sig, blockhash: built.blockhash, lastValidBlockHeight: built.lastValidBlockHeight }, "confirmed");
      if (result.value?.err) { setError("The network rejected the transaction."); setStep("failed"); }
      else { setStep("done"); onSent?.(); }
    } catch (err) {
      setError(friendlyError(err));
      setStep(sentSig ? "failed" : "review");
      setBusy(false);
    }
  };

  const usdValue = asset && amountRaw != null ? Number(fromBaseUnits(amountRaw, asset.decimals)) * (asset.price || 0) : 0;

  return (
    <Sheet title={step === "review" ? "Check and confirm" : step === "form" ? "Send" : "Transaction"} onClose={onClose} labelledBy="tt-wallet-send-title">
      {step === "form" && (
        <form className="tt-wallet-form" onSubmit={(event) => { event.preventDefault(); if (canReview && !busy) goReview(); }}>
          <label className="tt-wallet-field">
            <span>Asset</span>
            <div className="tt-wallet-asset-select">
              <TokenLogo asset={asset} size={28} />
              <select value={mint} onChange={(event) => { setMint(event.target.value); setAmount(""); }}>
                {assets.map(item => <option key={item.mint} value={item.mint}>{hidden ? item.symbol : `${item.symbol} · ${amountText(item.uiAmount)}`}</option>)}
              </select>
              <Icon name="down" size={16} />
            </div>
          </label>
          <label className="tt-wallet-field">
            <span>To</span>
            <input value={recipient} onChange={(event) => setRecipient(event.target.value.trim())} placeholder="Solana address" autoComplete="off" autoCapitalize="off" spellCheck="false" inputMode="text" />
          </label>
          <label className="tt-wallet-field">
            <span>Amount</span>
            <div className="tt-wallet-amount">
              <input value={amount} onChange={(event) => setAmount(event.target.value.replace(",", "."))} placeholder="0.00" inputMode="decimal" autoComplete="off" />
              <span className="tt-wallet-amount-symbol">{asset?.symbol}</span>
              <button type="button" className="tt-wallet-max" onClick={setMax} title={hidden ? "Use your full balance" : `Max ${amountText(asset?.uiAmount)} ${asset?.symbol || ""}`}>Max</button>
            </div>
            <small className="tt-wallet-hint">
              {asset?.price ? <><Secret hidden={hidden}>≈ {usd(usdValue)}</Secret> · </> : ""}Balance <Secret hidden={hidden}>{amountText(asset?.uiAmount)} {asset?.symbol}</Secret>
              {solFee != null && ` · Fee ≈ ${(solFee / LAMPORTS_PER_SOL).toFixed(6)} SOL`}
            </small>
          </label>
          {(problem || error) && <p className="tt-wallet-error" role="alert">{problem || error}</p>}
          <button type="submit" className="tt-wallet-primary" disabled={!canReview || busy}>{busy ? "Checking…" : "Review"}</button>
        </form>
      )}

      {step === "review" && review && (
        <div className="tt-wallet-review">
          <div className="tt-wallet-review-amount">
            <TokenLogo asset={asset} size={52} />
            <strong>{amountText(fromBaseUnits(amountRaw, asset.decimals), asset.decimals)} {asset.symbol}</strong>
            {asset.price > 0 && <span>≈ {usd(usdValue)}</span>}
          </div>
          <dl className="tt-wallet-review-rows">
            <div><dt>To</dt><dd className="tt-wallet-mono">{to.toBase58()}</dd></div>
            {!asset.isSol && <div><dt>Token</dt><dd><a href={solscanToken(asset.mint)} target="_blank" rel="noopener noreferrer">{asset.name} · {shortAddress(asset.mint)}</a></dd></div>}
            <div><dt>Network fee</dt><dd>{(review.fee / LAMPORTS_PER_SOL).toFixed(6)} SOL</dd></div>
            {review.createsAccount && <div><dt>Account setup</dt><dd>{(review.rentLamports / LAMPORTS_PER_SOL).toFixed(5)} SOL <small>(one-off, creates their {asset.symbol} account)</small></dd></div>}
            <div><dt>From</dt><dd className="tt-wallet-mono">{shortAddress(publicKey?.toBase58(), 6)}</dd></div>
          </dl>
          {review.warnings.map(text => <p key={text} className="tt-wallet-warning">{text}</p>)}
          <p className="tt-wallet-note">Solana transfers can't be reversed. Your wallet will show the same details for you to approve.</p>
          {error && <p className="tt-wallet-error" role="alert">{error}</p>}
          <div className="tt-wallet-actions">
            <button type="button" className="tt-wallet-secondary" onClick={() => { setStep("form"); setError(""); }} disabled={busy}>Back</button>
            <button type="button" className="tt-wallet-primary" onClick={confirmSend} disabled={busy}>{busy ? "Waiting for wallet…" : "Confirm in wallet"}</button>
          </div>
        </div>
      )}

      {(step === "pending" || step === "done" || step === "failed") && (
        <div className={`tt-wallet-status is-${step}`}>
          <div className="tt-wallet-status-mark">{step === "pending" ? <span className="tt-wallet-spinner" /> : step === "done" ? <Icon name="check" size={30} /> : <Icon name="close" size={30} />}</div>
          <h3>{step === "pending" ? "Sending…" : step === "done" ? "Sent" : "Failed"}</h3>
          <p>{step === "pending" ? "Waiting for the Solana network to confirm." : step === "done" ? `${amountText(fromBaseUnits(amountRaw, asset.decimals))} ${asset.symbol} sent to ${shortAddress(to.toBase58())}.` : error || "The transaction didn't go through."}</p>
          {signature && <a className="tt-wallet-link" href={solscanTx(signature)} target="_blank" rel="noopener noreferrer">View on Solscan ↗</a>}
          {step !== "pending" && <button type="button" className="tt-wallet-primary" onClick={onClose}>Done</button>}
        </div>
      )}
    </Sheet>
  );
}

/* ---------------------------------- Receive --------------------------------- */

function ReceiveSheet({ address, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {}
  };
  return (
    <Sheet title="Receive" onClose={onClose} labelledBy="tt-wallet-receive-title">
      <p className="tt-wallet-muted">Send only Solana (SOL) and Solana tokens to this address.</p>
      <div className="tt-wallet-receive-box tt-wallet-mono">{address}</div>
      <div className="tt-wallet-actions">
        <a className="tt-wallet-secondary" href={solscanAccount(address)} target="_blank" rel="noopener noreferrer">Solscan ↗</a>
        <button type="button" className="tt-wallet-primary" onClick={copy}>{copied ? "Copied" : "Copy address"}</button>
      </div>
    </Sheet>
  );
}

/* ---------------------------------- Main ------------------------------------ */

function WalletHome({ user, profile }) {
  const [hidden, toggleHidden] = useHideBalances();
  const { connection } = useConnection();
  const { publicKey, wallet, connected, connecting, disconnect, wallets } = useWallet();
  const [linked, setLinked] = useState(() => getCachedLinkedWallet(user?.uid || ""));
  const [chatData, setChatData] = useState({ pendingClaims: [], totals: { sentSol: 0, sentUsdc: 0, receivedSol: 0, receivedUsdc: 0 } });
  const [claimingId, setClaimingId] = useState("");
  const [claimNote, setClaimNote] = useState("");
  const [sheet, setSheet] = useState(null); // {type:"connect"|"send"|"receive", mint}
  const [portfolio, setPortfolio] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showSmall, setShowSmall] = useState(false);
  const [copied, setCopied] = useState(false);
  const [returnResult] = useState(() => takeReturnResult());
  const [resume, setResume] = useState(() => (returnResult?.kind === "sign" ? returnResult : null));
  const [returnNote, setReturnNote] = useState(() => (returnResult && !returnResult.ok && returnResult.kind === "connect" && !/cancelled/.test(returnResult.error) ? returnResult.error : ""));

  const uid = user?.uid || "";
  useEffect(() => subscribeLinkedWallet(uid, setLinked), [uid]);
  useEffect(() => subscribeUserChatTransfers(uid, setChatData), [uid]);

  // Sync any newly connected local wallet to users/{uid} so every browser/device/PC app sees it
  useEffect(() => {
    if (!uid || !connected || !publicKey) return;
    const addr = publicKey.toBase58();
    const prov = wallet?.adapter?.name?.replace(/ app$/, "") || "Solana";
    if (linked.address !== addr && !wallet?.adapter?.watchOnly) {
      saveLinkedWallet(uid, { address: addr, provider: prov });
    }
  }, [uid, connected, publicKey, wallet, linked.address]);

  const localAddress = connected && publicKey ? publicKey.toBase58() : "";
  const address = localAddress || linked.address || "";
  const activePubkey = useMemo(() => (address ? parseAddress(address) : null), [address]);
  const isConnectedAnywhere = Boolean(activePubkey);
  const isSyncedOnly = !localAddress && Boolean(linked.address);
  const watchOnly = Boolean(connected && wallet?.adapter?.watchOnly);
  const providerName = localAddress
    ? (watchOnly ? "Watch-only" : wallet?.adapter?.name?.replace(/ app$/, "") || "Solana")
    : (linked.provider ? `${linked.provider} (Synced)` : "Synced Wallet");

  const requestRef = useRef(0);

  const refresh = useCallback(async ({ prices = false } = {}) => {
    if (!activePubkey) return;
    const id = ++requestRef.current;
    setLoading(true); setError("");
    if (prices) clearPriceCache();
    try {
      const nextPortfolio = await loadPortfolio(connection, activePubkey);
      if (id !== requestRef.current) return;
      setPortfolio(nextPortfolio);
      const nextActivity = await loadActivity(connection, activePubkey).catch(() => null);
      if (id === requestRef.current && nextActivity) setActivity(nextActivity);
    } catch (err) {
      if (id === requestRef.current) setError(friendlyError(err));
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [connection, activePubkey]);

  useEffect(() => {
    if (isConnectedAnywhere && activePubkey) refresh();
    else { setPortfolio(null); setActivity([]); }
  }, [isConnectedAnywhere, activePubkey, refresh]);

  useEffect(() => {
    if (!activePubkey || USING_PUBLIC_RPC) return undefined;
    let timer;
    const id = connection.onAccountChange(activePubkey, () => { clearTimeout(timer); timer = setTimeout(() => refresh(), 1200); }, "confirmed");
    return () => { clearTimeout(timer); connection.removeAccountChangeListener(id).catch(() => {}); };
  }, [connection, activePubkey, refresh]);

  const assets = useMemo(() => portfolio ? [portfolio.sol, ...portfolio.tokens] : [], [portfolio]);
  const visibleTokens = useMemo(() => (portfolio?.tokens || []).filter(token => showSmall || token.usd >= 0.01), [portfolio, showSmall]);
  const hiddenCount = (portfolio?.tokens.length || 0) - visibleTokens.length;
  const known = knownFor(localAddress ? wallet?.adapter.name : linked.provider);

  const copyAddress = async () => {
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {}
  };

  const handleDisconnect = async () => {
    if (connected) await disconnect().catch(() => {});
    if (uid && linked.address) await clearLinkedWallet(uid);
    setLinked({ address: "", provider: "" });
  };

  const handleQuickClaim = async (tr) => {
    if (!address) { setSheet({ type: "connect" }); return; }
    setClaimingId(tr.id); setClaimNote("");
    try {
      const res = await claimChatTransfer({
        transferId: tr.id,
        claimerName: profile?.displayName || profile?.username || "Member",
        destinationAddress: address,
      });
      setClaimNote(`Claimed +${formatAssetAmount(res.amount, res.asset)} ${res.asset} straight to your wallet!`);
      setTimeout(() => refresh(), 1800);
    } catch (e) {
      setClaimNote(e?.message || "Could not claim transfer.");
    } finally {
      setClaimingId("");
    }
  };

  const { sentSol, sentUsdc, receivedSol, receivedUsdc } = chatData.totals;
  const paidParts = [];
  if (sentSol > 0) paidParts.push(`${formatAssetAmount(sentSol, "SOL")} SOL`);
  if (sentUsdc > 0) paidParts.push(`${formatAssetAmount(sentUsdc, "USDC")} USDC`);
  const paidSummary = paidParts.length ? paidParts.join(" · ") : "0 SOL";
  const recvParts = [];
  if (receivedSol > 0) recvParts.push(`${formatAssetAmount(receivedSol, "SOL")} SOL`);
  if (receivedUsdc > 0) recvParts.push(`${formatAssetAmount(receivedUsdc, "USDC")} USDC`);

  return (
    <section className={`tt-wallet-page ${hidden ? "is-balances-hidden" : ""}`}>
      <div className="tt-page-heading tt-wallet-heading">
        <div>
          <span className="tt-eyebrow">YOUR ACCOUNT</span>
          <h1>Wallet</h1>
          <p>Connect your Solana wallet to see balances and send tokens. You stay in control: every transfer is approved in your own wallet.</p>
        </div>
      </div>

      {claimNote && <p className="tt-wallet-note tt-wallet-banner" role="status">{claimNote}</p>}

      {chatData.pendingClaims.length > 0 && (
        <div className="tt-wallet-claims-strip">
          <div className="tt-wallet-claims-strip-head">
            <span>Pending chat transfers ({chatData.pendingClaims.length})</span>
          </div>
          {chatData.pendingClaims.map((tr) => (
            <div key={tr.id} className="tt-wallet-claim-row">
              <div>
                <strong>{formatAssetAmount(tr.amount, tr.asset)} {tr.asset}</strong>
                <small>From {tr.senderName || "Member"}{tr.note ? ` · “${tr.note}”` : ""}</small>
              </div>
              <button
                type="button"
                className="tt-wallet-claim-btn"
                disabled={claimingId === tr.id}
                onClick={() => handleQuickClaim(tr)}
              >
                {claimingId === tr.id ? "Claiming…" : address ? "Claim to Wallet" : "Connect & Claim"}
              </button>
            </div>
          ))}
        </div>
      )}

      {!isConnectedAnywhere && (
        <div className="tt-wallet-hero">
          <div className="tt-wallet-hero-art" aria-hidden="true">
            {KNOWN_WALLETS.slice(0, 5).map(item => {
              const found = wallets.find(w => knownFor(w.adapter.name) === item && !OUR_ADAPTERS.has(w.adapter.name));
              return <WalletBadge key={item.name} wallet={found} known={item} size={46} />;
            })}
          </div>
          <h2>{connecting ? "Connecting…" : "Connect a Solana wallet"}</h2>
          <p>Phantom, Solflare, Backpack, MetaMask, Coinbase Wallet, Trust Wallet, OKX and other Solana wallets work across PC, web, and mobile. TrenchTalk only reads your public address; your keys never leave your wallet.</p>
          {returnNote && <p className="tt-wallet-error" role="alert">{returnNote}</p>}
          <button type="button" className="tt-wallet-primary" disabled={connecting} onClick={() => setSheet({ type: "connect" })}>
            <Icon name="wallet" size={18} /> {connecting ? "Check your wallet" : "Connect wallet"}
          </button>
        </div>
      )}

      {isConnectedAnywhere && (
        <>
          <div className="tt-wallet-balance-card">
            <div className="tt-wallet-account-row">
              <WalletBadge wallet={localAddress ? wallet : null} known={known} size={34} />
              <div className="tt-wallet-account-text">
                <strong>{providerName}</strong>
                <button type="button" className="tt-wallet-address" onClick={copyAddress} title="Copy address">{copied ? "Copied" : shortAddress(address, 5)}</button>
              </div>
              <button type="button" className={`tt-wallet-icon-button tt-wallet-eye ${hidden ? "is-on" : ""}`} onClick={toggleHidden}
                aria-pressed={hidden} aria-label={hidden ? "Show balances" : "Hide balances"} title={hidden ? "Show balances" : "Hide balances"} data-tip={hidden ? "Show balances" : "Hide balances"}>
                <EyeIcon off={hidden} />
              </button>
              <button type="button" className={`tt-wallet-icon-button ${loading ? "is-spinning" : ""}`} onClick={() => refresh({ prices: true })} aria-label="Refresh" title="Refresh">
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/></svg>
              </button>
              <button type="button" className="tt-wallet-icon-button" onClick={handleDisconnect} aria-label={watchOnly ? "Remove address" : "Disconnect"} title={watchOnly ? "Remove address" : "Disconnect"}><Icon name="logout" size={19} /></button>
            </div>
            <div className="tt-wallet-total">
              <span>Total balance</span>
              <strong><Secret hidden={hidden}>{portfolio ? usd(portfolio.total) : loading ? "…" : "$0.00"}</Secret></strong>
              {portfolio && <small><Secret hidden={hidden}>{amountText(portfolio.sol.uiAmount, 4)} SOL</Secret>{portfolio.tokens.length ? ` · ${portfolio.tokens.length} token${portfolio.tokens.length === 1 ? "" : "s"}` : ""}</small>}
            </div>
            <div className="tt-wallet-quick">
              <button type="button" onClick={() => setSheet({ type: "send" })} disabled={!portfolio || watchOnly} title={watchOnly ? "Connect a wallet to send" : undefined}><span><Icon name="send" size={19} /></span>Send</button>
              <button type="button" onClick={() => setSheet({ type: "receive" })}><span><Icon name="down" size={19} /></span>Receive</button>
              <a href={solscanAccount(address)} target="_blank" rel="noopener noreferrer"><span><Icon name="search" size={19} /></span>Solscan</a>
            </div>
            <div className="tt-wallet-paid-row">
              <span>Amount paid over TrenchTalk</span>
              <strong>
                <Secret hidden={hidden}>
                  {paidSummary}{recvParts.length ? ` · Received ${recvParts.join(" · ")}` : ""}
                </Secret>
              </strong>
            </div>
          </div>

          {watchOnly && <p className="tt-wallet-note tt-wallet-banner">Watching this address read-only. To send, remove it and connect your wallet app.</p>}
          {error && <p className="tt-wallet-error tt-wallet-banner" role="alert">{error} <button type="button" onClick={() => refresh()}>Retry</button></p>}
          {USING_PUBLIC_RPC && <p className="tt-wallet-note tt-wallet-banner">Using Solana's free public connection, which can be slow or rate limited.</p>}

          <div className="tt-wallet-columns">
            <section className="tt-wallet-panel">
              <header><h2>Assets</h2>{hiddenCount > 0 && <button type="button" className="tt-wallet-text-button" onClick={() => setShowSmall(true)}>Show {hiddenCount} small</button>}{showSmall && <button type="button" className="tt-wallet-text-button" onClick={() => setShowSmall(false)}>Hide small</button>}</header>
              {!portfolio && loading && <div className="tt-wallet-skeleton"><span /><span /><span /></div>}
              {portfolio && [portfolio.sol, ...visibleTokens].map(asset => (
                <button key={asset.mint} type="button" className="tt-wallet-asset" onClick={() => { if (!watchOnly) setSheet({ type: "send", mint: asset.mint }); }} title={watchOnly ? asset.symbol : `Send ${asset.symbol}`}>
                  <TokenLogo asset={asset} />
                  <span className="tt-wallet-asset-name"><strong>{asset.symbol}</strong><small>{asset.name}{asset.price ? ` · ${usd(asset.price)}` : ""}</small></span>
                  <span className="tt-wallet-asset-value"><strong><Secret hidden={hidden}>{asset.price ? usd(asset.usd) : "—"}</Secret></strong><small><Secret hidden={hidden}>{amountText(asset.uiAmount)}</Secret></small></span>
                </button>
              ))}
              {portfolio?.tokensUnavailable && <p className="tt-wallet-note tt-wallet-empty">Token balances couldn't load on the free public connection. Adding your own Solana RPC (e.g. Helius) fixes this.</p>}
              {portfolio && !portfolio.tokens.length && !portfolio.tokensUnavailable && <p className="tt-wallet-muted tt-wallet-empty">No tokens yet. Anything you hold on Solana shows up here.</p>}
            </section>

            <section className="tt-wallet-panel">
              <header><h2>Recent activity</h2><a className="tt-wallet-text-button" href={solscanAccount(address)} target="_blank" rel="noopener noreferrer">All ↗</a></header>
              {!activity.length && <p className="tt-wallet-muted tt-wallet-empty">{loading ? "Loading…" : "No transactions yet."}</p>}
              {activity.map(item => (
                <a key={item.signature} className="tt-wallet-activity" href={solscanTx(item.signature)} target="_blank" rel="noopener noreferrer">
                  <span className={`tt-wallet-activity-mark ${item.failed ? "is-failed" : item.solChange > 0 ? "is-in" : "is-out"}`}>
                    {item.failed ? "!" : item.solChange > 0 ? "↓" : "↑"}
                  </span>
                  <span className="tt-wallet-asset-name">
                    <strong>{item.failed ? "Failed" : item.solChange > 0 ? "Received" : item.solChange < 0 ? "Sent / swap" : "Transaction"}</strong>
                    <small className="tt-wallet-mono">{shortAddress(item.signature, 6)}</small>
                  </span>
                  <span className="tt-wallet-asset-value">
                    <strong className={item.solChange > 0 ? "is-positive" : ""}><Secret hidden={hidden}>{item.solChange != null && Math.abs(item.solChange) >= 0.000001 ? `${item.solChange > 0 ? "+" : ""}${amountText(item.solChange, 4)} SOL` : ""}</Secret></strong>
                    <small>{timeAgo(item.time)}</small>
                  </span>
                </a>
              ))}
            </section>
          </div>
        </>
      )}

      {sheet?.type === "connect" && (
        <ConnectSheet
          uid={uid}
          onClose={() => setSheet(null)}
          onBridgeLinked={(w) => { setLinked(w); if (uid && w?.address) saveLinkedWallet(uid, w); }}
        />
      )}
      {sheet?.type === "send" && assets.length > 0 && (
        <SendSheet
          uid={uid}
          assets={assets}
          initialMint={sheet.mint}
          useBridgeSigner={isSyncedOnly}
          onClose={() => setSheet(null)}
          onSent={() => setTimeout(() => refresh(), 1500)}
        />
      )}
      {sheet?.type === "receive" && <ReceiveSheet address={address} onClose={() => setSheet(null)} />}
      {resume && <ResumeSheet result={resume} onClose={() => setResume(null)} onSent={() => setTimeout(() => refresh(), 1500)} />}
    </section>
  );
}

export default function WalletPage({ user, profile } = {}) {
  const [walletError, setWalletError] = useState("");
  const onError = useCallback((error) => {
    const text = friendlyError(error);
    if (!/cancelled/.test(text)) setWalletError(text);
  }, []);
  const adapters = useMemo(() => [
    ...(walletReturnTarget() ? Object.keys(DEEPLINK_PROVIDERS).map(id => new DeeplinkWalletAdapter(id)) : []),
    new WalletConnectAdapter(),
    new WatchOnlyAdapter()
  ], []);
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={adapters} autoConnect onError={onError} localStorageKey="tt-wallet-name">
        {walletError && <p className="tt-wallet-error tt-wallet-banner" role="alert">{walletError} <button type="button" onClick={() => setWalletError("")}>Dismiss</button></p>}
        <WalletHome user={user} profile={profile} />
      </WalletProvider>
    </ConnectionProvider>
  );
}
