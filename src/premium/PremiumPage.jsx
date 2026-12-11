// TC-46/47: TrenchTalk Premium page. Built only from the app's theme tokens so it sits natively in every theme.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLiveProfile } from "../profiles/liveProfiles.jsx";
import { PLANS, premiumStatus, sourceLabel } from "./premium.js";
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
  image: "M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15.5 9.5h.01",
  spark: "M12 3.5c.4 4.2 4.1 7.9 8.5 8.5-4.4.6-8.1 4.3-8.5 8.5-.4-4.2-4.1-7.9-8.5-8.5 4.4-.6 8.1-4.3 8.5-8.5Z",
};
function Glyph({ name }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

// [icon, title, detail, isNew]
const FEATURES = [
  ["target", "Call tracking", "Tag a coin in a post and its entry market cap is stamped at publish. Everyone sees the live multiple, and your hit rate builds on your profile.", true],
  ["grid", "Split view", "Up to four live coins side by side with charts, price, market cap and 24h move.", true],
  ["bell", "Price and market cap alerts", "Unlimited watchlist with alerts when a coin crosses your level.", false],
  ["chart", "Insights", "Views, engagement and follower growth on your posts and profile.", false],
  ["coin", "Featured coin", "A live coin card pinned to your profile.", false],
  ["pen", "Longer posts, editing", "2,000 characters, 4 images, and edit after posting.", false],
  ["pin", "Pinned post", "Keep one post at the top of your profile.", false],
  ["brush", "Profile looks", "Extra avatar rings, name styles, effects, animated banners and themes.", false],
  ["image", "Full-resolution uploads", "Images up to 4096px instead of 1600px.", false],
  ["spark", "Premium mark", "The spark next to your name.", false],
];

function CheckoutSoon({ plan, onClose, onRedeem }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return createPortal(
    <div className="ttpm-sheet-layer" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <section className="ttpm-sheet ttpm-soon" role="dialog" aria-modal="true" aria-label="Card checkout is launching soon">
        <Spark size={22} className="ttpm-soon-mark" />
        <h2>Card checkout opens soon</h2>
        <p>You picked {plan.label.toLowerCase()} ({plan.gbp}/{plan.per === "month" ? "mo" : "yr"}). Card payments aren't live yet. If you have a code, you can redeem it now.</p>
        <div className="ttpm-soon-actions">
          <button type="button" className="ttpm-btn is-ghost" onClick={onClose}>Close</button>
          <button type="button" className="ttpm-btn" onClick={onRedeem}>Redeem a code</button>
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
  const [redeemOpen, setRedeemOpen] = useState(false);
  const redeemRef = useRef(null);
  const focusRedeem = () => {
    setRedeemOpen(true);
    setTimeout(() => {
      document.getElementById("tt-premium-redeem")?.scrollIntoView({ behavior: "smooth", block: "center" });
      redeemRef.current?.focus();
    }, 60);
  };
  useEffect(() => { if (focus === "redeem") { focusRedeem(); onFocusDone?.(); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = PLANS[plan];
  const subscribe = () => {
    if (p.url && /^https:\/\//.test(p.url)) { window.open(p.url, "_blank", "noopener,noreferrer"); return; }
    setSoon(true);
  };
  const openProfileTab = (tab) => { try { sessionStorage.setItem("tt-profile-tab", tab); } catch { /* ignore */ } onNavigate?.("profile"); };
  const tools = [
    ["target", "Call record", () => openProfileTab("Calls")],
    ["grid", "Split view", () => { try { localStorage.setItem(SPLIT_KEY, "1"); } catch { /* ignore */ } if (onOpenCoins) onOpenCoins(); else onNavigate?.("explore"); }],
    ["chart", "Insights", () => openProfileTab("Posts")],
    ["brush", "Profile looks", () => onNavigate?.("profile-customisation")],
  ];
  const days = st.until ? daysLeft(st.until) : 0;

  return (
    <main className="ttpm-page">
      <header className="ttpm-head">
        <span className="ttpm-mark"><Spark size={18} /></span>
        <div>
          <h1>TrenchTalk Premium</h1>
          <p>Live call tracking, multi-chart tools, and deeper profile customization.</p>
        </div>
      </header>

      {st.active ? (
        <>
          <section className="ttpm-panel ttpm-active">
            <div className="ttpm-active-line">
              <span className="ttpm-dot" aria-hidden="true" />
              <strong>{st.lifetime ? "Premium active · Lifetime" : `Premium active · ${days} day${days === 1 ? "" : "s"} left`}</strong>
            </div>
            <p className="ttpm-sub">{st.lifetime ? "Never expires" : `Until ${fmtDate(st.until)}`} · {st.source === "code" && st.code ? <>Code <span className="ttpm-nowrap">{st.code}</span></> : sourceLabel(st.source)}</p>
            <div className="ttpm-tools">
              {tools.map(([icon, label, go]) => (
                <button key={label} type="button" className="ttpm-tool" onClick={go}><Glyph name={icon} /><span>{label}</span></button>
              ))}
            </div>
          </section>
          <section className="ttpm-panel">
            <h2 className="ttpm-h2">Included</h2>
            <FeatureList />
          </section>
          {!st.lifetime && <section className="ttpm-panel is-quiet"><RedeemBox user={user} profile={profile} inputRef={redeemRef} collapsible open={redeemOpen} /></section>}
        </>
      ) : (
        <>
          {st.expired && <p className="ttpm-notice">Your Premium ended on {fmtDate(st.until)}.</p>}
          <section className="ttpm-panel">
            <div className="ttpm-plans" role="radiogroup" aria-label="Choose a plan">
              {["monthly", "annual"].map((id) => {
                const x = PLANS[id];
                return (
                  <button key={id} type="button" role="radio" aria-checked={plan === id} className={`ttpm-plan ${plan === id ? "is-on" : ""}`} onClick={() => setPlan(id)}>
                    <span className="ttpm-radio" aria-hidden="true" />
                    <span className="ttpm-plan-copy">
                      <span className="ttpm-plan-name">{x.label}{id === "annual" && <em>Save 18%</em>}</span>
                      <span className="ttpm-plan-meta">{id === "annual" ? `${x.perMonth}/mo · ~${x.usd}/yr` : `~${x.usd}/mo · billed monthly`}</span>
                    </span>
                    <span className="ttpm-plan-price">{x.gbp}<small>/{x.per === "month" ? "mo" : "yr"}</small></span>
                  </button>
                );
              })}
            </div>
            <button type="button" className="ttpm-btn ttpm-subscribe" onClick={subscribe}>Get Premium — {p.gbp}/{p.per === "month" ? "mo" : "yr"}</button>
            <p className="ttpm-fine">Includes payment processing fees. Cancel anytime.</p>
            <div className="ttpm-redeem-wrap"><RedeemBox user={user} profile={profile} inputRef={redeemRef} collapsible open={redeemOpen} /></div>
          </section>
          <section className="ttpm-panel">
            <h2 className="ttpm-h2">What you get</h2>
            <FeatureList />
          </section>
          <p className="ttpm-foot">Not financial advice. Call tracking shows market data at the time of posting.</p>
        </>
      )}
      {soon && <CheckoutSoon plan={p} onClose={() => setSoon(false)} onRedeem={() => { setSoon(false); focusRedeem(); }} />}
    </main>
  );
}

function FeatureList() {
  return (
    <ul className="ttpm-features">
      {FEATURES.map(([icon, title, body, isNew]) => (
        <li key={title}>
          <span className="ttpm-ficon"><Glyph name={icon} /></span>
          <span className="ttpm-fcopy"><strong>{title}{isNew && <em>New</em>}</strong><small>{body}</small></span>
        </li>
      ))}
    </ul>
  );
}
