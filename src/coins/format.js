// out32: number formatting for coins. Missing data shows "—", never "$0.00".
const SUB = "₀₁₂₃₄₅₆₇₈₉";
const subscript = (n) => String(n).split("").map(d => SUB[d]).join("");

export function fmtMoney(value) {
  const n = Number(value);
  if (value == null || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
  return `$${n.toFixed(n >= 100 ? 0 : 2)}`;
}

/** $64,210.55 · $1.234 · $0.04321 · $0.0₅1874 (5 zeros after the point, then 4 significant digits). */
export function fmtPrice(value) {
  const n = Number(value);
  if (value == null || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(n >= 100 ? 2 : 3)}`;
  if (n >= 0.001) return `$${n.toPrecision(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  let zeros = -Math.floor(Math.log10(n)) - 1; // zeros between "0." and the first significant digit
  let mantissa = Number((n * Math.pow(10, zeros + 1)).toFixed(3));
  if (mantissa >= 10) { zeros -= 1; mantissa = Number((mantissa / 10).toFixed(3)); }
  if (zeros < 3) return `$${n.toPrecision(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  const digits = mantissa.toFixed(3).replace(".", "").replace(/0+$/, "") || "0";
  return `$0.0${subscript(zeros)}${digits}`;
}

export function fmtChange(value) {
  const n = Number(value);
  if (value == null || value === "" || !Number.isFinite(n)) return null;
  const abs = Math.abs(n);
  const text = abs >= 1000 ? `${(abs / 1000).toFixed(1)}K` : abs >= 100 ? abs.toFixed(0) : abs.toFixed(2);
  return `${n >= 0 ? "+" : "−"}${text}%`;
}

export function fmtAge(createdAtMs) {
  const t = Number(createdAtMs);
  if (!t) return null;
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 86400 * 60) return `${Math.round(s / 86400)}d`;
  if (s < 86400 * 730) return `${Math.round(s / (86400 * 30))}mo`;
  return `${(s / (86400 * 365)).toFixed(1).replace(/\.0$/, "")}y`;
}

/** Compact axis/tooltip price for charts (no $ subscript glyphs: canvas fonts may lack them). */
export function fmtAxis(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return n.toFixed(n >= 100 ? 2 : 4);
  if (n === 0) return "0";
  return n.toPrecision(4);
}
