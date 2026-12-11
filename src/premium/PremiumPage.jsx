// TC-46: TrenchTalk Premium page. Plans (monthly / annual), perks, comparison, status and code redemption.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLiveProfile, VerifiedBadge } from "../profiles/liveProfiles.jsx";
import { PLANS, premiumStatus, sourceLabel } from "./premium.js";
import { RedeemBox } from "./RedeemBox.jsx";
export { RedeemBox };
import { Crown } from "./PremiumLock.jsx";
import "./premium.css";

const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const daysLeft = (ms) => Math.max(0, Math.ceil((ms - Date.now()) / 86_400_000));

// [icon, title, body, jump target]
const PERKS = [
  ["crown", "The Premium crown", "A gold crown next to your name everywhere: posts, replies, chats, communities and your profile.", "profile"],
  ["frame", "Exclusive animated cosmetics", "Animated avatar frames, profile effects and name styles, plus brand-new Aurora, Holographic, Gold crest, Prism and Molten gold looks.", "customise"],
  ["banner", "Live banners & premium themes", "Animated gradient banners (Live aurora, Live holo, Live gold) and six extra profile colour themes.", "customise"],
  ["bell", "Price & market-cap alerts", "Watch unlimited coins and get pinged in-app and by notification when a coin crosses your target.", "coins"],
  ["chart", "Insights", "Views, engagement rate, likes, replies and reposts on every post, plus follower growth and your top posts.", "profile"],
  ["star", "Featured coin card", "Pin a live coin callout (market cap, price, 24h change) to the top of your profile.", "coins"],
  ["pin", "Pinned post", "Keep your best call or thesis at the top of your profile.", "profile"],
  ["pen", "Long posts, 4 images & editing", "2,000-character posts for full theses, up to 4 images per post, and edit posts after publishing.", "post"],
  ["hd", "HD uploads", "Images up to 4096px in posts and communities. Free uploads are resized to 1600px.", "post"],
];
const COMPARE = [
  ["Posting, replies, messages & communities", "✓", "✓"],
  ["Post length", "1,000 characters", "2,000 characters"],
  ["Images per post", "2", "4 · HD"],
  ["Edit posts after publishing", "—", "✓"],
  ["Coin watchlist", "3 coins", "Unlimited"],
  ["Price & market-cap alerts", "—", "✓"],
  ["Post & profile Insights", "—", "✓"],
  ["Pinned post & featured coin card", "—", "✓"],
  ["Animated frames, effects & name styles", "Basic set", "Full set + exclusives"],
  ["Live banners & extra themes", "—", "✓"],
  ["Premium crown badge", "—", "✓"],
];

function PerkIcon({ name }) {
  const d = {
    crown: "M3 8.2 7.4 12 12 4.6 16.6 12 21 8.2l-1.8 9.8H4.8L3 8.2ZM5 20.6h14",
    frame: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z",
    banner: "M3 5h18v9H3zM3 14l5-4 4 3 3-2 6 3",
    bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4a2 2 0 0 0 4 0",
    chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    star: "m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8L12 3.2Z",
    pin: "M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6zM12 15v6",
    pen: "M4 20h4L19 9l-4-4L4 16v4Z",
    hd: "M3 6h18v12H3zM7 9v6M7 12h3M10 9v6M14 9v6h2a3 3 0 0 0 0-6h-2Z",
  }[name];
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function CheckoutSoon({ plan, onClose, onRedeem }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return createPortal(
    <div className="ttpm-sheet-layer" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <section className="ttpm-sheet ttpm-soon" role="dialog" aria-modal="true" aria-label="Card checkout is launching soon">
        <div className="ttpm-soon-badge"><VerifiedBadge kind="premium" size={34} /></div>
        <h2>Card checkout is launching soon</h2>
        <p>You picked <b>{plan.label}</b> ({plan.gbp} / {plan.per}). Card payments open shortly. Have a Premium code? Redeem it below and Premium switches on straight away.</p>
        <div className="ttpm-soon-actions">
          <button type="button" className="ttpm-linkbtn" onClick={onClose}>Close</button>
          <button type="button" className="ttpm-cta" onClick={onRedeem}>Redeem a code</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export default function PremiumPage({ user, profile, focus = "", onFocusDone, onNavigate, onOpenCoins }) {
  const live = useLiveProfile(user?.uid);
  const st = premiumStatus(live);
  const [plan, setPlan] = useState("annual");
  const [soon, setSoon] = useState(false);
  const redeemRef = useRef(null);
  const focusRedeem = () => {
    document.getElementById("tt-premium-redeem")?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => redeemRef.current?.focus(), 250);
  };
  useEffect(() => { if (focus === "redeem") { focusRedeem(); onFocusDone?.(); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const subscribe = () => {
    const p = PLANS[plan];
    if (p.url && /^https:\/\//.test(p.url)) { window.open(p.url, "_blank", "noopener,noreferrer"); return; }
    setSoon(true);
  };
  const jump = (target) => {
    if (target === "customise") onNavigate?.("profile-customisation");
    else if (target === "coins") (onOpenCoins ? onOpenCoins() : onNavigate?.("explore"));
    else if (target === "post") onNavigate?.(window.matchMedia("(max-width: 750px)").matches ? "create" : "home");
    else onNavigate?.("profile");
  };
  return (
    <main className="ttpm-page">
      <section className={`ttpm-hero ${st.active ? "is-active" : ""}`}>
        <div className="ttpm-hero-glow" aria-hidden="true" />
        <div className="ttpm-hero-badge"><VerifiedBadge kind="premium" size={44} /></div>
        <span className="ttpm-eyebrow">TRENCHTALK PREMIUM</span>
        <h1>{st.active ? "You're Premium 👑" : "Flex harder. Trade smarter."}</h1>
        {st.active ? (
          <div className="ttpm-status">
            <strong>{st.lifetime ? "Lifetime Premium" : `Active until ${fmtDate(st.until)}`}</strong>
            <span>{st.lifetime ? "Never expires" : `${daysLeft(st.until)} day${daysLeft(st.until) === 1 ? "" : "s"} left`} · {sourceLabel(st.source)}{st.source === "code" && st.code ? ` (${st.code})` : ""}</span>
          </div>
        ) : (
          <p className="ttpm-lede">The crown badge, exclusive animated looks, price alerts, Insights and long-form posts. Core TrenchTalk stays free for everyone.</p>
        )}
        {st.expired && <p className="ttpm-expired">Your Premium ended on {fmtDate(st.until)}. Renew below or redeem a code.</p>}
      </section>

      {st.active ? (
        <section className="ttpm-section">
          <h2>Your unlocked perks</h2>
          <div className="ttpm-perks is-unlocked">
            {PERKS.map(([icon, title, body, target]) => (
              <button key={title} type="button" className="ttpm-perk" onClick={() => jump(target)}>
                <span className="ttpm-perk-icon"><PerkIcon name={icon} /></span>
                <span className="ttpm-perk-copy"><strong>{title}</strong><small>{body}</small></span>
                <span className="ttpm-perk-go">{target === "customise" ? "Customise" : target === "coins" ? "Open Coins" : target === "post" ? "Write a post" : "My profile"} →</span>
              </button>
            ))}
          </div>
          {!st.lifetime && <RedeemBox user={user} profile={profile} inputRef={redeemRef} />}
        </section>
      ) : (
        <>
          <section className="ttpm-section">
            <div className="ttpm-plans" role="radiogroup" aria-label="Choose a plan">
              {["monthly", "annual"].map((id) => {
                const p = PLANS[id];
                return (
                  <button key={id} type="button" role="radio" aria-checked={plan === id} className={`ttpm-plan ${plan === id ? "is-on" : ""}`} onClick={() => setPlan(id)}>
                    {id === "annual" && <span className="ttpm-plan-flag">BEST VALUE</span>}
                    <span className="ttpm-plan-name">{p.label}</span>
                    <span className="ttpm-plan-price"><b>{p.gbp}</b>/{p.per === "month" ? "mo" : "yr"}</span>
                    <span className="ttpm-plan-usd">≈ {p.usd} / {p.per}{p.perMonth ? ` · just ${p.perMonth}/mo` : ""}</span>
                    <span className="ttpm-plan-note">{p.note}</span>
                  </button>
                );
              })}
            </div>
            <button type="button" className="ttpm-cta ttpm-subscribe" onClick={subscribe}><Crown size={16} /> Get Premium · {PLANS[plan].gbp}/{PLANS[plan].per === "month" ? "mo" : "yr"}</button>
            <p className="ttpm-fine">Prices include payment processing fees. Cancel anytime. Premium is cosmetic and analytics perks only: nothing here is financial advice.</p>
            <RedeemBox user={user} profile={profile} inputRef={redeemRef} />
          </section>

          <section className="ttpm-section">
            <h2>Everything in Premium</h2>
            <div className="ttpm-perks">
              {PERKS.map(([icon, title, body]) => (
                <div key={title} className="ttpm-perk">
                  <span className="ttpm-perk-icon"><PerkIcon name={icon} /></span>
                  <span className="ttpm-perk-copy"><strong>{title}</strong><small>{body}</small></span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      <section className="ttpm-section">
        <h2>Free vs Premium</h2>
        <div className="ttpm-compare" role="table" aria-label="Free vs Premium">
          <div className="ttpm-compare-row is-head" role="row"><span role="columnheader">Feature</span><span role="columnheader">Free</span><span role="columnheader"><Crown size={13} /> Premium</span></div>
          {COMPARE.map(([f, a, b]) => <div key={f} className="ttpm-compare-row" role="row"><span role="cell">{f}</span><span role="cell">{a}</span><span role="cell" className="is-premium">{b}</span></div>)}
        </div>
      </section>
      {soon && <CheckoutSoon plan={PLANS[plan]} onClose={() => setSoon(false)} onRedeem={() => { setSoon(false); focusRedeem(); }} />}
    </main>
  );
}
