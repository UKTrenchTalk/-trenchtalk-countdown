import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import "./Onboarding.css";

// First-login walkthrough: a short, skippable card carousel (out13: 8 steps incl. communities + wallet).
// Shown once per user (users/{uid}.onboardingCompleted + localStorage fallback).

export const onboardingStorageKey = (uid) => `tt-onboarding-done-${uid}`;

const STEPS = [
  { id: "welcome", eyebrow: "WELCOME TO TRENCHTALK", title: "Your crew. Your coins. One feed.", body: "A quick 30-second tour of the essentials. You can skip it now and replay it any time from Settings." },
  { id: "home", icon: "home", eyebrow: "HOME FEED", title: "Post what you’re seeing", body: "Home is your feed from people you follow. Tap Create (or the + button on your phone) to share a thought, a chart or a call." },
  { id: "explore", icon: "search", eyebrow: "EXPLORE", title: "Find people and coins", body: "Search members to follow or add as friends, and browse live trending Solana coins — paste a contract address to look one up." },
  { id: "communities", icon: "users", eyebrow: "COMMUNITIES", title: "Join the rooms that matter", body: "Communities are split into channels and categories. Roles like Moderator, OG or Holder colour your name and unlock channels. Some channels have slowmode or are 18+ only." },
  { id: "wallet", icon: "wallet", eyebrow: "WALLET", title: "Your keys stay with you", body: "Connect Phantom, Solflare or Backpack to see balances and send. TrenchTalk is non-custodial: we never hold your coins or see your keys, and every transaction is approved in your own wallet. Tap the eye to blur balances." },
  { id: "messages", icon: "mail", eyebrow: "MESSAGES", title: "DM your friends", body: "Once a friend request is accepted you can message instantly — with images, replies, reactions and typing indicators." },
  { id: "profile", icon: "sparkle", eyebrow: "PROFILE CUSTOMISATION", title: "Make your profile yours", body: "Pick colours, banners, fonts, avatar decorations, name styles and effects. Your look shows up everywhere you appear." },
  { id: "safety", icon: "check", eyebrow: "STAY SAFE", title: "Trade smart, stay safe", body: "Nothing here is financial advice, and calls or CAs posted by members aren’t checked or endorsed by us. Do your own research. We never hold your funds or ask for your seed phrase; anyone who does is a scammer." }
];

function Art({ id }) {
  switch (id) {
    case "welcome": return <div className="ttob-art ttob-art-welcome"><span className="ttob-ring" /><span className="ttob-ring ttob-ring-2" /><img src="/logo2.png" alt="" /></div>;
    case "home": return <div className="ttob-art ttob-art-home">
      <div className="ttob-mock ttob-composer"><span className="ttob-av" /><span className="ttob-typing">gm trenches, chart looking spicy<i /></span><b>Post</b></div>
      <div className="ttob-mock ttob-post"><span className="ttob-av ttob-av-2" /><span className="ttob-lines"><i /><i /></span></div>
      <div className="ttob-mock ttob-post ttob-post-2"><span className="ttob-av ttob-av-3" /><span className="ttob-lines"><i /><i /></span></div>
    </div>;
    case "explore": return <div className="ttob-art ttob-art-explore">
      <div className="ttob-pills"><span className="on">People</span><span>Coins</span></div>
      <div className="ttob-mock ttob-row"><span className="ttob-av" /><span className="ttob-lines"><i /><i /></span><b>Follow</b></div>
      <div className="ttob-mock ttob-row ttob-coin"><span className="ttob-coin-dot" /><span className="ttob-lines"><i /><i /></span><em>+42%</em></div>
      <div className="ttob-mock ttob-row ttob-coin ttob-coin-2"><span className="ttob-coin-dot" /><span className="ttob-lines"><i /><i /></span><em className="down">−8%</em></div>
    </div>;
    case "communities": return <div className="ttob-art ttob-art-communities">
      <div className="ttob-chlist">
        <span className="ttob-cat">⌄ CHAT</span>
        <span className="ttob-ch on"><b>#</b> general <em>🐢</em></span>
        <span className="ttob-ch"><b>#</b> alpha-calls</span>
        <span className="ttob-ch"><b>#</b> degen-hour <em className="nsfw">18+</em></span>
        <span className="ttob-cat">⌄ HOLDERS ONLY</span>
        <span className="ttob-ch"><b>💎</b> holder-lounge <em>🔒</em></span>
      </div>
      <div className="ttob-roles">
        <span style={{ "--c": "#5b8def" }}>🛡️ Moderator</span>
        <span style={{ "--c": "#faa61a" }}>🦍 OG Ape</span>
        <span style={{ "--c": "#3ba55c" }}>💎 Holder</span>
      </div>
    </div>;
    case "wallet": return <div className="ttob-art ttob-art-wallet">
      <div className="ttob-walletcard">
        <span className="ttob-wl-label">BALANCE</span>
        <span className="ttob-wl-amount"><i>12.48 SOL</i><span className="ttob-wl-eye">👁</span></span>
        <span className="ttob-wl-row"><span className="ttob-coin-dot" /><span className="ttob-lines"><i /></span><em>+3.1%</em></span>
      </div>
      <span className="ttob-wl-lock">🔒 Non-custodial · you sign every transaction</span>
    </div>;
    case "messages": return <div className="ttob-art ttob-art-messages">
      <span className="ttob-bubble">you seen this one?</span>
      <span className="ttob-bubble me">checking the CA now 👀</span>
      <span className="ttob-bubble">🔥🔥</span>
      <span className="ttob-dots"><i /><i /><i /></span>
    </div>;
    case "profile": return <div className="ttob-art ttob-art-profile">
      <div className="ttob-card"><div className="ttob-banner" /><span className="ttob-pfp" /><span className="ttob-name">your name</span><span className="ttob-badge">OG</span></div>
      <span className="ttob-spark s1">✦</span><span className="ttob-spark s2">✦</span><span className="ttob-spark s3">✦</span>
    </div>;
    default: return <div className="ttob-art ttob-art-safety"><div className="ttob-shield"><Icon name="check" size={34} stroke={2.6} /></div><span className="ttob-nfa">NFA · DYOR</span></div>;
  }
}

export default function Onboarding({ name, onFinish, onNavigate }) {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef(null);
  const touchX = useRef(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  const finish = useCallback((reason, page) => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => { onFinish?.(reason); if (page) onNavigate?.(page); }, 220);
  }, [closing, onFinish, onNavigate]);

  const go = useCallback((next) => {
    if (next < 0 || next >= STEPS.length) return;
    setDirection(next > index ? 1 : -1);
    setIndex(next);
  }, [index]);

  useEffect(() => { dialogRef.current?.focus(); }, []);
  useEffect(() => {
    // Capture phase so the tutorial handles its keys before Settings (Esc) or anything behind it.
    const onKey = (event) => {
      if (!["ArrowRight", "ArrowLeft", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "ArrowRight") last ? finish("completed") : go(index + 1);
      else if (event.key === "ArrowLeft") go(index - 1);
      else finish("skipped");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [index, last, go, finish]);

  return (
    <div className={`ttob-backdrop ${closing ? "is-closing" : ""}`} role="presentation">
      <section
        className="ttob-dialog" role="dialog" aria-modal="true" aria-labelledby="ttob-title" aria-describedby="ttob-body" tabIndex={-1} ref={dialogRef}
        onTouchStart={event => { touchX.current = event.touches[0].clientX; }}
        onTouchEnd={event => {
          if (touchX.current == null) return;
          const delta = event.changedTouches[0].clientX - touchX.current; touchX.current = null;
          if (Math.abs(delta) > 50) delta < 0 ? (last ? null : go(index + 1)) : go(index - 1);
        }}
      >
        <div className="ttob-progress" aria-hidden="true"><i style={{ transform: `scaleX(${(index + 1) / STEPS.length})` }} /></div>
        <header className="ttob-top">
          <span className="ttob-step"><b key={index}>{index + 1}</b> / {STEPS.length}</span>
          {!last && <button type="button" className="ttob-skip" onClick={() => finish("skipped")}>Skip tour</button>}
        </header>

        <div className={`ttob-slide ${direction > 0 ? "from-right" : "from-left"}`} key={step.id} aria-live="polite">
          <span className="ttob-sweep" aria-hidden="true" />
          <Art id={step.id} />
          <span className="ttob-eyebrow">{step.icon && <Icon name={step.icon} size={14} stroke={2.4} />}{step.eyebrow}</span>
          <h2 id="ttob-title">{step.id === "welcome" && name ? (/[.!?]$/.test(name) ? `Welcome, ${name}` : `Welcome, ${name}.`) : step.title}</h2>
          {step.id === "welcome" && name && <p className="ttob-sub">{step.title}</p>}
          <p id="ttob-body" className="ttob-body">{step.body}</p>
        </div>

        <div className="ttob-dots" role="tablist" aria-label="Tutorial steps">
          {STEPS.map((item, dot) => <button key={item.id} type="button" role="tab" aria-selected={dot === index} aria-label={`Step ${dot + 1}: ${item.eyebrow.toLowerCase()}`} className={dot === index ? "on" : dot < index ? "done" : ""} onClick={() => go(dot)} />)}
        </div>

        <footer className="ttob-actions">
          {index > 0 ? <button type="button" className="ttob-back" onClick={() => go(index - 1)}>Back</button> : <span />}
          {last ? (
            <div className="ttob-final">
              <button type="button" className="ttob-ghost" onClick={() => finish("completed", "profile-customisation")}>Customise profile</button>
              <button type="button" className="ttob-next is-pulse" onClick={() => finish("completed", "explore")}>Let’s go</button>
            </div>
          ) : (
            <button type="button" className="ttob-next is-pulse" onClick={() => go(index + 1)}>{index === 0 ? "Show me around" : "Next"}<Icon name="chevron" size={16} stroke={2.6} /></button>
          )}
        </footer>
      </section>
    </div>
  );
}
