// The TrenchTalk speech-bubble mark as inline SVG (same shape as /logo2.png and the X promo videos).
// Vector so it can be stroke-drawn on the splash and stay sharp at any size. Tiny: no extra requests.
export function TTIcon({ size = 64, stroke = "#D4FB0C", className = "", strokeWidth = 4.4 }) {
  return (
    <svg className={`tt-mark ${className}`} width={size} height={size} viewBox="28 24 78 78" aria-hidden="true" focusable="false" style={{ display: "block", overflow: "visible" }}>
      <g fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="butt">
        <path className="tt-mark-a" pathLength="1" d="M83 80.5 H43.5 Q36 80.5 36 73 V39.5 Q36 32 43.5 32 H91 Q98.5 32 98.5 39.5 V94.5 L81.5 68 H51" />
        <path className="tt-mark-b" pathLength="1" d="M51 44 H81.5" />
        <path className="tt-mark-c" pathLength="1" d="M51 56 H81.5" />
      </g>
    </svg>
  );
}
