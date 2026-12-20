// Cloudflare Pages Function: POST /api/chat-transfer
// Server-side verification helper for TrenchTalk chat transfers & wallet balance checks.
// Works alongside atomic Firestore transactions & firestore.rules.
import { signServiceAccountJwt } from "./notify.js";

const PROJECT_FALLBACK = "trenchtalk-fcd4f";
const ASSETS = new Set(["SOL", "USDC", "TRENCH"]);
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

async function getAccessToken(sa) {
  const assertion = await signServiceAccountJwt(sa);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error("Google OAuth failed");
  return data.access_token;
}

export async function onRequestPost({ request, env }) {
  try {
    const auth = request.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Missing Authorization bearer token" }, 401);
    const body = await request.json().catch(() => null);
    if (!body || !["verify_transfer", "health"].includes(body.action)) {
      return json({ error: "Invalid action" }, 400);
    }
    if (body.action === "health") return json({ ok: true, assets: [...ASSETS] });

    const rawSa = env.FIREBASE_SERVICE_ACCOUNT_JSON || env.FCM_SERVICE_ACCOUNT || "";
    if (!rawSa) return json({ error: "Service account not configured" }, 503);
    const sa = JSON.parse(rawSa);
    const projectId = sa.project_id || PROJECT_FALLBACK;
    const token = await getAccessToken(sa);
    const transferId = String(body.transferId || "").replace(/[^A-Za-z0-9_-]/g, "");
    if (!transferId) return json({ error: "Missing transferId" }, 400);

    const docUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/chatTransfers/${transferId}`;
    const r = await fetch(docUrl, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return json({ error: "Transfer not found" }, 404);
    const doc = await r.json();
    const f = doc.fields || {};
    return json({
      ok: true,
      transferId,
      status: f.status?.stringValue || "unknown",
      asset: f.asset?.stringValue || "",
      amount: Number(f.amount?.doubleValue ?? f.amount?.integerValue ?? 0),
    });
  } catch (e) {
    return json({ error: e.message || "Transfer service error" }, 500);
  }
}
