// "Create a memecoin": fill in the token details, preview the coin card, then launch it on Pump.fun
// straight from TrenchTalk with the user's own connected Solana wallet (see pumpLaunch.js).
// Non-custodial: the mint keypair is made in this tab, and the user's wallet reviews + signs the real transaction.
// "Open on Pump.fun" stays as a fallback for places without a browser wallet (e.g. the Windows app).
import "../wallet/polyfills.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { openExternal, copyText } from "../native/openExternal.js";
import { RPC_URL, shortAddress, solscanTx, LAMPORTS_PER_SOL } from "../wallet/solanaService.js";
import WalletMark, { hasWalletMark } from "../wallet/WalletMarks.jsx";
import { launchOnPump, launchReady, friendlyLaunchError, CREATE_COST_SOL } from "./pumpLaunch.js";
import { logTrenchTalkLaunch } from "./trenchtalkLaunches.js";
import { WalletConnectAdapter, WC_WALLET_NAME } from "../wallet/walletConnect.js";
import WalletConnectQr, { QrIcon } from "../wallet/WalletConnectQr.jsx";
import PhantomMobileQr, { readLaunchDraft, inPhantomBrowser } from "./PhantomMobileQr.jsx";
import { wcRestore, sessionAddresses } from "../wallet/walletConnect.js";
import "./Create.css";

const LAUNCH_WALLET_KEY = "tt-launch-wallet";
const STAGES = { upload: "Uploading image + details…", build: "Building launch transaction…", sign: "Approve it in your wallet…", send: "Sending to Solana…", confirm: "Confirming on-chain…" };
const num = (value, fallback, min, max) => { const n = Number(String(value).replace(",", ".")); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };

const PUMP_CREATE_URL = "https://pump.fun/create";
const clean = (value) => value.trim();
const tickerOf = (value) => value.replace(/[^a-z0-9]/gi, "").slice(0, 10).toUpperCase();

// TC-107: the launch wallet follows the wallet the user already connected on the Wallet page ("tt-wallet-name"),
// so an already-connected wallet becomes the launch wallet without reconnecting. Watch-only / app-deeplink
// wallets can't sign versioned launch transactions here, so they are skipped.
const readName = (key) => { try { const v = JSON.parse(localStorage.getItem(key) || "null"); return typeof v === "string" ? v : ""; } catch { return ""; } };
const canSignName = (name) => !!name && !/watch| app$/i.test(name) && name !== "Mobile Wallet Adapter";
const phantomInjected = () => { try { return !!(window.phantom?.solana?.isPhantom || window.solana?.isPhantom); } catch { return false; } };

let adoptedThisLoad = false;
function seedLaunchWallet() {
  if (adoptedThisLoad) return;
  try {
    const page = readName("tt-wallet-name");
    const launch = readName(LAUNCH_WALLET_KEY);
    const pick = canSignName(page) ? page : canSignName(launch) ? launch : phantomInjected() ? "Phantom" : "";
    if (pick) localStorage.setItem(LAUNCH_WALLET_KEY, JSON.stringify(pick));
    else localStorage.removeItem(LAUNCH_WALLET_KEY);
  } catch { /* private mode */ }
}

export default function CreateMemecoinModal(props) {
  useMemo(seedLaunchWallet, []);
  const wallets = useMemo(() => [new WalletConnectAdapter()], []);
  const [providerKey, setProviderKey] = useState(0);
  // Re-mount the provider so it silently auto-connects the wallet just adopted (its connect event fired
  // before this provider was listening to that adapter).
  const readopt = () => setProviderKey(k => k + 1);
  useEffect(() => () => { adoptedThisLoad = false; }, []);
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
      <WalletProvider key={providerKey} wallets={wallets} autoConnect localStorageKey={LAUNCH_WALLET_KEY} onError={() => {}}>
        <MemecoinModal {...props} onReadopt={readopt} />
      </WalletProvider>
    </ConnectionProvider>
  );
}

function WalletBox({ disabled, draft, onReadopt }) {
  const { publicKey, wallet, wallets, connected, connecting, select, connect, disconnect } = useWallet();
  const { connection } = useConnection();
  const [balance, setBalance] = useState(null);
  const [picking, setPicking] = useState(false);
  const [view, setView] = useState(""); // "" | "phantom" | "wc"
  const [tried, setTried] = useState(false);
  const [connectError, setConnectError] = useState("");
  const switched = useRef(false);
  const adopted = useRef(false);
  const walletsRef = useRef(wallets);
  walletsRef.current = wallets;
  useEffect(() => {
    if (!publicKey) { setBalance(null); return undefined; }
    let live = true;
    connection.getBalance(publicKey, "confirmed").then(v => { if (live) setBalance(v / LAMPORTS_PER_SOL); }).catch(() => {});
    return () => { live = false; };
  }, [connection, publicKey]);

  const signers = wallets.filter(w => w.adapter.name !== WC_WALLET_NAME && !/watch| app$/i.test(w.adapter.name) && w.adapter.name !== "Mobile Wallet Adapter")
    .filter(w => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  const phantom = signers.find(w => /^phantom$/i.test(w.adapter.name));
  const others = signers.filter(w => w !== phantom);

  // TC-107: if a signing wallet is already connected/authorized on this device, adopt it silently as the
  // launch wallet (adapter.autoConnect is silent and never pops a prompt). Only when nothing is active
  // does the picker / Phantom QR show.
  useEffect(() => {
    if (adopted.current || switched.current) return undefined;
    if (connected) { setTried(true); return undefined; }
    let live = true;
    (async () => {
      // Wallet-standard wallets register shortly after load; give them a moment.
      await new Promise(r => setTimeout(r, 350));
      // Phantom only re-shares an already-approved connection when asked with onlyIfTrusted (no prompt).
      if (phantomInjected()) { try { await (window.phantom?.solana || window.solana).connect({ onlyIfTrusted: true }); } catch { /* not trusted yet */ } }
      const list = walletsRef.current;
      const candidates = [];
      const add = (w) => { if (w && !candidates.includes(w) && !/watch| app$/i.test(w.adapter.name) && w.adapter.name !== "Mobile Wallet Adapter") candidates.push(w); };
      const page = readName("tt-wallet-name");
      if (canSignName(page)) add(list.find(w => w.adapter.name === page));
      add(list.find(w => w.adapter.name === readName(LAUNCH_WALLET_KEY)));
      if (phantomInjected()) add(list.find(w => /^phantom$/i.test(w.adapter.name)));
      for (const w of list) if (w.readyState === WalletReadyState.Installed && w.adapter.name !== WC_WALLET_NAME) add(w);
      try { const sess = await wcRestore(); if (sessionAddresses(sess).solana) add(list.find(w => w.adapter.name === WC_WALLET_NAME)); } catch { /* ignore */ }
      for (const w of candidates) {
        if (!live || switched.current) break;
        try {
          await w.adapter.autoConnect();
          if (w.adapter.connected && w.adapter.publicKey) {
            if (live && !switched.current) {
              adopted.current = true;
              if (wallet?.adapter === w.adapter && w.adapter.connected) { select(w.adapter.name); }
              else {
                try { localStorage.setItem(LAUNCH_WALLET_KEY, JSON.stringify(w.adapter.name)); } catch { /* ignore */ }
                adoptedThisLoad = true;
                onReadopt?.();
              }
            }
            break;
          }
        } catch { /* not authorized silently */ }
      }
      if (live) setTried(true);
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  async function choose(name) {
    setConnectError("");
    switched.current = false;
    try {
      if (wallet?.adapter.name === name) await connect();
      else select(name);
      setPicking(false);
    } catch (err) {
      setConnectError(/reject|denied|cancel/i.test(err?.message || "") ? "Connection was cancelled in your wallet." : "Couldn't connect that wallet. Try again.");
    }
  }

  if (connected && publicKey) {
    return (
      <div className="tt-mc-wallet is-on">
        <span className="tt-mc-wallet-mark">{hasWalletMark(wallet?.adapter.name) ? <WalletMark name={wallet.adapter.name} size={22} /> : <img src={wallet?.adapter.icon} alt="" />}</span>
        <div><strong>{wallet?.adapter.name}</strong><small>{shortAddress(publicKey.toBase58(), 4)}{balance != null ? " · " + balance.toFixed(3) + " SOL" : ""}</small></div>
        <button type="button" disabled={disabled} onClick={() => { switched.current = true; disconnect().catch(() => {}); }}>Switch</button>
      </div>
    );
  }
  if (view === "phantom") {
    return <div className="tt-mc-wallet"><PhantomMobileQr draft={draft} onBack={() => setView("")} /></div>;
  }
  if (view === "wc") {
    return (
      <div className="tt-mc-wallet">
        <WalletConnectQr onBack={() => setView("")} onConnected={() => { setView(""); setPicking(false); switched.current = false; select(WC_WALLET_NAME); }} />
      </div>
    );
  }
  if (!tried && !picking) {
    return <div className="tt-mc-wallet"><button type="button" className="tt-mc-connect" disabled>Checking for your wallet…</button></div>;
  }
  const phantomHere = !!phantom || phantomInjected();
  const phone = (() => { try { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ""); } catch { return false; } })();
  return (
    <div className="tt-mc-wallet">
      {!picking ? (
        <button type="button" className="tt-mc-connect" disabled={connecting || disabled} onClick={() => setPicking(true)}>{connecting ? "Connecting…" : "Connect Solana wallet"}</button>
      ) : (
        <div className="tt-mc-wallet-list">
          <button type="button" className="tt-mc-wallet-phantom" onClick={() => { if (phantomHere && phantom) choose(phantom.adapter.name); else setView("phantom"); }}>
            <span className="tt-mc-wallet-mark"><WalletMark name="Phantom" size={20} /></span>
            <span className="tt-mc-wallet-label"><b>Phantom</b><small>{phantomHere ? (inPhantomBrowser() ? "Connect Phantom" : "Phantom extension detected") : phone ? "Open in the Phantom app" : "Phantom on your phone · scan with phone camera"}</small></span>
          </button>
          {phantomHere && !inPhantomBrowser() && (
            <button type="button" onClick={() => setView("phantom")}>
              <span className="tt-mc-wallet-mark"><QrIcon size={20} /></span>
              <span className="tt-mc-wallet-label"><b>Phantom Mobile</b><small>Scan with your phone camera</small></span>
            </button>
          )}
          {others.map(w => (
            <button key={w.adapter.name} type="button" onClick={() => choose(w.adapter.name)}>
              <span className="tt-mc-wallet-mark">{hasWalletMark(w.adapter.name) ? <WalletMark name={w.adapter.name} size={20} /> : <img src={w.adapter.icon} alt="" />}</span>{w.adapter.name}
            </button>
          ))}
          <button type="button" onClick={() => setView("wc")}>
            <span className="tt-mc-wallet-mark"><QrIcon size={20} /></span>
            <span className="tt-mc-wallet-label"><b>Other mobile wallets</b><small>Solflare, Trust, MetaMask (WalletConnect)</small></span>
          </button>
          {connectError && <p className="tt-mc-err" role="alert">{connectError}</p>}
        </div>
      )}
    </div>
  );
}

function MemecoinModal({ onClose, onReadopt }) {
  const draft = useMemo(() => readLaunchDraft() || {}, []);
  const [name, setName] = useState(draft.name || "");
  const [ticker, setTicker] = useState(draft.ticker || "");
  const [about, setAbout] = useState((draft.about || "").slice(0, 280));
  const [x, setX] = useState(draft.x || "");
  const [telegram, setTelegram] = useState(draft.telegram || "");
  const [website, setWebsite] = useState(draft.website || "");
  const [image, setImage] = useState(null);
  const [imageError, setImageError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [devBuy, setDevBuy] = useState(draft.devBuy || "0");
  const [slippage, setSlippage] = useState(draft.slippage || "10");
  const [priority, setPriority] = useState(draft.priority || "0.0005");
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [copied, setCopied] = useState(false);
  const [serverReady, setServerReady] = useState(null);
  useEffect(() => { let live = true; launchReady().then(v => { if (live) setServerReady(v); }); return () => { live = false; }; }, []);
  const fileRef = useRef(null);

  const { connection } = useConnection();
  const walletCtx = useWallet();
  const busyRef = useRef(false);
  busyRef.current = !!stage;
  useEffect(() => () => { if (image?.url) URL.revokeObjectURL(image.url); }, [image]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [onClose]);

  const ready = clean(name).length >= 2 && tickerOf(ticker).length >= 2;
  const summary = useMemo(() => [
    `Name: ${clean(name)}`, `Ticker: ${tickerOf(ticker)}`, about.trim() && `Description: ${about.trim()}`,
    clean(x) && `X: ${clean(x)}`, clean(telegram) && `Telegram: ${clean(telegram)}`, clean(website) && `Website: ${clean(website)}`
  ].filter(Boolean).join("\n"), [name, ticker, about, x, telegram, website]);

  function pickImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) { setImageError("Use a PNG, JPG, GIF or WebP image."); return; }
    if (file.size > 5 * 1024 * 1024) { setImageError("Image is over 5 MB. Pick a smaller one."); return; }
    setImageError("");
    setImage({ url: URL.createObjectURL(file), name: file.name, file });
  }

  const devBuySol = num(devBuy, 0, 0, 100);
  const canLaunch = serverReady !== false && ready && !!image && walletCtx.connected && !!walletCtx.publicKey && !stage;

  async function launchDirect() {
    if (!canLaunch) return;
    setError(""); setNote("");
    try {
      const result = await launchOnPump({
        connection, wallet: walletCtx,
        details: { file: image.file, name: clean(name), symbol: tickerOf(ticker), description: about.trim(), twitter: clean(x), telegram: clean(telegram), website: clean(website) },
        devBuySol, slippage: num(slippage, 10, 1, 50), priorityFee: num(priority, 0.0005, 0, 0.1),
        onStage: setStage
      });
      const details = { name: clean(name), symbol: tickerOf(ticker), description: about.trim(), twitter: clean(x), telegram: clean(telegram), website: clean(website) };
      setDone({ ...result, name: details.name, symbol: details.symbol, image: image.url });
      // TC-59: remember it as "Launched on TrenchTalk" (non-blocking; never affects the success screen).
      logTrenchTalkLaunch({ mint: result.mint, ...details, imageUrl: result.imageUrl, creatorWallet: result.creatorWallet, txSignature: result.signature }).catch(() => {});
    } catch (err) {
      setError(friendlyLaunchError(err));
    } finally { setStage(""); }
  }

  function openOnTrenchTalk() {
    window.dispatchEvent(new CustomEvent("tt:open-coin", { detail: { mint: done.mint, chainId: "solana", symbol: done.symbol, name: done.name, icon: done.image } }));
    onClose();
  }

  async function launch() {
    if (!ready || busy) return;
    setBusy(true);
    const copied = await copyText(summary);
    const result = await openExternal(PUMP_CREATE_URL);
    setBusy(false);
    if (result === "opened") setNote(copied ? "Pump.fun opened. Your details are copied, so paste them in. Re-add your image there." : "Pump.fun opened. Re-enter your details and image there.");
    else if (result === "copied") setNote("Couldn't open your browser here. The Pump.fun link is copied, so paste it in your browser. Your details are in the preview.");
    else setNote("Couldn't open Pump.fun. Go to pump.fun/create in your browser.");
  }

  const symbol = tickerOf(ticker) || "TICKER";
  return createPortal(
    <div className="tt-mc-layer" onPointerDown={(event) => { if (event.target === event.currentTarget && !stage) onClose(); }}>
      <div className="tt-mc" role="dialog" aria-modal="true" aria-labelledby="tt-mc-title">
        <header className="tt-mc-head">
          <div><h2 id="tt-mc-title">Create a memecoin</h2><p>Launch it on Pump.fun right here, signed by your own wallet.</p></div>
          <button type="button" className="tt-mc-x" onClick={() => { if (!stage) onClose(); }} disabled={!!stage} aria-label="Close">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="tt-mc-body">
          <form className="tt-mc-form" onSubmit={(event) => { event.preventDefault(); launchDirect(); }}>
            <div className="tt-mc-row2">
              <label><span>Token name</span><input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="Trench Cat" autoComplete="off" /></label>
              <label><span>Ticker</span><div className="tt-mc-ticker"><i>$</i><input value={ticker} maxLength={10} onChange={(e) => setTicker(tickerOf(e.target.value))} placeholder="TCAT" autoComplete="off" autoCapitalize="characters" spellCheck="false" /></div></label>
            </div>
            <label><span>Description</span><textarea value={about} maxLength={280} rows={3} onChange={(e) => setAbout(e.target.value)} placeholder="What's the coin about?" /><em>{about.length}/280</em></label>
            <div className="tt-mc-img">
              <span>Image <small>required</small></span>
              <button type="button" className="tt-mc-drop" onClick={() => fileRef.current?.click()}>
                {image ? <img src={image.url} alt="" /> : <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v14H4V5Zm0 11 4.5-4.5 3.5 3.5 2.5-2.5L20 16.5M15.5 9.5h.01" /></svg>}
                <b>{image ? "Change image" : "Upload image"}</b><small>{image ? image.name : "PNG, JPG, GIF or WebP, up to 5 MB"}</small>
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={pickImage} />
              {imageError && <p className="tt-mc-err" role="alert">{imageError}</p>}
            </div>
            <div className="tt-mc-links">
              <label><span>X <small>optional</small></span><input value={x} onChange={(e) => setX(e.target.value)} placeholder="https://x.com/…" inputMode="url" autoComplete="off" /></label>
              <label><span>Telegram <small>optional</small></span><input value={telegram} onChange={(e) => setTelegram(e.target.value)} placeholder="https://t.me/…" inputMode="url" autoComplete="off" /></label>
              <label><span>Website <small>optional</small></span><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" inputMode="url" autoComplete="off" /></label>
            </div>
            <fieldset className="tt-mc-settings" disabled={!!stage}>
              <legend>Launch settings</legend>
              <label><span>Dev buy <small>SOL</small></span><input value={devBuy} onChange={(e) => setDevBuy(e.target.value)} inputMode="decimal" placeholder="0" /></label>
              <label><span>Slippage <small>%</small></span><input value={slippage} onChange={(e) => setSlippage(e.target.value)} inputMode="decimal" placeholder="10" /></label>
              <label><span>Priority fee <small>SOL</small></span><input value={priority} onChange={(e) => setPriority(e.target.value)} inputMode="decimal" placeholder="0.0005" /></label>
              <p>Pump.fun needs about {CREATE_COST_SOL} SOL to create the coin, plus your dev buy. The dev buy is your own first purchase, bought in the same transaction.</p>
            </fieldset>
          </form>
          <aside className="tt-mc-side">
            <span className="tt-mc-kicker">Live preview</span>
            <div className="tt-mc-card">
              <div className="tt-mc-card-img">{image ? <img src={image.url} alt="" /> : <span>{(symbol[0] || "?")}</span>}</div>
              <div className="tt-mc-card-text"><strong>{clean(name) || "Token name"}</strong><em>${symbol}</em><p>{about.trim() || "Your description shows here."}</p></div>
            </div>
            {done ? (
              <div className="tt-mc-done" role="status">
                <strong>${done.symbol} is live 🎉</strong>
                <button type="button" className="tt-mc-mint" onClick={async () => { if (await copyText(done.mint)) { setCopied(true); setTimeout(() => setCopied(false), 1600); } }} title="Copy mint address">
                  <small>Mint</small><code>{shortAddress(done.mint, 6)}</code><b>{copied ? "Copied" : "Copy"}</b>
                </button>
                <button type="button" className="tt-mc-launch" onClick={openOnTrenchTalk}>Open on TrenchTalk</button>
                <div className="tt-mc-done-links">
                  <button type="button" onClick={() => openExternal(`https://pump.fun/coin/${done.mint}`)}>View on Pump.fun ↗</button>
                  <button type="button" onClick={() => openExternal(solscanTx(done.signature))}>Transaction ↗</button>
                </div>
              </div>
            ) : (
              <>
                <span className="tt-mc-kicker">Your wallet</span>
                <WalletBox onReadopt={onReadopt} disabled={!!stage} draft={{ name, ticker, about, x, telegram, website, devBuy, slippage, priority }} />
                <p className="tt-mc-honest"><b>Heads up:</b> this creates a real token on Solana mainnet. Your wallet shows the exact transaction before you approve it, and TrenchTalk never sees your keys. Launching a coin costs SOL and is risky.</p>
                <button type="button" className="tt-mc-launch" disabled={!canLaunch} onClick={launchDirect}>{stage ? STAGES[stage] : `Launch $${symbol}${devBuySol > 0 ? ` · buy ${devBuySol} SOL` : ""}`}</button>
                {!stage && !canLaunch && <small className="tt-mc-hint">{serverReady === false ? "Direct launching is being switched on. Use Open on Pump.fun for now." : !ready ? "Add a name and a ticker to continue." : !image ? "Add a token image to launch." : "Connect a Solana wallet to launch."}</small>}
                {error && <p className="tt-mc-err" role="alert">{error}</p>}
                <button type="button" className="tt-mc-fallback" disabled={!ready || busy || !!stage} onClick={launch}>No browser wallet? Open on Pump.fun ↗</button>
                {note && <p className="tt-mc-note" role="status">{note}</p>}
              </>
            )}
          </aside>
        </div>
      </div>
    </div>,
    document.body
  );
}
