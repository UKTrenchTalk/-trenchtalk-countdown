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

// Generate Google access token using Firebase service account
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
      data.error_description || "Google authentication failed"
    );
  }

  return data.access_token;
}

// GET: Diagnostic endpoint
export async function onRequestGet({ env }) {
  const value = env?.FIREBASE_SERVICE_ACCOUNT_JSON;

  return jsonResponse({
    bindingExists: Object.keys(env || {}).includes(
      "FIREBASE_SERVICE_ACCOUNT_JSON"
    ),
    valueType: typeof value,
    isNull: value === null,
    isUndefined: value === undefined,
    isEmptyString: value === ""
  });
}

// POST: Send push notification
export async function onRequestPost({ request, env }) {
  try {
    // Check whether Cloudflare can access the secret
    if (!env?.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return jsonResponse(
        {
          error: "Secret is missing",
          availableBindings: Object.keys(env || {})
        },
        500
      );
    }

    // Verify Firebase authentication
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

    // Read service account
    const serviceAccount = JSON.parse(
      env.FIREBASE_SERVICE_ACCOUNT_JSON
    );

    // Verify Firebase user
    const { payload } = await jwtVerify(
      idToken,
      FIREBASE_KEYS,
      {
        issuer: `https://securetoken.google.com/${serviceAccount.project_id}`,
        audience: serviceAccount.project_id
      }
    );

    if (!payload.sub || payload.sub.length > 128) {
      return jsonResponse(
        { error: "Invalid user token." },
        401
      );
    }

    // Read notification details
    const {
      targetUid,
      title,
      body,
      url = "/",
      type = "general"
    } = await request.json();

    if (
      !targetUid ||
      typeof targetUid !== "string" ||
      !title ||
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
      url.length > 500
    ) {
      return jsonResponse(
        { error: "Notification payload too long." },
        400
      );
    }

    // Authenticate with Google
    const accessToken = await googleAccessToken(
      serviceAccount
    );

    const base =
      `https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents`;

    // Retrieve recipient push tokens
    const tokenResponse = await fetch(
      `${base}/users/${encodeURIComponent(targetUid)}/pushTokens`,
      {
        headers: {
          authorization: `Bearer ${accessToken}`
        }
      }
    );

    if (!tokenResponse.ok) {
      return jsonResponse(
        { error: "Could not retrieve recipient devices." },
        502
      );
    }

    const tokenData = await tokenResponse.json();

    const tokens = (tokenData.documents || [])
      .map(document => document.fields?.token?.stringValue)
      .filter(Boolean);

    if (!tokens.length) {
      return jsonResponse({
        sent: 0,
        message: "Recipient has no registered devices."
      });
    }

    // Send notification to every registered device
    const results = await Promise.all(
      tokens.map(async token => {
        const response = await fetch(
          `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              message: {
                token,

                // Data-only payload: service worker displays notification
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

        return {
          ok: response.ok,
          error: response.ok
            ? null
            : (
                responseBody.error?.message ||
                `FCM HTTP ${response.status}`
              ),
          token
        };
      })
    );

    // Identify failed deliveries
    const failed = results.filter(
      result => !result.ok
    );

    // Remove expired or invalid device tokens
    for (const result of failed) {
      if (
        /UNREGISTERED|registration-token-not-registered|requested entity was not found/i.test(
          result.error || ""
        )
      ) {
        const tokenDoc = encodeURIComponent(
          result.token
        );

        await fetch(
          `${base}/users/${encodeURIComponent(targetUid)}/pushTokens/${tokenDoc}`,
          {
            method: "DELETE",
            headers: {
              authorization: `Bearer ${accessToken}`
            }
          }
        ).catch(() => {});
      }
    }

    // Return delivery results
    return jsonResponse({
      sent: results.filter(result => result.ok).length,
      failed: failed.length,
      errors: failed
        .slice(0, 3)
        .map(result => result.error)
    });

  } catch (error) {
    console.error("Push endpoint error:", error);

    return jsonResponse(
      {
        error: "Push delivery failed."
      },
      500
    );
  }
}