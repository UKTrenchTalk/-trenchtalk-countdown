// Discord-style profile cosmetics for TrenchTalk — pure CSS, no paid assets.
// Stored on the profile as:  decoration (existing field), profileTheme (existing field),
// profileEffect + nameStyle (new string fields).
import "./ProfileCosmetics.css";

export const AVATAR_DECORATIONS = [
  ["none", "None"],
  ["ring", "Accent ring"],
  ["neon", "Neon pulse"],
  ["rainbow", "Prism"],
  ["flame", "Inferno"],
  ["diamond", "Diamond"],
  ["orbit", "Orbit"],
  ["spark", "Sparkle"],
  ["halo", "Halo"],
  ["crown", "Crown"],
  ["rocket", "To the moon"],
  ["terminal", "Terminal"],
  ["pixel", "Dotted"],
  // TC-46: Premium-exclusive frames
  ["aurora", "Aurora frame"],
  ["holo", "Holographic"],
  ["goldcrest", "Gold crest"],
];

export const PROFILE_EFFECTS = [
  ["none", "None"],
  ["snow", "Snowfall"],
  ["stars", "Starlight"],
  ["confetti", "Confetti"],
  ["embers", "Embers"],
  ["pump", "Green candles"],
  ["matrix", "Matrix"],
  ["aurora", "Aurora"],
  ["bubbles", "Bubbles"],
  ["gold", "Gold rain"],
  ["prism", "Prism shimmer"], // TC-46: Premium-exclusive
];

export const NAME_STYLES = [
  ["none", "Default"],
  ["gradient", "Gradient"],
  ["glow", "Glow"],
  ["neon", "Neon"],
  ["gold", "Gold"],
  ["chrome", "Chrome"],
  ["rainbow", "Rainbow"],
  ["glitch", "Glitch"],
  // TC-46: Premium-exclusive gradients
  ["aurora", "Aurora"],
  ["holo", "Holo"],
  ["molten", "Molten gold"],
];

// Card styles (existing profileTheme values) + Nitro-style two-colour gradient.
export const CARD_STYLES = [
  ["minimal", "Minimal"],
  ["gradient", "Gradient"],
  ["glow", "Soft glow"],
  ["outline", "Accent outline"],
];

// [id, label, card (primary), accent, name/text]
export const THEME_PRESETS = [
  ["sage", "Sage", "#e4eadc", "#b9d85a", "#263827"],
  ["trench", "Trench", "#141a12", "#c5ff4a", "#f1f7e6"],
  ["midnight", "Midnight", "#101426", "#7c8cff", "#eef0ff"],
  ["sunset", "Sunset", "#2a1220", "#ff7a59", "#ffe9e1"],
  ["ocean", "Ocean", "#0d2a33", "#3ad6c8", "#e3fbf8"],
  ["royal", "Royal", "#1b1030", "#b98cff", "#f3ecff"],
  ["ember", "Ember", "#1e0f0a", "#ff9f1c", "#fff1df"],
  ["gold", "Bullion", "#1a1608", "#f5c84c", "#fff6d8"],
  ["candy", "Candy", "#ffe3f1", "#ff5fa8", "#4a1030"],
  ["mint", "Mint", "#e6fff4", "#2ed39a", "#0f3b2b"],
];

function mixHex(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

// Fields a preset writes (all existing profile fields).
export function presetFields([, , card, accent, name]) {
  return {
    cardColor: card,
    accentColor: accent,
    nameColor: name,
    borderColor: mixHex(card, accent, 0.35),
    avatarBorderColor: card,
    profileTheme: "gradient",
  };
}

const known = (list, value) => (list.some(([id]) => id === value) ? value : "none");
export const decorationId = (v) => known(AVATAR_DECORATIONS, v);
export const effectId = (v) => known(PROFILE_EFFECTS, v);
export const nameStyleId = (v) => known(NAME_STYLES, v);

// Decoration overlay — place inside a .tt-deco-wrap next to the avatar.
export function AvatarDecoration({ id }) {
  const deco = decorationId(id);
  if (deco === "none") return null;
  return <span className={`tt-deco tt-deco-${deco}`} aria-hidden="true" />;
}

// Wraps any avatar element with its decoration.
export function DecoratedAvatar({ decoration, className = "", children }) {
  const deco = decorationId(decoration);
  return (
    <div className={`tt-deco-wrap ${deco !== "none" ? "has-deco" : ""} ${className}`}>
      {children}
      <AvatarDecoration id={deco} />
    </div>
  );
}

// Animated overlay for a profile card.
export function ProfileEffect({ id }) {
  const fx = effectId(id);
  if (fx === "none") return null;
  return <div className={`tt-profile-effect tt-fx-${fx}`} aria-hidden="true" />;
}
