// out20: native-app feel on phones. Scrolling down tucks the top bar away and calms the compose button;
// scrolling up (or reaching the top) brings them back. Desktop and the Windows app are untouched.
const PHONE = "(max-width: 750px)";
export function initMobileChrome() {
  if (typeof window === "undefined" || !window.matchMedia) return;
  const root = document.documentElement;
  const mq = window.matchMedia(PHONE);
  let lastY = window.scrollY; let ticking = false; let hidden = false;
  const set = (h) => { if (h !== hidden) { hidden = h; root.classList.toggle("tt-chrome-hidden", h); } };
  const update = () => {
    ticking = false;
    const y = Math.max(0, window.scrollY);
    root.classList.toggle("tt-scrolled", y > 4);
    if (!mq.matches || root.classList.contains("tt-dm-chat-open")) { set(false); lastY = y; return; }
    const dy = y - lastY;
    if (y < 90) set(false);
    else if (dy > 8) set(true);
    else if (dy < -6) set(false);
    if (Math.abs(dy) > 6) lastY = y;
  };
  window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  // Any page change / tap on the tab bar shows the chrome again.
  document.addEventListener("click", (e) => { if (e.target?.closest?.(".tt-tabbar, .tt-mobile-top-actions")) set(false); }, true);
  mq.addEventListener?.("change", () => set(false));
}
