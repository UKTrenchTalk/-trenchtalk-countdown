// TC-46: Coins page Premium tools: watchlist star, price / market-cap alerts, featured coin, watchlist strip,
// and the background alert checker (in-app toast + browser notification).
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { auth } from "../firebase.js";
import { onAuthStateChanged } from "firebase/auth";
import { coinKey, refreshCoin } from "../coins/coinData.js";
import { useUnreadMentions } from "../mentions/mentionService.js"; // TC-54
import { fmtMoney, fmtPrice, fmtChange } from "../coins/format.js";
import { useLiveProfile } from "../profiles/liveProfiles.jsx";
import { isPremiumActive, LIMITS, openPremium } from "./premium.js";
import { addToWatchlist, alertHit, clearAlert, coinFromItem, markTriggered, removeFromWatchlist, setAlert, watchItemId, watchWatchlist } from "./watchlist.js";
import { setFeaturedCoin } from "./FeaturedCoinCard.jsx";
import PremiumLock, { Spark } from "./PremiumLock.jsx";
import "./premium.css";

function useUid() {
  const [uid, setUid] = useState(() => auth?.currentUser?.uid || "");
  useEffect(() => { try { return onAuthStateChanged(auth, (u) => setUid(u?.uid || "")); } catch { return undefined; } }, []);
  return uid;
}
export function useWatchlist() {
  const uid = useUid();
  const [items, setItems] = useState([]);
  useEffect(() => watchWatchlist(uid, setItems), [uid]);
  const premium = isPremiumActive(useLiveProfile(uid));
  return { uid, items, premium, ids: useMemo(() => new Set(items.map((i) => i.id)), [items]) };
}

// Smooth shared toast for coin tools & site-wide notifications (auto-dismisses reliably, never sticks).
const toastListeners = new Set();
let toastSeq = 0;
const TOAST_FADE_MS = 220;
export function coinToast(text, duration = 3000) {
  const payload = text ? { id: ++toastSeq, text, duration } : null;
  toastListeners.forEach((fn) => { try { fn(payload); } catch { /* ignore */ } });
}
export function CoinToastHost() {
  const [t, setT] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const hideTimer = useRef(null);
  const doneTimer = useRef(null);
  const leavingRef = useRef(false);
  const aliveRef = useRef(true);

  const clearTimers = () => {
    if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
    if (doneTimer.current) { clearTimeout(doneTimer.current); doneTimer.current = null; }
  };
  // Start the fade-out, then always unmount after the fade (hard fallback so it can never stick).
  const dismissNow = () => {
    if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
    if (leavingRef.current) return; // already fading; don't restart the unmount timer
    leavingRef.current = true;
    setLeaving(true);
    if (doneTimer.current) clearTimeout(doneTimer.current);
    doneTimer.current = setTimeout(() => {
      doneTimer.current = null;
      leavingRef.current = false;
      setT(null);
      setLeaving(false);
    }, TOAST_FADE_MS + 60);
  };
  const dismissRef = useRef(dismissNow);
  dismissRef.current = dismissNow;

  useEffect(() => {
    aliveRef.current = true;
    const onToast = (next) => {
      if (!aliveRef.current) return;
      clearTimers();
      if (!next) { dismissRef.current(); return; }
      leavingRef.current = false;
      setLeaving(false);
      setT(next);
      const dur = Number(next.duration) > 0 ? Number(next.duration) : 3000;
      hideTimer.current = setTimeout(() => { hideTimer.current = null; dismissRef.current(); }, dur);
    };
    toastListeners.add(onToast);
    const clear = () => { clearTimers(); leavingRef.current = false; setLeaving(false); setT(null); };
    window.addEventListener("popstate", clear);
    window.addEventListener("hashchange", clear);
    return () => {
      aliveRef.current = false;
      clearTimers();
      toastListeners.delete(onToast);
      window.removeEventListener("popstate", clear);
      window.removeEventListener("hashchange", clear);
    };
  }, []);

  if (!t || typeof document === "undefined") return null;
  // Portal to <body> so no ancestor stacking context, overflow, transform or pointer-events can block it.
  return createPortal(
    <div
      className={"ttpm-toast" + (leaving ? " is-leaving" : "")}
      role="status"
      aria-live="polite"
      title="Click to dismiss"
      onClick={dismissNow}
    >
      <span className="ttpm-toast-dot" aria-hidden="true" />
      <span className="ttpm-toast-text">{t.text}</span>
      <button
        type="button"
        className="ttpm-toast-x"
        aria-label="Dismiss notification"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); dismissNow(); }}
      >×</button>
    </div>,
    document.body
  );
}

async function toggleWatch({ uid, items, premium, ids }, coin) {
  if (!uid) { coinToast("Log in to build a watchlist."); return; }
  const id = watchItemId(coin);
  if (ids.has(id)) { await removeFromWatchlist(uid, id); coinToast(`Removed $${coin.symbol} from your watchlist`); return; }
  if (!premium && items.length >= LIMITS.free.watchlist) {
    coinToast(`Free watchlists hold ${LIMITS.free.watchlist} coins. Premium is unlimited.`);
    openPremium();
    return;
  }
  await addToWatchlist(uid, coin);
  coinToast(`Added $${coin.symbol} to your watchlist`);
}

const StarIcon = ({ on }) => <svg viewBox="0 0 24 24" width="17" height="17" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8L12 3.2Z" /></svg>;
const BellIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4a2 2 0 0 0 4 0" /></svg>;

/** Star on a coin card. */
export function WatchStar({ coin, wl }) {
  const on = wl.ids.has(watchItemId(coin));
  return (
    <button type="button" className={`ttpm-star ${on ? "is-on" : ""}`} aria-pressed={on} aria-label={on ? `Remove $${coin.symbol} from watchlist` : `Add $${coin.symbol} to watchlist`} title={on ? "On your watchlist" : "Add to watchlist"}
      onClick={(e) => { e.stopPropagation(); toggleWatch(wl, coin).catch(() => coinToast("Couldn't update your watchlist.")); }}
      onKeyDown={(e) => e.stopPropagation()}><StarIcon on={on} /></button>
  );
}

/** Watch / alert / feature controls inside the coin detail sheet. */
export function CoinPremiumBar({ coin }) {
  const wl = useWatchlist();
  const id = watchItemId(coin);
  const item = wl.items.find((i) => i.id === id);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("price");
  const [dir, setDir] = useState("above");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState("");
  const m = coin.market || {};
  useEffect(() => {
    if (!open) return;
    const cur = kind === "mc" ? Number(m.marketCapOrFdv) : Number(m.priceUsd);
    if (cur > 0 && !target) setTarget(String(Number((cur * (dir === "above" ? 1.5 : 0.7)).toPrecision(4))));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (key, fn) => { if (busy) return; setBusy(key); try { await fn(); } catch (e) { coinToast(e?.message && !/permission/i.test(e.message) ? e.message : "That didn't save. Try again."); } finally { setBusy(""); } };
  const onAlert = () => {
    if (!wl.uid) { coinToast("Log in to set alerts."); return; }
    if (!wl.premium) { openPremium(); return; }
    setOpen((o) => !o);
  };
  const saveAlert = () => run("alert", async () => {
    if (!item) await addToWatchlist(wl.uid, coin);
    await setAlert(wl.uid, id, { kind, dir, target });
    if (typeof Notification !== "undefined" && Notification.permission === "default") { try { await Notification.requestPermission(); } catch { /* ignore */ } }
    setOpen(false);
    coinToast(`Alert set: $${coin.symbol} ${kind === "mc" ? "market cap" : "price"} ${dir} ${kind === "mc" ? fmtMoney(Number(target)) : fmtPrice(Number(target))}`);
  });
  const feature = () => {
    if (!wl.uid) { coinToast("Log in first."); return; }
    if (!wl.premium) { openPremium(); return; }
    run("feature", () => setFeaturedCoin(wl.uid, coin).then(() => coinToast(`$${coin.symbol} is now featured on your profile`)));
  };
  return (
    <div className="ttpm-coinbar">
      <div className="ttpm-coinbar-row">
        <button type="button" className={`ttpm-chip ${item ? "is-on" : ""}`} onClick={() => run("watch", () => toggleWatch(wl, coin))}><StarIcon on={Boolean(item)} /> {item ? "Watching" : "Watch"}</button>
        <button type="button" className={`ttpm-chip ${item?.alertActive ? "is-on" : ""}`} onClick={onAlert}><BellIcon /> {item?.alertActive ? "Alert on" : "Price alert"}{!wl.premium && <PremiumLock small />}</button>
        <button type="button" className="ttpm-chip" onClick={feature}><Spark size={13} /> Feature on profile{!wl.premium && <PremiumLock small />}</button>
      </div>
      {item?.alertActive && !open && (
        <p className="ttpm-alertline">Alerting when {item.alertKind === "mc" ? "market cap" : "price"} goes {item.alertDir} <b>{item.alertKind === "mc" ? fmtMoney(item.alertTarget) : fmtPrice(item.alertTarget)}</b>
          <button type="button" className="ttpm-linkbtn" onClick={() => run("clear", () => clearAlert(wl.uid, id))}>Remove</button></p>
      )}
      {open && (
        <div className="ttpm-alertform">
          <div className="ttpm-seg" role="radiogroup" aria-label="Alert on">
            {[["price", "Price"], ["mc", "Market cap"]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "is-on" : ""} onClick={() => { setKind(k); setTarget(""); }}>{l}</button>)}
          </div>
          <div className="ttpm-seg" role="radiogroup" aria-label="Direction">
            {[["above", "Goes above"], ["below", "Drops below"]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={dir === k} className={dir === k ? "is-on" : ""} onClick={() => setDir(k)}>{l}</button>)}
          </div>
          <label className="ttpm-target"><span>$</span><input type="number" inputMode="decimal" min="0" step="any" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target" placeholder={kind === "mc" ? "e.g. 5000000" : "e.g. 0.0021"} /></label>
          <small className="ttpm-muted">Now: {kind === "mc" ? fmtMoney(m.marketCapOrFdv) : fmtPrice(m.priceUsd)} · 24h {fmtChange(m.priceChange24h) || "—"}</small>
          <div className="ttpm-alertform-actions"><button type="button" className="ttpm-linkbtn" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="ttpm-cta" disabled={busy === "alert" || !(Number(target) > 0)} onClick={saveAlert}>Set alert</button></div>
        </div>
      )}
    </div>
  );
}

/** Your watchlist across the top of the Coins page. */
export function WatchlistStrip({ onOpen }) {
  const mentionKeys = new Set(useUnreadMentions().filter((n) => n.surface === "coin").map((n) => n.coinKey)); // TC-54
  const wl = useWatchlist();
  const [live, setLive] = useState({});
  const key = wl.items.map((i) => i.id).join(",");
  useEffect(() => {
    let on = true;
    const load = () => Promise.all(wl.items.slice(0, 40).map((it) => refreshCoin(coinFromItem(it)).then((c) => [it.id, c]).catch(() => [it.id, null])))
      .then((rows) => { if (on) setLive(Object.fromEntries(rows.filter(([, c]) => c))); });
    if (wl.items.length) load();
    const t = setInterval(load, 60_000);
    return () => { on = false; clearInterval(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!wl.uid) return null;
  return (
    <section className="ttpm-watch" aria-label="Your watchlist">
      <div className="ttpm-watch-head">
        <strong><StarIcon on /> Watchlist</strong>
        <span>{wl.premium ? `${wl.items.length} coins · alerts on` : `${wl.items.length}/${LIMITS.free.watchlist} coins`}</span>
        {!wl.premium && <PremiumLock small interactive label="Unlimited + alerts" />}
      </div>
      {wl.items.length === 0 ? <p className="ttpm-muted small">Tap the ☆ on any coin to watch it here.</p> : (
        <div className="ttpm-watch-row">
          {wl.items.map((it) => {
            const c = live[it.id];
            const m = c?.market || {};
            const ch = Number(m.priceChange24h);
            return (
              <button key={it.id} type="button" className="ttpm-watch-item is-mention-host" onClick={() => onOpen?.(c || coinFromItem(it))}>
                {it.imageUrl || c?.imageUrl ? <img src={it.imageUrl || c?.imageUrl} alt="" /> : <span className="ttpm-featured-fallback">{String(it.symbol || "?").slice(0, 3)}</span>}
                <span className="ttpm-watch-copy"><b>${it.symbol}</b><small>{fmtMoney(m.marketCapOrFdv) || "…"}</small></span>
                <span className={Number.isFinite(ch) ? (ch >= 0 ? "is-up" : "is-down") : ""}>{fmtChange(m.priceChange24h) || ""}</span>
                {it.alertActive && <span className="ttpm-watch-bell" title="Alert set"><BellIcon /></span>}
                {mentionKeys.has(coinKey(coinFromItem(it))) && <span className="tt-mention-dot is-corner" role="status" aria-label="You were mentioned in this coin's chat" />}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Mounted once in the app: checks active alerts every minute while TrenchTalk is open. */
export function AlertWatcher() {
  const wl = useWatchlist();
  const itemsRef = useRef(wl.items);
  itemsRef.current = wl.items;
  useEffect(() => {
    if (!wl.uid || !wl.premium) return undefined;
    let on = true;
    const check = async () => {
      const active = itemsRef.current.filter((i) => i.alertActive && i.alertTarget > 0);
      for (const it of active.slice(0, 25)) {
        const coin = await refreshCoin(coinFromItem(it)).catch(() => null);
        if (!on || !coin) continue;
        const value = alertHit(it, coin);
        if (value == null) continue;
        await markTriggered(wl.uid, it.id, value).catch(() => {});
        const label = it.alertKind === "mc" ? "market cap" : "price";
        const text = `$${it.symbol} ${label} is ${it.alertDir === "below" ? "below" : "above"} your target: ${it.alertKind === "mc" ? fmtMoney(value) : fmtPrice(value)}`;
        coinToast(`🔔 ${text}`);
        try { if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("TrenchTalk price alert", { body: text, icon: "/trenchtalk-notification.png", tag: `tt-alert-${it.id}` }); } catch { /* some webviews block it */ }
      }
    };
    const first = setTimeout(check, 4000);
    const t = setInterval(check, 60_000);
    return () => { on = false; clearTimeout(first); clearInterval(t); };
  }, [wl.uid, wl.premium]);
  return <CoinToastHost />;
}
