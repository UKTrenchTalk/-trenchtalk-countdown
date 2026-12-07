// Generates crawlable static legal pages in public/legal/ from src/legal/legalContent.js.
// Run after editing the legal text:   node scripts/build-legal-pages.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LEGAL_DOCS, LEGAL_VERSION, LEGAL_EFFECTIVE_DATE, LEGAL_ENTITY } from "../src/legal/legalContent.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "public/legal");
mkdirSync(outDir, { recursive: true });

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inline = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
const block = (b) => Array.isArray(b) ? `<ul>${b.map((li) => `<li>${inline(li)}</li>`).join("")}</ul>`
  : typeof b === "object" ? `<div class="note">${inline(b.note)}</div>` : `<p>${inline(b)}</p>`;

const css = `
:root{color-scheme:only dark}*{box-sizing:border-box}
body{margin:0;background:#0f1f14;color:#e8efe2;font:16px/1.65 'DM Sans',system-ui,-apple-system,Segoe UI,sans-serif}
a{color:#D4FB0C}header{border-bottom:1px solid rgba(212,251,12,.14);background:#132a1b}
.bar{max-width:880px;margin:0 auto;padding:16px 22px;display:flex;align-items:center;justify-content:space-between;gap:14px}
.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:800;letter-spacing:-.02em}
.brand img{width:30px;height:30px;border-radius:8px}.open{background:#D4FB0C;color:#10200f;text-decoration:none;font-weight:800;font-size:14px;padding:9px 16px;border-radius:999px}
main{max-width:880px;margin:0 auto;padding:34px 22px 60px}.eyebrow{color:#D4FB0C;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
h1{font-size:clamp(32px,6vw,46px);line-height:1.05;letter-spacing:-.035em;margin:10px 0 10px}
.meta{color:#9fb19a;font-size:14px}.summary{font-size:18px;color:#cfdac8;margin:18px 0 26px}
nav.docs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 30px}nav.docs a{color:#cfdac8;text-decoration:none;border:1px solid rgba(212,251,12,.22);padding:7px 13px;border-radius:999px;font-size:14px;font-weight:600}
nav.docs a[aria-current]{background:#D4FB0C;color:#10200f;border-color:#D4FB0C}
section{border-top:1px solid rgba(255,255,255,.08);padding:22px 0 6px}h2{font-size:20px;letter-spacing:-.01em;margin:0 0 10px;color:#fff}
ul{padding-left:20px}li{margin:6px 0}.note{border:1px solid rgba(212,251,12,.4);background:rgba(212,251,12,.08);border-radius:14px;padding:14px 16px;margin:14px 0}
footer{color:#8fa189;font-size:13px;max-width:880px;margin:0 auto;padding:0 22px 40px}
.cards{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}.card{display:block;text-decoration:none;color:inherit;border:1px solid rgba(212,251,12,.2);border-radius:16px;padding:18px;background:#132a1b}.card strong{color:#fff;font-size:17px}.card p{margin:6px 0 0;color:#a9b8a3;font-size:14px}`;

function page({ title, description, path, body, current }) {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · TrenchTalk</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="https://${LEGAL_ENTITY.site}${path}">
<meta property="og:title" content="${esc(title)} · TrenchTalk">
<meta property="og:description" content="${esc(description)}">
<meta name="theme-color" content="#0f1f14">
<link rel="icon" href="/logo2.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;800&display=swap" rel="stylesheet">
<style>${css}</style>
</head>
<body>
<header><div class="bar"><a class="brand" href="/"><img src="/logo2.png" alt="">TrenchTalk</a><a class="open" href="/">Open TrenchTalk</a></div></header>
<main>
<nav class="docs" aria-label="Legal documents"><a href="/legal/"${current === "index" ? ' aria-current="page"' : ""}>All</a>${LEGAL_DOCS.map((d) => `<a href="/legal/${d.id}.html"${current === d.id ? ' aria-current="page"' : ""}>${esc(d.title)}</a>`).join("")}</nav>
${body}
</main>
<footer>© ${new Date().getFullYear()} TrenchTalk · ${esc(LEGAL_ENTITY.legalName)} · ${esc(LEGAL_ENTITY.email)} · Nothing on TrenchTalk is financial advice.</footer>
</body>
</html>
`;
}

for (const doc of LEGAL_DOCS) {
  const body = `<span class="eyebrow">TrenchTalk legal</span>
<h1>${esc(doc.title)}</h1>
<div class="meta">Version ${esc(LEGAL_VERSION)} · Effective ${esc(LEGAL_EFFECTIVE_DATE)}</div>
<p class="summary">${inline(doc.summary)}</p>
${doc.sections.map((s) => `<section><h2>${esc(s.heading)}</h2>${s.blocks.map(block).join("\n")}</section>`).join("\n")}`;
  writeFileSync(resolve(outDir, `${doc.id}.html`), page({ title: doc.title, description: doc.summary, path: `/legal/${doc.id}`, body, current: doc.id }));
}

writeFileSync(resolve(outDir, "index.html"), page({
  title: "Legal", description: "TrenchTalk's Terms of Service, Privacy Policy, Risk Disclaimer, Community Guidelines and Cookie Notice.", path: "/legal/", current: "index",
  body: `<span class="eyebrow">TrenchTalk legal</span><h1>Legal &amp; safety</h1><p class="summary">Nothing on TrenchTalk is financial advice. Please read these before using the app.</p>
<div class="cards">${LEGAL_DOCS.map((d) => `<a class="card" href="/legal/${d.id}.html"><strong>${esc(d.title)}</strong><p>${inline(d.summary)}</p></a>`).join("")}</div>`
}));
console.log(`Wrote ${LEGAL_DOCS.length + 1} pages to public/legal/`);
