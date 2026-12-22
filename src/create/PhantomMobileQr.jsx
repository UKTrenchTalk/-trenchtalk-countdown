// TC-107: Phantom Mobile link for the "Create a memecoin" modal.
// Phantom Mobile does NOT support WalletConnect (wc:) QR codes, and a phone's normal camera can't read them.
// Phantom's "browse" universal link is a normal https URL, so any phone camera can scan it: it opens TrenchTalk
// inside the Phantom app's browser, where Phantom injects its wallet (window.phantom.solana) and the launch
// transaction can be reviewed + signed right there. The coin draft (text fields) travels in the URL.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { copyText } from "../native/openExternal.js";
import { siteOrigin, phantomBrowseUrl } from "../wallet/walletBridgeService.js";
import { isPhoneUA } from "../wallet/deeplinkWallets.js";

export const LAUNCH_PARAM = "launchCoin";
const DRAFT_KEYS = { name: "n", ticker: "t", about: "d", x: "x", telegram: "tg", website: "w", devBuy: "buy", slippage: "slip", priority: "prio" };

export function inPhantomBrowser() {
  try { return !!(window.phantom?.solana?.isPhantom || window.solana?.isPhantom) && isPhoneUA(); } catch { return false; }
}

/** Text draft from a ?launchCoin=1 link (opened from the Phantom Mobile QR), or null. */
export function readLaunchDraft() {
  if (typeof window === "undefined") return null;
  try {
    const p = new URLSearchParams(window.location.search);
    if (p.get(LAUNCH_PARAM) !== "1") return null;
    const draft = {};
    for (const [field, key] of Object.entries(DRAFT_KEYS)) if (p.has(key)) draft[field] = p.get(key) || "";
    return draft;
  } catch { return null; }
}

/** https://www.trenchtalk.live/?launchCoin=1&... with the current draft. */
export function launchLink(draft = {}) {
  const url = new URL("/", siteOrigin());
  url.searchParams.set(LAUNCH_PARAM, "1");
  for (const [field, key] of Object.entries(DRAFT_KEYS)) {
    const value = String(draft[field] ?? "").trim();
    if (value) url.searchParams.set(key, value.slice(0, 300));
  }
  return url.toString();
}

export default function PhantomMobileQr({ draft, onBack }) {
  const link = launchLink(draft);
  const phantomUrl = phantomBrowseUrl(link);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const phone = isPhoneUA();
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(phantomUrl, { margin: 2, width: 240, errorCorrectionLevel: "M" }).then(url => { if (live) setQr(url); }).catch(() => {});
    return () => { live = false; };
  }, [phantomUrl]);
  const copy = async () => { if (await copyText(link)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } };
  return (
    <div className="tt-wallet-qr tt-mc-phantom-qr">
      <strong className="tt-mc-phantom-title">Phantom on your phone</strong>
      {phone ? (
        <a className="tt-mc-connect tt-mc-phantom-open" href={phantomUrl}>Open in Phantom</a>
      ) : qr ? (
        <img src={qr} alt="Scan with your phone camera to open TrenchTalk in Phantom" width={220} height={220} style={{ background: "#fff", borderRadius: 12, display: "block", margin: "6px auto" }} />
      ) : (
        <div style={{ display: "grid", placeItems: "center", height: 220 }}><span className="tt-wallet-spinner" /></div>
      )}
      <p className="tt-wallet-muted" style={{ textAlign: "center" }}>
        {phone
          ? "Opens TrenchTalk inside the Phantom app, right on Create a memecoin, with Phantom ready to sign."
          : "Scan with your phone's normal camera (not inside Phantom). It opens TrenchTalk in the Phantom app on Create a memecoin, with Phantom ready to sign."}
      </p>
      <p className="tt-wallet-muted" style={{ textAlign: "center" }}>Your name, ticker, description, links and launch settings come with it. Re-add your image, and log in to TrenchTalk there if asked.</p>
      <div className="tt-wallet-actions" style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <button type="button" className="tt-wallet-secondary" onClick={onBack}>Back</button>
        <button type="button" className="tt-wallet-secondary" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
      </div>
    </div>
  );
}
