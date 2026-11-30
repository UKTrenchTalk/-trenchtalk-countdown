import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from "jose";

const FIREBASE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function googleAccessToken(serviceAccount) {
  const key = await importPKCS8(serviceAccount.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  // Service-account OAuth assertion: do not set `sub` (Workspace delegation only).
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT", kid: serviceAccount.private_key_id })
    .setIssuer(serviceAccount.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    console.error("Google OAuth token exchange failed:", data);
    throw new Error(data.error_description || data.error || `Google authentication failed (${response.status}).`);
  }
  return data.access_token;
}

async function firestoreGet(base, path, accessToken) {
  const response = await fetch(`${base}/${path}`, { headers: { authorization: `Bearer ${accessToken}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore lookup failed (${response.status}): ${await response.text()}`);
  return response.json();
}
const stringField = (document, field) => document?.fields?.[field]?.stringValue || "";
const arrayStrings = (document, field) => (document?.fields?.[field]?.arrayValue?.values || []).map(v => v.stringValue).filter(Boolean);

async function mayNotifyRecipient({ base, accessToken, senderUid, targetUid, type }) {
  if (type === "test") return senderUid === targetUid;
  if (type === "message") {
    if (senderUid === targetUid) return true;
    const conversationId = [senderUid, targetUid].sort().join("_");
    const conversation = await firestoreGet(base, `conversations/${encodeURIComponent(conversationId)}`, accessToken);
    const participants = arrayStrings(conversation, "participants");
    return participants.includes(senderUid) && participants.includes(targetUid);
  }
  if (type === "follow") return Boolean(await firestoreGet(base, `users/${encodeURIComponent(targetUid)}/followers/${encodeURIComponent(senderUid)}`, accessToken));
  if (type === "friend_request") return Boolean(await firestoreGet(base, `users/${encodeURIComponent(targetUid)}/friendRequestsReceived/${encodeURIComponent(senderUid)}`, accessToken));
  return false;
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) return jsonResponse({ error: "Missing FIREBASE_SERVICE_ACCOUNT_JSON secret." }, 500);
    const authHeader = request.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) return jsonResponse({ error: "Authentication required." }, 401);
    const serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    const { payload } = await jwtVerify(idToken, FIREBASE_KEYS, {
      issuer: `https://securetoken.google.com/${serviceAccount.project_id}`,
      audience: serviceAccount.project_id
    });
    const senderUid = payload.sub;
    if (!senderUid || senderUid.length > 128) return jsonResponse({ error: "Invalid user token." }, 401);
    const input = await request.json();
    const { targetUid, title, body } = input;
    const url = typeof input.url === "string" ? input.url : "/";
    const type = typeof input.type === "string" ? input.type : "general";
    if (typeof targetUid !== "string" || !targetUid || typeof title !== "string" || !title || typeof body !== "string" || !body) return jsonResponse({ error: "targetUid, title and body are required." }, 400);
    if (title.length > 100 || body.length > 300 || url.length > 500 || !["message", "follow", "friend_request", "test"].includes(type)) return jsonResponse({ error: "Invalid notification payload." }, 400);
    if (!url.startsWith("/") || url.startsWith("//")) return jsonResponse({ error: "Notification URL must be a same-site path." }, 400);

    const accessToken = await googleAccessToken(serviceAccount);
    const base = `https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents`;
    if (!await mayNotifyRecipient({ base, accessToken, senderUid, targetUid, type })) return jsonResponse({ error: "You are not authorised to notify this recipient." }, 403);

    const tokenResponse = await fetch(`${base}/users/${encodeURIComponent(targetUid)}/pushTokens?pageSize=1000`, { headers: { authorization: `Bearer ${accessToken}` } });
    if (!tokenResponse.ok) return jsonResponse({ error: `Could not retrieve recipient devices (${tokenResponse.status}): ${await tokenResponse.text()}` }, 502);
    const tokenData = await tokenResponse.json();
    const tokens = (tokenData.documents || []).map(document => ({ token: stringField(document, "token"), name: document.name })).filter(item => item.token);
    if (!tokens.length) return jsonResponse({ sent: 0, failed: 0, message: "Recipient has no registered devices in Firestore." });

    const outcomes = await Promise.all(tokens.map(async item => {
      const fcmResponse = await fetch(`https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`, {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
        // Data-only message: the service worker owns display, preventing duplicate notifications.
        body: JSON.stringify({ message: {
          token: item.token,
          data: { title, body, url, type, senderUid },
          webpush: { headers: { Urgency: "high", TTL: "2419200" } }
        } })
      });
      if (fcmResponse.ok) return { ok: true };
      const errorData = await fcmResponse.json().catch(() => ({}));
      const details = errorData.error?.details || [];
      const errorCode = details.find(detail => detail.errorCode)?.errorCode || errorData.error?.status || `HTTP_${fcmResponse.status}`;
      const invalid = errorCode === "UNREGISTERED" || fcmResponse.status === 404;
      if (invalid && item.name) await fetch(`https://firestore.googleapis.com/v1/${item.name}`, { method: "DELETE", headers: { authorization: `Bearer ${accessToken}` } }).catch(() => {});
      return { ok: false, status: fcmResponse.status, code: errorCode, message: errorData.error?.message || "FCM rejected the device token." };
    }));
    const failed = outcomes.filter(item => !item.ok);
    return jsonResponse({ sent: outcomes.length - failed.length, failed: failed.length, errors: failed.slice(0, 10) });
  } catch (error) {
    console.error("Push endpoint error:", error);
    return jsonResponse({ error: error.message || "Push delivery failed." }, 500);
  }
}
