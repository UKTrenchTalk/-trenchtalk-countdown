// TC-46/47 + Stripe Billing: TrenchTalk Premium page. Built only from the app's theme tokens so it sits natively in every theme.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLiveProfile } from "../profiles/liveProfiles.jsx";
import { PLANS, openStripePortal, premiumStatus, sourceLabel, startStripeCheckout } from "./premium.js";
import { RedeemBox } from "./RedeemBox.jsx";
import { Spark } from "./PremiumLock.jsx";
import { SPLIT_KEY } from "./SplitView.jsx";
import "./premium.css";
export { RedeemBox };

const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const daysLeft = (ms) => Math.max(0, Math.ceil((ms - Date.now()) / 86_400_000));

const ICONS = {
  target: "M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4a2 2 0 0 0 4 0",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v10M9.5 9.5c0-1 1.1-1.7 2.5-1.7s2.5.7 2.5 1.7-1.1 1.6-2.5 1.9-2.5.9-2.5 1.9 1.1 1.8 2.5 1.8 2.5-.7 2.5-1.7",
  pen: "M4 20h4L19 9l-4-4L4 16v4Z",
  pin: "M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6zM12 15v6",
  brush: "M14 4l6 6-8.5 8.5a3 3 0 0 1-4.2 0l-1.8-1.8a3 3 0 0 1 0-4.2L14 4ZM4 20l2.5-2.5",
  text: "M4 6h16M4 11h16M4 16h10",
  hd: "M3 6h18v12H3zM7 9v6M7 12h3M10 9v6M14 9v6h2a3 3 0 0 0 0-6h-2Z",
  image: "M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15.5 9.5h.01",
  star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8L12 3.5Z",
  close: "M6 6l12 12M18 6 6 18",
  info: "M12 11v5M12 8h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z",
  redeem: "M4 8h16v4H4zM6 12v8h12v-8M12 8v12M12 8c-2 0-4-1-4-2.5S10 3 12 8c2-5 4-4.5 4-2.5S14 8 12 8Z",
  card: "M3 7h18v10H3zM3 10h18M7 14h4",
  spark: "M12 3.5c.4 4.2 4.1 7.9 8.5 8.5-4.4.6-8.1 4.3-8.5 8.5-.4-4.2-4.1-7.9-8.5-8.5 4.4-.6 8.1-4.3 8.5-8.5Z",
};
function Glyph({ name, size = 18 }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

const FEATURES = [
  ["spark", "Premium spark badge", "A spark next to your name on posts, replies, chats and your profile."],
  ["target", "Auto Call Tracker", "Tag a coin and its entry market cap is stamped on your post, with a live multiplier and a Call Record on your profile."],
  ["grid", "Pro Coins Split View", "Watch 2 to 4 live coin charts side by side."],
  ["bell", "Price & market-cap alerts", "Get pinged when a coin crosses your level."],
  ["star", "Unlimited coin watchlist", "Free accounts hold 3 coins."],
  ["chart", "Post & Profile Insights", "Views, engagement and follower growth."],
  ["pen", "Edit posts"],
  ["text", "Longer posts (2,000 chars)", "Free posts are 1,000 characters."],
  ["image", "Up to 4 images per post", "Free posts hold 2 images."],
  ["pin", "Pinned profile post"],
  ["coin", "Featured Coin profile card", "A live coin card at the top of your profile."],
  ["brush", "Exclusive profile looks & themes", "Extra rings, name styles, effects, animated banners and themes."],
  ["hd", "High-res media uploads", "Images up to 4096px instead of 1600px."],
];

function CheckoutSoon({ plan, onClose, onRedeem }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return createPortal(
    <div className="ttpm-sheet-layer" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <section className="ttpm-sheet ttpm-soon" role="dialog" aria-modal="true" aria-label="Card checkout is launching soon">
        <Spark size={22} className="ttpm-soon-mark" />
        <h2>Card checkout opens soon</h2>
        <p>You picked {plan.label.toLowerCase()} ({plan.gbp}/{plan.per === "month" ? "mo" : "yr"}). Stripe keys aren&apos;t connected yet. If you have a code, you can redeem it below.</p>
        <div className="ttpm-soon-actions">
          <button type="button" className="ttpm-btn is-ghost" onClick={onClose}>Close</button>
          <button type="button" className="ttpm-btn" onClick={onRedeem}>Redeem a code</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export default function PremiumPage({ user, profile, focus = "", onFocusDone, onNavigate, onOpenCoins, onClose }) {
  const live = useLiveProfile(user?.uid);
  const st = premiumStatus(live);
  const [plan, setPlan] = useState("annual");
  const [soon, setSoon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [portalBusy, setPortalBusy] = useState(false);
  const [billingMsg, setBillingMsg] = useState({ ok: "", error: "" });
  const [redeemOpen, setRedeemOpen] = useState(false);
  const redeemRef = useRef(null);

  useEffect(() => {
    try {
      const qs = new URLSearchParams(window.location.search);
      const status = qs.get("premium");
      if (status === "success") {
        setBillingMsg({ ok: "Welcome to TrenchTalk Premium! Your subscription is active.", error: "" });
      } else if (status === "cancelled") {
        setBillingMsg({ ok: "", error: "Checkout was cancelled — no charge was made." });
      }
      if (status) {
        qs.delete("premium");
        qs.delete("session_id");
        qs.delete("code");
        const clean = qs.toString();
        window.history.replaceState({}, "", window.location.pathname + (clean ? `?${clean}` : ""));
      }
    } catch { /* ignore */ }
  }, []);

  const focusRedeem = () => {
    setRedeemOpen(true);
    setTimeout(() => {
      document.getElementById("tt-premium-redeem")?.scrollIntoView({ behavior: "smooth", block: "center" });
      redeemRef.current?.focus();
    }, 60);
  };
  useEffect(() => { if (focus === "redeem") { focusRedeem(); onFocusDone?.(); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = PLANS[plan];

  async function subscribe() {
    if (busy) return;
    if (!user?.uid) { setBillingMsg({ ok: "", error: "Please sign in to upgrade to Premium." }); return; }
    setBusy(true);
    setBillingMsg({ ok: "", error: "" });
    try {
      const res = await startStripeCheckout(user, plan);
      if (res.unconfigured) {
        if (p.url && /^https:\/\//.test(p.url)) {
          window.open(p.url, "_blank", "noopener,noreferrer");
        } else {
          setSoon(true);
        }
        return;
      }
      if (res.url) {
        window.location.assign(res.url);
        return;
      }
      throw new Error("Could not open Stripe Checkout.");
    } catch (err) {
      setBillingMsg({ ok: "", error: err?.message || "Could not start checkout. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  async function manageBilling() {
    if (portalBusy || !user?.uid) return;
    setPortalBusy(true);
    setBillingMsg({ ok: "", error: "" });
    try {
      const res = await openStripePortal(user);
      if (res.unconfigured) {
        setBillingMsg({ ok: "", error: res.error || "Stripe billing portal isn't configured yet." });
        return;
      }
      if (res.url) {
        window.location.assign(res.url);
        return;
      }
      throw new Error("Could not open billing portal.");
    } catch (err) {
      setBillingMsg({ ok: "", error: err?.message || "Could not open billing portal." });
    } finally {
      setPortalBusy(false);
    }
  }

  const close = () => (onClose ? onClose() : onNavigate?.("home"));
  const openProfileTab = (tab) => { try { sessionStorage.setItem("tt-profile-tab", tab); } catch { /* ignore */ } onNavigate?.("profile"); };
  const canManageBilling = st.active && !st.lifetime && (st.source === "stripe" || st.source === "code" || Boolean(profile?.stripeCustomerId));
  const tools = [
    ["target", "Call Record", () => openProfileTab("Calls")],
    ["grid", "Coins Split View", () => { try { localStorage.setItem(SPLIT_KEY, "1"); } catch { /* ignore */ } if (onOpenCoins) onOpenCoins(); else onNavigate?.("explore"); }],
    ["chart", "Insights", () => openProfileTab("Posts")],
    ["brush", "Profile looks", () => onNavigate?.("profile-customisation")],
    ...(canManageBilling ? [["card", portalBusy ? "Opening billing portal…" : "Manage billing & subscription", manageBilling]] : []),
    ...(st.lifetime ? [] : [["redeem", "Redeem another code", focusRedeem]]),
  ];
  const days = st.until ? daysLeft(st.until) : 0;

  return (
    <main className="ttpm-page">
      <header className="ttpm-sh-head">
        <button type="button" className="ttpm-close" aria-label="Close" onClick={close}><Glyph name="close" size={18} /></button>
        <div className="ttpm-brandrow" aria-hidden="true"><span className="tt-brand-mark ttpm-brandmark" /><Spark size={20} /></div>
        <h1>TrenchTalk Premium</h1>
        {st.active && (
          <p className="ttpm-pill">
            <i className="ttpm-dot" aria-hidden="true" />
            {st.lifetime ? "Active · Lifetime" : `Active · ${days} day${days === 1 ? "" : "s"} left`}
          </p>
        )}
      </header>

      <div className="ttpm-sh-body">
        {billingMsg.ok && <p className="ttpm-banner is-ok" role="status">{billingMsg.ok}</p>}
        {billingMsg.error && <p className="ttpm-banner is-err" role="alert">{billingMsg.error}</p>}

        {st.active ? (
          <section className="ttpm-card">
            <div className="ttpm-card-head"><span className="tt-brand-mark ttpm-minimark" aria-hidden="true" />Your Premium tools</div>
            <ul className="ttpm-rows">
              {tools.map(([icon, label, go]) => (
                <li key={label}><button type="button" className="ttpm-row is-tap" onClick={go}><Glyph name={icon} /><span>{label}</span><b aria-hidden="true">›</b></button></li>
              ))}
            </ul>
            <p className="ttpm-card-foot">{st.lifetime ? "Never expires" : `Until ${fmtDate(st.until)}`} · {st.source === "code" && st.code ? <>Code <span className="ttpm-nowrap">{st.code}</span></> : sourceLabel(st.source)}</p>
            {focus === "redeem" || redeemOpen ? <div className="ttpm-redeem-wrap"><RedeemBox user={user} profile={profile} inputRef={redeemRef} open /></div> : null}
          </section>
        ) : (
          <section className="ttpm-card">
            <div className="ttpm-card-head"><span className="tt-brand-mark ttpm-minimark" aria-hidden="true" />TrenchTalk Benefits</div>
            <ul className="ttpm-rows ttpm-scroll"><FeatureRows /></ul>
          </section>
        )}
        {st.expired && !st.active && <p className="ttpm-notice">Your Premium ended on {fmtDate(st.until)}.</p>}
      </div>

      {!st.active && (
        <footer className="ttpm-dock">
          <div className="ttpm-plans" role="radiogroup" aria-label="Choose a plan">
            {["monthly", "annual"].map((id) => {
              const x = PLANS[id];
              return (
                <button key={id} type="button" role="radio" aria-checked={plan === id} className={`ttpm-plan ${plan === id ? "is-on" : ""}`} onClick={() => setPlan(id)}>
                  <span className="ttpm-plan-price"><b>{x.gbp}</b> <small>{id === "annual" ? "yearly" : "monthly"}</small></span>
                  <span className="ttpm-plan-meta">{id === "annual" ? `${x.perMonth}/month` : `~${x.usd}/mo`}</span>
                  {id === "annual" && <span className="ttpm-save">Save 18%</span>}
                </button>
              );
            })}
          </div>
          <button type="button" className="ttpm-btn ttpm-subscribe" onClick={subscribe} disabled={busy}>
            {busy ? "Redirecting to Stripe…" : "Upgrade to Premium"}
          </button>
          <p className="ttpm-fine">Secured by Stripe. Includes payment processing fees. Cancel anytime.</p>
          <RedeemBox user={user} profile={profile} inputRef={redeemRef} collapsible open={redeemOpen} />
        </footer>
      )}
      {soon && <CheckoutSoon plan={p} onClose={() => setSoon(false)} onRedeem={() => { setSoon(false); focusRedeem(); }} />}
    </main>
  );
}

function FeatureRows() {
  const [open, setOpen] = useState("");
  return FEATURES.map(([icon, title, info]) => (
    <li key={title} className="ttpm-rowwrap">
      <div className="ttpm-row"><Glyph name={icon} /><span>{title}</span>
        {info && <button type="button" className="ttpm-info" aria-label={`About ${title}`} aria-expanded={open === title} onClick={() => setOpen(open === title ? "" : title)}><Glyph name="info" size={16} /></button>}
      </div>
      {info && open === title && <p className="ttpm-infotext">{info}</p>}
    </li>
  ));
}
