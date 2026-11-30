import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from "jose";

const FIREBASE_KEYS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" }
});

// Exchange the service-account assertion for a Google OAuth access token.
// Do NOT set the JWT `sub` claim here: that is for Workspace domain-wide
// delegation and can cause ordinary Firebase service-account auth to fail.
async function googleAccessToken(serviceAccount) {
  const key = await importPKCS8(serviceAccount.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging"
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT", kid: serviceAccount.private_key_id })
    .setIssuer(serviceAccount.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    console.error("Google OAuth token exchange failed:", data);
    throw new Error(data.error_description || data.error || `Google authentication failed (${response.status}).`);
  }
  return data.access_token;
}

async function firestoreGet(base, path, accessToken) {
  const response = await fetch(`${base}/${path}`, {
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore lookup failed (${response.status}): ${await response.text()}`);
  return response.json();
}

function stringField(document, field) {
  return document?.fields?.[field]?.stringValue || "";
}

function arrayStrings(document, field) {
  return (document?.fields?.[field]?.arrayValue?.values || [])
    .map(value => value.stringValue)
    .filter(Boolean);
}

async function mayNotifyRecipient({ base, accessToken, senderUid, targetUid, type }) {
  if (senderUid === targetUid) return true;

  if (type === "message") {
    const conversationId = [senderUid, targetUid].sort().join("_");
    const conversation = await firestoreGet(base, `conversations/${encodeURIComponent(conversationId)}`, accessToken);
    const participants = arrayStrings(conversation, "participants");
    return participants.includes(senderUid) && participants.includes(targetUid);
  }
  if (type === "follow") {
    return Boolean(await firestoreGet(base,
      `users/${encodeURIComponent(targetUid)}/followers/${encodeURIComponent(senderUid)}`, accessToken));
  }
  if (type === "friend_request") {
    return Boolean(await firestoreGet(base,
      `users/${encodeURIComponent(targetUid)}/friendRequestsReceived/${encodeURIComponent(senderUid)}`, accessToken));
  }
  return false;
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return jsonResponse({ error: "Missing FIREBASE_SERVICE_ACCOUNT_JSON secret." }, 500);
    }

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

    if (typeof targetUid !== "string" || !targetUid || typeof title !== "string" || !title ||
        typeof body !== "string" || !body) {
      return jsonResponse({ error: "targetUid, title and body are required." }, 400);
    }
    if (title.length > 100 || body.length > 300 || url.length > 500 ||
        !["message", "follow", "friend_request"].includes(type)) {
      return jsonResponse({ error: "Invalid notification payload." }, 400);
    }
    if (!url.startsWith("/") || url.startsWith("//")) {
      return jsonResponse({ error: "Notification URL must be a same-site path." }, 400);
    }

    const accessToken = await googleAccessToken(serviceAccount);
    const base = `https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents`;
    const authorised = await mayNotifyRecipient({ base, accessToken, senderUid, targetUid, type });
    if (!authorised) return jsonResponse({ error: "You are not authorised to notify this recipient." }, 403);

    const tokenCollection = await fetch(
      `${base}/users/${encodeURIComponent(targetUid)}/pushTokens?pageSize=1000`,
      { headers: { authorization: `Bearer ${accessToken}` } }
    );
    if (!tokenCollection.ok) {
      return jsonResponse({ error: `Could not retrieve recipient devices (${tokenCollection.status}): ${await tokenCollection.text()}` }, 502);
    }
    const tokenData = await tokenCollection.json();
    const tokens = (tokenData.documents || []).map(document => ({
      token: stringField(document, "token"),
      documentName: document.name
    })).filter(item => item.token);

    if (!tokens.length) return jsonResponse({ sent: 0, failed: 0, message: "Recipient has no registered devices." });

    const outcomes = await Promise.all(tokens.map(async item => {
      const fcmResponse = await fetch(
        `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
          body: JSON.stringify({
            message: {
              token: item.token,
              notification: { title, body },
              data: { title, body, url, type, senderUid },
              webpush: {
                headers: { Urgency: "high" },
                notification: { title, body, icon: "/favicon.ico", badge: "/favicon.ico", data: { url, type, senderUid } },
                fcmOptions: { link: url }
              }
            }
          })
        }
      );
      if (fcmResponse.ok) return { ok: true };
      const errorData = await fcmResponse.json().catch(() => ({}));
      const details = errorData.error?.details || [];
      const errorCode = details.find(detail => detail.errorCode)?.errorCode || errorData.error?.status || "FCM_ERROR";
      const invalidToken = errorCode === "UNREGISTERED" || fcmResponse.status === 404;
      if (invalidToken && item.documentName) {
        await fetch(`https://firestore.googleapis.com/v1/${item.documentName}`, {
          method: "DELETE", headers: { authorization: `Bearer ${accessToken}` }
        }).catch(() => {});
      }
      console.error("FCM send failed:", fcmResponse.status, errorData);
      return { ok: false, status: fcmResponse.status, code: errorCode, message: errorData.error?.message || "FCM send failed" };
    }));

    const failed = outcomes.filter(outcome => !outcome.ok);
    return jsonResponse({ sent: outcomes.length - failed.length, failed: failed.length, errors: failed.slice(0, 10) });
  } catch (error) {
    console.error("Push endpoint error:", error);
    return jsonResponse({ error: error.message || "Push delivery failed." }, 500);
  }
}
