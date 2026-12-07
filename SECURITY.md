# TrenchTalk security: what's in place and what's left to do

Plain-English notes for Zak. Last updated in batch out13 (Dec 2026).
The Firebase keys and config (`src/firebase.js`, `.env` Firebase values) have **not** been read out, changed or moved.

> The Firebase web `apiKey` is not a secret: every Firebase web app ships it to the browser. What keeps the data safe is the **Firestore rules**, **App Check** and **API key restrictions**. Never put the Firebase *Admin* service account, the Turnstile **secret**, or the Helius key in any `VITE_` variable. Everything starting with `VITE_` ends up in the public JavaScript.

---

## 1. What's protected now

### Database (Firestore rules: `firebase/firestore.rules`)
- **Locked down by default.** Anything not explicitly allowed is denied.
- **Users can only edit their own profile**, and only the allowed fields with size and URL checks (only `https://` links, no `javascript:`).
- **Communities have server-side permissions**: owner, admin, roles, channel overrides, @everyone, bans, timeouts and kicks.
  - The rules check every write against the poster's roles.
  - Faking a role in the browser does nothing.
  - Legacy communities whose creator is stored as `ownerId` or `createdBy` are recognised as owned.
- **Only real members can post**, only in channels where they have Send Messages.
- **Slowmode is enforced by the server** (`/slow/{channel_uid}`), not just by the countdown you see.
- **Server-side cooldowns (new in out13).** Each action below must be written together with a stamp doc `users/{uid}/rate/{kind}`:

  | Action | Minimum gap | Stamp |
  |---|---|---|
  | Follow someone | 1 s | `follow` |
  | Send a friend request | 3 s | `friendRequest` |
  | Post in a community channel | 1.5 s | `cpost` |
  | Send a DM | 0.3 s | `dm` |

  The stamp can only move forward once the gap has passed. A script that bypasses the app still hits the wall. Stamps can't be backdated, deleted, listed, or written for someone else.
- **DMs** are readable only by the two people in the conversation, and only friends can message each other.
- **Chat replies** (`replyTo`) are size-checked: id ≤ 40, author ≤ 128, quote ≤ 140 characters.

The exact cooldown rules (top of `firestore.rules` plus the `users/{userId}/rate/{kind}` block):
```
function rateGapMs() { return {'follow': 1000, 'friendRequest': 3000, 'cpost': 1500, 'dm': 300}; }
function ratePath(uid, kind) { return /databases/$(database)/documents/users/$(uid)/rate/$(kind); }
function stamped(uid, kind) { return getAfter(ratePath(uid, kind)).data.at == request.time; }

match /rate/{kind} {            // inside match /users/{userId}
  allow get: if isUser(userId);
  allow list: if false;
  allow create, update: if isUser(userId)
    && kind in rateGapMs()
    && incoming().keys().hasOnly(['at'])
    && incoming().at == request.time
    && (resource == null || resource.data.at + duration.value(rateGapMs()[kind], 'ms') <= request.time);
  allow delete: if false;
}
```
`stamped(...)` is required on these writes:
- `following` create and `followers` create;
- `friendRequestsSent` and `friendRequestsReceived` create;
- DM `messages` create;
- community `posts` create.

### File storage (`firebase/storage.rules`)
- Firebase Storage is **completely locked**; the app uploads to Cloudinary instead. Nobody can upload to or read your bucket.

### Browser protection (`public/_headers`, applied by Cloudflare Pages)
- **Content-Security-Policy**: the page may only load scripts, frames and connections from a short allow-list. That list covers:
  - Firebase/Google sign-in;
  - Cloudinary;
  - Jupiter (`lite-api.jup.ag`, `api.jup.ag`);
  - GeckoTerminal and CoinGecko;
  - Helius and publicnode Solana RPC;
  - IPFS and Arweave token-metadata gateways;
  - Cloudflare Turnstile.

  An injected script from anywhere else is blocked. Tested in out13: the built app, the login page, the chat and the Turnstile widget all load with **0 CSP violations**.
- **HSTS** (HTTPS only), **X-Frame-Options DENY** and `frame-ancestors 'none'` (no clickjacking), `nosniff`, a strict Referrer-Policy, and a Permissions-Policy that switches off camera, mic and location.
  - When you add voice chat, change `microphone=()` to `microphone=(self)`.
- If you use a Solana RPC provider other than Helius or publicnode, add its host to `connect-src` (both `https://` and `wss://`).

### XSS and unsafe input
- React escapes all text. The app never uses `dangerouslySetInnerHTML`.
- `src/security/guard.js` provides:
  - `cleanText` (strips invisible and direction-flipping characters and caps the length);
  - `safeUrl` (only `https://` links; blocks `javascript:`, `data:` and links with embedded passwords);
  - `rel="noopener noreferrer"` on every external link.
- Profile links, banners and DM attachments go through `safeUrl`. Community icons and banners must be `https://` and community post images must be Cloudinary URLs (both checked by the rules).

### Logins (new in out13, `src/security/loginGuard.js` plus `src/pages/login.jsx`)
- **Lockout with escalating waits.** After 5 wrong passwords for one email, or 10 from one device, sign-in pauses for 30 s, then 2 min, then 10 min. Each further failure escalates.
  - The button shows "TRY AGAIN IN 1:45".
  - Emails are stored only as a one-way hash in the browser.
- **Generic errors.** The message is always "Your email or password is incorrect." It never says "no account with that email", so nobody can probe which emails are registered.
- **Password reset** is limited to 3 per 15 minutes. It always replies "If an account exists for that email, we've sent a password reset link."
- Once locked, the user must pass a Turnstile check (when configured).
- **Server backstop:** Firebase Auth throttles repeated failed sign-ins from the same IP or account (`auth/too-many-requests`). The app shows that as the same generic "Too many attempts" message.

### "Are you a robot?" (new in out13: Cloudflare Turnstile, free)
- Shown **only when behaviour looks automated**:
  - 12 follows in 60 s;
  - 6 friend requests in 2 min;
  - 8 community posts in 2 min;
  - 25 DMs in 60 s;
  - the same or nearly the same message (≥85 % similar) sent 3 times within 10 minutes;
  - a login lockout.
- Normal users never see it. After passing, the user isn't asked again for 30 minutes.
- The token is checked by the **free** Cloudflare Pages Function `functions/api/verify-turnstile.js` with your secret key. No Firebase Blaze plan or Cloud Functions are needed.
- **If the keys aren't set yet, it switches itself off** and the app works exactly as before.

### Wallet
- **Non-custodial.** TrenchTalk never asks for, sees or stores private keys or seed phrases. Phantom, Solflare or Backpack sign every transaction.
- Terms and the Risk Disclaimer make clear there's no financial advice and no responsibility for trades. Calls and CAs aren't endorsed, and there's a scam warning.

### Other
- The 18+ confirmation and Terms acceptance are saved on the user doc. There's no ID upload.
- Community moderation tools (timeouts, kicks, bans, audit log) are enforced by the rules.

## 2. What is client-side only (a bot could skip these, but the server limits above still apply)
| Protection | Why it's OK for now |
|---|---|
| Burst limits (e.g. 12 follows per minute) and the Turnstile triggers | The server still enforces the per-action gaps, so a bot that skips the app is capped at about 1 follow/s, 1 friend request every 3 s, 1 post every 1.5 s and about 3 DMs/s. |
| Duplicate / near-duplicate message detection | Needs the message history; done in the browser. |
| Login lockout counter | Lives in the browser; **Firebase Auth's own throttling** is the server-side backstop. |
| Home feed posts (App.jsx feed) | Not written to Firestore yet, so only the client limits apply. Add a `post` stamp when the feed goes live. |
| Turnstile result | The client asks the Pages Function. The rules can't see the Turnstile result without Cloud Functions; the cooldowns are the server-side part. |

## 3. Turnstile setup, step by step (free, about 10 minutes)
1. Go to **dash.cloudflare.com** → left menu **Turnstile** → **Add widget**.
2. **Widget name:** `TrenchTalk`. **Hostnames:** add `trenchtalk.live`, `www.trenchtalk.live`, your `*.pages.dev` project domain (e.g. `trenchtalk.pages.dev`) and `localhost`.
3. **Widget mode:** *Managed* (recommended). Pre-clearance: leave off. Click **Create**.
4. Copy the **Site Key**. Add it to `.env` in the project root:
   ```
   VITE_TURNSTILE_SITE_KEY=your-site-key-here
   ```
   The site key is public, so it's fine in the browser. Also add it in **Pages → your project → Settings → Variables and Secrets** as a plain variable `VITE_TURNSTILE_SITE_KEY` if Cloudflare builds your site.
5. Copy the **Secret Key**. **Never** put it in `.env` or anywhere starting with `VITE_`. In **Cloudflare dashboard → Workers & Pages → your Pages project → Settings → Variables and Secrets → Add**:
   - Type: **Secret** (encrypted);
   - Name: `TURNSTILE_SECRET`;
   - Value: the secret key;
   - Environment: **Production**, then repeat for **Preview**.
6. Make sure the repo has `functions/api/verify-turnstile.js` at the **root** (next to `src/`, not inside it). Cloudflare Pages turns it into `/api/verify-turnstile` automatically. It's free and included in the Pages free plan (100k requests a day).
7. **Redeploy** (push to git or upload again). Secrets only take effect on a new deployment.
8. **Test it:** open `https://trenchtalk.live/api/verify-turnstile` in a browser.
   - You should see `{"success":false,"error":"method-not-allowed"}`, which means the function is live.
   - Then try 6 wrong passwords on the login page; the robot check should pop up.
   - Optional local test: use Cloudflare's test keys (site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`, which always pass). Those report the hostname `example.com`, so set an extra Pages variable `TURNSTILE_ALLOWED_HOSTS=example.com` only while testing.
- If the function returns `{"unconfigured":true}`, the secret isn't set or you haven't redeployed.

## 4. Next steps in the consoles (free, high value)
1. **Publish the rules in the right order:** deploy the new app **first**, then publish `firebase/firestore.rules`. If old app versions are still open, their follows, friend requests, DMs and community posts will be refused until the page is refreshed, because the old code doesn't write the cooldown stamp.
2. **Email Enumeration Protection:** Firebase console → Authentication → Settings → **User actions** → tick **Email enumeration protection** → Save. This stops Firebase telling attackers which emails exist. It matches the app's generic messages.
3. **Authorised domains:** Authentication → Settings → Authorised domains. Keep only `trenchtalk.live`, `www.trenchtalk.live`, your pages.dev domain and `localhost`. Remove anything else.
4. **Restrict the browser API key:** Google Cloud console → APIs & Services → Credentials → the "Browser key (auto created by Firebase)".
   - **Application restrictions:** Websites, adding `https://trenchtalk.live/*`, `https://www.trenchtalk.live/*`, `https://*.pages.dev/*` and `http://localhost/*`.
   - **API restrictions:** limit to the Firebase APIs the app uses: Identity Toolkit, Token Service, Cloud Firestore, Firebase Installations, FCM Registration, and Firebase App Check once enabled.
   - Don't change the key itself.
5. **App Check** (free with reCAPTCHA v3 / Enterprise free tier): Firebase console → App Check → register the web app.
   - Add `initializeAppCheck(...)` in `src/firebase.js`. I haven't touched that file; it's a small change for you or a later batch.
   - Watch the metrics for a week, then **Enforce** for Firestore.
   - The CSP already allows the reCAPTCHA hosts.
6. **Cloudinary:** in the unsigned upload preset:
   - restrict the formats (jpg, png, gif, webp, mp4);
   - set a max file size (e.g. 20 MB);
   - use a fixed folder;
   - turn on "Unique filename";
   - consider moderation add-ons later.
7. **Helius key:** in the Helius dashboard, restrict the key to your domains (allowed origins). It ships in the browser, so domain locks are what protect it.
8. **Budget alerts:** Google Cloud → Billing → Budgets (even on the free Spark plan) and Cloudflare notifications, so a usage spike emails you.
9. **Admin passcode** in `src/countdown.jsx` is visible in the built JavaScript. Treat it as a soft gate and remove it after launch.
10. **ICO (UK data protection):** use the free self-assessment at ico.org.uk ("Do I need to pay the data protection fee?"). Many tiny or non-profit setups owe the fee, a few are exempt; the tool tells you. It isn't legal advice, so check before launch.
11. **Report button and Online Safety Act:** add an in-app Report button and a complaints route; Ofcom expects these for user-to-user services.

## 5. Never do
- Never ask users for seed phrases or private keys. Pin a warning in every community: "Staff will never DM you for your seed phrase."
- Never put secrets in `VITE_*`, in git, or in screenshots.
- Never loosen `allow read, write: if true;` "just to test" in production.
