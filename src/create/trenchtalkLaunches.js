// TC-59: "Launched on TrenchTalk". Every coin launched through Create a memecoin is logged at
// trenchtalkLaunches/{mint} (public read, creator-only create). This shared store loads the latest 50 once
// (one onSnapshot shared by every subscriber) and lets the Coins page, cards and Coin Detail badge them.
import { useEffect, useState } from "react";
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db } from "../firebase.js";

const COL = "trenchtalkLaunches";
export const launchKey = (mint) => String(mint || "").trim().toLowerCase();
const str = (v, max) => String(v ?? "").trim().slice(0, max);

let state = { list: [], byMint: new Map(), loaded: false };
const subs = new Set();
let unsub = null;

function start() {
  if (unsub) return;
  try {
    unsub = onSnapshot(query(collection(db, COL), orderBy("createdAt", "desc"), limit(50)), (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), mint: d.data().mint || d.id }));
      const byMint = new Map(list.map(row => [launchKey(row.mint), row]));
      state = { list, byMint, loaded: true };
      subs.forEach(fn => fn(state));
    }, () => { state = { ...state, loaded: true }; subs.forEach(fn => fn(state)); unsub = null; });
  } catch { /* Firestore unavailable: behave as if there are no launches */ }
}

/** Live { list (newest first), byMint (lowercase mint -> launch), loaded }. */
export function useTrenchTalkLaunches() {
  const [value, setValue] = useState(state);
  useEffect(() => {
    subs.add(setValue);
    start();
    setValue(state);
    return () => { subs.delete(setValue); };
  }, []);
  return value;
}

export const findLaunch = (launches, coin) => (coin?.mint && coin.source !== "coingecko" ? launches?.byMint?.get(launchKey(coin.mint)) || null : null);

/** Log a confirmed launch. Never throws (a Firestore hiccup must not break the launch success screen). */
export async function logTrenchTalkLaunch({ mint, name, symbol, description, imageUrl, twitter, telegram, website, creatorWallet, txSignature }) {
  try {
    const user = auth?.currentUser;
    if (!user || !mint) return false;
    let profile = null;
    try { const snap = await getDoc(doc(db, "users", user.uid)); profile = snap.exists() ? snap.data() : null; } catch { /* optional */ }
    await setDoc(doc(db, COL, mint), {
      mint,
      name: str(name, 32),
      symbol: str(symbol, 10),
      description: str(description, 500),
      imageUrl: /^https:\/\//.test(imageUrl || "") ? str(imageUrl, 300) : "",
      twitter: str(twitter, 200),
      telegram: str(telegram, 200),
      website: str(website, 200),
      creatorUid: user.uid,
      creatorName: str(profile?.displayName || user.displayName || "", 60),
      creatorHandle: str(profile?.username || "", 40),
      creatorWallet: str(creatorWallet, 64),
      txSignature: str(txSignature, 120),
      chain: "solana",
      launchpad: "pump.fun",
      createdAt: serverTimestamp()
    });
    return true;
  } catch (err) {
    console.warn("Couldn't log the TrenchTalk launch:", err?.code || err?.message || err);
    return false;
  }
}

/** Turn a stored launch into a coin object the Coins cards + Coin Detail understand, merging live DexScreener data if any. */
export function launchToCoin(row, live) {
  const createdMs = row.createdAt?.toMillis?.() || null;
  const socials = [row.twitter && { type: "twitter", url: row.twitter }, row.telegram && { type: "telegram", url: row.telegram }].filter(s => s && /^https:\/\//.test(s.url));
  const websites = row.website && /^https:\/\//.test(row.website) ? [{ url: row.website }] : [];
  if (live) {
    return {
      ...live,
      imageUrl: live.imageUrl || row.imageUrl || null,
      links: { websites: live.links?.websites?.length ? live.links.websites : websites, socials: live.links?.socials?.length ? live.links.socials : socials },
      ttLaunch: row
    };
  }
  return {
    mint: row.mint,
    chainId: "solana",
    name: row.name || row.symbol || "Unknown",
    symbol: row.symbol || "?",
    imageUrl: row.imageUrl || null,
    protocol: "Pump.fun",
    source: "dexscreener",
    links: { websites, socials },
    market: { pairCreatedAt: createdMs },
    ttLaunch: row,
    ttPending: true
  };
}
