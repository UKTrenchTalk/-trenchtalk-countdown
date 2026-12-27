// TC-121: Yap, TrenchTalk's carrier pigeon. Minimal line icon that inherits currentColor,
// so it follows every theme's text/accent colours like the other nav icons.
export default function YapIcon({ size = 24, stroke = 1.8, className = "", title }) {
  return (
    <svg
      className={`yap-icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : "true"}
      role={title ? "img" : undefined}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      {/* body + tail */}
      <path d="M3.2 13.6c0-3.1 2.6-5.6 6.3-5.6 3.4 0 5.6 1.9 6.2 4.3l4.9 1.1-4.6 1.3c-.9 2.6-3.4 4.3-6.5 4.3-3.7 0-6.3-2.3-6.3-5.4Z" />
      {/* head */}
      <path d="M14.2 8.6c.2-2.3 1.6-3.9 3.4-3.9 1.8 0 3.1 1.3 3.1 3 0 1.2-.6 2.1-1.6 2.6" />
      {/* beak */}
      <path d="M20.7 7.1 23 8l-2.3.9" />
      {/* eye */}
      <circle cx="17.9" cy="7.4" r=".55" fill="currentColor" stroke="none" />
      {/* wing */}
      <path d="M7.2 12.1c1.6-.6 3.6-.3 4.8.9-1.2 1.6-3.3 2.2-5 1.6" />
      {/* feet */}
      <path d="M9 19v1.8M12 19.1V21" />
      {/* message scroll on the leg */}
      <path d="M12.9 20.2h2.2" />
    </svg>
  );
}
