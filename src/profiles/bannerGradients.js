// out21: banner gradient presets (users/{uid}.bannerGradient). Used when there's no banner image.
export const BANNER_GRADIENTS = [
  ["none", "None", ""],
  ["sunset", "Sunset", "linear-gradient(120deg, #ff7a59 0%, #ff3d77 50%, #8a2be2 100%)"],
  ["aurora", "Aurora", "linear-gradient(120deg, #0fd9a3 0%, #22a6f2 55%, #7b5cff 100%)"],
  ["ocean", "Ocean", "linear-gradient(140deg, #08306b 0%, #1170c4 55%, #4fd1e8 100%)"],
  ["neon", "Neon", "linear-gradient(120deg, #c3ff3d 0%, #36e3a0 50%, #1aa6ff 100%)"],
  ["gold", "Gold rush", "linear-gradient(120deg, #3b2500 0%, #c98a12 50%, #ffe27a 100%)"],
  ["midnight", "Midnight", "linear-gradient(150deg, #0b0f1e 0%, #2b2d6e 55%, #8f53d6 100%)"],
  ["candy", "Candy", "linear-gradient(120deg, #ffb3d9 0%, #ffd6a5 50%, #b5f0ff 100%)"],
];
const MAP = Object.fromEntries(BANNER_GRADIENTS.map(([id, , css]) => [id, css]));
export function bannerGradientCss(id) { return MAP[id] || ""; }
