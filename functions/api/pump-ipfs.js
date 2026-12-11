// TrenchTalk "Create a memecoin": metadata upload proxy (Cloudflare Pages Function, free).
//
//   POST /api/pump-ipfs   multipart/form-data: file, name, symbol, description, twitter?, telegram?, website?
//   -> { metadataUri, imageUrl, metadata }
//   GET  /api/pump-ipfs   -> { ready }   (is the IPFS key configured?)
//
// Pump.fun retired its keyless https://pump.fun/api/ipfs upload in Oct 2026, so coins now need their own
// IPFS pin. This pins the public token image + metadata JSON on Pinata's free plan and answers
// https://ipfs.io/ipfs/<cid> links (the same host pump.fun coins use).
//
// Secret (Cloudflare Pages > Settings > Variables and Secrets, type "Secret"):
//   PINATA_JWT = the JWT from a free Pinata account (app.pinata.cloud > API Keys > New key, "Files: Write").
// The JWT stays on the server; the browser never sees it. Only public coin details pass through here.
// No keys, wallets or transactions ever pass through here: the mint keypair is generated in the
// browser and the launch transaction is signed only in the browser and the user's own wallet.

const PINATA_UPLOAD = "https://uploads.pinata.cloud/v3/files";
const GATEWAY = "https://ipfs.io/ipfs/";
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*trenchtalk\.live$|^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^(tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/i;
const IMAGE = /^image\/(png|jpe?g|gif|webp)$/i;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const link = (value) => {
  const v = text(value, 200);
  if (!v) return "";
  try { const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); return /^https?:$/.test(u.protocol) ? u.toString() : ""; } catch { return ""; }
};

export async function onRequestPost({ request, env }) {
  const jwt = (env?.PINATA_JWT || "").trim();
  if (!jwt) return json({ error: "Direct launching isn't switched on yet (the IPFS key is missing). Nothing was launched. Use Open on Pump.fun for now." }, 503);
  const origin = request.headers.get("Origin") || "";
  if (origin && !ALLOWED_ORIGIN.test(origin)) return json({ error: "Origin not allowed." }, 403);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BYTES + 64 * 1024) return json({ error: "Image is over 5 MB." }, 413);

  let form;
  try { form = await request.formData(); } catch { return json({ error: "Send the token details as form data." }, 400); }
  const file = form.get("file");
  const name = text(form.get("name"), 32);
  const symbol = text(form.get("symbol"), 10).replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (!file || typeof file === "string") return json({ error: "A token image is required." }, 400);
  if (!IMAGE.test(file.type || "")) return json({ error: "Use a PNG, JPG, GIF or WebP image." }, 400);
  if (file.size > MAX_BYTES) return json({ error: "Image is over 5 MB." }, 413);
  if (name.length < 2 || symbol.length < 2) return json({ error: "Add a name and a ticker." }, 400);

  const pin = async (blob, filename) => {
    const body = new FormData();
    body.append("network", "public");
    body.append("name", filename);
    body.append("file", blob, filename);
    const res = await fetch(PINATA_UPLOAD, { method: "POST", headers: { Authorization: `Bearer ${jwt}` }, body });
    const data = await res.json().catch(() => null);
    const cid = data?.data?.cid;
    if (!res.ok || !cid) throw new Error(`HTTP ${res.status}`);
    return `${GATEWAY}${cid}`;
  };

  try {
    const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
    const image = await pin(file, `${symbol.toLowerCase()}-image.${ext}`);
    const metadata = {
      name, symbol, description: text(form.get("description"), 500), image, showName: true,
      createdOn: "https://trenchtalk.live",
      twitter: link(form.get("twitter")), telegram: link(form.get("telegram")), website: link(form.get("website"))
    };
    for (const key of ["twitter", "telegram", "website"]) if (!metadata[key]) delete metadata[key];
    const metadataUri = await pin(new Blob([JSON.stringify(metadata)], { type: "application/json" }), `${symbol.toLowerCase()}-metadata.json`);
    return json({ metadataUri, imageUrl: image, metadata });
  } catch (err) {
    return json({ error: `Couldn't pin the token image and details to IPFS (${String(err?.message || err).slice(0, 40)}). Nothing was launched. Try again.` }, 502);
  }
}

export function onRequestGet({ env }) {
  return json({ ready: !!(env?.PINATA_JWT || "").trim() });
}

export function onRequest() { // other methods
  return json({ error: "Use POST." }, 405);
}
