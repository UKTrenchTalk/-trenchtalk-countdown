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
  // +20 new 3D / floating / glowing avatar decorations
  ["cyberhalo", "Cyber Halo"],
  ["angelwings", "Angel Wings"],
  ["devilhorns", "Devil Horns"],
  ["solarcorona", "Solar Corona"],
  ["crystalshard", "Crystal Shard"],
  ["liquidgold", "Liquid Gold 3D"],
  ["plasmavortex", "Plasma Vortex"],
  ["neoncrown", "Neon Crown 3D"],
  ["saturnrings", "Saturn Rings"],
  ["emeraldflame", "Emerald Flame"],
  ["frostprism", "Frost Prism"],
  ["voidportal", "Void Portal"],
  ["diamondlaurel", "Diamond Laurel"],
  ["glitchcube", "Glitch Cube"],
  ["lightningarc", "Lightning Arc"],
  ["matrixring", "Matrix Ring"],
  ["rubycrest", "Ruby Crest"],
  ["celestialmoon", "Celestial Moon"],
  ["phoenixaura", "Phoenix Aura"],
  ["obsidianbevel", "Obsidian Bevel"],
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
  // +20 new animated profile effects
  ["cybergrid", "Cyber Grid"],
  ["stardust", "Stardust"],
  ["neonrain", "Neon Rain"],
  ["sakura", "Sakura Petals"],
  ["lightning", "Storm Flash"],
  ["holowave", "Holo Wave"],
  ["lasergrid", "Laser Scan"],
  ["fireflies", "Fireflies"],
  ["icecrystals", "Frost Mist"],
  ["vortex", "Cosmic Vortex"],
  ["sunbeams", "Sunbeams"],
  ["radar", "Radar Sweep"],
  ["velvet", "Velvet Sheen"],
  ["plasma", "Plasma Field"],
  ["binary", "Code Rain"],
  ["hearts", "Soft Glow"],
  ["diamonddust", "Diamond Dust"],
  ["lava", "Molten Glow"],
  ["oceanwave", "Ocean Caustics"],
  ["eclipse", "Solar Eclipse"],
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
  // +20 new name styles
  ["cyberpunk", "Cyberpunk"],
  ["emerald", "Emerald"],
  ["crimson", "Crimson"],
  ["ice", "Glacial Ice"],
  ["sunset", "Sunset"],
  ["vaporwave", "Vaporwave"],
  ["toxic", "Toxic Lime"],
  ["obsidian", "Obsidian"],
  ["rosegold", "Rose Gold"],
  ["diamond", "Diamond"],
  ["inferno", "Inferno"],
  ["nebula", "Nebula"],
  ["mint", "Electric Mint"],
  ["royal", "Royal Purple"],
  ["titanium", "Titanium"],
  ["sakura", "Sakura"],
  ["electric", "Electric Blue"],
  ["copper", "Copper"],
  ["phantom", "Phantom"],
  ["solarpunk", "Solarpunk"],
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
  // +20 new curated profile themes
  ["cyberpunk", "Cyberpunk", "#0d0a1f", "#00f0ff", "#f0f8ff"],
  ["sakura", "Sakura", "#fff0f6", "#ff7eb6", "#4a1530"],
  ["obsidian", "Obsidian", "#0c0d10", "#a0aec0", "#f7fafc"],
  ["emerald", "Emerald", "#081c15", "#2dd4bf", "#e6fffa"],
  ["crimson", "Crimson", "#1f0a0e", "#ff3b5c", "#fff0f2"],
  ["arctic", "Arctic", "#eaf4ff", "#38bdf8", "#0c2d48"],
  ["lavender", "Lavender", "#f3eeff", "#9f7aea", "#2d1b54"],
  ["espresso", "Espresso", "#1c1410", "#d4a373", "#faf3eb"],
  ["vapor", "Vaporwave", "#1a0b2e", "#ff6ec7", "#fce7f3"],
  ["forest", "Deep Forest", "#0b1a12", "#4ade80", "#ecfdf5"],
  ["cobalt", "Cobalt", "#0a1628", "#3b82f6", "#eff6ff"],
  ["peach", "Peach", "#fff3eb", "#fb923c", "#431407"],
  ["nebula", "Nebula", "#120c24", "#c084fc", "#f5f3ff"],
  ["rosegold", "Rose Gold", "#241418", "#f4a29e", "#fff1f0"],
  ["toxic", "Acid Lime", "#0e1508", "#a3e635", "#f7fee7"],
  ["slate", "Slate Pro", "#161b22", "#58a6ff", "#f0f6fc"],
  ["sahara", "Sahara", "#fdf6e3", "#d97706", "#3b2306"],
  ["amethyst", "Amethyst", "#190e26", "#e879f9", "#fdf4ff"],
  ["aqua", "Aqua Glass", "#e0fbfc", "#06b6d4", "#083344"],
  ["volcano", "Volcano", "#1a0b07", "#f97316", "#fff7ed"],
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
  return <span className={"tt-deco tt-deco-" + deco} aria-hidden="true" />;
}

// Wraps any avatar element with its decoration.
export function DecoratedAvatar({ decoration, className = "", children }) {
  const deco = decorationId(decoration);
  return (
    <div className={"tt-deco-wrap " + (deco !== "none" ? "has-deco " : "") + className}>
      {children}
      <AvatarDecoration id={deco} />
    </div>
  );
}

// Animated overlay for a profile card.
export function ProfileEffect({ id }) {
  const fx = effectId(id);
  if (fx === "none") return null;
  return <div className={"tt-profile-effect tt-fx-" + fx} aria-hidden="true" />;
}
