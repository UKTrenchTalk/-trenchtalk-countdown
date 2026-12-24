// TC-111: 1-Click Shareable Trench Card PNG generator (pure HTML5 Canvas, zero external dependencies).
import { fmtMoney, fmtPrice, fmtChange } from "./format.js";

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function renderTrenchCardCanvas({ coin, safety, trenchScore, athData, holders }) {
  const W = 1200, H = 630;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const m = coin?.market || {};

  // Background gradient (deep forest -> near black)
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#102317");
  bg.addColorStop(0.55, "#0a120e");
  bg.addColorStop(1, "#07090b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle lime glow accent orb
  const glow = ctx.createRadialGradient(1040, 120, 20, 1040, 120, 380);
  glow.addColorStop(0, "rgba(197, 255, 74, 0.22)");
  glow.addColorStop(1, "rgba(197, 255, 74, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  ctx.strokeStyle = "rgba(197, 255, 74, 0.25)";
  ctx.lineWidth = 2;
  roundRect(ctx, 28, 28, W - 56, H - 56, 28);
  ctx.stroke();

  // Top neon-lime stripe
  const stripe = ctx.createLinearGradient(60, 0, W - 60, 0);
  stripe.addColorStop(0, "#c5ff4a");
  stripe.addColorStop(0.5, "#22e07a");
  stripe.addColorStop(1, "rgba(34,224,122,0)");
  ctx.fillStyle = stripe;
  roundRect(ctx, 64, 58, 210, 6, 3);
  ctx.fill();

  // Brand wordmark
  ctx.font = "800 22px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#c5ff4a";
  ctx.fillText("TRENCHTALK", 64, 100);
  ctx.font = "600 18px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "rgba(238,245,230,0.55)";
  ctx.fillText("NATIVE COIN SNAPSHOT", 222, 100);

  // Token name + ticker
  ctx.font = "800 58px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#f4f9ef";
  const name = String(coin?.name || "Unknown").slice(0, 22);
  ctx.fillText(name, 64, 186);

  const symText = `$${String(coin?.symbol || "?").toUpperCase()}`;
  ctx.font = "800 26px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#c5ff4a";
  ctx.fillText(symText + (coin?.chainId ? ` · ${coin.chainId.toUpperCase()}` : ""), 64, 228);

  // Main MC + Price hero
  const mcVal = m.marketCapOrFdv ? fmtMoney(m.marketCapOrFdv) : "—";
  const mcLbl = m.valuationType === "FDV" ? "FDV" : "MARKET CAP";
  ctx.font = "700 18px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "rgba(238,245,230,0.55)";
  ctx.fillText(mcLbl, 64, 304);

  ctx.font = "800 84px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(mcVal, 64, 386);

  // 24h delta pill next to MC
  const chg24 = fmtChange(m.priceChange24h);
  if (chg24) {
    const isUp = Number(m.priceChange24h) >= 0;
    const mcW = ctx.measureText(mcVal).width;
    const px = 64 + mcW + 26;
    const py = 330;
    ctx.font = "800 28px system-ui, -apple-system, Segoe UI, sans-serif";
    const pw = ctx.measureText(`${chg24} 24h`).width + 38;
    ctx.fillStyle = isUp ? "rgba(34, 224, 122, 0.18)" : "rgba(255, 77, 94, 0.2)";
    roundRect(ctx, px, py, pw, 52, 26);
    ctx.fill();
    ctx.fillStyle = isUp ? "#22e07a" : "#ff4d5e";
    ctx.fillText(`${chg24} 24h`, px + 19, py + 36);
  }

  // Price line
  ctx.font = "700 24px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "rgba(238,245,230,0.75)";
  ctx.fillText(`Price ${fmtPrice(m.priceUsd)}`, 64, 434);

  // Trench Score badge (top right)
  if (trenchScore) {
    const bx = W - 268, by = 78, bw = 200, bh = 166;
    const toneColor = trenchScore.tone === "good" ? "#22e07a" : trenchScore.tone === "warn" ? "#fbbf24" : "#ff4d5e";
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    roundRect(ctx, bx, by, bw, bh, 24);
    ctx.fill();
    ctx.strokeStyle = toneColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = "800 15px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillStyle = "rgba(238,245,230,0.65)";
    ctx.textAlign = "center";
    ctx.fillText("TRENCH SCORE", bx + bw / 2, by + 34);
    ctx.font = "900 72px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillStyle = toneColor;
    ctx.fillText(trenchScore.grade, bx + bw / 2, by + 114);
    ctx.font = "700 20px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillStyle = "#f4f9ef";
    ctx.fillText(`${trenchScore.score} / 100`, bx + bw / 2, by + 148);
    ctx.textAlign = "left";
  }

  // Bottom stat tiles
  const athDist = athData?.athPrice && m.priceUsd ? ((m.priceUsd - athData.athPrice) / athData.athPrice) * 100 : null;
  const tiles = [
    ["LIQUIDITY", m.liquidity ? fmtMoney(m.liquidity) : "N/A"],
    ["24H VOLUME", m.volume24h ? fmtMoney(m.volume24h) : "N/A"],
    ["HOLDERS", holders?.count ? Number(holders.count).toLocaleString() : safety?.holderCount ? Number(safety.holderCount).toLocaleString() : "N/A"],
    ["FROM ATH", athDist != null ? `${athDist.toFixed(1)}%` : "N/A"],
    ["SAFETY", safety?.score != null ? `${safety.score}/100 risk` : safety?.level ? safety.level.toUpperCase() : "N/A"],
  ];
  const gap = 16;
  const tw = (W - 128 - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach(([label, val], i) => {
    const x = 64 + i * (tw + gap), y = 478;
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    roundRect(ctx, x, y, tw, 84, 16);
    ctx.fill();
    ctx.font = "800 13px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillStyle = "rgba(238,245,230,0.52)";
    ctx.fillText(label, x + 16, y + 30);
    ctx.font = "800 24px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillStyle = "#f4f9ef";
    ctx.fillText(val, x + 16, y + 64);
  });

  // Footer
  ctx.font = "600 15px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = "rgba(238,245,230,0.42)";
  const stamp = new Date().toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const caShort = coin?.mint && coin.source !== "coingecko" ? ` · CA ${coin.mint.slice(0, 6)}…${coin.mint.slice(-6)}` : "";
  ctx.fillText(`Snapshot ${stamp}${caShort} · Not financial advice`, 64, 594);

  return canvas;
}

export function downloadCanvasPng(canvas, filename) {
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function copyCanvasPng(canvas) {
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") return false;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return false;
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return true;
}
