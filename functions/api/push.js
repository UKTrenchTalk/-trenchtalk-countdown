import {
  createRemoteJWKSet,
  jwtVerify,
  SignJWT,
  importPKCS8
} from "jose";

const FIREBASE_KEYS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  )
);

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });

const INVALID_TOKEN_ERRORS =
  /UNREGISTERED|NotRegistered|registration-token-not-registered|requested entity was not found/i;

// Authenticate with Google using the Firebase service account.
async function googleAccessToken(serviceAccount) {
  const key = await importPKCS8(
    serviceAccount.private_key,
    "RS256"
  );

  const now = Math.floor(Date.now() / 1000);

  const assertion = await new SignJWT({
    scope:
      "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging"
  })
    .setProtectedHeader({
      alg: "RS256",
      typ: "JWT"
    })
    .setIssuer(serviceAccount.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const response = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type:
          "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error_description ||
      "Google authentication failed."
    );
  }

  return data.access_token;
}

// GET: Health check.
export async function onRequestGet() {
  return jsonResponse({
    success: true,
    message: "TrenchTalk Push API is running"
  });
}

// POST: Send notifications.
export async function onRequestPost({ request, env }) {
  try {
    // Check service-account configuration.
    if (!env?.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return jsonResponse(
        { error: "Firebase service account secret is missing." },
        500
      );
    }

    let serviceAccount;

    try {
      serviceAccount = JSON.parse(
        env.FIREBASE_SERVICE_ACCOUNT_JSON
      );
    } catch {
      return jsonResponse(
        { error: "Firebase service account JSON is invalid." },
        500
      );
    }

    if (
      !serviceAccount.project_id ||
      !serviceAccount.client_email ||
      !serviceAccount.private_key
    ) {
      return jsonResponse(
        { error: "Firebase service account is incomplete." },
        500
      );
    }

    // Verify Firebase user authentication.
    const authHeader =
      request.headers.get("authorization") || "";

    const idToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : "";

    if (!idToken) {
      return jsonResponse(
        { error: "Authentication required." },
        401
      );
    }

    const { payload } = await jwtVerify(
      idToken,
      FIREBASE_KEYS,
      {
        issuer:
          `https://securetoken.google.com/${serviceAccount.project_id}`,
        audience: serviceAccount.project_id
      }
    );

    if (!payload.sub || payload.sub.length > 128) {
      return jsonResponse(
        { error: "Invalid user authentication." },
        401
      );
    }

    // Parse notification.
    const {
      targetUid,
      title,
      body,
      url = "/",
      type = "general"
    } = await request.json();

    if (
      typeof targetUid !== "string" ||
      !targetUid ||
      typeof title !== "string" ||
      !title ||
      typeof body !== "string" ||
      !body
    ) {
      return jsonResponse(
        {
          error: "targetUid, title and body are required."
        },
        400
      );
    }

    if (
      title.length > 100 ||
      body.length > 300 ||
      typeof url !== "string" ||
      url.length > 500 ||
      typeof type !== "string" ||
      type.length > 50
    ) {
      return jsonResponse(
        { error: "Notification payload is invalid or too long." },
        400
      );
    }

    // Authenticate with Google.
    const accessToken =
      await googleAccessToken(serviceAccount);

    const base =
      `https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents`;

    // Retrieve recipient device tokens.
    const tokenResponse = await fetch(
      `${base}/users/${encodeURIComponent(targetUid)}/pushTokens`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      }
    );

    if (!tokenResponse.ok) {
      const errorText = await tokenResponse.text();

      console.error(
        "Firestore token retrieval failed:",
        tokenResponse.status,
        errorText
      );

      return jsonResponse(
        { error: "Could not retrieve recipient devices." },
        502
      );
    }

    const tokenData = await tokenResponse.json();

    const devices = (tokenData.documents || [])
      .map(document => ({
        token: document.fields?.token?.stringValue,
        documentName: document.name
      }))
      .filter(device => device.token);

    if (!devices.length) {
      return jsonResponse({
        sent: 0,
        failed: 0,
        message: "Recipient has no registered devices."
      });
    }

    // Send notifications to all registered devices.
    const results = await Promise.all(
      devices.map(async device => {
        try {
          const response = await fetch(
            `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({
                message: {
                  token: device.token,

                  // The service worker handles notification display.
                  data: {
                    title,
                    body,
                    url,
                    type,
                    senderUid: payload.sub
                  },

                  webpush: {
                    headers: {
                      Urgency: "high"
                    }
                  }
                }
              })
            }
          );

          const responseBody = await response
            .json()
            .catch(() => ({}));

          const errorMessage =
            responseBody.error?.message ||
            `FCM HTTP ${response.status}`;

          return {
            ok: response.ok,
            token: device.token,
            documentName: device.documentName,
            error: response.ok ? null : errorMessage
          };

        } catch (error) {
          return {
            ok: false,
            token: device.token,
            documentName: device.documentName,
            error: error.message || "FCM request failed."
          };
        }
      })
    );

    // Remove invalid device registrations.
    const invalidDevices = results.filter(
      result =>
        !result.ok &&
        INVALID_TOKEN_ERRORS.test(result.error || "")
    );

    await Promise.all(
      invalidDevices.map(async device => {
        try {
          await fetch(
            `https://firestore.googleapis.com/v1/${device.documentName}`,
            {
              method: "DELETE",
              headers: {
                Authorization: `Bearer ${accessToken}`
              }
            }
          );
        } catch (error) {
          console.error(
            "Could not remove invalid device token:",
            error
          );
        }
      })
    );

    const successful = results.filter(
      result => result.ok
    );

    const failed = results.filter(
      result => !result.ok
    );

    return jsonResponse({
      success: failed.length === 0,
      sent: successful.length,
      failed: failed.length,
      removedInvalidTokens: invalidDevices.length,
      errors: failed
        .filter(
          result =>
            !INVALID_TOKEN_ERRORS.test(result.error || "")
        )
        .slice(0, 3)
        .map(result => result.error)
    });

  } catch (error) {
    console.error("Push endpoint error:", error);

    return jsonResponse(
      { error: "Push delivery failed." },
      500
    );
  }
}