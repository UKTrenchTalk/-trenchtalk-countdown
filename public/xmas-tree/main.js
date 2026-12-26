// ============================================================================
//  MERRY CHRISTMAS, CAITLAN  —  a 3D Christmas tree made of "I love you"
//  Thousands of crisp "I love you" text particles fly in from a scattered
//  cloud and assemble into:
//     • "Merry Christmas"  (big letters made of small "I love you"s)  — top
//     • a tiered 3D Christmas tree with a golden star, ornaments & trunk
//     • "Caitlan, my love" (big letters made of small "I love you"s)  — bottom
//
//  Everything you're likely to want to tweak lives in CONFIG below.
// ============================================================================

import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/controls/OrbitControls.js";

// ============================================================================
//  CONFIG  —  edit freely!
// ============================================================================
const CONFIG = {
  // ---- Wording -------------------------------------------------------------
  particleText: "I love you",          // the phrase every single particle is made of
  topText: "Merry Christmas",          // big letters above the tree
  bottomText: "Caitlan, my love",      // big letters under the tree

  // ---- Colours -------------------------------------------------------------
  colors: {
    background: "#000000",
    treeDeep: "#0b6b34",      // deep pine green inside the branches
    treeGreen: "#16a34a",     // rich emerald
    treeBright: "#34d36b",    // bright green
    treeTip: "#86efac",       // minty highlights on the branch tips
    ornamentRed: "#ff2d4f",   // ruby red baubles
    ornamentGold: "#ffc83d",  // golden baubles / fairy lights
    ornamentWhite: "#fff4d6", // warm white fairy lights
    star: "#ffd24a",          // golden star
    trunk: "#b0703a",         // brown trunk
    trunkDark: "#7a4a24",
    topText: ["#fff6d0", "#ffe27a", "#ffffff"],          // Merry Christmas: warm gold / cream
    bottomText: ["#ffd0de", "#ffdcc0", "#ffe8f0", "#fffaf0"], // Caitlan, my love: rose-gold / pink / cream
  },

  // ---- Particle sizes (world units; tree is ~5 units tall) -----------------
  size: {
    tree: 0.125,      // "I love you" height on the tree
    letters: 0.046,    // "I love you" height inside the big letters (small, so the big words stay crisp)
    star: 0.05,
    trunk: 0.11,
  },

  // ---- Big letter layout ---------------------------------------------------
  letters: {
    topWidth: 6.6,        // width of "Merry Christmas" in world units
    bottomWidth: 6.6,     // width of "Caitlan, my love"
    topY: 4.35,           // vertical centre of the top text
    bottomY: -4.55,       // vertical centre of the bottom text (below the floor reflection)
    spacingX: 0.088,      // horizontal spacing between the small "I love you"s inside letters
    spacingY: 0.036,      // vertical spacing between rows of small "I love you"s
    breathe: 0.018,       // gentle breathing scale amount once assembled
  },

  // ---- Tree shape ----------------------------------------------------------
  tree: {
    top: 2.75,            // y of the tree tip (under the star)
    bottom: -1.75,        // y of the lowest branches
    radius: 2.05,         // radius of the lowest branches
    tiers: 7,             // number of branch tiers
    branchesPerTier: 7,   // branches around each tier (spirals upward)
    particles: 3000,      // "I love you"s on the foliage
    ornaments: 150,       // festive accent "I love you"s
    trunkParticles: 150,
    starParticles: 120,
  },

  // ---- Assembly animation --------------------------------------------------
  assembly: {
    duration: 10.0,       // seconds for the whole assembly
    stagger: 0.3,         // fraction of the duration used for per-particle delays
    scatterRadius: 9.0,   // how far out the scattered cloud spreads
    swirl: 1.4,           // radians of swirl while flying in
  },

  // ---- Idle motion ---------------------------------------------------------
  rotationSpeed: 0.22,    // radians / second: the tree slowly turns 360°

  // ---- Floor reflection ----------------------------------------------------
  reflection: {
    floorY: -2.55,
    strength: 0.38,
    fade: 0.95,
  },

  camera: { fov: 40 },
};

// ============================================================================
//  Setup
// ============================================================================
const params = new URLSearchParams(location.search);
const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(new THREE.Color(CONFIG.colors.background), 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 200);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.rotateSpeed = 0.8;
controls.zoomSpeed = 0.9;
controls.enablePan = false;
controls.minDistance = 1.5;
controls.maxDistance = 60;

// ============================================================================
//  Small helpers
// ============================================================================
let seed = 20261225;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}
const randRange = (a, b) => a + (b - a) * rand();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const C = CONFIG.colors;
const col = (hex) => new THREE.Color(hex);

// Particle lists. group: 0 = tree (rotates), 1 = top text, 2 = bottom text
const parts = [];
function add(p, color, size, group, delayBias = 0, reflect = false) {
  parts.push({ p, color, size, group, delayBias, reflect });
}

// ============================================================================
//  Christmas tree
// ============================================================================
const T = CONFIG.tree;

// Radius of the tree's cone at height y
function coneRadius(y) {
  const t = clamp((T.top - y) / (T.top - T.bottom), 0, 1);
  return T.radius * Math.pow(t, 0.92);
}

function foliageColor(tipness, depth) {
  // tipness: 0 inside → 1 at branch tips; depth: 0 top → 1 bottom
  const deep = col(C.treeDeep), green = col(C.treeGreen), bright = col(C.treeBright), tip = col(C.treeTip);
  let c = deep.clone().lerp(green, clamp(tipness * 1.6, 0, 1));
  c.lerp(bright, clamp((tipness - 0.45) / 0.55, 0, 1) * 0.8);
  c.lerp(tip, Math.pow(clamp((tipness - 0.7) / 0.3, 0, 1), 1.5) * 0.75);
  c.multiplyScalar(lerp(1.08, 0.86, depth) * randRange(0.9, 1.08));
  return c;
}

function buildTree() {
  const n = T.particles;
  const tierH = (T.top - T.bottom) / T.tiers;

  // 1) Inner core: a darker cone that fills the gaps so the tree looks lush
  const coreN = Math.round(n * 0.22);
  for (let i = 0; i < coreN; i++) {
    const t = Math.pow(rand(), 0.8);
    const y = lerp(T.top - 0.05, T.bottom + 0.1, t);
    const a = rand() * Math.PI * 2;
    const r = coneRadius(y) * 0.55 * Math.sqrt(rand());
    const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    add(p, foliageColor(0.1 + 0.25 * rand(), t), CONFIG.size.tree, 0, 0, true);
  }

  // 2) Tiered branches: each tier is a ring of drooping boughs, spiralling up
  const branchN = n - coreN;
  const tierWeights = [];
  for (let k = 0; k < T.tiers; k++) tierWeights.push(0.45 + (k / (T.tiers - 1)) * 1.0);
  const wSum = tierWeights.reduce((a, b) => a + b, 0);

  for (let k = 0; k < T.tiers; k++) {
    const tierTop = T.top - k * tierH;
    const tierBottom = tierTop - tierH * 1.55; // tiers overlap, like real fir boughs
    const count = Math.round((branchN * tierWeights[k]) / wSum);
    const branches = T.branchesPerTier + Math.floor(k * 0.6);
    const spiral = k * 0.62; // each tier rotated → spiral look
    const perBranch = Math.max(6, Math.round(count / branches));

    for (let b = 0; b < branches; b++) {
      const baseAngle = spiral + (b / branches) * Math.PI * 2 + randRange(-0.08, 0.08);
      for (let i = 0; i < perBranch; i++) {
        // s: 0 at the trunk → 1 at the branch tip
        const s = Math.pow(rand(), 0.7);
        const y = lerp(tierTop, tierBottom, s) + randRange(-0.04, 0.04);
        const rMax = coneRadius(lerp(tierTop, tierBottom, 1)) * 1.02;
        const r = lerp(0.04, rMax, Math.pow(s, 0.85));
        // bough fans out sideways and has needle-like jagged edges
        const fan = (0.10 + 0.42 * s) * (tierH * 1.2);
        const jag = 1 - 0.22 * Math.abs(Math.sin(s * Math.PI * 5 + b));
        const lateral = randRange(-1, 1) * fan * jag;
        const a = baseAngle;
        const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
        const p = new THREE.Vector3(0, y, 0).addScaledVector(dir, r).addScaledVector(side, lateral);
        // drooping tips
        p.y -= 0.10 * s * s * tierH * 2.0;
        // slightly lift the middle of the bough
        p.y += 0.05 * Math.sin(s * Math.PI);
        const tipness = clamp(s * 0.75 + Math.abs(lateral) / Math.max(fan, 0.001) * 0.25, 0, 1);
        add(p, foliageColor(tipness, k / (T.tiers - 1)), CONFIG.size.tree, 0, 0, true);
      }
    }
  }

  // 3) Ornaments & fairy lights scattered over the outer branches
  const accent = [C.ornamentRed, C.ornamentRed, C.ornamentGold, C.ornamentGold, C.ornamentWhite];
  for (let i = 0; i < T.ornaments; i++) {
    const t = randRange(0.12, 0.98);
    const y = lerp(T.top, T.bottom + 0.05, t);
    const a = rand() * Math.PI * 2;
    const r = coneRadius(y) * randRange(0.82, 1.04);
    const p = new THREE.Vector3(Math.cos(a) * r, y - 0.05, Math.sin(a) * r);
    const c = col(pick(accent)).multiplyScalar(randRange(1.0, 1.15));
    add(p, c, CONFIG.size.tree * 1.08, 0, 0.05, true);
  }

  // 4) Trunk
  const trunkTop = T.bottom + 0.15;
  const trunkBottom = CONFIG.reflection.floorY + 0.02;
  for (let i = 0; i < T.trunkParticles; i++) {
    const t = rand();
    const y = lerp(trunkBottom, trunkTop, t);
    const a = rand() * Math.PI * 2;
    const r = 0.26 * randRange(0.6, 1);
    const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const c = col(C.trunkDark).lerp(col(C.trunk), 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(a))).multiplyScalar(randRange(0.9, 1.1));
    add(p, c, CONFIG.size.trunk, 0, 0.1, true);
  }

  // 5) Golden star: a 5-pointed star, made of small golden "I love you"s,
  //    drawn on two crossed planes so it reads as 3D from every angle.
  const starC = new THREE.Vector3(0, T.top + 0.62, 0);
  const R = 0.62, rIn = 0.26;
  const outline = [];
  for (let i = 0; i < 10; i++) {
    const ang = Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? R : rIn;
    outline.push(new THREE.Vector2(Math.cos(ang) * rr, Math.sin(ang) * rr));
  }
  function insideStar(x, y) {
    let inside = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const xi = outline[i].x, yi = outline[i].y, xj = outline[j].x, yj = outline[j].y;
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  let placed = 0, guard = 0;
  const starPts = [];
  while (placed < Math.ceil(T.starParticles / 2) && guard++ < 20000) {
    const x = randRange(-R, R), y = randRange(-R, R);
    if (insideStar(x, y)) { starPts.push([x, y]); placed++; }
  }
  // outline points make the star shape crisp
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    for (let s = 0; s < 3; s++) starPts.push([lerp(a.x, b.x, s / 3), lerp(a.y, b.y, s / 3)]);
  }
  for (const plane of [0, Math.PI / 2]) {
    for (const [x, y] of starPts) {
      const p = new THREE.Vector3(starC.x + x * Math.cos(plane), starC.y + y, starC.z + x * Math.sin(plane));
      const c = col(C.star).lerp(col("#fff3c4"), rand() * 0.45).multiplyScalar(1.1);
      add(p, c, CONFIG.size.star, 0, 0, true);
    }
  }
}

// ============================================================================
//  Big letters made of small "I love you"s
// ============================================================================
function sampleText(text, targetWidth, spacing) {
  const fontPx = 220;
  const font = "400 " + fontPx + 'px "LettersBlack", "Arial Black", "Segoe UI", Arial, sans-serif';
  const m = document.createElement("canvas").getContext("2d");
  m.font = font;
  const w = Math.ceil(m.measureText(text).width) + 40;
  const h = Math.ceil(fontPx * 1.4);
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.font = font;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 20, h / 2);
  const data = ctx.getImageData(0, 0, w, h).data;

  const scale = targetWidth / (w - 40); // world units per pixel
  const stepX = Math.max(2, spacing.x / scale);
  const stepY = Math.max(2, spacing.y / scale);
  const pts = [];
  for (let y = stepY / 2; y < h; y += stepY) {
    // offset every other row → denser, more even packing
    const row = Math.round(y / stepY);
    const off = row % 2 === 0 ? 0 : stepX / 2;
    for (let x = stepX / 2 + off; x < w; x += stepX) {
      const ix = Math.floor(x), iy = Math.floor(y);
      if (data[(iy * w + ix) * 4 + 3] > 128) {
        pts.push([(x - w / 2) * scale, -(y - h / 2) * scale]);
      }
    }
  }
  return pts;
}

function buildLetters(text, width, yCenter, palette, group) {
  const pts = sampleText(text, width, { x: CONFIG.letters.spacingX, y: CONFIG.letters.spacingY });
  let minX = Infinity, maxX = -Infinity;
  pts.forEach(([x]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); });
  for (const [x, y] of pts) {
    const t = (x - minX) / Math.max(maxX - minX, 0.001);
    // gentle gradient across the word
    const idx = t * (palette.length - 1);
    const i0 = Math.floor(idx), i1 = Math.min(palette.length - 1, i0 + 1);
    const c = col(palette[i0]).lerp(col(palette[i1]), idx - i0).multiplyScalar(randRange(0.95, 1.06));
    add(new THREE.Vector3(x, yCenter + y, 0), c, CONFIG.size.letters, group, 0.0, false);
  }
  return pts.length;
}

async function loadFonts() {
  try {
    const letters = new FontFace("LettersBlack", `url(${new URL("letters-black.ttf", import.meta.url).href})`);
    const particles = new FontFace("ParticleBold", `url(${new URL("particle-bold.ttf", import.meta.url).href})`);
    await Promise.all([letters.load(), particles.load()]);
    document.fonts.add(letters);
    document.fonts.add(particles);
  } catch (err) {
    console.warn("Custom fonts failed to load, using fallback fonts", err);
  }
}
await loadFonts();

buildTree();
const topCount = buildLetters(CONFIG.topText, CONFIG.letters.topWidth, CONFIG.letters.topY, C.topText, 1);
const bottomCount = buildLetters(CONFIG.bottomText, CONFIG.letters.bottomWidth, CONFIG.letters.bottomY, C.bottomText, 2);

// ============================================================================
//  "I love you" texture — rendered once, large, crisp and anti-aliased
// ============================================================================
function buildTextTexture(text) {
  const S = 4; // supersampling
  const fontPx = 64 * S;
  const font = "700 " + fontPx + 'px "ParticleBold", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const m = document.createElement("canvas").getContext("2d");
  m.font = font;
  const pad = 12 * S;
  const w = THREE.MathUtils.ceilPowerOfTwo(Math.ceil(m.measureText(text).width) + pad * 2);
  const h = THREE.MathUtils.ceilPowerOfTwo(Math.ceil(fontPx * 1.35));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.font = font;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter; // no mipmaps: tiny particles stay bright instead of fading
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return { tex, aspect: w / h };
}
const textTex = buildTextTexture(CONFIG.particleText);

// ============================================================================
//  Instanced quads: one per "I love you"
// ============================================================================
const N = parts.length;
const geometry = new THREE.InstancedBufferGeometry();
const quad = new THREE.PlaneGeometry(1, 1);
geometry.index = quad.index;
geometry.setAttribute("position", quad.attributes.position);
geometry.setAttribute("uv", quad.attributes.uv);

const aTarget = new Float32Array(N * 3);
const aStart = new Float32Array(N * 3);
const aColor = new Float32Array(N * 3);
const aMisc = new Float32Array(N * 4); // size, delay, seed, group

const maxDelay = CONFIG.assembly.duration * CONFIG.assembly.stagger;
parts.forEach((pt, i) => {
  aTarget.set([pt.p.x, pt.p.y, pt.p.z], i * 3);
  aColor.set([pt.color.r, pt.color.g, pt.color.b], i * 3);
  const rr = CONFIG.assembly.scatterRadius * Math.cbrt(randRange(0.08, 1));
  const th = rand() * Math.PI * 2;
  const ph = Math.acos(randRange(-1, 1));
  aStart.set([
    rr * Math.sin(ph) * Math.cos(th) * 1.1,
    rr * Math.cos(ph) * 1.0 + 0.2,
    rr * Math.sin(ph) * Math.sin(th) * 1.1,
  ], i * 3);
  const delay = clamp(rand() * maxDelay + pt.delayBias * maxDelay * 0.5, 0, maxDelay);
  aMisc.set([pt.size, delay, rand(), pt.group], i * 4);
});

geometry.setAttribute("aTarget", new THREE.InstancedBufferAttribute(aTarget, 3));
geometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(aStart, 3));
geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(aColor, 3));
geometry.setAttribute("aMisc", new THREE.InstancedBufferAttribute(aMisc, 4));
geometry.instanceCount = N;

// Reflection geometry: only the particles flagged reflect (tree, star, trunk)
const reflIdx = parts.map((p, i) => (p.reflect ? i : -1)).filter((i) => i >= 0);
function sub(arr, stride) {
  const out = new Float32Array(reflIdx.length * stride);
  reflIdx.forEach((src, j) => { for (let k = 0; k < stride; k++) out[j * stride + k] = arr[src * stride + k]; });
  return out;
}
const reflGeometry = new THREE.InstancedBufferGeometry();
reflGeometry.index = quad.index;
reflGeometry.setAttribute("position", quad.attributes.position);
reflGeometry.setAttribute("uv", quad.attributes.uv);
reflGeometry.setAttribute("aTarget", new THREE.InstancedBufferAttribute(sub(aTarget, 3), 3));
reflGeometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(sub(aStart, 3), 3));
reflGeometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(sub(aColor, 3), 3));
reflGeometry.setAttribute("aMisc", new THREE.InstancedBufferAttribute(sub(aMisc, 4), 4));
reflGeometry.instanceCount = reflIdx.length;

const shared = {
  uTex: { value: textTex.tex },
  uAspect: { value: textTex.aspect },
  uTime: { value: 0 },
  uClock: { value: 0 },
  uDuration: { value: CONFIG.assembly.duration },
  uSwirl: { value: CONFIG.assembly.swirl },
  uFloorY: { value: CONFIG.reflection.floorY },
  uReflStrength: { value: CONFIG.reflection.strength },
  uReflFade: { value: CONFIG.reflection.fade },
  uTopY: { value: CONFIG.letters.topY },
  uBottomY: { value: CONFIG.letters.bottomY },
  uBreathe: { value: CONFIG.letters.breathe },
};

const vertexShader = `
  attribute vec3 aTarget;
  attribute vec3 aStart;
  attribute vec3 aColor;
  attribute vec4 aMisc;

  uniform float uTime;
  uniform float uClock;
  uniform float uDuration;
  uniform float uSwirl;
  uniform float uAspect;
  uniform float uMirror;
  uniform float uFloorY;
  uniform float uReflStrength;
  uniform float uReflFade;
  uniform float uTopY;
  uniform float uBottomY;
  uniform float uBreathe;
  uniform float uSpin;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  float easeOutQuint(float t) { float f = 1.0 - t; return 1.0 - f * f * f * f * f; }

  void main() {
    float size = aMisc.x;
    float delay = aMisc.y;
    float sd = aMisc.z;
    float group = aMisc.w;
    float span = max(uDuration - delay, 0.001);
    float lt = clamp((uTime - delay) / span, 0.0, 1.0);
    float e = easeOutQuint(lt);

    // Fly in from the scattered cloud, swirling as it goes
    vec3 center = mix(aStart, aTarget, e);
    float swirl = (1.0 - e) * uSwirl * (0.5 + sd);
    float cs = cos(swirl), sn = sin(swirl);
    center.xz = mat2(cs, -sn, sn, cs) * center.xz;
    float drift = 1.0 - e;
    center += drift * 0.12 * vec3(sin(uClock * 1.3 + sd * 40.0), cos(uClock * 1.1 + sd * 30.0), sin(uClock * 0.9 + sd * 20.0));

    // Gentle breathing / swaying of the big lettering once assembled
    float assembled = smoothstep(uDuration * 0.85, uDuration, uTime);
    if (group > 0.5) {
      float cy = group < 1.5 ? uTopY : uBottomY;
      float breathe = 1.0 + uBreathe * sin(uClock * 1.2 + group) * assembled;
      center.x *= breathe;
      center.y = cy + (center.y - cy) * breathe;
      center.y += assembled * 0.025 * sin(uClock * 0.9 + group * 2.0);
    }

    // The tree (group 0) slowly rotates around its vertical axis once assembled.
    // The big lettering (groups 1 & 2) stays facing forward so it stays readable.
    if (group < 0.5) {
      float csp = cos(uSpin), ssp = sin(uSpin);
      center.xz = mat2(csp, -ssp, ssp, csp) * center.xz;
    }

    // All text faces the camera so every "I love you" stays readable
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

    float h = size * mix(0.75, 1.0, e);
    float w = h * uAspect;
    vec3 world = center + camRight * position.x * w + camUp * position.y * h;

    vUv = uv;
    vColor = aColor;
    vAlpha = mix(0.55, 1.0, e);

    if (uMirror > 0.5) {
      world.y = 2.0 * uFloorY - world.y;
      float depth = max(uFloorY - world.y, 0.0);
      vAlpha *= uReflStrength * exp(-depth / uReflFade * 1.5);
    }

    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const fragmentShader = `
  uniform sampler2D uTex;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float a = texture2D(uTex, vUv).a;
    if (a < 0.02) discard;
    // slightly boost coverage so small text stays crisp and solid
    a = clamp(a * 1.6, 0.0, 1.0);
    gl_FragColor = vec4(vColor, a * vAlpha);
    #include <colorspace_fragment>
  }
`;

function makeMaterial(mirror) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uMirror: { value: mirror ? 1 : 0 } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: !mirror,
    depthTest: true,
    side: THREE.DoubleSide,
  });
}

// Tree rotates; the big lettering stays facing forward and readable.
const treeGroup = new THREE.Group();
const textGroup = new THREE.Group();
scene.add(treeGroup, textGroup);

// Split instances into tree vs text by building separate geometries.
function subsetGeometry(pred) {
  const idx = parts.map((p, i) => (pred(p) ? i : -1)).filter((i) => i >= 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute("position", quad.attributes.position);
  g.setAttribute("uv", quad.attributes.uv);
  const pickA = (arr, stride) => {
    const out = new Float32Array(idx.length * stride);
    idx.forEach((src, j) => { for (let k = 0; k < stride; k++) out[j * stride + k] = arr[src * stride + k]; });
    return out;
  };
  g.setAttribute("aTarget", new THREE.InstancedBufferAttribute(pickA(aTarget, 3), 3));
  g.setAttribute("aStart", new THREE.InstancedBufferAttribute(pickA(aStart, 3), 3));
  g.setAttribute("aColor", new THREE.InstancedBufferAttribute(pickA(aColor, 3), 3));
  g.setAttribute("aMisc", new THREE.InstancedBufferAttribute(pickA(aMisc, 4), 4));
  g.instanceCount = idx.length;
  return g;
}

const treeMesh = new THREE.Mesh(subsetGeometry((p) => p.group === 0), makeMaterial(false));
treeMesh.frustumCulled = false;
treeGroup.add(treeMesh);

const textMesh = new THREE.Mesh(subsetGeometry((p) => p.group !== 0), makeMaterial(false));
textMesh.frustumCulled = false;
textGroup.add(textMesh);

const reflection = new THREE.Mesh(reflGeometry, makeMaterial(true));
reflection.frustumCulled = false;
reflection.renderOrder = -1;
treeGroup.add(reflection);

// NOTE: billboards use the camera basis in world space, and the positions are
// computed in world space too, so the tree's rotation must be applied to the
// particle centres. Rotating treeGroup would rotate nothing, because the
// shader positions particles directly in world space. So rotation is done in
// the shader instead (see uSpin below).
// Solid glowing golden star behind the golden "I love you" particles, so the
// star shape is unmistakable from any angle (two crossed star planes).
function makeStarMesh() {
  const shape = new THREE.Shape();
  const R = 0.66, rIn = 0.28;
  for (let i = 0; i < 10; i++) {
    const ang = Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? R : rIn;
    const x = Math.cos(ang) * rr, y = Math.sin(ang) * rr;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffbf2e"), transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false });
  const g = new THREE.Group();
  const a = new THREE.Mesh(geo, mat);
  const b = new THREE.Mesh(geo, mat);
  b.rotation.y = Math.PI / 2;
  g.add(a, b);
  g.position.set(0, CONFIG.tree.top + 0.62, 0);

  // soft glow sprite
  const gc = document.createElement("canvas");
  gc.width = gc.height = 128;
  const gctx = gc.getContext("2d");
  const grad = gctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255, 214, 110, 0.85)");
  grad.addColorStop(0.35, "rgba(255, 190, 60, 0.28)");
  grad.addColorStop(1, "rgba(255, 180, 40, 0)");
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 128, 128);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.set(2.6, 2.6, 1);
  g.add(glow);
  return g;
}
const starMesh = makeStarMesh();
const starGlowGroup = new THREE.Group();
starGlowGroup.add(starMesh);
treeGroup.add(starGlowGroup);

const spinUniform = { value: 0 };
[treeMesh, textMesh, reflection].forEach((m) => { m.material.uniforms.uSpin = spinUniform; });

// ============================================================================
//  Responsive framing: fit the whole composition (top text, tree, bottom text)
// ============================================================================
const bounds = {
  halfW: Math.max(CONFIG.letters.topWidth, CONFIG.letters.bottomWidth, T.radius * 2) / 2 + 0.35,
  top: CONFIG.letters.topY + 0.75,
  bottom: CONFIG.letters.bottomY - 0.7,
};

function frameCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = w / h;
  camera.aspect = aspect;
  // Slightly wider FOV on portrait phones
  camera.fov = aspect < 0.8 ? 46 : CONFIG.camera.fov;
  camera.updateProjectionMatrix();

  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const halfH = (bounds.top - bounds.bottom) / 2;
  const centerY = (bounds.top + bounds.bottom) / 2;
  const margin = aspect < 0.8 ? 1.08 : 1.10;
  const distH = (halfH * margin) / Math.tan(vFov / 2);
  const distW = (bounds.halfW * margin) / (Math.tan(vFov / 2) * aspect);
  const dist = Math.max(distH, distW);
  controls.target.set(0, centerY, 0);
  camera.position.set(0, centerY + 0.15, dist);
  controls.update();
  renderer.setSize(w, h);
}
frameCamera();
window.addEventListener("resize", frameCamera);

// close-up inspection: ?close=1 zooms toward the tree
if (params.get("close") === "letters") {
  controls.target.set(-1.6, CONFIG.letters.topY, 0);
  camera.position.set(-1.6, CONFIG.letters.topY, 1.7);
  controls.update();
} else if (params.get("close") === "1") {
  controls.target.set(0, 0.6, 0);
  camera.position.set(0, 0.8, 4.2);
  controls.update();
}

// ============================================================================
//  Animation
// ============================================================================
const assembledImmediately = params.get("assembled") === "1";
let startTime = performance.now() / 1000;
let assemblyOffset = assembledImmediately ? CONFIG.assembly.duration + 1 : 0;

document.getElementById("replay").addEventListener("click", (ev) => {
  startTime = performance.now() / 1000;
  assemblyOffset = 0;
  ev.currentTarget.blur();
});

let stopped = false;
const clock = new THREE.Clock();
let spin = 0;
let frames = 0, fpsTime = 0;

function animate() {
  if (stopped) return;
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const now = performance.now() / 1000;
  const t = now - startTime + assemblyOffset;
  shared.uTime.value = t;
  shared.uClock.value = now;

  const assembledT = clamp((t - CONFIG.assembly.duration * 0.6) / (CONFIG.assembly.duration * 0.4), 0, 1);
  spin += dt * CONFIG.rotationSpeed * smooth(assembledT);
  spinUniform.value = spin;
  starGlowGroup.rotation.y = spin;
  // the star fades / pops in as the particles arrive
  const starIn = smooth(clamp((t - CONFIG.assembly.duration * 0.55) / (CONFIG.assembly.duration * 0.35), 0, 1));
  starMesh.scale.setScalar(Math.max(starIn, 0.0001));
  starMesh.visible = starIn > 0.001;

  controls.update();
  renderer.render(scene, camera);

  frames++;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    window.__treeStats = {
      fps: Math.round(frames / fpsTime),
      particles: N,
      topLetters: topCount,
      bottomLetters: bottomCount,
      drawCalls: renderer.info.render.calls,
    };
    frames = 0;
    fpsTime = 0;
  }
}
animate();

// Lets the TrenchTalk login overlay stop this scene when it is closed.
window.__xmasTreeStop = () => {
  stopped = true;
  window.removeEventListener("resize", frameCamera);
  controls.dispose();
  renderer.dispose();
};
