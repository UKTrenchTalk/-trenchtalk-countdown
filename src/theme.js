// TrenchTalk appearance engine.
// Every colour in the app comes from CSS variables. A theme is chosen by setting
// data-tt-theme on <html>; the full token sets live at the top of App.css.
// Custom interface colours (Settings → Appearance) are layered on top as inline
// variables, so they always win over the theme.

export const THEMES = [
  // id, label, swatch preview colours [sidebar, page, card, accent]
  { id: "sage", label: "Sage", preview: ["#1d3b26", "#e9eddf", "#f7f9f2", "#c5ff4a"] },
  { id: "forest", label: "Forest", preview: ["#0e2416", "#dde7d8", "#f2f7ef", "#b6f03c"] },
  { id: "midnight", label: "Midnight", preview: ["#0a0f0c", "#0f1512", "#18201b", "#b5e86a"] },
  { id: "light", label: "Light", preview: ["#ffffff", "#f5f6f3", "#ffffff", "#6f9a34"] },
  { id: "lime", label: "Lime", preview: ["#22370e", "#eef5da", "#fafdf0", "#c5ff4a"] },
  { id: "ocean", label: "Ocean", preview: ["#0e3341", "#e1edf0", "#f5fafb", "#7fe0d4"] },
  { id: "plum", label: "Plum", preview: ["#33203b", "#efe6f0", "#fbf6fb", "#e2a9ef"] },
  { id: "sand", label: "Sand", preview: ["#4c3b25", "#f0e8d7", "#fcf8ef", "#f2c46b"] },
  { id: "rose", label: "Rose", preview: ["#47262f", "#f4e6e3", "#fdf7f5", "#f4a3a0"] },
  { id: "mono", label: "Monochrome", preview: ["#161616", "#ebebea", "#fafafa", "#ffffff"] }
];

export const THEME_IDS = THEMES.map(theme => theme.id);

// Keys that belong to "appearance". When "Sync theme across my devices" is off,
// these are kept on this device only instead of in the account preferences doc.
export const APPEARANCE_KEYS = [
  "theme", "customColours", "sidebarColor", "tabColor", "tabTextColor",
  "pageBackgroundColor", "panelBackgroundColor", "accentColor", "primaryTextColor"
];

const DEVICE_KEY = "tt-device-appearance-v1";
export const APPEARANCE_EVENT = "tt-appearance-change";

export function readDeviceAppearance() {
  try { return JSON.parse(localStorage.getItem(DEVICE_KEY) || "null") || null; }
  catch { return null; }
}

export function writeDeviceAppearance(settings) {
  const picked = Object.fromEntries(APPEARANCE_KEYS.map(key => [key, settings[key]]));
  try { localStorage.setItem(DEVICE_KEY, JSON.stringify(picked)); } catch {}
  return picked;
}

// Settings screen → whole app, instantly (no wait for the Firestore round trip).
export function broadcastAppearance(settings) {
  try { window.dispatchEvent(new CustomEvent(APPEARANCE_EVENT, { detail: { ...settings } })); } catch {}
}

/** Merge account prefs with this device's appearance when sync is turned off. */
export function resolvePreferences(accountPrefs) {
  const prefs = accountPrefs || {};
  if (prefs.syncTheme === false) {
    const device = readDeviceAppearance();
    if (device) return { ...prefs, ...device };
  }
  return prefs;
}

function hexToRgb(hex) {
  const value = String(hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
}

/** Relative luminance, used to pick readable text on custom colours. */
export function isDark(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb.map(channel => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4;
}

const CUSTOM_VARS = [
  "--tt-sidebar", "--tt-sidebar-2", "--tt-sidebar-text", "--tt-sidebar-muted", "--tt-sidebar-line",
  "--tt-tab", "--tt-tab-text", "--tt-bg", "--tt-surface", "--tt-surface-2", "--tt-accent", "--tt-accent-ink",
  "--tt-text", "--tt-brand-text"
];

/** Apply preferences to <html>. Safe to call as often as you like. */
export function applyAppearance(rawPrefs) {
  if (typeof document === "undefined") return;
  const prefs = rawPrefs || {};
  const root = document.documentElement;
  const theme = THEME_IDS.includes(prefs.theme) ? prefs.theme : "sage";
  root.dataset.ttTheme = theme;
  root.dataset.ttCustomColours = prefs.customColours ? "true" : "false";
  root.dataset.ttApplyProfiles = prefs.applyThemeToProfiles ? "true" : "false";
  root.dataset.ttReduceMotion = prefs.reduceMotion || prefs.reduceFlashing ? "true" : "false";
  root.dataset.ttHighContrast = prefs.highContrast ? "true" : "false";
  root.dataset.ttCompact = prefs.compactMode ? "true" : "false";
  const scale = parseInt(prefs.fontScale, 10);
  root.style.setProperty("--tt-zoom", Number.isFinite(scale) && scale >= 80 && scale <= 140 ? String(scale / 100) : "1");

  CUSTOM_VARS.forEach(name => root.style.removeProperty(name));
  if (prefs.customColours) {
    const set = (name, value) => value && root.style.setProperty(name, value);
    if (prefs.sidebarColor) {
      const dark = isDark(prefs.sidebarColor);
      set("--tt-sidebar", prefs.sidebarColor);
      set("--tt-sidebar-2", `color-mix(in srgb, ${prefs.sidebarColor} 82%, ${dark ? "#ffffff" : "#000000"})`);
      set("--tt-sidebar-text", dark ? "#f3f7ef" : "#18241b");
      set("--tt-sidebar-muted", dark ? "rgba(243,247,239,.62)" : "rgba(24,36,27,.6)");
      set("--tt-sidebar-line", dark ? "rgba(255,255,255,.09)" : "rgba(0,0,0,.08)");
      set("--tt-brand-text", dark ? "#f3f7ef" : "#18241b");
    }
    set("--tt-tab", prefs.tabColor);
    set("--tt-tab-text", prefs.tabTextColor);
    set("--tt-bg", prefs.pageBackgroundColor);
    if (prefs.panelBackgroundColor) {
      set("--tt-surface", prefs.panelBackgroundColor);
      set("--tt-surface-2", `color-mix(in srgb, ${prefs.panelBackgroundColor} 92%, ${isDark(prefs.panelBackgroundColor) ? "#ffffff" : "#000000"})`);
    }
    if (prefs.accentColor) {
      set("--tt-accent", prefs.accentColor);
      set("--tt-accent-ink", isDark(prefs.accentColor) ? "#ffffff" : "#13200c");
    }
    set("--tt-text", prefs.primaryTextColor);
  }

  // Tell browsers the page already handles light/dark so Chrome/Opera/Edge
  // "auto dark mode" doesn't repaint it. "only" opts out of forced darkening.
  const scheme = theme === "midnight" ? "only dark" : "only light";
  let schemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (!schemeMeta) { schemeMeta = document.createElement("meta"); schemeMeta.name = "color-scheme"; document.head.appendChild(schemeMeta); }
  schemeMeta.setAttribute("content", scheme);
  root.style.colorScheme = scheme;

  // Browser/OS chrome (mobile address bar) follows the sidebar colour.
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement("meta"); meta.name = "theme-color"; document.head.appendChild(meta); }
  requestAnimationFrame(() => {
    const colour = getComputedStyle(root).getPropertyValue("--tt-bg").trim();
    if (colour) meta.setAttribute("content", colour);
  });
}
