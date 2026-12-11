// TC-46: personal coin watchlist + price / market-cap alerts.
//   users/{uid}/watchlist/{itemId}  { source, chainId, mint, coinId, symbol, name, imageUrl, addedAt,
//                                     alertKind: "price"|"mc"|null, alertDir: "above"|"below"|null, alertTarget: number|null,
//                                     alertActive: bool, alertSetAt, lastTriggeredAt, lastValue }
// Free members can watch 3 coins; Premium members get unlimited coins and alerts (rules: alerts need Premium).
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebase.js";

export const watchItemId = (coin) => {
  const raw = coin?.source === "coingecko" ? `cg_${coin.coinId || coin.mint}` : `${coin?.chainId || "x"}_${coin?.mint || ""}`;
  return raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
};

const cache = { uid: "", items: [], subs: new Set(), unsub: null };
export function watchWatchlist(uid, cb) {
  if (!uid) { cb([]); return () => {}; }
  if (cache.uid !== uid) {
    cache.unsub?.(); cache.unsub = null; cache.items = []; cache.uid = uid;
  }
  cache.subs.add(cb);
  if (!cache.unsub) {
    cache.unsub = onSnapshot(collection(db, "users", uid, "watchlist"), (snap) => {
      cache.items = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.addedAt?.toMillis?.() || 0) - (a.addedAt?.toMillis?.() || 0));
      cache.subs.forEach((fn) => fn(cache.items));
    }, () => { cache.items = []; cache.subs.forEach((fn) => fn([])); });
  } else cb(cache.items);
  return () => {
    cache.subs.delete(cb);
    if (!cache.subs.size) { cache.unsub?.(); cache.unsub = null; cache.uid = ""; }
  };
}

const clip = (v, n) => String(v || "").slice(0, n);
export async function addToWatchlist(uid, coin) {
  const id = watchItemId(coin);
  await setDoc(doc(db, "users", uid, "watchlist", id), {
    source: coin.source === "coingecko" ? "coingecko" : "dexscreener",
    chainId: clip(coin.chainId, 32), mint: clip(coin.mint, 100), coinId: clip(coin.coinId, 100),
    symbol: clip(coin.symbol, 20), name: clip(coin.name, 60),
    imageUrl: /^https:\/\//.test(coin.imageUrl || coin.market?.imageUrl || "") ? clip(coin.imageUrl || coin.market?.imageUrl, 600) : "",
    addedAt: serverTimestamp(), alertKind: null, alertDir: null, alertTarget: null, alertActive: false,
  });
  return id;
}
export const removeFromWatchlist = (uid, id) => deleteDoc(doc(db, "users", uid, "watchlist", id));

export async function setAlert(uid, id, { kind, dir, target }) {
  const t = Number(target);
  if (!(t > 0) || !Number.isFinite(t)) throw new Error("Enter a target above 0.");
  await updateDoc(doc(db, "users", uid, "watchlist", id), {
    alertKind: kind === "mc" ? "mc" : "price", alertDir: dir === "below" ? "below" : "above", alertTarget: t,
    alertActive: true, alertSetAt: serverTimestamp(),
  });
}
export const clearAlert = (uid, id) => updateDoc(doc(db, "users", uid, "watchlist", id), { alertKind: null, alertDir: null, alertTarget: null, alertActive: false });
export const markTriggered = (uid, id, value) => updateDoc(doc(db, "users", uid, "watchlist", id), { alertActive: false, lastTriggeredAt: serverTimestamp(), lastValue: Number(value) || 0 });

/** Turn a stored watchlist item back into a coin object the Coins page can open/refresh. */
export function coinFromItem(item) {
  return item.source === "coingecko"
    ? { source: "coingecko", coinId: item.coinId, mint: item.coinId, symbol: item.symbol, name: item.name, imageUrl: item.imageUrl, market: {} }
    : { source: "dexscreener", chainId: item.chainId, mint: item.mint, symbol: item.symbol, name: item.name, imageUrl: item.imageUrl, market: {} };
}
export function alertHit(item, coin) {
  if (!item?.alertActive || !(item.alertTarget > 0)) return null;
  const m = coin?.market || {};
  const value = item.alertKind === "mc" ? Number(m.marketCapOrFdv) : Number(m.priceUsd);
  if (!(value > 0)) return null;
  const hit = item.alertDir === "below" ? value <= item.alertTarget : value >= item.alertTarget;
  return hit ? value : null;
}
